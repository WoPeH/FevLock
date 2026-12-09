//! Saving to and opening from a normal file path (TD-02 strategy A): desktop, and
//! vaults in Android app-private storage. Android picker files (SAF, strategy B)
//! use [`UnlockedVault::prepare_save`] / [`UnlockedVault::mark_saved`] from the
//! Kotlin plugin instead.

use std::ffi::OsString;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

use secrecy::SecretString;

use crate::error::{IoProblem, OpenFileError, SaveError};
use crate::format::{self, PendingSave};
use crate::header::{HEADER_LEN, Header};
use crate::vault::UnlockedVault;

/// Opens a vault file (US-02). Slow (Argon2): run it off the UI thread.
pub fn open_file(
    path: &Path,
    master_password: &SecretString,
) -> Result<UnlockedVault, OpenFileError> {
    let bytes = fs::read(path).map_err(|e| match e.kind() {
        io::ErrorKind::NotFound => OpenFileError::NotFound,
        _ => OpenFileError::Io(IoProblem::from_io(&e)),
    })?;
    Ok(format::open(&bytes, master_password)?)
}

/// Reads and checks only the header of a file (change check, recovery comparison).
/// `Ok(None)` means the file does not exist.
pub fn read_header(path: &Path) -> io::Result<Option<Result<Header, crate::OpenError>>> {
    let file = match File::open(path) {
        Ok(f) => f,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e),
    };
    let mut buf = Vec::with_capacity(HEADER_LEN);
    file.take(HEADER_LEN as u64).read_to_end(&mut buf)?;
    Ok(Some(Header::decode(&buf)))
}

/// A normal save (TD-02): change check, then an atomic write with `.bak`.
///
/// - The file is missing → [`SaveError::Missing`]; nothing is created (US-17 AC 5).
/// - The file is not the version FevLock last read or wrote → [`SaveError::Conflict`];
///   nothing is written (US-17 AC 6).
///
/// On any error the vault keeps its changes and stays dirty.
pub fn save(path: &Path, vault: &mut UnlockedVault) -> Result<(), SaveError> {
    let pending = vault.prepare_save();
    match read_header(path)? {
        None => return Err(SaveError::Missing),
        Some(Ok(on_disk)) if on_disk.nonce == *vault.last_nonce() => {}
        // A different version, or the file was replaced by something that is not a vault.
        Some(_) => return Err(SaveError::Conflict),
    }
    write_and_mark(path, vault, &pending, true)
}

/// Writes without the change check. Use it to create a new vault (US-01; the caller
/// confirms an overwrite first), for "Save it here again" (US-17 AC 5), for
/// "Overwrite with my version" (US-17 AC 6) and for "Restore anyway" (TD-02).
pub fn save_new(path: &Path, vault: &mut UnlockedVault) -> Result<(), SaveError> {
    let pending = vault.prepare_save();
    write_and_mark(path, vault, &pending, true)
}

/// "Save a copy as…" (US-16, US-17): writes the vault with a **new vault id** and no
/// parent. On success the app continues with the copy.
pub fn save_copy_as(path: &Path, vault: &mut UnlockedVault) -> Result<(), SaveError> {
    let pending = vault.prepare_copy();
    write_and_mark(path, vault, &pending, true)
}

fn write_and_mark(
    path: &Path,
    vault: &mut UnlockedVault,
    pending: &PendingSave,
    keep_bak: bool,
) -> Result<(), SaveError> {
    write_atomic(path, &pending.bytes, keep_bak)?;
    vault.mark_saved(pending);
    Ok(())
}

/// `<file>.tmp` next to the vault.
pub fn tmp_path(path: &Path) -> PathBuf {
    with_suffix(path, ".tmp")
}

/// `<file>.bak` next to the vault: the version before the last save.
pub fn bak_path(path: &Path) -> PathBuf {
    with_suffix(path, ".bak")
}

fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut name: OsString = path.file_name().map(OsString::from).unwrap_or_default();
    name.push(suffix);
    path.with_file_name(name)
}

/// Atomic replace (TD-02 A). A crash at any step leaves a complete old or new file:
/// 1. write `<file>.tmp` and fsync it (a leftover `.tmp` is deleted first);
/// 2. if `keep_bak`, copy the current file to `<file>.bak`;
/// 3. rename `.tmp` over the file; on Unix, fsync the folder.
pub fn write_atomic(path: &Path, bytes: &[u8], keep_bak: bool) -> io::Result<()> {
    let tmp = tmp_path(path);
    let result = (|| {
        match fs::remove_file(&tmp) {
            Ok(()) => {}
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(e) => return Err(e),
        }
        {
            let mut file = File::create(&tmp)?;
            file.write_all(bytes)?;
            file.sync_all()?;
        }
        if keep_bak && path.exists() {
            let bak = bak_path(path);
            // `fs::copy` carries a read-only flag over to `.bak`, and then refuses to
            // overwrite it next time. Without this, a vault that was read-only once
            // could never be saved again after it was made writable.
            make_owner_writable(&bak)?;
            fs::copy(path, &bak)?;
            make_owner_writable(&bak)?;
            // Opened for writing: on Windows, flushing a read-only handle is refused.
            OpenOptions::new().write(true).open(&bak)?.sync_all()?;
        }
        fs::rename(&tmp, path)?;
        sync_parent_dir(path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

/// Clears a read-only flag (Windows) or adds the owner's write bit (Unix). A missing
/// file is fine.
fn make_owner_writable(path: &Path) -> io::Result<()> {
    let meta = match fs::metadata(path) {
        Ok(m) => m,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(e),
    };
    let mut perms = meta.permissions();
    if !perms.readonly() {
        return Ok(());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        perms.set_mode(perms.mode() | 0o200);
    }
    #[cfg(not(unix))]
    #[allow(clippy::permissions_set_readonly_false)] // only the Windows attribute
    perms.set_readonly(false);
    fs::set_permissions(path, perms)
}

#[cfg(unix)]
fn sync_parent_dir(path: &Path) -> io::Result<()> {
    let dir = match path.parent() {
        Some(p) if !p.as_os_str().is_empty() => p,
        _ => Path::new("."),
    };
    File::open(dir)?.sync_all()
}

#[cfg(not(unix))]
fn sync_parent_dir(_path: &Path) -> io::Result<()> {
    // On Windows, the rename (MoveFileEx with replace) is durable once it returns
    // for our purposes; directories cannot be opened for fsync here.
    Ok(())
}
