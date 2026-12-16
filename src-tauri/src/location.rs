//! Where the open vault lives (TD-02): a normal file path (desktop, and Android
//! app-private storage, strategy A), or a file picked with the Android system picker
//! (a `content://` URI, strategy B). Every read and write of the vault file goes
//! through here.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use fevlock_core::format::PendingSave;
use fevlock_core::header::{HEADER_LEN, Header};
use fevlock_core::{OpenError, SaveError, UnlockedVault, recovery, store};

/// Android picker files are remembered by their URI, in the config's `path` field.
const CONTENT_SCHEME: &str = "content://";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Location {
    File(PathBuf),
    /// A file from the Android system picker. `name` is its display name there (the
    /// URI says nothing readable).
    Picked {
        uri: String,
        name: String,
    },
}

impl Location {
    /// From the config: `path`, and for a picker file the remembered display name.
    pub fn from_stored(path: &Path, file_name: Option<&str>) -> Self {
        let text = path.to_string_lossy();
        if text.starts_with(CONTENT_SCHEME) {
            Location::Picked {
                uri: text.into_owned(),
                name: file_name.unwrap_or("Vault").to_owned(),
            }
        } else {
            Location::File(path.to_path_buf())
        }
    }

    /// For the config: `path`, and the display name for a picker file.
    pub fn to_stored(&self) -> (PathBuf, Option<String>) {
        match self {
            Location::File(path) => (path.clone(), None),
            Location::Picked { uri, name } => (PathBuf::from(uri), Some(name.clone())),
        }
    }

    /// The name shown in the status bar and on the unlock screen.
    pub fn file_name(&self) -> String {
        match self {
            Location::File(path) => crate::session::file_name(path),
            Location::Picked { name, .. } => name.clone(),
        }
    }

    /// For "Vault file not found" (US-02 AC 4): the path, or the picker file's name.
    pub fn describe(&self) -> String {
        match self {
            Location::File(path) => path.display().to_string(),
            Location::Picked { name, .. } => name.clone(),
        }
    }

    /// The name to show until unlock reveals the vault's own name (US-02 AC 9).
    pub fn stem(&self) -> String {
        let name = self.file_name();
        name.strip_suffix(".fevlock").unwrap_or(&name).to_owned()
    }

    pub fn is_picked(&self) -> bool {
        matches!(self, Location::Picked { .. })
    }
}

/// Files from the Android system picker (Storage Access Framework), behind a trait so
/// the save logic can be tested on any machine. Errors use `io::ErrorKind::NotFound`
/// for a file that is gone and `PermissionDenied` for a lost permission.
pub trait PickedFiles: Send + Sync {
    fn read(&self, uri: &str) -> io::Result<Vec<u8>>;
    /// Writes the whole file with truncate, then reads it back and compares (TD-02 B).
    fn write(&self, uri: &str, bytes: &[u8]) -> io::Result<()>;
    /// The display name, if the file is still there and FevLock may still use it.
    fn name(&self, uri: &str) -> io::Result<String>;
    /// Writing to the address can bring a deleted file back: FevLock still holds its lasting
    /// write permission and the provider still answers for the address (Android 9, where the
    /// address is the path). On Android 10 and later the address ends with the file (SP7).
    fn can_write(&self, _uri: &str) -> bool {
        false
    }
    /// Gives back the lasting permission when FevLock stops using the file.
    fn release(&self, _uri: &str) {}
}

pub type SharedPickedFiles = Arc<dyn PickedFiles>;

/// Desktop: there are no picker files.
pub struct NoPickedFiles;

impl PickedFiles for NoPickedFiles {
    fn read(&self, _uri: &str) -> io::Result<Vec<u8>> {
        Err(io::Error::new(
            io::ErrorKind::Unsupported,
            "picker files are Android only",
        ))
    }
    fn write(&self, _uri: &str, _bytes: &[u8]) -> io::Result<()> {
        Err(io::Error::new(
            io::ErrorKind::Unsupported,
            "picker files are Android only",
        ))
    }
    fn name(&self, _uri: &str) -> io::Result<String> {
        Err(io::Error::new(
            io::ErrorKind::Unsupported,
            "picker files are Android only",
        ))
    }
}

/// The location and how to reach picker files: everything needed to read or write the
/// vault file.
pub struct VaultFile<'a> {
    pub location: &'a Location,
    pub files: &'a dyn PickedFiles,
    /// For recovery copies (strategy B writes one before every save).
    pub app_data_dir: &'a Path,
}

impl VaultFile<'_> {
    /// The whole file. `NotFound` if it is gone.
    pub fn read(&self) -> io::Result<Vec<u8>> {
        match self.location {
            Location::File(path) => fs::read(path),
            Location::Picked { uri, .. } => self.files.read(uri),
        }
    }

    /// Only the header (change check, recovery comparison). `Ok(None)`: the file is gone.
    pub fn read_header(&self) -> io::Result<Option<Result<Header, OpenError>>> {
        match self.location {
            Location::File(path) => store::read_header(path),
            Location::Picked { uri, .. } => match self.files.read(uri) {
                Ok(bytes) => Ok(Some(Header::decode(&bytes[..bytes.len().min(HEADER_LEN)]))),
                Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
                Err(e) => Err(e),
            },
        }
    }

    /// The file is there, and for a picker file FevLock may still use it.
    pub fn exists(&self) -> bool {
        match self.location {
            Location::File(path) => path.is_file(),
            Location::Picked { uri, .. } => self.files.name(uri).is_ok(),
        }
    }

    /// A normal save with the change check (TD-02).
    pub fn save(&self, vault: &mut UnlockedVault) -> Result<(), SaveError> {
        match self.location {
            Location::File(path) => store::save(path, vault),
            Location::Picked { .. } => {
                let pending = vault.prepare_save();
                match self.read_header()? {
                    None => return Err(SaveError::Missing),
                    Some(Ok(on_disk)) if on_disk.nonce == *vault.last_nonce() => {}
                    Some(_) => return Err(SaveError::Conflict),
                }
                self.write_picked(vault, &pending)
            }
        }
    }

    /// Writes without the change check ("Save it here again", "Overwrite with my
    /// version", "Restore anyway").
    pub fn save_new(&self, vault: &mut UnlockedVault) -> Result<(), SaveError> {
        match self.location {
            Location::File(path) => store::save_new(path, vault),
            Location::Picked { .. } => {
                let pending = vault.prepare_save();
                self.write_picked(vault, &pending)
            }
        }
    }

    /// "Save a copy as…": a new vault id; the app continues with the copy.
    pub fn save_copy_as(&self, vault: &mut UnlockedVault) -> Result<(), SaveError> {
        match self.location {
            Location::File(path) => store::save_copy_as(path, vault),
            Location::Picked { .. } => {
                let pending = vault.prepare_copy();
                self.write_picked(vault, &pending)
            }
        }
    }

    /// Writes bytes that are already encrypted (a recovery copy saved elsewhere).
    pub fn write_bytes(&self, bytes: &[u8]) -> io::Result<()> {
        match self.location {
            Location::File(path) => store::write_atomic(path, bytes, false),
            Location::Picked { uri, .. } => self.files.write(uri, bytes),
        }
    }

    /// Strategy B (TD-02): the recovery copy first, as the safety net, then the picker
    /// file with truncate and a read-back check. If the write fails, the recovery copy
    /// has the latest data and the next unlock offers it.
    fn write_picked(
        &self,
        vault: &mut UnlockedVault,
        pending: &PendingSave,
    ) -> Result<(), SaveError> {
        let Location::Picked { uri, .. } = self.location else {
            unreachable!("only for picker files");
        };
        let safety_net = recovery::recovery_path(self.app_data_dir, pending.header.vault_id);
        if let Some(dir) = safety_net.parent() {
            fs::create_dir_all(dir)?;
        }
        store::write_atomic(&safety_net, &pending.bytes, false)?;
        self.files
            .write(uri, &pending.bytes)
            .map_err(|e| match e.kind() {
                io::ErrorKind::NotFound => SaveError::Missing,
                _ => SaveError::from(e),
            })?;
        vault.mark_saved(pending);
        Ok(())
    }
}

/// An in-memory stand-in for picker files.
#[cfg(test)]
#[derive(Default)]
pub struct FakePickedFiles {
    pub files: std::sync::Mutex<std::collections::HashMap<String, Vec<u8>>>,
    /// The next writes fail with this kind.
    pub fail_writes: std::sync::Mutex<Option<io::ErrorKind>>,
    pub released: std::sync::Mutex<Vec<String>>,
    /// Addresses whose permission ended with the file (Android 10 and later): writes to
    /// them fail as "the file is gone".
    pub lost: std::sync::Mutex<Vec<String>>,
}

#[cfg(test)]
impl FakePickedFiles {
    pub fn put(&self, uri: &str, bytes: Vec<u8>) {
        self.files.lock().unwrap().insert(uri.to_owned(), bytes);
    }
    pub fn get(&self, uri: &str) -> Option<Vec<u8>> {
        self.files.lock().unwrap().get(uri).cloned()
    }
    pub fn remove(&self, uri: &str) {
        self.files.lock().unwrap().remove(uri);
    }
    /// Deleted as on Android 10 and later: the permission for the address ends too.
    pub fn remove_with_permission(&self, uri: &str) {
        self.remove(uri);
        self.lost.lock().unwrap().push(uri.to_owned());
    }
}

#[cfg(test)]
impl PickedFiles for FakePickedFiles {
    fn read(&self, uri: &str) -> io::Result<Vec<u8>> {
        self.get(uri)
            .ok_or_else(|| io::Error::from(io::ErrorKind::NotFound))
    }
    fn write(&self, uri: &str, bytes: &[u8]) -> io::Result<()> {
        if let Some(kind) = *self.fail_writes.lock().unwrap() {
            return Err(io::Error::new(kind, "fake write failure"));
        }
        if !self.can_write(uri) {
            return Err(io::Error::from(io::ErrorKind::NotFound));
        }
        self.put(uri, bytes.to_vec());
        Ok(())
    }
    fn name(&self, uri: &str) -> io::Result<String> {
        self.read(uri).map(|_| "Picked.fevlock".to_owned())
    }
    fn can_write(&self, uri: &str) -> bool {
        !self.lost.lock().unwrap().iter().any(|lost| lost == uri)
    }
    fn release(&self, uri: &str) {
        self.released.lock().unwrap().push(uri.to_owned());
    }
}
