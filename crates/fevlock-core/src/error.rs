//! Error types. Messages match the wording in the docs (TD-01, US-02, US-17),
//! so the UI can show them as they are.

use std::io;

use thiserror::Error;

/// Why a vault file could not be opened (TD-01 "Reading a file").
#[derive(Debug, Error, Clone, Copy, PartialEq, Eq)]
pub enum OpenError {
    /// Bad magic, a header that cannot be parsed, a broken payload, or KDF
    /// params outside the safe limits.
    #[error("This file can't be opened as a FevLock vault")]
    NotAVault,
    #[error("This vault was made with a newer version of FevLock")]
    NewerVersion,
    #[error("This vault uses settings this version of FevLock doesn't support")]
    UnsupportedSettings,
    /// Also covers a damaged or changed body: AEAD cannot tell them apart.
    #[error("Wrong master password")]
    WrongPassword,
}

/// Errors when opening a vault from a path.
#[derive(Debug, Error)]
pub enum OpenFileError {
    #[error("Vault file not found")]
    NotFound,
    #[error("The vault file could not be read: {0}")]
    Io(IoProblem),
    #[error(transparent)]
    Vault(#[from] OpenError),
}

/// A plain-language category for an I/O failure (US-17 AC 1).
#[derive(Debug, Error, Clone, Copy, PartialEq, Eq)]
pub enum IoProblem {
    #[error("the disk is full")]
    DiskFull,
    #[error("FevLock has no permission to write there")]
    PermissionDenied,
    #[error("the file is locked by another program")]
    Locked,
    #[error("an input/output error happened")]
    Other,
}

impl IoProblem {
    pub fn from_io(err: &io::Error) -> Self {
        // Windows sharing / lock violations (ERROR_SHARING_VIOLATION, ERROR_LOCK_VIOLATION).
        #[cfg(windows)]
        if matches!(err.raw_os_error(), Some(32) | Some(33)) {
            return IoProblem::Locked;
        }
        match err.kind() {
            io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => IoProblem::DiskFull,
            io::ErrorKind::PermissionDenied | io::ErrorKind::ReadOnlyFilesystem => {
                IoProblem::PermissionDenied
            }
            io::ErrorKind::ResourceBusy => IoProblem::Locked,
            _ => IoProblem::Other,
        }
    }
}

/// Why a save did not happen (TD-02, US-17). In every case the data stays in memory.
#[derive(Debug, Error)]
pub enum SaveError {
    /// The vault file was moved or deleted while open (US-17 AC 5). No file was created.
    #[error("The vault file was moved or deleted")]
    Missing,
    /// The file on disk is not the version FevLock last read or wrote (US-17 AC 6).
    #[error("This vault was changed outside FevLock")]
    Conflict,
    #[error("The vault could not be saved: {problem}")]
    Io {
        problem: IoProblem,
        /// The OS error text, for the details view. Never contains secrets.
        detail: String,
    },
}

impl From<io::Error> for SaveError {
    fn from(err: io::Error) -> Self {
        SaveError::Io {
            problem: IoProblem::from_io(&err),
            detail: err.to_string(),
        }
    }
}

/// Errors from vault operations (entries and groups).
#[derive(Debug, Error, Clone, Copy, PartialEq, Eq)]
pub enum VaultError {
    #[error("Entry not found")]
    EntryNotFound,
    #[error("Group not found")]
    GroupNotFound,
    #[error("Title is required")]
    TitleRequired,
    #[error("Group name can't be empty")]
    GroupNameEmpty,
    #[error("Group name can't be longer than 64 characters")]
    GroupNameTooLong,
    #[error("A group with this name already exists")]
    GroupNameTaken,
    #[error("The default group can't be deleted")]
    CannotDeleteDefaultGroup,
}
