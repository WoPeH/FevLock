//! App state and logic without any Tauri types, so it can be unit-tested.
//!
//! Slow work (Argon2) is done by the free functions [`create_vault_file`] and
//! [`open_vault_file`], which take no lock. The results are then installed into the
//! [`Session`] under its mutex.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use fevlock_core::recovery::{self, FoundRecovery, RecoveryCase};
use fevlock_core::{GroupInfo, KdfParams, SecretString, UnlockedVault, store};
use serde::{Deserialize, Serialize};
use time::format_description::well_known::Rfc3339;

use crate::config::{Config, RememberedVault};
use crate::error::CommandError;

/// Auto-lock after this long without input (US-03 AC 2).
pub const IDLE_LOCK_AFTER: Duration = Duration::from_secs(5 * 60);
/// The master password minimum (US-01 AC 4).
pub const MIN_MASTER_PASSWORD_CHARS: usize = fevlock_core::strength::MIN_MASTER_PASSWORD_CHARS;

pub struct Paths {
    pub config_file: PathBuf,
    /// Recovery copies live in `<app data>/recovery/` (TD-02).
    pub app_data_dir: PathBuf,
}

pub struct Session {
    paths: Paths,
    pub config: Config,
    kdf: KdfParams,
    idle_after: Duration,
    open: Option<OpenVault>,
    last_activity: Instant,
    pending_recovery: Option<FoundRecovery>,
}

struct OpenVault {
    vault: UnlockedVault,
    path: PathBuf,
}

// ----- Data sent to the UI -------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum StartupState {
    /// No vault remembered (US-01 AC 1).
    Welcome,
    /// The remembered vault exists (US-02 AC 1).
    Unlock {
        display_name: String,
        file_name: String,
    },
    /// The remembered file is gone (US-02 AC 4).
    VaultMissing {
        display_name: String,
        path: String,
        has_recovery: bool,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SaveState {
    Saved,
    NotSaved,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultOverview {
    pub name: String,
    pub file_name: String,
    pub entry_count: usize,
    pub groups: Vec<GroupInfo>,
    pub save_state: SaveState,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RecoveryKind {
    /// "Restore unsaved changes from …?" → Restore / Discard.
    Newer,
    /// The vault changed since → Restore anyway / Save as a copy / Discard.
    Diverged,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryOffer {
    pub kind: RecoveryKind,
    /// RFC 3339, from the recovery copy's `saved_at`.
    pub saved_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnlockResult {
    pub overview: VaultOverview,
    pub recovery: Option<RecoveryOffer>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RecoveryChoice {
    Restore,
    Discard,
    SaveAsCopy,
}

// ----- Slow work, done without the session lock ------------------------------------

/// Checks the create form (US-01 AC 2–4, AC 7). Cheap; call before [`create_vault_file`].
pub fn validate_create(
    name: &str,
    path: &Path,
    password: &SecretString,
    overwrite: bool,
) -> Result<(), CommandError> {
    use fevlock_core::ExposeSecret;
    if name.trim().is_empty() {
        return Err(CommandError::name_required());
    }
    if password.expose_secret().chars().count() < MIN_MASTER_PASSWORD_CHARS {
        return Err(CommandError::password_too_short());
    }
    if path.exists() && !overwrite {
        return Err(CommandError::file_exists());
    }
    Ok(())
}

/// Creates the vault in memory (Argon2) and writes it to `path` (US-01 AC 2).
pub fn create_vault_file(
    name: &str,
    path: &Path,
    password: &SecretString,
    kdf: KdfParams,
) -> Result<UnlockedVault, CommandError> {
    let mut vault = fevlock_core::create(name.trim(), password, kdf);
    store::save_new(path, &mut vault)?;
    Ok(vault)
}

/// Opens a vault file with the master password (Argon2).
pub fn open_vault_file(
    path: &Path,
    password: &SecretString,
) -> Result<UnlockedVault, CommandError> {
    Ok(store::open_file(path, password)?)
}

// ----- Session --------------------------------------------------------------------

impl Session {
    pub fn new(paths: Paths, kdf: KdfParams) -> Self {
        let config = Config::load(&paths.config_file);
        Session {
            paths,
            config,
            kdf,
            idle_after: IDLE_LOCK_AFTER,
            open: None,
            last_activity: Instant::now(),
            pending_recovery: None,
        }
    }

    pub fn with_idle_after(mut self, idle_after: Duration) -> Self {
        self.idle_after = idle_after;
        self
    }

    pub fn kdf(&self) -> KdfParams {
        self.kdf
    }

    #[cfg(test)]
    pub fn is_open(&self) -> bool {
        self.open.is_some()
    }

    pub fn startup_state(&self) -> StartupState {
        let Some(remembered) = &self.config.vault else {
            return StartupState::Welcome;
        };
        if remembered.path.is_file() {
            StartupState::Unlock {
                display_name: remembered.display_name.clone(),
                file_name: file_name(&remembered.path),
            }
        } else {
            StartupState::VaultMissing {
                display_name: remembered.display_name.clone(),
                path: remembered.path.display().to_string(),
                has_recovery: recovery::recovery_path(
                    &self.paths.app_data_dir,
                    remembered.vault_id,
                )
                .is_file(),
            }
        }
    }

    /// The remembered vault's path, for unlocking.
    pub fn unlock_target(&self) -> Result<PathBuf, CommandError> {
        self.config
            .vault
            .as_ref()
            .map(|v| v.path.clone())
            .ok_or_else(CommandError::vault_not_found)
    }

    /// Installs a vault that was just created and remembers it (US-01 AC 8).
    pub fn install_created(&mut self, path: PathBuf, vault: UnlockedVault) -> VaultOverview {
        self.remember(&path, &vault);
        self.open = Some(OpenVault { vault, path });
        self.pending_recovery = None;
        self.last_activity = Instant::now();
        self.overview().expect("vault was just installed")
    }

    /// Installs an unlocked vault and looks for a recovery copy (US-02 AC 11).
    pub fn install_unlocked(&mut self, path: PathBuf, vault: UnlockedVault) -> UnlockResult {
        self.remember(&path, &vault);
        self.pending_recovery = store::read_header(&path)
            .ok()
            .flatten()
            .and_then(Result::ok)
            .and_then(|header| {
                recovery::find_recovery(&self.paths.app_data_dir, &vault, &header)
                    .ok()
                    .flatten()
            });
        let recovery = self.pending_recovery.as_ref().map(|found| RecoveryOffer {
            kind: match found.case {
                RecoveryCase::Diverged => RecoveryKind::Diverged,
                _ => RecoveryKind::Newer,
            },
            saved_at: found
                .version
                .payload
                .saved_at
                .format(&Rfc3339)
                .unwrap_or_default(),
        });
        self.open = Some(OpenVault { vault, path });
        self.last_activity = Instant::now();
        UnlockResult {
            overview: self.overview().expect("vault was just installed"),
            recovery,
        }
    }

    /// Answers the recovery question (TD-02). `copy_path` is needed for `SaveAsCopy`.
    pub fn resolve_recovery(
        &mut self,
        choice: RecoveryChoice,
        copy_path: Option<PathBuf>,
    ) -> Result<VaultOverview, CommandError> {
        let open = self.open.as_mut().ok_or_else(CommandError::no_vault_open)?;
        let found = self
            .pending_recovery
            .take()
            .ok_or_else(CommandError::no_recovery)?;
        let original_id = open.vault.vault_id();
        match choice {
            RecoveryChoice::Discard => {}
            RecoveryChoice::Restore => {
                // For "Restore anyway" too: the vault was opened from the current file,
                // so a normal save replaces it.
                open.vault.restore(found.version);
                store::save(&open.path, &mut open.vault)?;
            }
            RecoveryChoice::SaveAsCopy => {
                let copy = copy_path.ok_or_else(|| CommandError::internal("no copy path"))?;
                open.vault.restore(found.version);
                store::save_copy_as(&copy, &mut open.vault)?;
                open.path = copy;
            }
        }
        recovery::delete_recovery(&self.paths.app_data_dir, original_id)?;
        let (path, vault) = {
            let open = self.open.as_ref().expect("checked above");
            (open.path.clone(), open.vault.vault_id())
        };
        self.remember_parts(&path, vault, self.open_name());
        self.overview()
    }

    /// Remembers another vault file after checking its header (US-02 AC 9).
    /// An invalid file returns its error and leaves the config unchanged.
    pub fn remember_existing(&mut self, path: PathBuf) -> Result<StartupState, CommandError> {
        let header = match store::read_header(&path).map_err(CommandError::internal)? {
            None => return Err(CommandError::vault_not_found()),
            Some(header) => header?,
        };
        self.lock();
        // The real name is inside the encrypted payload; use the file name until unlock.
        let display_name = path
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default();
        self.remember_parts(&path, header.vault_id, display_name);
        Ok(self.startup_state())
    }

    /// "Save recovery copy as…" when the vault file is missing (US-02 AC 4, TD-02).
    /// The copy is encrypted as it is and becomes the remembered vault.
    pub fn save_recovery_copy_as(&mut self, dest: PathBuf) -> Result<StartupState, CommandError> {
        let remembered = self
            .config
            .vault
            .clone()
            .ok_or_else(CommandError::vault_not_found)?;
        let source = recovery::recovery_path(&self.paths.app_data_dir, remembered.vault_id);
        if !source.is_file() {
            return Err(CommandError::no_recovery());
        }
        let bytes = fs::read(&source)?;
        store::write_atomic(&dest, &bytes, false)?;
        self.remember_parts(&dest, remembered.vault_id, remembered.display_name);
        Ok(self.startup_state())
    }

    pub fn overview(&self) -> Result<VaultOverview, CommandError> {
        let open = self.open.as_ref().ok_or_else(CommandError::no_vault_open)?;
        Ok(VaultOverview {
            name: open.vault.name().to_owned(),
            file_name: file_name(&open.path),
            entry_count: open.vault.entry_count(),
            groups: open.vault.groups(),
            save_state: if open.vault.is_dirty() {
                SaveState::NotSaved
            } else {
                SaveState::Saved
            },
        })
    }

    /// Drops the vault: the key and all decrypted data are wiped (US-03 AC 4).
    /// Returns `true` if a vault was open.
    pub fn lock(&mut self) -> bool {
        self.pending_recovery = None;
        self.open.take().is_some()
    }

    /// Any keyboard, mouse or touch input (US-03 AC 2).
    pub fn touch(&mut self, now: Instant) {
        self.last_activity = now;
    }

    pub fn idle_expired(&self, now: Instant) -> bool {
        self.open.is_some() && now.saturating_duration_since(self.last_activity) >= self.idle_after
    }

    pub fn save_config(&self) {
        if let Err(e) = self.config.save(&self.paths.config_file) {
            // The app works without a config; the vault is just not remembered.
            eprintln!("could not save config: {e}");
        }
    }

    fn open_name(&self) -> String {
        self.open
            .as_ref()
            .map(|o| o.vault.name().to_owned())
            .unwrap_or_default()
    }

    fn remember(&mut self, path: &Path, vault: &UnlockedVault) {
        self.remember_parts(path, vault.vault_id(), vault.name().to_owned());
    }

    fn remember_parts(&mut self, path: &Path, vault_id: uuid::Uuid, display_name: String) {
        self.config.vault = Some(RememberedVault {
            path: path.to_path_buf(),
            vault_id,
            display_name,
        });
        self.save_config();
    }
}

pub fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;
    use fevlock_core::NewEntry;
    use tempfile::TempDir;

    const MASTER: &str = "master password";

    fn pw(s: &str) -> SecretString {
        SecretString::from(s.to_owned())
    }

    fn session(dir: &TempDir) -> Session {
        Session::new(
            Paths {
                config_file: dir.path().join("config").join("config.json"),
                app_data_dir: dir.path().join("data"),
            },
            KdfParams::MINIMUM,
        )
    }

    fn create(s: &mut Session, dir: &TempDir, name: &str) -> PathBuf {
        let path = dir.path().join(format!("{name}.fevlock"));
        validate_create(name, &path, &pw(MASTER), false).unwrap();
        let vault = create_vault_file(name, &path, &pw(MASTER), s.kdf()).unwrap();
        s.install_created(path.clone(), vault);
        path
    }

    fn unlock(s: &mut Session) -> Result<UnlockResult, CommandError> {
        let path = s.unlock_target()?;
        let vault = open_vault_file(&path, &pw(MASTER))?;
        Ok(s.install_unlocked(path, vault))
    }

    #[test]
    fn fresh_start_is_welcome() {
        let dir = TempDir::new().unwrap();
        assert_eq!(session(&dir).startup_state(), StartupState::Welcome);
    }

    #[test]
    fn create_validation() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("V.fevlock");
        let err = |r: Result<(), CommandError>| r.unwrap_err().code;
        assert_eq!(
            err(validate_create("  ", &path, &pw(MASTER), false)),
            ErrorCode::NameRequired
        );
        assert_eq!(
            err(validate_create("V", &path, &pw("1234567"), false)),
            ErrorCode::PasswordTooShort
        );
        assert!(validate_create("V", &path, &pw("12345678"), false).is_ok());
        // 8 characters, not bytes.
        assert!(validate_create("V", &path, &pw("ääääääää"), false).is_ok());
        fs::write(&path, b"existing").unwrap();
        assert_eq!(
            err(validate_create("V", &path, &pw(MASTER), false)),
            ErrorCode::FileExists
        );
        assert!(validate_create("V", &path, &pw(MASTER), true).is_ok());
    }

    #[test]
    fn create_remembers_vault_and_restart_shows_unlock() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let path = create(&mut s, &dir, "Personal");
        let overview = s.overview().unwrap();
        assert_eq!(overview.name, "Personal");
        assert_eq!(overview.file_name, "Personal.fevlock");
        assert_eq!(overview.entry_count, 0);
        assert_eq!(overview.groups.len(), 1);
        assert_eq!(overview.save_state, SaveState::Saved);
        assert!(path.is_file());

        // "Restart": a new session reads the config.
        let s2 = session(&dir);
        assert_eq!(
            s2.startup_state(),
            StartupState::Unlock {
                display_name: "Personal".into(),
                file_name: "Personal.fevlock".into()
            }
        );
        let config = fs::read_to_string(dir.path().join("config/config.json")).unwrap();
        assert!(!config.contains(MASTER), "no secrets in config");
    }

    #[test]
    fn unlock_and_wrong_password() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        create(&mut s, &dir, "Personal");
        assert!(s.lock());
        assert!(!s.is_open());
        assert_eq!(s.overview().unwrap_err().code, ErrorCode::NoVaultOpen);

        let path = s.unlock_target().unwrap();
        let wrong = open_vault_file(&path, &pw("not the password"));
        assert_eq!(wrong.unwrap_err().code, ErrorCode::WrongPassword);

        let result = unlock(&mut s).unwrap();
        assert!(s.is_open());
        assert_eq!(result.overview.name, "Personal");
        assert_eq!(result.recovery, None);
    }

    #[test]
    fn missing_file_and_invalid_file() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let path = create(&mut s, &dir, "Personal");
        s.lock();
        fs::rename(&path, dir.path().join("moved.fevlock")).unwrap();
        assert!(matches!(
            s.startup_state(),
            StartupState::VaultMissing {
                has_recovery: false,
                ..
            }
        ));
        assert_eq!(unlock(&mut s).unwrap_err().code, ErrorCode::VaultNotFound);

        // Picking an invalid file keeps the config unchanged.
        let before = s.config.clone();
        let junk = dir.path().join("junk.fevlock");
        fs::write(&junk, b"not a vault").unwrap();
        assert_eq!(
            s.remember_existing(junk).unwrap_err().code,
            ErrorCode::NotAVault
        );
        assert_eq!(
            s.remember_existing(dir.path().join("nope.fevlock"))
                .unwrap_err()
                .code,
            ErrorCode::VaultNotFound
        );
        assert_eq!(s.config, before);

        // Picking the moved file makes it the remembered vault (US-02 AC 9).
        let state = s
            .remember_existing(dir.path().join("moved.fevlock"))
            .unwrap();
        assert_eq!(
            state,
            StartupState::Unlock {
                display_name: "moved".into(),
                file_name: "moved.fevlock".into()
            }
        );
        unlock(&mut s).unwrap();
        // After unlock the display name is the vault's real name.
        assert_eq!(s.config.vault.as_ref().unwrap().display_name, "Personal");
    }

    #[test]
    fn idle_lock_timing() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let start = Instant::now();
        s.touch(start);
        assert!(
            !s.idle_expired(start + IDLE_LOCK_AFTER),
            "nothing open, nothing to lock"
        );
        create(&mut s, &dir, "V");
        s.touch(start);
        assert!(!s.idle_expired(start + IDLE_LOCK_AFTER - Duration::from_secs(1)));
        assert!(s.idle_expired(start + IDLE_LOCK_AFTER));
        s.touch(start + Duration::from_secs(200));
        assert!(!s.idle_expired(start + IDLE_LOCK_AFTER));
        assert!(s.idle_expired(start + Duration::from_secs(200) + IDLE_LOCK_AFTER));
    }

    /// Writes a recovery copy with one extra entry, as US-17 AC 4 does before an auto-lock.
    fn leave_recovery_copy(s: &mut Session, dir: &TempDir) {
        let open = s.open.as_mut().unwrap();
        open.vault
            .add_entry(NewEntry {
                title: "Unsaved".into(),
                ..NewEntry::default()
            })
            .unwrap();
        recovery::write_recovery(&dir.path().join("data"), &mut open.vault).unwrap();
        s.lock();
    }

    #[test]
    fn recovery_restore() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        create(&mut s, &dir, "V");
        leave_recovery_copy(&mut s, &dir);

        let result = unlock(&mut s).unwrap();
        let offer = result.recovery.unwrap();
        assert_eq!(offer.kind, RecoveryKind::Newer);
        assert!(offer.saved_at.contains('T'));
        assert_eq!(result.overview.entry_count, 0);

        let overview = s.resolve_recovery(RecoveryChoice::Restore, None).unwrap();
        assert_eq!(overview.entry_count, 1);
        assert_eq!(overview.save_state, SaveState::Saved);
        s.lock();
        let again = unlock(&mut s).unwrap();
        assert_eq!(again.overview.entry_count, 1, "restored data was saved");
        assert_eq!(again.recovery, None, "recovery copy deleted");
    }

    #[test]
    fn recovery_discard_and_no_offer() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        create(&mut s, &dir, "V");
        assert_eq!(
            s.resolve_recovery(RecoveryChoice::Discard, None)
                .unwrap_err()
                .code,
            ErrorCode::NoRecovery
        );
        leave_recovery_copy(&mut s, &dir);
        assert!(unlock(&mut s).unwrap().recovery.is_some());
        let overview = s.resolve_recovery(RecoveryChoice::Discard, None).unwrap();
        assert_eq!(overview.entry_count, 0);
        s.lock();
        assert_eq!(unlock(&mut s).unwrap().recovery, None);
    }

    #[test]
    fn recovery_save_as_copy_continues_with_copy() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let original = create(&mut s, &dir, "V");
        leave_recovery_copy(&mut s, &dir);
        unlock(&mut s).unwrap();
        let copy = dir.path().join("copy.fevlock");
        let overview = s
            .resolve_recovery(RecoveryChoice::SaveAsCopy, Some(copy.clone()))
            .unwrap();
        assert_eq!(overview.file_name, "copy.fevlock");
        assert_eq!(overview.entry_count, 1);
        assert_eq!(s.config.vault.as_ref().unwrap().path, copy);
        assert!(original.is_file(), "original untouched");
    }

    #[test]
    fn recovery_copy_when_vault_is_missing() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let path = create(&mut s, &dir, "V");
        leave_recovery_copy(&mut s, &dir);
        fs::remove_file(&path).unwrap();
        assert!(matches!(
            s.startup_state(),
            StartupState::VaultMissing {
                has_recovery: true,
                ..
            }
        ));
        let dest = dir.path().join("rescued.fevlock");
        let state = s.save_recovery_copy_as(dest).unwrap();
        assert!(matches!(state, StartupState::Unlock { .. }));
        let result = unlock(&mut s).unwrap();
        assert_eq!(result.overview.entry_count, 1);
    }
}
