//! App state and logic without any Tauri types, so it can be unit-tested.
//!
//! Slow work (Argon2) is done by the free functions [`create_vault_file`] and
//! [`open_vault_file`], which take no lock. The results are then installed into the
//! [`Session`] under its mutex.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime};

use fevlock_core::recovery::{self, FoundRecovery, RecoveryCase};
use fevlock_core::{
    DeletedEntry, EntryDetail, EntrySummary, EntryUpdate, ExposeSecret, GroupInfo, KdfParams,
    NewEntry, PasswordUpdate, SaveError, SearchHit, SecretString, UnlockedVault, View, store,
};
use serde::{Deserialize, Serialize};
use time::format_description::well_known::Rfc3339;
use uuid::Uuid;

use crate::clipboard::{Clipboard, ClipboardGuard};
use crate::config::{Config, RememberedVault};
use crate::error::CommandError;
use crate::location::{Location, NoPickedFiles, SharedPickedFiles, VaultFile};

/// Auto-lock after this long without input (US-03 AC 2).
pub const IDLE_LOCK_AFTER: Duration = Duration::from_secs(5 * 60);
/// Android: more than this in the background locks the vault (US-03 AC 3).
pub const BACKGROUND_LOCK_AFTER: Duration = Duration::from_secs(30);
/// The master password minimum (US-01 AC 4).
pub const MIN_MASTER_PASSWORD_CHARS: usize = fevlock_core::strength::MIN_MASTER_PASSWORD_CHARS;
/// "Undo" works while the toast is visible (5 s, US-08 AC 2) plus a second of grace
/// for a click that is already on its way.
pub const UNDO_WINDOW: Duration = Duration::from_secs(6);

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
    /// Android: when the app went to the background. Wall-clock time, because the
    /// monotonic clock stops while the phone sleeps.
    background_since: Option<SystemTime>,
    /// A system file picker FevLock opened is on screen: covering FevLock with it is
    /// not "going to the background" (US-03 AC 3), however long the user browses.
    picker_open: bool,
    pending_recovery: Option<FoundRecovery>,
    clipboard: ClipboardGuard,
    /// Android picker files (SAF); on desktop a stub.
    files: SharedPickedFiles,
}

struct OpenVault {
    vault: UnlockedVault,
    location: Location,
    /// How to reach picker files, and where recovery copies go (TD-02 B).
    files: SharedPickedFiles,
    app_data_dir: PathBuf,
    /// Why the last save failed; `None` after a successful save (US-17).
    problem: Option<SaveProblem>,
    /// Deleted entries that can still be restored with "Undo" (US-08).
    /// Dropping one makes the deletion final and wipes its data.
    deleted: Vec<(DeletedEntry, Instant)>,
    /// "Save it here again" did not bring the picker file back: its address can't be
    /// written, whatever Android's permission list still says (US-18 AC 11).
    rewrite_failed: bool,
}

impl OpenVault {
    fn new(
        location: Location,
        vault: UnlockedVault,
        files: SharedPickedFiles,
        app_data_dir: PathBuf,
    ) -> Self {
        OpenVault {
            vault,
            location,
            files,
            app_data_dir,
            problem: None,
            deleted: Vec::new(),
            rewrite_failed: false,
        }
    }

    /// The vault file, for reading and writing it (TD-02 A or B).
    fn file(&self) -> VaultFile<'_> {
        file_at(&self.location, &*self.files, &self.app_data_dir)
    }

    /// A normal save with the change check (TD-02). A failure is kept as the
    /// problem shown in the banner; the data stays in memory (US-17 AC 1).
    fn save(&mut self) {
        let files = self.files.clone();
        let file = file_at(&self.location, &*files, &self.app_data_dir);
        let result = file.save(&mut self.vault);
        self.record(result);
    }

    /// The vault goes on in another file: what was learnt about the old address no
    /// longer applies.
    fn move_to(&mut self, location: Location) {
        self.location = location;
        self.rewrite_failed = false;
    }

    fn record(&mut self, result: Result<(), SaveError>) {
        self.problem = result.err().map(|e| {
            let mut problem = SaveProblem::from(&e);
            // A deleted picker file can be written again only where its address still
            // works (US-18 AC 10, AC 11); once writing there failed, it does not.
            if let (SaveProblemKind::Missing, Location::Picked { uri, .. }) =
                (problem.kind, &self.location)
            {
                problem.can_save_here = !self.rewrite_failed && self.files.can_write(uri);
            }
            problem
        });
    }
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

/// A vault in app storage, for "Vaults on this phone" (US-18 AC 2).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhoneVault {
    /// The file's name in app storage: what the page sends back to choose it.
    pub file_name: String,
    /// The file name without `.fevlock` (the vault's own name is encrypted).
    pub display_name: String,
    /// When the file was last changed (RFC 3339).
    pub changed_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SaveState {
    Saved,
    NotSaved,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SaveProblemKind {
    /// "The vault file was moved or deleted" → Save it here again / Save a copy as… (AC 5).
    Missing,
    /// "This vault was changed outside FevLock" → the conflict dialog (AC 6).
    Conflict,
    /// Disk full, no permission, locked, I/O error → Retry / Save a copy as… (AC 1).
    Io,
}

/// Why the last save failed (US-17). `message` is the plain-language text to show.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveProblem {
    pub kind: SaveProblemKind,
    pub message: String,
    /// For `Missing`: "Save it here again" can write the old address. When it can't (a
    /// picker file on Android 10 and later), the banner offers "Save it again…" (US-18).
    pub can_save_here: bool,
}

impl From<&SaveError> for SaveProblem {
    fn from(e: &SaveError) -> Self {
        let kind = match e {
            SaveError::Missing => SaveProblemKind::Missing,
            SaveError::Conflict => SaveProblemKind::Conflict,
            SaveError::Io { .. } => SaveProblemKind::Io,
        };
        SaveProblem {
            kind,
            message: e.to_string(),
            can_save_here: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultOverview {
    pub name: String,
    pub file_name: String,
    pub entry_count: usize,
    pub favorite_count: usize,
    pub groups: Vec<GroupInfo>,
    pub save_state: SaveState,
    pub save_problem: Option<SaveProblem>,
    /// Android: show "This vault is stored only on this phone" (US-16 AC 13).
    pub stored_only_here: bool,
}

/// The answer to every change: the new overview (counts, save state) and, for
/// "add", the new entry's id.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangeResult {
    pub overview: VaultOverview,
    pub id: Option<Uuid>,
}

/// What the 1 s timer did, so the shell can tell the UI.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Tick {
    pub locked: bool,
    pub clipboard_released: bool,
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

// ----- Data from the UI -------------------------------------------------------------

/// The sidebar choice (US-04, US-12 AC 6, US-13 AC 3).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ViewArg {
    All,
    Favorites,
    Group { id: Uuid },
}

impl From<ViewArg> for View {
    fn from(v: ViewArg) -> Self {
        match v {
            ViewArg::All => View::All,
            ViewArg::Favorites => View::Favorites,
            ViewArg::Group { id } => View::Group(id),
        }
    }
}

/// The password field of the add/edit form (US-07, TD-03). No `Debug`: it can hold a
/// password.
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum PasswordInput {
    /// The field was not touched: keep the stored password.
    Unchanged,
    /// A typed, generated or revealed-and-edited value; empty removes the password.
    Set { value: String },
}

/// The add/edit form (US-05, US-07). No `Debug`: it holds secrets.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryInput {
    /// `None`: the default group.
    pub group_id: Option<Uuid>,
    pub title: String,
    pub username: String,
    pub password: PasswordInput,
    pub url: String,
    pub notes: String,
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
/// Where a vault created on Android goes: app-private storage, `<app data>/vaults/`
/// (US-16 AC 10). A name already in use gets " (2)", " (3)", …, so an older vault in
/// that folder is never overwritten.
pub fn private_vault_path(app_data_dir: &Path, name: &str) -> PathBuf {
    let dir = vaults_dir(app_data_dir);
    let stem = crate::commands::safe_file_stem(name);
    let mut path = dir.join(format!("{stem}.fevlock"));
    let mut n = 2;
    while path.exists() {
        path = dir.join(format!("{stem} ({n}).fevlock"));
        n += 1;
    }
    path
}

/// App storage for vaults: where Android puts the vaults created on the phone.
fn vaults_dir(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("vaults")
}

/// The same file under another path (Android's `/data/data/…` is `/data/user/0/…`).
fn canonical(path: &Path) -> PathBuf {
    fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

pub fn create_vault_file(
    name: &str,
    path: &Path,
    password: &SecretString,
    kdf: KdfParams,
) -> Result<UnlockedVault, CommandError> {
    let mut vault = fevlock_core::create(name.trim(), password, kdf);
    // The private folder (Android) doesn't exist before the first vault.
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(CommandError::internal)?;
    }
    store::save_new(path, &mut vault)?;
    Ok(vault)
}

/// Opens a vault file with the master password (Argon2). Slow: call it without the
/// session lock.
pub fn open_vault_file(
    location: &Location,
    files: &SharedPickedFiles,
    password: &SecretString,
) -> Result<UnlockedVault, CommandError> {
    use fevlock_core::{IoProblem, OpenFileError};
    let bytes = file_at(location, &**files, Path::new(""))
        .read()
        .map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => OpenFileError::NotFound,
            _ => OpenFileError::Io(IoProblem::from_io(&e)),
        })?;
    Ok(fevlock_core::open(&bytes, password).map_err(OpenFileError::from)?)
}

fn file_at<'a>(
    location: &'a Location,
    files: &'a dyn crate::location::PickedFiles,
    app_data_dir: &'a Path,
) -> VaultFile<'a> {
    VaultFile {
        location,
        files,
        app_data_dir,
    }
}

// ----- Session --------------------------------------------------------------------

impl Session {
    pub fn new(paths: Paths, kdf: KdfParams, clipboard: Box<dyn Clipboard>) -> Self {
        let config = Config::load(&paths.config_file);
        Session {
            paths,
            config,
            kdf,
            idle_after: IDLE_LOCK_AFTER,
            open: None,
            last_activity: Instant::now(),
            background_since: None,
            picker_open: false,
            pending_recovery: None,
            clipboard: ClipboardGuard::new(clipboard),
            files: std::sync::Arc::new(NoPickedFiles),
        }
    }

    /// Android: how to reach picker files.
    #[cfg_attr(desktop, allow(dead_code))]
    pub fn with_picked_files(mut self, files: SharedPickedFiles) -> Self {
        self.files = files;
        self
    }

    pub fn with_idle_after(mut self, idle_after: Duration) -> Self {
        self.idle_after = idle_after;
        self
    }

    /// See [`private_vault_path`].
    pub fn private_vault_path(&self, name: &str) -> PathBuf {
        private_vault_path(&self.paths.app_data_dir, name)
    }

    pub fn kdf(&self) -> KdfParams {
        self.kdf
    }

    #[cfg(test)]
    pub fn is_open(&self) -> bool {
        self.open.is_some()
    }

    /// For a picker file this asks Android whether it's still there: not on the main
    /// thread.
    pub fn startup_state(&self) -> StartupState {
        let Some(remembered) = &self.config.vault else {
            return StartupState::Welcome;
        };
        let location = Location::from_stored(&remembered.path, remembered.file_name.as_deref());
        if file_at(&location, &*self.files, &self.paths.app_data_dir).exists() {
            StartupState::Unlock {
                display_name: remembered.display_name.clone(),
                file_name: location.file_name(),
            }
        } else {
            StartupState::VaultMissing {
                display_name: remembered.display_name.clone(),
                path: location.describe(),
                has_recovery: recovery::recovery_path(
                    &self.paths.app_data_dir,
                    remembered.vault_id,
                )
                .is_file(),
            }
        }
    }

    /// The remembered vault, for unlocking, and how to read picker files.
    pub fn unlock_target(&self) -> Result<(Location, SharedPickedFiles), CommandError> {
        self.config
            .vault
            .as_ref()
            .map(|v| {
                (
                    Location::from_stored(&v.path, v.file_name.as_deref()),
                    self.files.clone(),
                )
            })
            .ok_or_else(CommandError::vault_not_found)
    }

    fn open_vault(&self, location: Location, vault: UnlockedVault) -> OpenVault {
        OpenVault::new(
            location,
            vault,
            self.files.clone(),
            self.paths.app_data_dir.clone(),
        )
    }

    /// Installs a vault that was just created and remembers it (US-01 AC 8).
    pub fn install_created(&mut self, path: PathBuf, vault: UnlockedVault) -> VaultOverview {
        let location = Location::File(path);
        self.remember(&location, &vault);
        self.open = Some(self.open_vault(location, vault));
        self.pending_recovery = None;
        self.last_activity = Instant::now();
        self.overview().expect("vault was just installed")
    }

    /// Installs an unlocked vault and looks for a recovery copy (US-02 AC 11).
    pub fn install_unlocked(&mut self, location: Location, vault: UnlockedVault) -> UnlockResult {
        self.remember(&location, &vault);
        self.pending_recovery = file_at(&location, &*self.files, &self.paths.app_data_dir)
            .read_header()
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
        self.open = Some(self.open_vault(location, vault));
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
        copy_path: Option<Location>,
    ) -> Result<VaultOverview, CommandError> {
        let open = self.open.as_mut().ok_or_else(CommandError::no_vault_open)?;
        let found = self
            .pending_recovery
            .take()
            .ok_or_else(CommandError::no_recovery)?;
        let original_id = open.vault.vault_id();
        let was_picked = open.location.is_picked();
        match choice {
            RecoveryChoice::Discard => {}
            RecoveryChoice::Restore => {
                // For "Restore anyway" too: the vault was opened from the current file,
                // so a normal save replaces it. If it fails, the banner shows why.
                open.vault.restore(found.version);
                open.save();
            }
            RecoveryChoice::SaveAsCopy => {
                let copy = copy_path.ok_or_else(|| CommandError::internal("no copy path"))?;
                open.vault.restore(found.version);
                let files = open.files.clone();
                file_at(&copy, &*files, &open.app_data_dir).save_copy_as(&mut open.vault)?;
                open.move_to(copy);
            }
        }
        // The copy has served, except after a Restore of a picker file: that save wrote the
        // copy again as the safety net for the file (TD-02 B). A discarded copy kept would be
        // offered again at every unlock.
        if !(was_picked && matches!(choice, RecoveryChoice::Restore)) {
            recovery::delete_recovery(&self.paths.app_data_dir, original_id)?;
        }
        let (location, vault) = {
            let open = self.open.as_ref().expect("checked above");
            (open.location.clone(), open.vault.vault_id())
        };
        self.remember_parts(&location, vault, self.open_name());
        self.overview()
    }

    /// Remembers another vault file after checking its header (US-02 AC 9).
    /// An invalid file returns its error and leaves the config unchanged.
    pub fn remember_existing(&mut self, location: Location) -> Result<StartupState, CommandError> {
        let header = match file_at(&location, &*self.files, &self.paths.app_data_dir)
            .read_header()
            .map_err(CommandError::internal)?
        {
            None => return Err(CommandError::vault_not_found()),
            Some(header) => header?,
        };
        self.lock();
        // The real name is inside the encrypted payload; use the file name until unlock.
        let display_name = location.stem();
        self.remember_parts(&location, header.vault_id, display_name);
        Ok(self.startup_state())
    }

    /// The vaults in app storage other than the remembered one, newest first (US-18 AC 2,
    /// AC 3): `.fevlock` files with a valid header. `.tmp` and `.bak` files end in
    /// another way, and recovery copies are in a folder of their own.
    pub fn phone_vaults(&self) -> Vec<PhoneVault> {
        let remembered = self.config.vault.as_ref().map(|v| canonical(&v.path));
        let Ok(dir) = fs::read_dir(vaults_dir(&self.paths.app_data_dir)) else {
            return Vec::new();
        };
        let mut found: Vec<(SystemTime, PhoneVault)> = dir
            .filter_map(Result::ok)
            .filter_map(|entry| {
                let file_name = entry.file_name().into_string().ok()?;
                let display_name = file_name.strip_suffix(".fevlock")?.to_owned();
                let meta = entry.metadata().ok()?;
                let path = entry.path();
                if !meta.is_file() || remembered.as_ref() == Some(&canonical(&path)) {
                    return None;
                }
                store::read_header(&path).ok()??.ok()?;
                let changed = meta.modified().ok()?;
                let changed_at = time::OffsetDateTime::from(changed)
                    .format(&Rfc3339)
                    .unwrap_or_default();
                Some((
                    changed,
                    PhoneVault {
                        file_name,
                        display_name,
                        changed_at,
                    },
                ))
            })
            .collect();
        found.sort_by(|a, b| {
            b.0.cmp(&a.0)
                .then_with(|| a.1.file_name.cmp(&b.1.file_name))
        });
        found.into_iter().map(|(_, vault)| vault).collect()
    }

    /// A vault chosen in "Vaults on this phone" becomes the remembered vault (US-18 AC 4).
    /// Only a name from that list is taken, so the page cannot point FevLock elsewhere.
    pub fn choose_phone_vault(&mut self, file_name: &str) -> Result<StartupState, CommandError> {
        if !self.phone_vaults().iter().any(|v| v.file_name == file_name) {
            return Err(CommandError::vault_not_found());
        }
        let path = vaults_dir(&self.paths.app_data_dir).join(file_name);
        self.remember_existing(Location::File(path))
    }

    /// "Save recovery copy as…" when the vault file is missing (US-02 AC 4, TD-02).
    /// The copy is encrypted as it is and becomes the remembered vault.
    pub fn save_recovery_copy_as(&mut self, dest: Location) -> Result<StartupState, CommandError> {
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
        file_at(&dest, &*self.files, &self.paths.app_data_dir).write_bytes(&bytes)?;
        self.remember_parts(&dest, remembered.vault_id, remembered.display_name);
        Ok(self.startup_state())
    }

    pub fn overview(&self) -> Result<VaultOverview, CommandError> {
        let open = self.open.as_ref().ok_or_else(CommandError::no_vault_open)?;
        Ok(VaultOverview {
            name: open.vault.name().to_owned(),
            file_name: open.location.file_name(),
            entry_count: open.vault.entry_count(),
            favorite_count: open.vault.favorite_count(),
            groups: open.vault.groups(),
            save_state: if open.vault.is_dirty() {
                SaveState::NotSaved
            } else {
                SaveState::Saved
            },
            save_problem: open.problem.clone(),
            stored_only_here: self.config.stored_only_here == Some(open.vault.vault_id()),
        })
    }

    // ----- Android: "stored only on this phone" and "Save a copy…" (US-16) -----------

    /// A vault was just created in app-private storage (US-16 AC 13).
    pub fn mark_stored_only_here(&mut self) {
        if let Some(open) = self.open.as_ref() {
            self.config.stored_only_here = Some(open.vault.vault_id());
            self.save_config();
        }
    }

    /// "Dismiss" on the banner, or a copy was saved.
    pub fn clear_stored_only_here(&mut self) -> Result<VaultOverview, CommandError> {
        if self.config.stored_only_here.take().is_some() {
            self.save_config();
        }
        self.overview()
    }

    /// "Save a copy…" (US-16 AC 12): the vault encrypted as a **copy** (new vault id, no
    /// parent, TD-02), and a file name to suggest. The open vault doesn't change: it
    /// stays the one FevLock works on, and the copy is a backup.
    pub fn backup_copy(&mut self) -> Result<(Vec<u8>, String), CommandError> {
        let open = self.open.as_mut().ok_or_else(CommandError::no_vault_open)?;
        let bytes = open.vault.prepare_copy().bytes;
        Ok((bytes, open.location.file_name()))
    }

    /// Drops the vault: the key and all decrypted data are wiped (US-03 AC 4), pending
    /// "Undo"s become final (US-08 AC 4) and a copied value is cleared (US-03 AC 5).
    /// Returns `true` if a vault was open.
    pub fn lock(&mut self) -> bool {
        self.pending_recovery = None;
        self.clipboard.release();
        self.open.take().is_some()
    }

    /// Lock or close asked for by the user (US-17 AC 3): with unsaved changes it asks
    /// first, unless `force` ("Lock anyway" / "Close anyway").
    pub fn request_lock(&mut self, force: bool) -> Result<bool, CommandError> {
        if !force && self.has_unsaved_changes() {
            return Err(CommandError::unsaved_changes());
        }
        Ok(self.lock())
    }

    pub fn has_unsaved_changes(&self) -> bool {
        self.open.as_ref().is_some_and(|o| o.vault.is_dirty())
    }

    /// Auto-lock with unsaved changes (US-17 AC 4): one more save; if that fails, an
    /// encrypted recovery copy, then lock.
    fn auto_lock(&mut self) -> bool {
        if let Some(open) = self.open.as_mut()
            && open.vault.is_dirty()
        {
            open.save();
            if open.vault.is_dirty()
                && let Err(e) = recovery::write_recovery(&self.paths.app_data_dir, &mut open.vault)
            {
                eprintln!("could not write the recovery copy: {e}");
            }
        }
        self.lock()
    }

    /// Runs every second (lib.rs): ends "Undo" windows, clears the clipboard after
    /// 30 s and auto-locks after the idle time.
    pub fn tick(&mut self, now: Instant) -> Tick {
        let mut tick = Tick::default();
        if let Some(open) = self.open.as_mut() {
            open.deleted
                .retain(|(_, at)| now.saturating_duration_since(*at) <= UNDO_WINDOW);
        }
        if self.clipboard.expired(now) {
            tick.clipboard_released = self.clipboard.release();
        }
        if self.idle_expired(now) {
            tick.locked = self.auto_lock();
        }
        tick
    }

    // ----- Entries (US-04 to US-08) ------------------------------------------------

    pub fn list_entries(&self, view: View) -> Result<Vec<EntrySummary>, CommandError> {
        Ok(self.open_ref()?.vault.summaries(view))
    }

    /// US-11: all entries, whatever the view. The query is only borrowed: it is not
    /// logged or kept (AC 8).
    pub fn search_entries(&self, query: &str) -> Result<Vec<SearchHit>, CommandError> {
        Ok(self.open_ref()?.vault.search(query))
    }

    pub fn entry_detail(&self, id: Uuid) -> Result<EntryDetail, CommandError> {
        Ok(self.open_ref()?.vault.detail(id)?)
    }

    /// Only when the user clicks the eye (US-06 AC 4, US-07 AC 4; TD-03).
    pub fn reveal_password(&self, id: Uuid) -> Result<String, CommandError> {
        let password = self.open_ref()?.vault.reveal_password(id)?;
        Ok(password.expose_secret().to_owned())
    }

    pub fn add_entry(&mut self, input: EntryInput) -> Result<ChangeResult, CommandError> {
        let new = NewEntry {
            group_id: input.group_id,
            title: input.title,
            username: input.username,
            password: match input.password {
                PasswordInput::Set { value } if !value.is_empty() => {
                    Some(SecretString::from(value))
                }
                _ => None,
            },
            url: input.url,
            notes: input.notes,
        };
        self.change(|open| open.vault.add_entry(new).map(Some))
    }

    /// Writes the file only if something changed (US-07 AC 8).
    pub fn update_entry(
        &mut self,
        id: Uuid,
        input: EntryInput,
    ) -> Result<ChangeResult, CommandError> {
        self.change(|open| {
            let update = EntryUpdate {
                group_id: input
                    .group_id
                    .unwrap_or_else(|| open.vault.default_group_id()),
                title: input.title,
                username: input.username,
                password: match input.password {
                    PasswordInput::Unchanged => PasswordUpdate::Unchanged,
                    PasswordInput::Set { value } => PasswordUpdate::Set(SecretString::from(value)),
                },
                url: input.url,
                notes: input.notes,
            };
            open.vault.update_entry(id, update).map(|_| None)
        })
    }

    pub fn delete_entry(&mut self, id: Uuid, now: Instant) -> Result<ChangeResult, CommandError> {
        self.change(|open| {
            let deleted = open.vault.delete_entry(id)?;
            open.deleted.push((deleted, now));
            Ok(None)
        })
    }

    /// The heart (US-13). Takes the wanted state, not a toggle, so quick clicks end
    /// where the last one did. Saved at once (AC 4) unless nothing changed.
    pub fn set_favorite(&mut self, id: Uuid, favorite: bool) -> Result<ChangeResult, CommandError> {
        self.change(|open| open.vault.set_favorite(id, favorite).map(|_| None))
    }

    // ----- Groups (US-12) -----------------------------------------------------------

    /// Name rules in the core (TD-04). Returns the new group's id.
    pub fn add_group(&mut self, name: &str) -> Result<ChangeResult, CommandError> {
        self.change(|open| open.vault.add_group(name).map(Some))
    }

    /// Any group, the default group too (AC 6). The same name again writes nothing.
    pub fn rename_group(&mut self, id: Uuid, name: &str) -> Result<ChangeResult, CommandError> {
        self.change(|open| open.vault.rename_group(id, name).map(|_| None))
    }

    /// Dragging a row onto a group (AC 9). Saved at once.
    pub fn move_entry(&mut self, id: Uuid, group_id: Uuid) -> Result<ChangeResult, CommandError> {
        self.change(|open| open.vault.move_entry(id, group_id).map(|_| None))
    }

    /// Its entries move to the default group (AC 5); the default group itself can't
    /// be deleted (AC 6).
    pub fn delete_group(&mut self, id: Uuid) -> Result<ChangeResult, CommandError> {
        self.change(|open| open.vault.delete_group(id).map(|_| None))
    }

    /// "Undo" in the toast (US-08 AC 3): the entry comes back with all its fields.
    pub fn undo_delete(&mut self, id: Uuid, now: Instant) -> Result<ChangeResult, CommandError> {
        self.change(|open| {
            let index = open
                .deleted
                .iter()
                .position(|(d, at)| {
                    d.id() == id && now.saturating_duration_since(*at) <= UNDO_WINDOW
                })
                .ok_or(fevlock_core::VaultError::EntryNotFound)?;
            let (deleted, _) = open.deleted.remove(index);
            open.vault.restore_entry(deleted);
            Ok(Some(id))
        })
    }

    /// Applies a change and saves the whole vault if anything is unsaved, which also
    /// retries an earlier failed save (US-17 AC 2).
    fn change(
        &mut self,
        apply: impl FnOnce(&mut OpenVault) -> Result<Option<Uuid>, fevlock_core::VaultError>,
    ) -> Result<ChangeResult, CommandError> {
        let open = self.open.as_mut().ok_or_else(CommandError::no_vault_open)?;
        let id = apply(open)?;
        if open.vault.is_dirty() {
            open.save();
        }
        Ok(ChangeResult {
            overview: self.overview()?,
            id,
        })
    }

    // ----- Clipboard (US-09) --------------------------------------------------------

    pub fn copy_username(&mut self, id: Uuid, now: Instant) -> Result<(), CommandError> {
        let value = self.open_ref()?.vault.username_for_copy(id)?;
        self.copy(value, now)
    }

    pub fn copy_password(&mut self, id: Uuid, now: Instant) -> Result<(), CommandError> {
        let value = self.open_ref()?.vault.password_for_copy(id)?;
        self.copy(value, now)
    }

    fn copy(&mut self, value: SecretString, now: Instant) -> Result<(), CommandError> {
        if value.expose_secret().is_empty() {
            return Err(CommandError::nothing_to_copy());
        }
        self.clipboard
            .copy(value, now)
            .map_err(CommandError::clipboard_failed)
    }

    /// The stored website of an entry, for opening in the browser (US-06 AC 5).
    pub fn entry_url(&self, id: Uuid) -> Result<String, CommandError> {
        Ok(self.open_ref()?.vault.detail(id)?.url)
    }

    // ----- Save problems (US-17) ----------------------------------------------------

    /// "Retry" in the banner.
    pub fn retry_save(&mut self) -> Result<VaultOverview, CommandError> {
        let open = self.open.as_mut().ok_or_else(CommandError::no_vault_open)?;
        open.save();
        self.overview()
    }

    /// "Save it here again" (AC 5) and "Overwrite with my version" (AC 6): writes
    /// without the change check.
    pub fn force_save(&mut self) -> Result<VaultOverview, CommandError> {
        let open = self.open.as_mut().ok_or_else(CommandError::no_vault_open)?;
        let files = open.files.clone();
        let result = file_at(&open.location, &*files, &open.app_data_dir).save_new(&mut open.vault);
        if matches!(result, Err(SaveError::Missing)) && open.location.is_picked() {
            open.rewrite_failed = true;
        }
        open.record(result);
        self.overview()
    }

    /// For "Save it again…" (US-18 AC 11): the file name to suggest, and the old address.
    pub fn save_again_target(&self) -> Result<(String, String), CommandError> {
        match &self.open_ref()?.location {
            Location::Picked { uri, name } => Ok((name.clone(), uri.clone())),
            Location::File(_) => Err(CommandError::internal("not a picker file")),
        }
    }

    /// "Save it again…" (US-18 AC 12–15): the vault goes to the new file the user picked,
    /// with its vault id: it is the same vault, not a copy. As every picker save: the
    /// recovery copy first, then the file, read back (TD-02 B). On success FevLock goes on
    /// with the new file; if the write fails, the banner says why (US-17 AC 1), and the
    /// new file's permission is given back.
    pub fn save_again_at(&mut self, dest: Location) -> Result<VaultOverview, CommandError> {
        let open = self.open.as_mut().ok_or_else(CommandError::no_vault_open)?;
        let files = open.files.clone();
        let result = file_at(&dest, &*files, &open.app_data_dir).save_new(&mut open.vault);
        if let Err(e) = result {
            open.record(Err(e));
            if let Location::Picked { uri, .. } = &dest {
                files.release(uri);
            }
            return self.overview();
        }
        open.move_to(dest);
        open.problem = None;
        let (location, id, name) = (
            open.location.clone(),
            open.vault.vault_id(),
            open.vault.name().to_owned(),
        );
        self.remember_parts(&location, id, name);
        self.overview()
    }

    /// "Save a copy as…" / "Save my version as a copy" (AC 1, AC 6): the copy gets a
    /// new vault id, and the app continues with it as the remembered vault.
    pub fn save_copy_as(&mut self, dest: Location) -> Result<VaultOverview, CommandError> {
        let open = self.open.as_mut().ok_or_else(CommandError::no_vault_open)?;
        let files = open.files.clone();
        file_at(&dest, &*files, &open.app_data_dir).save_copy_as(&mut open.vault)?;
        open.move_to(dest);
        open.problem = None;
        let (location, id, name) = (
            open.location.clone(),
            open.vault.vault_id(),
            open.vault.name().to_owned(),
        );
        self.remember_parts(&location, id, name);
        self.overview()
    }

    /// The vault file was changed outside FevLock while there are no unsaved changes
    /// (US-17 AC 7, AC 8): its header nonce is not the one FevLock last read or wrote.
    pub fn external_change(&self) -> bool {
        let Some(open) = self.open.as_ref() else {
            return false;
        };
        if open.vault.is_dirty() {
            return false;
        }
        match open.file().read_header() {
            Ok(Some(Ok(header))) => header.nonce != *open.vault.last_nonce(),
            // Replaced by something that is not a vault: "Reload" will lock.
            Ok(Some(Err(_))) => true,
            // Missing or unreadable: reported by the next save instead.
            Ok(None) | Err(_) => false,
        }
    }

    /// "Reload" (US-17 AC 7): decrypts the new file with the current key. If that
    /// fails, the vault locks and `None` is returned.
    pub fn reload(&mut self) -> Result<Option<VaultOverview>, CommandError> {
        let open = self.open.as_mut().ok_or_else(CommandError::no_vault_open)?;
        let version = open
            .file()
            .read()
            .ok()
            .and_then(|bytes| fevlock_core::open_with_key(&bytes, &open.vault).ok());
        match version {
            Some(version) => {
                open.vault.reload(version);
                open.problem = None;
                open.deleted.clear();
                Ok(Some(self.overview()?))
            }
            None => {
                self.lock();
                Ok(None)
            }
        }
    }

    /// Any keyboard, mouse or touch input (US-03 AC 2).
    pub fn touch(&mut self, now: Instant) {
        self.last_activity = now;
    }

    /// Android `onPause` (US-03 AC 3).
    #[cfg_attr(desktop, allow(dead_code))]
    pub fn went_to_background(&mut self, now: SystemTime) {
        if !self.picker_open {
            self.background_since = Some(now);
        }
    }

    /// Around a system file picker FevLock opens (see `picker_open`).
    #[cfg_attr(desktop, allow(dead_code))]
    pub fn set_picker_open(&mut self, open: bool) {
        self.picker_open = open;
        if open {
            self.background_since = None;
        }
    }

    /// Android `onResume`: back in front. Locks if it was in the background too long
    /// (the timer may not have run: Android freezes apps in the background).
    #[cfg_attr(desktop, allow(dead_code))]
    pub fn came_to_foreground(&mut self, now: SystemTime) -> bool {
        let locked = self.lock_if_long_in_background(now);
        self.background_since = None;
        locked
    }

    /// Run every second as well, so the vault locks while still in the background,
    /// before Recents or a return shows it. Saves first, like the idle lock.
    pub fn lock_if_long_in_background(&mut self, now: SystemTime) -> bool {
        let Some(since) = self.background_since else {
            return false;
        };
        // A clock set backwards counts as "long ago": locking is the safe side.
        let away = now.duration_since(since).unwrap_or(BACKGROUND_LOCK_AFTER);
        self.open.is_some() && away >= BACKGROUND_LOCK_AFTER && self.auto_lock()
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

    fn open_ref(&self) -> Result<&OpenVault, CommandError> {
        self.open.as_ref().ok_or_else(CommandError::no_vault_open)
    }

    fn open_name(&self) -> String {
        self.open
            .as_ref()
            .map(|o| o.vault.name().to_owned())
            .unwrap_or_default()
    }

    fn remember(&mut self, location: &Location, vault: &UnlockedVault) {
        self.remember_parts(location, vault.vault_id(), vault.name().to_owned());
    }

    fn remember_parts(&mut self, location: &Location, vault_id: uuid::Uuid, display_name: String) {
        let (path, file_name) = location.to_stored();
        // A picker file FevLock no longer uses gets its lasting permission back.
        if let Some(old) = self.config.vault.as_ref()
            && old.path != path
            && let Location::Picked { uri, .. } = Location::from_stored(&old.path, None)
        {
            self.files.release(&uri);
        }
        self.config.vault = Some(RememberedVault {
            path,
            vault_id,
            display_name,
            file_name,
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
    use crate::clipboard::{CLEAR_AFTER, FakeClipboard};
    use crate::error::ErrorCode;
    use tempfile::TempDir;

    const MASTER: &str = "master password";

    fn pw(s: &str) -> SecretString {
        SecretString::from(s.to_owned())
    }

    fn session(dir: &TempDir) -> Session {
        session_with_clipboard(dir).0
    }

    fn session_with_clipboard(dir: &TempDir) -> (Session, FakeClipboard) {
        let clipboard = FakeClipboard::default();
        let session = Session::new(
            Paths {
                config_file: dir.path().join("config").join("config.json"),
                app_data_dir: dir.path().join("data"),
            },
            KdfParams::MINIMUM,
            Box::new(clipboard.clone()),
        );
        (session, clipboard)
    }

    fn set(value: &str) -> PasswordInput {
        PasswordInput::Set {
            value: value.into(),
        }
    }

    fn input(title: &str, password: PasswordInput) -> EntryInput {
        EntryInput {
            group_id: None,
            title: title.into(),
            username: "me@mail.com".into(),
            password,
            url: "https://github.com/login".into(),
            notes: String::new(),
        }
    }

    fn add(s: &mut Session, title: &str) -> Uuid {
        s.add_entry(input(title, set("hunter2")))
            .unwrap()
            .id
            .unwrap()
    }

    fn nonce_on_disk(path: &Path) -> [u8; 24] {
        store::read_header(path).unwrap().unwrap().unwrap().nonce
    }

    /// Another program (or device) saves a new version of the vault file.
    fn change_outside(path: &Path, title: &str) {
        let mut other = open_at(path, &pw(MASTER)).unwrap();
        other
            .add_entry(NewEntry {
                title: title.into(),
                ..NewEntry::default()
            })
            .unwrap();
        store::save(path, &mut other).unwrap();
    }

    fn reopen(s: &mut Session) -> UnlockResult {
        s.lock();
        unlock(s).unwrap()
    }

    fn create(s: &mut Session, dir: &TempDir, name: &str) -> PathBuf {
        let path = dir.path().join(format!("{name}.fevlock"));
        validate_create(name, &path, &pw(MASTER), false).unwrap();
        let vault = create_vault_file(name, &path, &pw(MASTER), s.kdf()).unwrap();
        s.install_created(path.clone(), vault);
        path
    }

    fn file(path: &Path) -> Location {
        Location::File(path.to_path_buf())
    }

    fn open_at(path: &Path, password: &SecretString) -> Result<UnlockedVault, CommandError> {
        open_vault_file(
            &file(path),
            &(std::sync::Arc::new(NoPickedFiles) as SharedPickedFiles),
            password,
        )
    }

    fn unlock(s: &mut Session) -> Result<UnlockResult, CommandError> {
        let path = s.unlock_target()?;
        let (location, files) = path;
        let vault = open_vault_file(&location, &files, &pw(MASTER))?;
        Ok(s.install_unlocked(location, vault))
    }

    #[test]
    fn fresh_start_is_welcome() {
        let dir = TempDir::new().unwrap();
        assert_eq!(session(&dir).startup_state(), StartupState::Welcome);
    }

    #[test]
    fn private_vault_paths_never_reuse_a_file() {
        let dir = TempDir::new().unwrap();
        let first = private_vault_path(dir.path(), "My: Vault");
        assert_eq!(first.parent().unwrap(), dir.path().join("vaults"));
        let v = create_vault_file("My: Vault", &first, &pw(MASTER), KdfParams::MINIMUM).unwrap();
        drop(v);
        assert!(first.exists(), "the vaults folder is created");
        let second = private_vault_path(dir.path(), "My: Vault");
        assert_ne!(first, second);
        let name = |p: &std::path::Path| p.file_name().unwrap().to_string_lossy().into_owned();
        assert_eq!(
            name(&second),
            name(&first).replace(".fevlock", " (2).fevlock")
        );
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
        let wrong = open_vault_file(&path.0, &path.1, &pw("not the password"));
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
            s.remember_existing(file(&junk)).unwrap_err().code,
            ErrorCode::NotAVault
        );
        assert_eq!(
            s.remember_existing(file(&dir.path().join("nope.fevlock")))
                .unwrap_err()
                .code,
            ErrorCode::VaultNotFound
        );
        assert_eq!(s.config, before);

        // Picking the moved file makes it the remembered vault (US-02 AC 9).
        let state = s
            .remember_existing(file(&dir.path().join("moved.fevlock")))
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

    // ----- Vaults on this phone (US-18 AC 1–9) -----------------------------------

    /// A vault created on the phone, in app storage (US-16 AC 10), then locked.
    fn create_on_phone(s: &mut Session, name: &str) -> PathBuf {
        let path = s.private_vault_path(name);
        let vault = create_vault_file(name, &path, &pw(MASTER), s.kdf()).unwrap();
        s.install_created(path.clone(), vault);
        s.lock();
        path
    }

    fn changed_ago(path: &Path, ago: Duration) {
        fs::File::options()
            .write(true)
            .open(path)
            .unwrap()
            .set_modified(SystemTime::now() - ago)
            .unwrap();
    }

    fn listed(s: &Session) -> Vec<String> {
        s.phone_vaults()
            .into_iter()
            .map(|v| v.display_name)
            .collect()
    }

    /// Every file in a folder with its bytes, to show that nothing was changed.
    fn folder_snapshot(dir: &Path) -> Vec<(String, Vec<u8>)> {
        let mut files: Vec<_> = fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().path())
            .filter(|p| p.is_file())
            .map(|p| (file_name(&p), fs::read(&p).unwrap()))
            .collect();
        files.sort();
        files
    }

    #[test]
    fn phone_vaults_lists_the_other_vaults_newest_first() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        assert_eq!(s.phone_vaults(), []);
        let old = create_on_phone(&mut s, "Old");
        let work = create_on_phone(&mut s, "Work");
        create_on_phone(&mut s, "Personal");
        changed_ago(&old, Duration::from_secs(3 * 86_400));
        changed_ago(&work, Duration::from_secs(3_600));

        // The remembered vault (Personal, created last) is not listed (AC 3).
        let vaults = s.phone_vaults();
        assert_eq!(listed(&s), ["Work", "Old"]);
        assert_eq!(vaults[0].file_name, "Work.fevlock");
        let changed = time::OffsetDateTime::parse(&vaults[1].changed_at, &Rfc3339).unwrap();
        let ago = time::OffsetDateTime::now_utc() - changed;
        assert!((ago.whole_hours() - 72).abs() <= 1, "{ago}");

        // With no vault remembered (the welcome screen), every vault is listed.
        s.config.vault = None;
        assert_eq!(listed(&s), ["Personal", "Work", "Old"]);
    }

    #[test]
    fn phone_vaults_skip_temporary_and_backup_files_other_files_and_recovery_copies() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let personal = create_on_phone(&mut s, "Personal");
        let vaults = personal.parent().unwrap().to_path_buf();
        let bytes = fs::read(&personal).unwrap();
        fs::write(vaults.join("Work.fevlock.tmp"), &bytes).unwrap();
        fs::write(vaults.join("Work.fevlock.bak"), &bytes).unwrap();
        fs::write(vaults.join("Work.txt"), &bytes).unwrap();
        fs::write(vaults.join("Notes.fevlock"), b"not a vault").unwrap();
        fs::write(vaults.join("Empty.fevlock"), b"").unwrap();
        fs::create_dir(vaults.join("Folder.fevlock")).unwrap();
        let recovery = recovery::recovery_path(&dir.path().join("data"), Uuid::new_v4());
        fs::create_dir_all(recovery.parent().unwrap()).unwrap();
        fs::write(&recovery, &bytes).unwrap();

        // Nothing but the remembered vault: Open another vault goes to the picker (AC 7).
        assert_eq!(s.phone_vaults(), []);
    }

    #[test]
    fn phone_vaults_know_the_remembered_vault_under_another_path() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        create_on_phone(&mut s, "Work");
        let personal = create_on_phone(&mut s, "Personal");
        // As Android's /data/data/<app> is /data/user/0/<app>.
        let roundabout = personal
            .parent()
            .unwrap()
            .join("..")
            .join("vaults")
            .join("Personal.fevlock");
        s.config.vault.as_mut().unwrap().path = roundabout;
        assert_eq!(listed(&s), ["Work"]);
    }

    #[test]
    fn choosing_a_phone_vault_remembers_it_and_changes_no_file() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let work = create_on_phone(&mut s, "Work");
        let work_id = store::read_header(&work)
            .unwrap()
            .unwrap()
            .unwrap()
            .vault_id;
        create_on_phone(&mut s, "Personal");
        let vaults = work.parent().unwrap().to_path_buf();
        let before = folder_snapshot(&vaults);

        let state = s.choose_phone_vault("Work.fevlock").unwrap();

        // The unlock screen shows it (AC 4).
        assert_eq!(
            state,
            StartupState::Unlock {
                display_name: "Work".into(),
                file_name: "Work.fevlock".into()
            }
        );
        let remembered = RememberedVault {
            path: work.clone(),
            vault_id: work_id,
            display_name: "Work".into(),
            file_name: None,
        };
        assert_eq!(s.config.vault.as_ref(), Some(&remembered));
        assert_eq!(
            Config::load(&dir.path().join("config").join("config.json")).vault,
            Some(remembered)
        );
        // No vault file was changed, renamed or deleted (AC 9).
        assert_eq!(folder_snapshot(&vaults), before);
        // Personal is listed now, in Work's place.
        assert_eq!(listed(&s), ["Personal"]);
    }

    #[test]
    fn only_a_listed_phone_vault_can_be_chosen() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        create_on_phone(&mut s, "Work");
        create_on_phone(&mut s, "Personal");
        fs::write(s.private_vault_path("Notes"), b"not a vault").unwrap();
        let before = s.config.clone();
        for name in [
            "Personal.fevlock",
            "Notes.fevlock",
            "Gone.fevlock",
            "../config/config.json",
            "",
        ] {
            assert_eq!(
                s.choose_phone_vault(name).unwrap_err().code,
                ErrorCode::VaultNotFound,
                "{name}"
            );
        }
        assert_eq!(s.config, before);
    }

    #[test]
    fn a_chosen_phone_vault_saves_in_place_and_finds_its_recovery_copy() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let work = create_on_phone(&mut s, "Work");
        create_on_phone(&mut s, "Personal");
        s.choose_phone_vault("Work.fevlock").unwrap();
        let result = unlock(&mut s).unwrap();
        assert_eq!(result.overview.name, "Work");
        assert_eq!(result.recovery, None);
        let saved_before = nonce_on_disk(&work);

        // A change is saved in place, with the version before as `.bak`, and with no
        // recovery copy (TD-02 A, AC 5).
        add(&mut s, "GitHub");
        assert_ne!(nonce_on_disk(&work), saved_before);
        assert_eq!(nonce_on_disk(&store::bak_path(&work)), saved_before);
        let recovery_dir = recovery::recovery_dir(&dir.path().join("data"));
        assert!(!recovery_dir.exists() || fs::read_dir(&recovery_dir).unwrap().next().is_none());

        // A recovery copy that is the next version of the file is found by the vault id
        // (US-02 AC 11): the saved version becomes the copy, the version before the file.
        s.lock();
        let id = s.config.vault.as_ref().unwrap().vault_id;
        let copy = recovery::recovery_path(&dir.path().join("data"), id);
        fs::create_dir_all(copy.parent().unwrap()).unwrap();
        fs::copy(&work, &copy).unwrap();
        fs::copy(store::bak_path(&work), &work).unwrap();
        let result = unlock(&mut s).unwrap();
        assert_eq!(result.recovery.map(|r| r.kind), Some(RecoveryKind::Newer));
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
            .resolve_recovery(RecoveryChoice::SaveAsCopy, Some(file(&copy)))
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
        let state = s.save_recovery_copy_as(file(&dest)).unwrap();
        assert!(matches!(state, StartupState::Unlock { .. }));
        let result = unlock(&mut s).unwrap();
        assert_eq!(result.overview.entry_count, 1);
    }

    // ----- Entries ---------------------------------------------------------------

    #[test]
    fn add_view_and_reveal() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        create(&mut s, &dir, "V");
        assert_eq!(
            s.add_entry(input("  ", set("x"))).unwrap_err().code,
            ErrorCode::TitleRequired
        );

        let result = s.add_entry(input("GitHub", set("hunter2"))).unwrap();
        let id = result.id.unwrap();
        assert_eq!(result.overview.entry_count, 1);
        assert_eq!(result.overview.save_state, SaveState::Saved);
        assert_eq!(result.overview.save_problem, None);

        let list = s.list_entries(View::All).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].domain, "github.com");
        let detail = s.entry_detail(id).unwrap();
        assert!(detail.has_password);
        assert_eq!(s.reveal_password(id).unwrap(), "hunter2");
        let json = serde_json::to_string(&s.list_entries(View::All).unwrap()).unwrap();
        assert!(
            !json.contains("hunter2"),
            "no password in list data (TD-03)"
        );

        // Saved to disk at once (US-05 AC 4).
        let again = reopen(&mut s);
        assert_eq!(again.overview.entry_count, 1);
        assert_eq!(s.reveal_password(id).unwrap(), "hunter2");
    }

    #[test]
    fn search_covers_all_entries_and_needs_an_open_vault() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        create(&mut s, &dir, "V");
        add(&mut s, "GitHub");
        add(&mut s, "Gitea");
        add(&mut s, "Netflix");
        let hits = s.search_entries("TEA").unwrap();
        let titles: Vec<_> = hits.iter().map(|h| h.summary.title.as_str()).collect();
        assert_eq!(titles, ["Gitea"]);
        // Every test entry has a github.com URL, and the URL is searched too.
        assert_eq!(s.search_entries("github.com").unwrap().len(), 3);
        let json = serde_json::to_string(&hits).unwrap();
        assert!(!json.contains("hunter2"), "no password in results (TD-03)");
        assert!(s.search_entries("").unwrap().is_empty());

        s.lock();
        assert_eq!(
            s.search_entries("git").unwrap_err().code,
            ErrorCode::NoVaultOpen
        );
    }

    #[test]
    fn add_without_password() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        create(&mut s, &dir, "V");
        let id = s
            .add_entry(input("Note only", PasswordInput::Unchanged))
            .unwrap()
            .id
            .unwrap();
        assert!(!s.entry_detail(id).unwrap().has_password);
        let id = s.add_entry(input("Empty", set(""))).unwrap().id.unwrap();
        assert!(!s.entry_detail(id).unwrap().has_password);
    }

    #[test]
    fn edit_keeps_or_replaces_the_password() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        create(&mut s, &dir, "V");
        let id = add(&mut s, "GitHub");

        s.update_entry(id, input("GitHub (work)", PasswordInput::Unchanged))
            .unwrap();
        assert_eq!(s.reveal_password(id).unwrap(), "hunter2", "US-07 AC 5");
        s.update_entry(id, input("GitHub (work)", set("new one")))
            .unwrap();
        assert_eq!(s.reveal_password(id).unwrap(), "new one", "US-07 AC 3");
        s.update_entry(id, input("GitHub (work)", set(""))).unwrap();
        assert!(!s.entry_detail(id).unwrap().has_password, "US-07 AC 6");

        reopen(&mut s);
        assert_eq!(s.entry_detail(id).unwrap().summary.title, "GitHub (work)");
        assert_eq!(
            s.update_entry(Uuid::new_v4(), input("x", PasswordInput::Unchanged))
                .unwrap_err()
                .code,
            ErrorCode::EntryNotFound
        );
    }

    #[test]
    fn edit_without_changes_does_not_write() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let path = create(&mut s, &dir, "V");
        let id = add(&mut s, "GitHub");
        let before = nonce_on_disk(&path);
        let result = s
            .update_entry(id, input("GitHub", PasswordInput::Unchanged))
            .unwrap();
        assert_eq!(result.overview.save_state, SaveState::Saved);
        s.update_entry(id, input("GitHub", set("hunter2"))).unwrap();
        assert_eq!(nonce_on_disk(&path), before, "US-07 AC 8");
    }

    #[test]
    fn favorites_are_saved_at_once_and_counted() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let path = create(&mut s, &dir, "V");
        let id = add(&mut s, "GitHub");
        add(&mut s, "Netflix");
        let modified = s.entry_detail(id).unwrap().summary.modified;

        let result = s.set_favorite(id, true).unwrap();
        assert_eq!(result.overview.favorite_count, 1);
        assert_eq!(result.overview.save_state, SaveState::Saved);
        let favorites = s.list_entries(View::Favorites).unwrap();
        assert_eq!(favorites.len(), 1);
        assert!(favorites[0].favorite);
        assert_eq!(
            s.entry_detail(id).unwrap().summary.modified,
            modified,
            "a favorite is not an edit"
        );

        let before = nonce_on_disk(&path);
        s.set_favorite(id, true).unwrap();
        assert_eq!(nonce_on_disk(&path), before, "no change, no write");

        assert_eq!(reopen(&mut s).overview.favorite_count, 1, "saved (AC 4)");
        assert_eq!(
            s.set_favorite(id, false).unwrap().overview.favorite_count,
            0
        );
        assert_eq!(reopen(&mut s).overview.favorite_count, 0);

        assert_eq!(
            s.set_favorite(Uuid::new_v4(), true).unwrap_err().code,
            ErrorCode::EntryNotFound
        );
        s.lock();
        assert_eq!(
            s.set_favorite(id, true).unwrap_err().code,
            ErrorCode::NoVaultOpen
        );
    }

    fn group_named<'a>(overview: &'a VaultOverview, name: &str) -> &'a GroupInfo {
        overview.groups.iter().find(|g| g.name == name).unwrap()
    }

    #[test]
    fn add_rename_and_delete_groups() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let path = create(&mut s, &dir, "V");

        let result = s.add_group("  Work ").unwrap();
        let work = result.id.unwrap();
        let names: Vec<_> = result
            .overview
            .groups
            .iter()
            .map(|g| g.name.as_str())
            .collect();
        assert_eq!(
            names,
            ["General", "Work"],
            "trimmed; default first (AC 2, AC 3)"
        );
        assert_eq!(result.overview.save_state, SaveState::Saved);

        for (name, code) in [
            ("   ", ErrorCode::GroupNameEmpty),
            (&"x".repeat(65), ErrorCode::GroupNameTooLong),
            ("work ", ErrorCode::GroupNameTaken),
            ("GENERAL", ErrorCode::GroupNameTaken),
        ] {
            assert_eq!(s.add_group(name).unwrap_err().code, code, "{name:?}");
        }
        assert!(s.add_group(&"x".repeat(64)).is_ok());

        // Renaming, the default group too (AC 4, AC 6); a new case is a change.
        let general = s.overview().unwrap().groups[0].id;
        s.rename_group(general, "Personal").unwrap();
        s.rename_group(work, "WORK").unwrap();
        assert_eq!(
            s.rename_group(work, "personal").unwrap_err().code,
            ErrorCode::GroupNameTaken
        );
        let before = nonce_on_disk(&path);
        s.rename_group(work, " WORK ").unwrap();
        assert_eq!(nonce_on_disk(&path), before, "same name, no write");

        // Deleting moves the entries to the default group (AC 5).
        let id = s
            .add_entry(EntryInput {
                group_id: Some(work),
                ..input("GitHub", set("hunter2"))
            })
            .unwrap()
            .id
            .unwrap();
        assert_eq!(group_named(&s.overview().unwrap(), "WORK").entry_count, 1);
        let result = s.delete_group(work).unwrap();
        assert!(result.overview.groups.iter().all(|g| g.id != work));
        assert_eq!(group_named(&result.overview, "Personal").entry_count, 1);
        assert_eq!(s.entry_detail(id).unwrap().summary.group_id, general);
        assert_eq!(
            s.reveal_password(id).unwrap(),
            "hunter2",
            "entry kept whole"
        );

        assert_eq!(
            s.delete_group(general).unwrap_err().code,
            ErrorCode::CannotDeleteDefaultGroup
        );
        assert_eq!(
            s.delete_group(work).unwrap_err().code,
            ErrorCode::GroupNotFound
        );

        let again = reopen(&mut s);
        let names: Vec<_> = again
            .overview
            .groups
            .iter()
            .map(|g| g.name.as_str())
            .collect();
        assert_eq!(names, ["Personal", &"x".repeat(64)], "saved at once");
        s.lock();
        assert_eq!(s.add_group("New").unwrap_err().code, ErrorCode::NoVaultOpen);
    }

    #[test]
    fn move_entry_saves_at_once() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let path = create(&mut s, &dir, "V");
        let id = add(&mut s, "GitHub");
        let work = s.add_group("Work").unwrap().id.unwrap();

        let result = s.move_entry(id, work).unwrap();
        assert_eq!(group_named(&result.overview, "Work").entry_count, 1);
        assert_eq!(group_named(&result.overview, "General").entry_count, 0);
        assert_eq!(result.overview.save_state, SaveState::Saved);
        let before = nonce_on_disk(&path);
        s.move_entry(id, work).unwrap();
        assert_eq!(nonce_on_disk(&path), before, "same group, no write");

        reopen(&mut s);
        assert_eq!(s.entry_detail(id).unwrap().summary.group_id, work);
        assert_eq!(
            s.move_entry(id, Uuid::new_v4()).unwrap_err().code,
            ErrorCode::GroupNotFound
        );
    }

    #[test]
    fn delete_and_undo() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        create(&mut s, &dir, "V");
        let id = add(&mut s, "GitHub");
        let created = s.entry_detail(id).unwrap().created;
        let t0 = Instant::now();

        let result = s.delete_entry(id, t0).unwrap();
        assert_eq!(result.overview.entry_count, 0);
        assert_eq!(reopen(&mut s).overview.entry_count, 0, "saved at once");
        assert_eq!(
            s.undo_delete(id, t0).unwrap_err().code,
            ErrorCode::EntryNotFound,
            "locking made the deletion final (US-08 AC 4)"
        );

        let id = add(&mut s, "GitHub");
        let created_2 = s.entry_detail(id).unwrap().created;
        assert_ne!(created, created_2);
        s.delete_entry(id, t0).unwrap();
        let result = s.undo_delete(id, t0 + Duration::from_secs(5)).unwrap();
        assert_eq!(result.id, Some(id));
        assert_eq!(result.overview.entry_count, 1);
        assert_eq!(
            s.entry_detail(id).unwrap().created,
            created_2,
            "original times"
        );
        assert_eq!(s.reveal_password(id).unwrap(), "hunter2", "all fields");
        assert_eq!(reopen(&mut s).overview.entry_count, 1, "saved after undo");
    }

    #[test]
    fn undo_ends_after_the_window() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        create(&mut s, &dir, "V");
        let t0 = Instant::now();
        let a = add(&mut s, "A");
        let b = add(&mut s, "B");
        s.delete_entry(a, t0).unwrap();
        s.delete_entry(b, t0).unwrap();
        assert_eq!(
            s.undo_delete(a, t0 + UNDO_WINDOW + Duration::from_millis(1))
                .unwrap_err()
                .code,
            ErrorCode::EntryNotFound
        );
        s.tick(t0 + UNDO_WINDOW + Duration::from_secs(1));
        assert!(
            s.undo_delete(b, t0).is_err(),
            "the tick dropped it for good"
        );
    }

    #[test]
    fn group_views() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        create(&mut s, &dir, "V");
        add(&mut s, "A");
        let general = s.overview().unwrap().groups[0].id;
        assert_eq!(s.list_entries(View::Group(general)).unwrap().len(), 1);
        assert_eq!(s.list_entries(View::Favorites).unwrap().len(), 0);
        let mut bad = input("B", PasswordInput::Unchanged);
        bad.group_id = Some(Uuid::new_v4());
        assert_eq!(s.add_entry(bad).unwrap_err().code, ErrorCode::GroupNotFound);
    }

    // ----- Save problems (US-17) -----------------------------------------------------

    #[test]
    fn missing_file_is_not_created_silently() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let path = create(&mut s, &dir, "V");
        fs::remove_file(&path).unwrap();

        let result = s.add_entry(input("A", set("x"))).unwrap();
        assert_eq!(
            result.overview.entry_count, 1,
            "the change stays in the app"
        );
        assert_eq!(result.overview.save_state, SaveState::NotSaved);
        let problem = result.overview.save_problem.unwrap();
        assert_eq!(problem.kind, SaveProblemKind::Missing);
        assert_eq!(problem.message, "The vault file was moved or deleted");
        assert!(!path.exists(), "US-17 AC 5");

        // Another change tries again (AC 2) and fails the same way.
        let again = s.add_entry(input("B", set("y"))).unwrap();
        assert_eq!(again.overview.save_state, SaveState::NotSaved);

        // "Save it here again".
        let saved = s.force_save().unwrap();
        assert_eq!(saved.save_state, SaveState::Saved);
        assert_eq!(saved.save_problem, None);
        assert_eq!(reopen(&mut s).overview.entry_count, 2);
    }

    #[test]
    fn conflict_then_overwrite() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let path = create(&mut s, &dir, "V");
        change_outside(&path, "From another device");

        let result = s.add_entry(input("Mine", set("x"))).unwrap();
        let problem = result.overview.save_problem.unwrap();
        assert_eq!(problem.kind, SaveProblemKind::Conflict);
        assert_eq!(problem.message, "This vault was changed outside FevLock");
        assert_eq!(
            s.retry_save().unwrap().save_state,
            SaveState::NotSaved,
            "Retry keeps refusing to overwrite"
        );

        // "Overwrite with my version": the other change is lost.
        assert_eq!(s.force_save().unwrap().save_state, SaveState::Saved);
        let titles: Vec<String> = s
            .list_entries(View::All)
            .unwrap()
            .into_iter()
            .map(|e| e.title)
            .collect();
        assert_eq!(titles, ["Mine"]);
        assert_eq!(reopen(&mut s).overview.entry_count, 1);
    }

    #[test]
    fn conflict_then_save_as_copy() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let path = create(&mut s, &dir, "V");
        change_outside(&path, "From another device");
        s.add_entry(input("Mine", set("x"))).unwrap();

        let copy = dir.path().join("mine.fevlock");
        let overview = s.save_copy_as(file(&copy)).unwrap();
        assert_eq!(overview.file_name, "mine.fevlock");
        assert_eq!(overview.save_state, SaveState::Saved);
        assert_eq!(s.config.vault.as_ref().unwrap().path, copy);

        // The app continues with the copy: the next change saves there.
        s.add_entry(input("Later", set("y"))).unwrap();
        assert_eq!(reopen(&mut s).overview.entry_count, 2);
        // The original keeps the other device's version.
        let other = open_at(&path, &pw(MASTER)).unwrap();
        assert_eq!(other.entry_count(), 1);
        assert_ne!(other.vault_id(), s.config.vault.as_ref().unwrap().vault_id);
    }

    #[cfg(windows)]
    #[test]
    fn write_error_then_retry() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let path = create(&mut s, &dir, "V");
        let set_readonly = |on: bool| {
            let mut perms = fs::metadata(&path).unwrap().permissions();
            perms.set_readonly(on);
            fs::set_permissions(&path, perms).unwrap();
        };
        set_readonly(true);
        let result = s.add_entry(input("A", set("x"))).unwrap();
        let problem = result.overview.save_problem.unwrap();
        assert_eq!(problem.kind, SaveProblemKind::Io);
        assert_eq!(
            problem.message,
            "The vault could not be saved: FevLock has no permission to write there"
        );
        set_readonly(false);
        let retried = s.retry_save().unwrap();
        assert_eq!(retried.save_state, SaveState::Saved);
        assert_eq!(retried.save_problem, None);
    }

    #[test]
    fn lock_with_unsaved_changes_asks_first() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let path = create(&mut s, &dir, "V");
        assert!(!s.has_unsaved_changes());
        fs::remove_file(&path).unwrap();
        s.add_entry(input("A", set("x"))).unwrap();
        assert!(s.has_unsaved_changes());
        assert_eq!(
            s.request_lock(false).unwrap_err().code,
            ErrorCode::UnsavedChanges
        );
        assert!(s.is_open());
        assert!(s.request_lock(true).unwrap(), "Lock anyway");
        assert!(!s.is_open());
    }

    // ----- Android picker files (TD-02 B, US-16 AC 11) ---------------------------------

    const URI: &str = "content://com.android.providers.downloads.documents/document/42";

    fn picked() -> Location {
        Location::Picked {
            uri: URI.into(),
            name: "Drive vault.fevlock".into(),
        }
    }

    /// A session whose remembered vault is a picker file holding a real vault.
    fn picked_session(
        dir: &TempDir,
    ) -> (Session, std::sync::Arc<crate::location::FakePickedFiles>) {
        let files = std::sync::Arc::new(crate::location::FakePickedFiles::default());
        let mut s = session(dir).with_picked_files(files.clone());
        let path = create(&mut s, dir, "Drive");
        files.put(URI, fs::read(&path).unwrap());
        fs::remove_file(&path).unwrap();
        s.lock();
        s.remember_existing(picked()).unwrap();
        (s, files)
    }

    fn nonce_of(bytes: &[u8]) -> [u8; 24] {
        fevlock_core::Header::decode(&bytes[..fevlock_core::header::HEADER_LEN])
            .unwrap()
            .nonce
    }

    fn recovery_bytes(s: &Session) -> Option<Vec<u8>> {
        let id = s.config.vault.as_ref().unwrap().vault_id;
        fs::read(recovery::recovery_path(&s.paths.app_data_dir, id)).ok()
    }

    #[test]
    fn a_picker_file_is_remembered_and_unlocks() {
        let dir = TempDir::new().unwrap();
        let (mut s, _files) = picked_session(&dir);
        let remembered = s.config.vault.clone().unwrap();
        assert_eq!(remembered.path, PathBuf::from(URI));
        assert_eq!(remembered.file_name.as_deref(), Some("Drive vault.fevlock"));
        assert_eq!(
            s.startup_state(),
            StartupState::Unlock {
                display_name: "Drive vault".into(),
                file_name: "Drive vault.fevlock".into(),
            }
        );
        let result = unlock(&mut s).unwrap();
        assert_eq!(result.overview.name, "Drive");
        assert_eq!(result.overview.file_name, "Drive vault.fevlock");
        assert!(result.recovery.is_none());
    }

    #[test]
    fn saving_a_picker_file_writes_the_safety_net_first() {
        let dir = TempDir::new().unwrap();
        let (mut s, files) = picked_session(&dir);
        unlock(&mut s).unwrap();
        let before = nonce_of(&files.get(URI).unwrap());

        let result = s.add_entry(input("GitHub", set("x"))).unwrap();
        assert_eq!(result.overview.save_state, SaveState::Saved);
        let after = files.get(URI).unwrap();
        assert_ne!(nonce_of(&after), before, "written to the picker file");
        // The recovery copy is the same version: nothing to offer at the next unlock.
        assert_eq!(recovery_bytes(&s).unwrap(), after);
        s.lock();
        assert!(unlock(&mut s).unwrap().recovery.is_none());
        // The data is really in the picker file.
        assert_eq!(s.list_entries(View::All).unwrap().len(), 1);
    }

    #[test]
    fn a_failed_picker_write_keeps_the_changes_in_the_recovery_copy() {
        let dir = TempDir::new().unwrap();
        let (mut s, files) = picked_session(&dir);
        unlock(&mut s).unwrap();
        let on_disk = files.get(URI).unwrap();
        *files.fail_writes.lock().unwrap() = Some(std::io::ErrorKind::PermissionDenied);

        let result = s.add_entry(input("GitHub", set("x"))).unwrap();
        assert_eq!(result.overview.save_state, SaveState::NotSaved);
        assert_eq!(
            result.overview.save_problem.unwrap().kind,
            SaveProblemKind::Io
        );
        assert_eq!(
            files.get(URI).unwrap(),
            on_disk,
            "the picker file is unchanged"
        );

        // Lock anyway: the next unlock offers the newer recovery copy (TD-02 table).
        s.request_lock(true).unwrap();
        *files.fail_writes.lock().unwrap() = None;
        let offer = unlock(&mut s).unwrap().recovery.expect("a recovery offer");
        assert_eq!(offer.kind, RecoveryKind::Newer);
        s.resolve_recovery(RecoveryChoice::Restore, None).unwrap();
        assert_eq!(s.list_entries(View::All).unwrap().len(), 1);
        assert_ne!(
            files.get(URI).unwrap(),
            on_disk,
            "restored into the picker file"
        );
        // A picker file keeps its recovery copy as the safety net.
        assert!(recovery_bytes(&s).is_some());
    }

    #[test]
    fn a_discarded_picker_recovery_copy_is_not_offered_again() {
        let dir = TempDir::new().unwrap();
        let (mut s, files) = picked_session(&dir);
        unlock(&mut s).unwrap();
        let on_disk = files.get(URI).unwrap();
        *files.fail_writes.lock().unwrap() = Some(std::io::ErrorKind::PermissionDenied);
        s.add_entry(input("GitHub", set("x"))).unwrap();
        s.request_lock(true).unwrap();
        *files.fail_writes.lock().unwrap() = None;
        assert!(unlock(&mut s).unwrap().recovery.is_some());

        s.resolve_recovery(RecoveryChoice::Discard, None).unwrap();

        assert!(s.list_entries(View::All).unwrap().is_empty());
        assert_eq!(files.get(URI).unwrap(), on_disk, "Discard writes nothing");
        assert!(
            recovery_bytes(&s).is_none(),
            "the discarded copy is deleted"
        );
        s.lock();
        assert!(unlock(&mut s).unwrap().recovery.is_none());
    }

    #[test]
    fn a_picker_file_that_is_gone_or_changed_is_not_overwritten() {
        let dir = TempDir::new().unwrap();
        let (mut s, files) = picked_session(&dir);
        unlock(&mut s).unwrap();

        // Changed elsewhere (another device saved it): a conflict, nothing written.
        let mut other = open_vault_file(
            &picked(),
            &(files.clone() as SharedPickedFiles),
            &pw(MASTER),
        )
        .unwrap();
        other
            .add_entry(NewEntry {
                title: "Theirs".into(),
                ..NewEntry::default()
            })
            .unwrap();
        let theirs = other.prepare_save().bytes;
        files.put(URI, theirs.clone());
        assert!(s.external_change());
        let result = s.add_entry(input("Mine", set("x"))).unwrap();
        assert_eq!(
            result.overview.save_problem.unwrap().kind,
            SaveProblemKind::Conflict
        );
        assert_eq!(files.get(URI).unwrap(), theirs);

        // Gone (deleted in its provider): "moved or deleted", nothing created.
        files.remove(URI);
        let overview = s.retry_save().unwrap();
        assert_eq!(
            overview.save_problem.unwrap().kind,
            SaveProblemKind::Missing
        );
        assert!(files.get(URI).is_none());
        // "Save it here again" writes it back.
        let overview = s.force_save().unwrap();
        assert!(overview.save_problem.is_none());
        assert!(files.get(URI).is_some());
    }

    // ----- Saving a deleted picker file again (US-18 AC 10–15) -------------------------

    const NEW_URI: &str = "content://com.android.providers.downloads.documents/document/77";

    fn missing(s: &mut Session, title: &str) -> SaveProblem {
        let overview = s.add_entry(input(title, set("x"))).unwrap().overview;
        assert_eq!(overview.save_state, SaveState::NotSaved);
        let problem = overview.save_problem.expect("a save problem");
        assert_eq!(problem.kind, SaveProblemKind::Missing);
        problem
    }

    #[test]
    fn save_it_here_again_is_offered_while_the_old_address_can_be_written() {
        // Android 9: the permission stays with the address (AC 10).
        let dir = TempDir::new().unwrap();
        let (mut s, files) = picked_session(&dir);
        unlock(&mut s).unwrap();
        files.remove(URI);
        assert!(missing(&mut s, "GitHub").can_save_here);
        assert!(s.force_save().unwrap().save_problem.is_none());
        assert!(files.get(URI).is_some());

        // Android 10 and later: the permission ended with the file (AC 11).
        let dir = TempDir::new().unwrap();
        let (mut s, files) = picked_session(&dir);
        unlock(&mut s).unwrap();
        files.remove_with_permission(URI);
        assert!(!missing(&mut s, "GitHub").can_save_here);
        assert!(!s.force_save().unwrap().save_problem.unwrap().can_save_here);
        assert!(files.get(URI).is_none());

        // A file path can always be written again (US-17 AC 5).
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let path = create(&mut s, &dir, "Local");
        fs::remove_file(&path).unwrap();
        assert!(missing(&mut s, "GitHub").can_save_here);
    }

    #[test]
    fn a_failed_save_it_here_again_offers_save_it_again_from_then_on() {
        // The permission is still listed, but the address no longer takes a write: a save
        // just after the delete, or a provider whose documents don't come back.
        let dir = TempDir::new().unwrap();
        let (mut s, files) = picked_session(&dir);
        unlock(&mut s).unwrap();
        files.remove(URI);
        *files.fail_writes.lock().unwrap() = Some(std::io::ErrorKind::NotFound);
        assert!(missing(&mut s, "GitHub").can_save_here);

        let problem = s.force_save().unwrap().save_problem.unwrap();
        assert_eq!(problem.kind, SaveProblemKind::Missing);
        assert!(!problem.can_save_here);
        assert!(
            !missing(&mut s, "Later").can_save_here,
            "for every later save too"
        );

        // A new file starts afresh.
        *files.fail_writes.lock().unwrap() = None;
        let dest = Location::Picked {
            uri: NEW_URI.into(),
            name: "Drive vault.fevlock".into(),
        };
        assert!(s.save_again_at(dest).unwrap().save_problem.is_none());
        files.remove(NEW_URI);
        assert!(missing(&mut s, "After").can_save_here);
    }

    #[test]
    fn save_it_again_writes_the_same_vault_to_the_new_file_and_goes_on_with_it() {
        let dir = TempDir::new().unwrap();
        let (mut s, files) = picked_session(&dir);
        unlock(&mut s).unwrap();
        add(&mut s, "Saved before");
        let vault_id = s.config.vault.as_ref().unwrap().vault_id;
        files.remove_with_permission(URI);
        missing(&mut s, "GitHub");

        // The picker gets the old file name and the old address (AC 11).
        assert_eq!(
            s.save_again_target().unwrap(),
            ("Drive vault.fevlock".to_owned(), URI.to_owned())
        );
        let dest = Location::Picked {
            uri: NEW_URI.into(),
            name: "Drive vault.fevlock".into(),
        };
        let overview = s.save_again_at(dest).unwrap();

        // Saved, with the vault id it had: the same vault (AC 12).
        assert_eq!(overview.save_state, SaveState::Saved);
        assert!(overview.save_problem.is_none());
        let written = files.get(NEW_URI).unwrap();
        let header = fevlock_core::Header::decode(&written).unwrap();
        assert_eq!(header.vault_id, vault_id);
        assert_eq!(
            recovery_bytes(&s).unwrap(),
            written,
            "the recovery copy first"
        );
        // FevLock remembers the new file and gives the old address back (AC 13).
        let remembered = s.config.vault.clone().unwrap();
        assert_eq!(remembered.path, PathBuf::from(NEW_URI));
        assert_eq!(remembered.vault_id, vault_id);
        assert_eq!(remembered.file_name.as_deref(), Some("Drive vault.fevlock"));
        assert_eq!(*files.released.lock().unwrap(), vec![URI.to_owned()]);

        // Later changes are saved there, and the vault opens from it.
        add(&mut s, "Later");
        assert_ne!(nonce_of(&files.get(NEW_URI).unwrap()), header.nonce);
        reopen(&mut s);
        assert_eq!(s.list_entries(View::All).unwrap().len(), 3);
    }

    #[test]
    fn save_it_again_that_fails_shows_why_and_keeps_the_old_file() {
        let dir = TempDir::new().unwrap();
        let (mut s, files) = picked_session(&dir);
        unlock(&mut s).unwrap();
        files.remove_with_permission(URI);
        missing(&mut s, "GitHub");
        let config = s.config.clone();
        *files.fail_writes.lock().unwrap() = Some(std::io::ErrorKind::PermissionDenied);

        let overview = s
            .save_again_at(Location::Picked {
                uri: NEW_URI.into(),
                name: "Drive vault.fevlock".into(),
            })
            .unwrap();

        // The flow of a failed save (US-17 AC 1, AC 15): Not saved, the reason, Retry.
        assert_eq!(overview.save_state, SaveState::NotSaved);
        assert_eq!(overview.save_problem.unwrap().kind, SaveProblemKind::Io);
        assert!(files.get(NEW_URI).is_none());
        assert_eq!(s.config, config, "still the old file");
        assert_eq!(*files.released.lock().unwrap(), vec![NEW_URI.to_owned()]);
        // The changes stay in the app; once writes work, Retry finds the old file gone.
        *files.fail_writes.lock().unwrap() = None;
        let problem = s.retry_save().unwrap().save_problem.unwrap();
        assert_eq!(problem.kind, SaveProblemKind::Missing);
        assert!(!problem.can_save_here);
    }

    #[test]
    fn a_missing_picker_file_shows_its_name_and_choosing_another_releases_it() {
        let dir = TempDir::new().unwrap();
        let (mut s, files) = picked_session(&dir);
        files.remove(URI);
        match s.startup_state() {
            StartupState::VaultMissing { path, .. } => assert_eq!(path, "Drive vault.fevlock"),
            other => panic!("expected VaultMissing, got {other:?}"),
        }
        // Choosing a normal file instead gives the lasting permission back.
        let path = create(&mut s, &dir, "Local");
        assert_eq!(s.config.vault.as_ref().unwrap().path, path);
        assert_eq!(*files.released.lock().unwrap(), vec![URI.to_owned()]);
    }

    #[test]
    fn a_file_picker_is_not_the_background() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        create(&mut s, &dir, "V");
        let t0 = SystemTime::now();
        s.set_picker_open(true);
        s.went_to_background(t0);
        assert!(!s.lock_if_long_in_background(t0 + Duration::from_secs(120)));
        s.set_picker_open(false);
        assert!(!s.came_to_foreground(t0 + Duration::from_secs(121)));
        assert!(s.is_open());
    }

    #[test]
    fn backup_copy_is_a_copy_and_leaves_the_vault_alone() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let path = create(&mut s, &dir, "Mine");
        let id = s.open.as_ref().unwrap().vault.vault_id();
        let before = nonce_on_disk(&path);

        let (bytes, name) = s.backup_copy().unwrap();
        assert_eq!(name, "Mine.fevlock");
        let copy = dir.path().join("copy.fevlock");
        fs::write(&copy, &bytes).unwrap();
        let header = store::read_header(&copy).unwrap().unwrap().unwrap();
        assert_ne!(header.vault_id, id, "a copy gets a new vault id");
        assert_eq!(header.parent_nonce, [0; 24], "and no parent");
        // The opened copy has the same data.
        let opened = store::open_file(&copy, &pw(MASTER)).unwrap();
        assert_eq!(opened.name(), "Mine");

        // The open vault is untouched: same id, same file, nothing to save.
        let open = s.open.as_ref().unwrap();
        assert_eq!(open.vault.vault_id(), id);
        assert_eq!(open.location, file(&path));
        assert!(!s.has_unsaved_changes());
        assert_eq!(nonce_on_disk(&path), before);
    }

    #[test]
    fn stored_only_here_notice_until_dismissed() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        create(&mut s, &dir, "V");
        assert!(!s.overview().unwrap().stored_only_here);
        s.mark_stored_only_here();
        assert!(s.overview().unwrap().stored_only_here);
        // Remembered across restarts.
        assert_eq!(
            Config::load(&s.paths.config_file).stored_only_here,
            s.config.stored_only_here
        );
        assert!(!s.clear_stored_only_here().unwrap().stored_only_here);
        assert!(
            Config::load(&s.paths.config_file)
                .stored_only_here
                .is_none()
        );
    }

    #[test]
    fn locks_after_30_seconds_in_the_background() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        create(&mut s, &dir, "V");
        let t0 = SystemTime::now();

        // Back within 30 s: still open.
        s.went_to_background(t0);
        assert!(!s.lock_if_long_in_background(t0 + Duration::from_secs(29)));
        assert!(!s.came_to_foreground(t0 + Duration::from_secs(29)));
        assert!(s.is_open());
        // Being in front again stops the count.
        assert!(!s.lock_if_long_in_background(t0 + Duration::from_secs(60)));

        // 30 s away: the timer locks it while still in the background.
        s.went_to_background(t0);
        assert!(s.lock_if_long_in_background(t0 + BACKGROUND_LOCK_AFTER));
        assert!(!s.is_open());
        assert!(
            !s.came_to_foreground(t0 + Duration::from_secs(40)),
            "already locked"
        );
    }

    #[test]
    fn coming_back_after_a_frozen_background_locks() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        create(&mut s, &dir, "V");
        let t0 = SystemTime::now();
        s.went_to_background(t0);
        // No ticks ran meanwhile (Android froze the app); onResume decides.
        assert!(s.came_to_foreground(t0 + Duration::from_secs(600)));
        assert!(!s.is_open());

        // A clock set backwards while away counts as long ago.
        create(&mut s, &dir, "W");
        s.went_to_background(t0);
        assert!(s.came_to_foreground(t0 - Duration::from_secs(5)));
    }

    #[test]
    fn auto_lock_with_unsaved_changes_writes_a_recovery_copy() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let path = create(&mut s, &dir, "V");
        change_outside(&path, "From another device");
        s.add_entry(input("Mine", set("x"))).unwrap();
        assert!(s.has_unsaved_changes());

        let tick = s.tick(Instant::now() + IDLE_LOCK_AFTER + Duration::from_secs(1));
        assert!(tick.locked);
        assert!(!s.is_open());

        // The next unlock offers the copy (US-02 AC 11); the file changed since.
        let result = unlock(&mut s).unwrap();
        assert_eq!(result.recovery.unwrap().kind, RecoveryKind::Diverged);
        let overview = s.resolve_recovery(RecoveryChoice::Restore, None).unwrap();
        let titles: Vec<String> = s
            .list_entries(View::All)
            .unwrap()
            .into_iter()
            .map(|e| e.title)
            .collect();
        assert_eq!(titles, ["Mine"]);
        assert_eq!(overview.save_state, SaveState::Saved, "Restore anyway");
    }

    #[test]
    fn auto_lock_saves_if_it_can() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let path = create(&mut s, &dir, "V");
        // A failed save whose cause went away before the auto-lock.
        let backup = dir.path().join("away.fevlock");
        fs::rename(&path, &backup).unwrap();
        s.add_entry(input("A", set("x"))).unwrap();
        fs::rename(&backup, &path).unwrap();
        assert!(
            s.tick(Instant::now() + IDLE_LOCK_AFTER + Duration::from_secs(1))
                .locked
        );
        let result = unlock(&mut s).unwrap();
        assert_eq!(result.overview.entry_count, 1);
        assert_eq!(result.recovery, None, "saved, so no recovery copy");
    }

    #[test]
    fn external_change_and_reload() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let path = create(&mut s, &dir, "V");
        assert!(!s.external_change());
        change_outside(&path, "From another device");
        assert!(s.external_change());

        let overview = s.reload().unwrap().unwrap();
        assert_eq!(overview.entry_count, 1);
        assert!(!s.external_change());
        // Later changes save normally on top of the reloaded version.
        let result = s.add_entry(input("Mine", set("x"))).unwrap();
        assert_eq!(result.overview.save_state, SaveState::Saved);
        assert_eq!(reopen(&mut s).overview.entry_count, 2);
    }

    #[test]
    fn no_external_change_banner_with_unsaved_changes() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let path = create(&mut s, &dir, "V");
        change_outside(&path, "From another device");
        s.add_entry(input("Mine", set("x"))).unwrap();
        assert!(
            !s.external_change(),
            "the conflict dialog handles it (US-17 AC 6, AC 7)"
        );
    }

    #[test]
    fn reload_that_fails_locks() {
        let dir = TempDir::new().unwrap();
        let mut s = session(&dir);
        let path = create(&mut s, &dir, "V");
        fs::write(&path, b"not a vault any more").unwrap();
        assert!(s.external_change());
        assert_eq!(s.reload().unwrap(), None);
        assert!(!s.is_open());
    }

    // ----- Clipboard (US-09) ----------------------------------------------------------

    #[test]
    fn copy_and_clear_after_30_seconds() {
        let dir = TempDir::new().unwrap();
        let (mut s, clipboard) = session_with_clipboard(&dir);
        create(&mut s, &dir, "V");
        let id = add(&mut s, "GitHub");
        let t0 = Instant::now();

        s.copy_username(id, t0).unwrap();
        assert_eq!(clipboard.content().as_deref(), Some("me@mail.com"));
        s.copy_password(id, t0).unwrap();
        assert_eq!(clipboard.content().as_deref(), Some("hunter2"));
        assert!(
            !s.tick(t0 + CLEAR_AFTER - Duration::from_secs(1))
                .clipboard_released
        );
        assert!(s.tick(t0 + CLEAR_AFTER).clipboard_released);
        assert_eq!(clipboard.content(), None);
    }

    #[test]
    fn something_copied_later_is_left_alone() {
        let dir = TempDir::new().unwrap();
        let (mut s, clipboard) = session_with_clipboard(&dir);
        create(&mut s, &dir, "V");
        let id = add(&mut s, "GitHub");
        let t0 = Instant::now();
        s.copy_password(id, t0).unwrap();
        clipboard.user_copies("something else");
        s.tick(t0 + CLEAR_AFTER);
        assert_eq!(clipboard.content().as_deref(), Some("something else"));
    }

    #[test]
    fn lock_clears_the_clipboard() {
        let dir = TempDir::new().unwrap();
        let (mut s, clipboard) = session_with_clipboard(&dir);
        create(&mut s, &dir, "V");
        let id = add(&mut s, "GitHub");
        s.copy_password(id, Instant::now()).unwrap();
        s.lock();
        assert_eq!(clipboard.content(), None, "US-03 AC 5");
    }

    #[test]
    fn nothing_to_copy() {
        let dir = TempDir::new().unwrap();
        let (mut s, clipboard) = session_with_clipboard(&dir);
        create(&mut s, &dir, "V");
        let mut empty = input("Empty", PasswordInput::Unchanged);
        empty.username = String::new();
        let id = s.add_entry(empty).unwrap().id.unwrap();
        clipboard.user_copies("mine");
        for result in [
            s.copy_username(id, Instant::now()),
            s.copy_password(id, Instant::now()),
        ] {
            assert_eq!(result.unwrap_err().code, ErrorCode::NothingToCopy);
        }
        assert_eq!(clipboard.content().as_deref(), Some("mine"));
        assert_eq!(s.entry_url(id).unwrap(), "https://github.com/login");
    }
}
