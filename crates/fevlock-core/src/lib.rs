//! FevLock core: the vault format, crypto, saving and all vault logic. No UI code.
//!
//! See `docs/technical-decisions.md` (TD-01 to TD-04) and `docs/user-stories/`.
//!
//! Typical flow:
//! - create: [`format::create`] → [`store::save_new`]
//! - unlock: [`store::open_file`] (slow, run off the UI thread) → [`recovery::find_recovery`]
//! - change: methods on [`UnlockedVault`] → [`store::save`] when they return `true`
//! - lock: drop the [`UnlockedVault`]

pub mod crypto;
pub mod domain;
pub mod error;
pub mod format;
pub mod generator;
pub mod header;
pub mod payload;
pub mod recovery;
pub mod search;
pub mod secret;
pub mod store;
pub mod strength;
pub mod vault;

pub use error::{IoProblem, OpenError, OpenFileError, SaveError, VaultError};
pub use format::{DecryptedVersion, PendingSave, check_header, create, open, open_with_key};
pub use generator::{GeneratorError, GeneratorOptions, generate};
pub use header::{Header, KdfParams};
pub use recovery::{FoundRecovery, RecoveryCase};
pub use search::{Range16, SearchHit};
pub use strength::{Strength, StrengthReport, check_master_password};
pub use vault::{
    DeletedEntry, EntryDetail, EntrySummary, EntryUpdate, GroupInfo, NewEntry, PasswordUpdate,
    UnlockedVault, View,
};

/// Re-exported so callers use the same secret string type.
pub use secrecy::{ExposeSecret, SecretString};
