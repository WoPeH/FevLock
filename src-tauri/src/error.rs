//! The error type every command returns. The UI switches on `code`; `message` is
//! the plain-language text from the docs.

use fevlock_core::{OpenError, OpenFileError, SaveError, VaultError};
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum ErrorCode {
    WrongPassword,
    NotAVault,
    NewerVersion,
    UnsupportedSettings,
    VaultNotFound,
    FileExists,
    PasswordTooShort,
    NameRequired,
    NoVaultOpen,
    NoRecovery,
    SaveFailed,
    /// Lock or close asked for while the state is "Not saved" (US-17 AC 3).
    UnsavedChanges,
    EntryNotFound,
    GroupNotFound,
    TitleRequired,
    /// Group names (US-12 AC 3, TD-04): empty after trimming, over 64 characters, or
    /// the same as another group's name ignoring case.
    GroupNameEmpty,
    GroupNameTooLong,
    GroupNameTaken,
    /// US-12 AC 6.
    CannotDeleteDefaultGroup,
    /// Copy of an empty username or password (US-09).
    NothingToCopy,
    ClipboardFailed,
    /// The entry's website can't be opened (not http/https).
    InvalidUrl,
    /// Generator options out of range (US-10).
    InvalidOptions,
    Internal,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, thiserror::Error)]
#[serde(rename_all = "camelCase")]
#[error("{message}")]
pub struct CommandError {
    pub code: ErrorCode,
    pub message: String,
}

impl CommandError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        CommandError {
            code,
            message: message.into(),
        }
    }

    pub fn vault_not_found() -> Self {
        Self::new(ErrorCode::VaultNotFound, "Vault file not found")
    }

    pub fn file_exists() -> Self {
        Self::new(
            ErrorCode::FileExists,
            "A file already exists at this location",
        )
    }

    pub fn password_too_short() -> Self {
        Self::new(
            ErrorCode::PasswordTooShort,
            "The master password must be at least 8 characters",
        )
    }

    pub fn name_required() -> Self {
        Self::new(ErrorCode::NameRequired, "Enter a name for the vault")
    }

    pub fn no_vault_open() -> Self {
        Self::new(ErrorCode::NoVaultOpen, "The vault is locked")
    }

    pub fn no_recovery() -> Self {
        Self::new(
            ErrorCode::NoRecovery,
            "There is no recovery copy to restore",
        )
    }

    pub fn unsaved_changes() -> Self {
        Self::new(ErrorCode::UnsavedChanges, "Your changes aren't saved")
    }

    pub fn nothing_to_copy() -> Self {
        Self::new(ErrorCode::NothingToCopy, "There is nothing to copy")
    }

    pub fn clipboard_failed(detail: impl std::fmt::Display) -> Self {
        Self::new(
            ErrorCode::ClipboardFailed,
            format!("Could not copy to the clipboard: {detail}"),
        )
    }

    /// "Save a copy…" could not write the picked file (US-16 AC 12).
    #[cfg_attr(desktop, allow(dead_code))]
    pub fn save_copy_failed(detail: impl std::fmt::Display) -> Self {
        Self::new(
            ErrorCode::SaveFailed,
            format!("Could not save the copy: {detail}"),
        )
    }

    pub fn invalid_url() -> Self {
        Self::new(
            ErrorCode::InvalidUrl,
            "Only http and https websites can be opened",
        )
    }

    /// For failures that should not happen. The detail must never contain secrets.
    pub fn internal(detail: impl std::fmt::Display) -> Self {
        Self::new(
            ErrorCode::Internal,
            format!("Something went wrong: {detail}"),
        )
    }
}

impl From<OpenError> for CommandError {
    fn from(e: OpenError) -> Self {
        let code = match e {
            OpenError::NotAVault => ErrorCode::NotAVault,
            OpenError::NewerVersion => ErrorCode::NewerVersion,
            OpenError::UnsupportedSettings => ErrorCode::UnsupportedSettings,
            OpenError::WrongPassword => ErrorCode::WrongPassword,
        };
        CommandError::new(code, e.to_string())
    }
}

impl From<OpenFileError> for CommandError {
    fn from(e: OpenFileError) -> Self {
        match e {
            OpenFileError::NotFound => CommandError::vault_not_found(),
            OpenFileError::Io(_) => CommandError::new(ErrorCode::Internal, e.to_string()),
            OpenFileError::Vault(open) => open.into(),
        }
    }
}

impl From<SaveError> for CommandError {
    fn from(e: SaveError) -> Self {
        CommandError::new(ErrorCode::SaveFailed, e.to_string())
    }
}

impl From<std::io::Error> for CommandError {
    fn from(e: std::io::Error) -> Self {
        SaveError::from(e).into()
    }
}

impl From<VaultError> for CommandError {
    fn from(e: VaultError) -> Self {
        let code = match e {
            VaultError::EntryNotFound => ErrorCode::EntryNotFound,
            VaultError::GroupNotFound => ErrorCode::GroupNotFound,
            VaultError::TitleRequired => ErrorCode::TitleRequired,
            VaultError::GroupNameEmpty => ErrorCode::GroupNameEmpty,
            VaultError::GroupNameTooLong => ErrorCode::GroupNameTooLong,
            VaultError::GroupNameTaken => ErrorCode::GroupNameTaken,
            VaultError::CannotDeleteDefaultGroup => ErrorCode::CannotDeleteDefaultGroup,
        };
        CommandError::new(code, e.to_string())
    }
}

impl From<fevlock_core::GeneratorError> for CommandError {
    fn from(e: fevlock_core::GeneratorError) -> Self {
        CommandError::new(ErrorCode::InvalidOptions, e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use fevlock_core::IoProblem;

    #[test]
    fn open_errors_keep_doc_messages() {
        let cases = [
            (
                OpenError::WrongPassword,
                ErrorCode::WrongPassword,
                "Wrong master password",
            ),
            (
                OpenError::NotAVault,
                ErrorCode::NotAVault,
                "This file can't be opened as a FevLock vault",
            ),
            (
                OpenError::NewerVersion,
                ErrorCode::NewerVersion,
                "This vault was made with a newer version of FevLock",
            ),
            (
                OpenError::UnsupportedSettings,
                ErrorCode::UnsupportedSettings,
                "This vault uses settings this version of FevLock doesn't support",
            ),
        ];
        for (err, code, message) in cases {
            let c = CommandError::from(err);
            assert_eq!(c.code, code);
            assert_eq!(c.message, message);
            // Also through the file-level wrapper.
            assert_eq!(CommandError::from(OpenFileError::Vault(err)).code, code);
        }
    }

    #[test]
    fn file_errors() {
        assert_eq!(
            CommandError::from(OpenFileError::NotFound),
            CommandError::vault_not_found()
        );
        assert_eq!(
            CommandError::from(OpenFileError::Io(IoProblem::Locked)).code,
            ErrorCode::Internal
        );
    }

    #[test]
    fn save_errors() {
        assert_eq!(
            CommandError::from(SaveError::Missing).code,
            ErrorCode::SaveFailed
        );
        assert_eq!(
            CommandError::from(SaveError::Conflict).code,
            ErrorCode::SaveFailed
        );
        let io = std::io::Error::new(std::io::ErrorKind::PermissionDenied, "nope");
        let c = CommandError::from(io);
        assert_eq!(c.code, ErrorCode::SaveFailed);
        assert!(c.message.contains("no permission"), "{}", c.message);
    }

    #[test]
    fn vault_errors() {
        let c = CommandError::from(VaultError::TitleRequired);
        assert_eq!(c.code, ErrorCode::TitleRequired);
        assert_eq!(c.message, "Title is required");
        assert_eq!(
            CommandError::from(VaultError::EntryNotFound).code,
            ErrorCode::EntryNotFound
        );
        let c = CommandError::from(VaultError::GroupNameTaken);
        assert_eq!(c.code, ErrorCode::GroupNameTaken);
        assert_eq!(c.message, "A group with this name already exists");
        let c = CommandError::from(VaultError::CannotDeleteDefaultGroup);
        assert_eq!(c.message, "The default group can't be deleted");
    }

    #[test]
    fn serializes_for_the_ui() {
        let json = serde_json::to_string(&CommandError::from(OpenError::WrongPassword)).unwrap();
        assert_eq!(
            json,
            r#"{"code":"WrongPassword","message":"Wrong master password"}"#
        );
    }
}
