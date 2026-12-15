//! Recovery copies (TD-02 "Recovery copies", US-02 AC 11, US-17 AC 4).
//!
//! A recovery copy is a normal `.fevlock` file with the same key, stored at
//! `<app data>/recovery/<vault id>.fevlock`.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use uuid::Uuid;

use crate::error::SaveError;
use crate::format::{self, DecryptedVersion};
use crate::header::Header;
use crate::store;
use crate::vault::UnlockedVault;

pub fn recovery_dir(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("recovery")
}

pub fn recovery_path(app_data_dir: &Path, vault_id: Uuid) -> PathBuf {
    recovery_dir(app_data_dir).join(format!("{}.fevlock", vault_id.hyphenated()))
}

/// Writes the current data as a recovery copy, as the **next** version of the file on
/// disk (parent nonce = last nonce). Used when a save failed and the vault is about to
/// auto-lock (US-17 AC 4). The vault stays dirty: the vault file was not written.
pub fn write_recovery(
    app_data_dir: &Path,
    vault: &mut UnlockedVault,
) -> Result<PathBuf, SaveError> {
    let pending = vault.prepare_save();
    let path = recovery_path(app_data_dir, vault.vault_id());
    fs::create_dir_all(recovery_dir(app_data_dir))?;
    store::write_atomic(&path, &pending.bytes, false)?;
    Ok(path)
}

/// How a recovery copy relates to the vault file (TD-02 table).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RecoveryCase {
    /// Same version: nothing to do (normal for Android picker files).
    SameVersion,
    /// The recovery copy is the next version of the vault file: offer Restore / Discard.
    RecoveryIsNext,
    /// The vault file was also changed after the copy was made: offer Restore anyway /
    /// Save as a copy / Discard.
    Diverged,
}

pub fn compare(vault_file: &Header, recovery: &Header) -> RecoveryCase {
    if recovery.nonce == vault_file.nonce {
        RecoveryCase::SameVersion
    } else if recovery.parent_nonce == vault_file.nonce {
        RecoveryCase::RecoveryIsNext
    } else {
        RecoveryCase::Diverged
    }
}

/// A recovery copy found at unlock, already decrypted with the vault's key.
#[derive(Debug)]
pub struct FoundRecovery {
    pub case: RecoveryCase,
    pub version: DecryptedVersion,
}

/// Looks for this vault's recovery copy right after unlock (US-02 AC 11).
/// `vault_file` is the header of the vault file that was just opened.
///
/// Returns `Ok(None)` if there is no copy, or it is the same version.
/// A copy that cannot be read with this key is ignored (`Ok(None)`) and left on disk.
pub fn find_recovery(
    app_data_dir: &Path,
    vault: &UnlockedVault,
    vault_file: &Header,
) -> io::Result<Option<FoundRecovery>> {
    let path = recovery_path(app_data_dir, vault.vault_id());
    let bytes = match fs::read(&path) {
        Ok(b) => b,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e),
    };
    // Another password, a damaged copy or a newer format: not usable, leave it alone.
    let Ok(version) = format::open_with_key(&bytes, vault) else {
        return Ok(None);
    };
    match compare(vault_file, &version.header) {
        RecoveryCase::SameVersion => Ok(None),
        case => Ok(Some(FoundRecovery { case, version })),
    }
}

/// Deletes the recovery copy after Restore or Discard (not after a Restore of an Android
/// picker file: that save wrote the copy again as the safety net).
pub fn delete_recovery(app_data_dir: &Path, vault_id: Uuid) -> io::Result<()> {
    match fs::remove_file(recovery_path(app_data_dir, vault_id)) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        other => other,
    }
}
