//! Tauri commands: thin wrappers over [`crate::session`].
//!
//! Slow work (Argon2, dialogs) runs on a blocking thread **without** the session
//! lock, so cheap commands stay responsive (US-02 AC 10, US-15 AC 6).

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Instant;

use fevlock_core::{
    EntryDetail, EntrySummary, GeneratorOptions, KdfParams, SearchHit, SecretString, StrengthReport,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, Runtime, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use uuid::Uuid;

use crate::error::CommandError;
use crate::location::Location;
use crate::session::{
    self, ChangeResult, EntryInput, PhoneVault, RecoveryChoice, Session, StartupState,
    UnlockResult, VaultOverview, ViewArg,
};

pub struct AppState(pub Mutex<Session>);

impl AppState {
    pub fn lock(&self) -> std::sync::MutexGuard<'_, Session> {
        // A panic while holding the lock must not brick the app.
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

pub const VAULT_LOCKED_EVENT: &str = "vault-locked";
/// The window was asked to close with unsaved changes (US-17 AC 3); the UI asks.
pub const CLOSE_BLOCKED_EVENT: &str = "close-blocked";
/// A copied value was released after 30 s (US-09): the toast can go.
pub const CLIPBOARD_CLEARED_EVENT: &str = "clipboard-cleared";

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LockReason {
    Manual,
    Idle,
    /// Android: 30 s in the background (US-03 AC 3).
    Background,
    /// "Reload" could not read the changed file (US-17 AC 7).
    External,
}

#[derive(Debug, Clone, Serialize)]
pub struct VaultLocked {
    pub reason: LockReason,
}

pub fn emit_locked<R: Runtime>(app: &AppHandle<R>, reason: LockReason) {
    let _ = app.emit(VAULT_LOCKED_EVENT, VaultLocked { reason });
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, CommandError> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(CommandError::internal)
}

/// Runs `work` with the session on a blocking thread: for anything that writes the
/// vault file or touches the clipboard, so the main thread never waits on the disk.
async fn with_session<R: Runtime, T: Send + 'static>(
    app: AppHandle<R>,
    work: impl FnOnce(&mut Session) -> Result<T, CommandError> + Send + 'static,
) -> Result<T, CommandError> {
    blocking(move || {
        let state = app.state::<AppState>();
        let mut session = state.lock();
        work(&mut session)
    })
    .await?
}

// ----- Startup -----------------------------------------------------------------

/// Async: for an Android picker file it asks Android whether the file is still there,
/// which can't be done on the main thread.
#[tauri::command]
pub async fn startup_state<R: Runtime>(app: AppHandle<R>) -> Result<StartupState, CommandError> {
    with_session(app, |s| Ok(s.startup_state())).await
}

// ----- Create (US-01) ----------------------------------------------------------

#[tauri::command]
pub async fn check_strength(password: String) -> Result<StrengthReport, CommandError> {
    let password = SecretString::from(password);
    blocking(move || fevlock_core::check_master_password(&password)).await
}

#[tauri::command]
pub async fn choose_new_vault_path<R: Runtime>(
    app: AppHandle<R>,
    suggested_name: String,
) -> Result<Option<String>, CommandError> {
    let file_name = format!("{}.fevlock", safe_file_stem(&suggested_name));
    let documents = app.path().document_dir().ok();
    let picked = blocking(move || {
        let mut dialog = app
            .dialog()
            .file()
            .set_title("Save new vault")
            .add_filter("FevLock vault", &["fevlock"])
            .set_file_name(file_name);
        if let Some(dir) = documents {
            dialog = dialog.set_directory(dir);
        }
        dialog.blocking_save_file()
    })
    .await?;
    Ok(picked
        .and_then(|p| p.into_path().ok())
        .map(with_vault_extension)
        .map(|p| p.display().to_string()))
}

#[tauri::command]
pub async fn create_vault(
    state: State<'_, AppState>,
    name: String,
    // `None` on Android: the vault goes to app-private storage (US-16 AC 10).
    path: Option<String>,
    password: String,
    overwrite: bool,
) -> Result<VaultOverview, CommandError> {
    let password = SecretString::from(password);
    let private = path.is_none();
    let path = match path {
        Some(path) => with_vault_extension(PathBuf::from(path)),
        None => state.lock().private_vault_path(&name),
    };
    session::validate_create(&name, &path, &password, overwrite)?;
    let kdf = state.lock().kdf();
    let (path, vault) = blocking(move || {
        let vault = session::create_vault_file(&name, &path, &password, kdf)?;
        Ok::<_, CommandError>((path, vault))
    })
    .await??;
    let mut session = state.lock();
    let overview = session.install_created(path, vault);
    if private {
        // "This vault is stored only on this phone" (US-16 AC 13).
        session.mark_stored_only_here();
        return session.overview();
    }
    Ok(overview)
}

// ----- Unlock (US-02) ----------------------------------------------------------

#[tauri::command]
pub async fn unlock_vault(
    state: State<'_, AppState>,
    password: String,
) -> Result<UnlockResult, CommandError> {
    let password = SecretString::from(password);
    let (location, files) = state.lock().unlock_target()?;
    let (location, vault) = blocking(move || {
        let vault = session::open_vault_file(&location, &files, &password)?;
        Ok::<_, CommandError>((location, vault))
    })
    .await??;
    Ok(state.lock().install_unlocked(location, vault))
}

/// "Open existing vault" (US-02 AC 9). On Android: the system picker, keeping a
/// lasting permission so the vault is remembered after a restart (US-16 AC 11).
#[tauri::command]
pub async fn choose_existing_vault<R: Runtime>(
    app: AppHandle<R>,
) -> Result<Option<StartupState>, CommandError> {
    let Some(location) = pick_existing(app.clone()).await? else {
        return Ok(None);
    };
    with_session(app, move |s| s.remember_existing(location).map(Some)).await
}

#[cfg(not(target_os = "android"))]
async fn pick_existing<R: Runtime>(app: AppHandle<R>) -> Result<Option<Location>, CommandError> {
    let picked = blocking(move || {
        app.dialog()
            .file()
            .set_title("Open vault")
            .add_filter("FevLock vault", &["fevlock"])
            .blocking_pick_file()
    })
    .await?;
    Ok(picked.and_then(|p| p.into_path().ok()).map(Location::File))
}

#[cfg(target_os = "android")]
async fn pick_existing<R: Runtime>(app: AppHandle<R>) -> Result<Option<Location>, CommandError> {
    blocking(move || crate::android::open_document(&app)).await?
}

/// "Vaults on this phone" (US-18 AC 1–3): the vaults in app storage other than the
/// remembered one. The page asks on Android only; empty means the picker opens straight
/// away (AC 7).
#[tauri::command]
pub async fn phone_vaults<R: Runtime>(app: AppHandle<R>) -> Result<Vec<PhoneVault>, CommandError> {
    with_session(app, |s| Ok(s.phone_vaults())).await
}

/// A vault chosen in "Vaults on this phone" (US-18 AC 4).
#[tauri::command]
pub async fn choose_phone_vault<R: Runtime>(
    app: AppHandle<R>,
    file_name: String,
) -> Result<StartupState, CommandError> {
    with_session(app, move |s| s.choose_phone_vault(&file_name)).await
}

#[tauri::command]
pub async fn save_recovery_copy_as<R: Runtime>(
    app: AppHandle<R>,
) -> Result<Option<StartupState>, CommandError> {
    let Some(dest) = pick_copy_location(app.clone(), "Save recovery copy as").await? else {
        return Ok(None);
    };
    with_session(app, move |s| s.save_recovery_copy_as(dest).map(Some)).await
}

#[tauri::command]
pub async fn resolve_recovery<R: Runtime>(
    app: AppHandle<R>,
    choice: RecoveryChoice,
) -> Result<Option<VaultOverview>, CommandError> {
    let copy_path = if choice == RecoveryChoice::SaveAsCopy {
        match pick_copy_location(app.clone(), "Save my version as a copy").await? {
            Some(p) => Some(p),
            None => return Ok(None), // dialog cancelled: the question stays open
        }
    } else {
        None
    };
    with_session(app, move |s| {
        s.resolve_recovery(choice, copy_path).map(Some)
    })
    .await
}

// ----- Main view and lock (US-03) ------------------------------------------------

#[tauri::command]
pub fn vault_overview(state: State<'_, AppState>) -> Result<VaultOverview, CommandError> {
    state.lock().overview()
}

/// Lock (US-03 AC 1). With unsaved changes and `force: false` it returns
/// `UnsavedChanges`, and the UI asks first (US-17 AC 3).
#[tauri::command]
pub fn lock_vault<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    force: bool,
) -> Result<(), CommandError> {
    if state.lock().request_lock(force)? {
        emit_locked(&app, LockReason::Manual);
    }
    Ok(())
}

/// "Close anyway" after `close-blocked` (US-17 AC 3).
#[tauri::command]
pub fn close_app<R: Runtime>(app: AppHandle<R>, state: State<'_, AppState>) {
    state.lock().lock();
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.close();
    }
}

#[tauri::command]
pub fn activity(state: State<'_, AppState>) {
    state.lock().touch(Instant::now());
}

// ----- Entries (US-04 to US-08) ----------------------------------------------------

#[tauri::command]
pub fn list_entries(
    state: State<'_, AppState>,
    view: ViewArg,
) -> Result<Vec<EntrySummary>, CommandError> {
    state.lock().list_entries(view.into())
}

/// US-11. The UI drops answers to older queries itself (AC 10).
#[tauri::command]
pub fn search_entries(
    state: State<'_, AppState>,
    query: String,
) -> Result<Vec<SearchHit>, CommandError> {
    state.lock().search_entries(&query)
}

#[tauri::command]
pub fn entry_detail(state: State<'_, AppState>, id: Uuid) -> Result<EntryDetail, CommandError> {
    state.lock().entry_detail(id)
}

#[tauri::command]
pub fn reveal_password(state: State<'_, AppState>, id: Uuid) -> Result<String, CommandError> {
    state.lock().reveal_password(id)
}

#[tauri::command]
pub async fn add_entry<R: Runtime>(
    app: AppHandle<R>,
    entry: EntryInput,
) -> Result<ChangeResult, CommandError> {
    with_session(app, move |s| s.add_entry(entry)).await
}

#[tauri::command]
pub async fn update_entry<R: Runtime>(
    app: AppHandle<R>,
    id: Uuid,
    entry: EntryInput,
) -> Result<ChangeResult, CommandError> {
    with_session(app, move |s| s.update_entry(id, entry)).await
}

#[tauri::command]
pub async fn delete_entry<R: Runtime>(
    app: AppHandle<R>,
    id: Uuid,
) -> Result<ChangeResult, CommandError> {
    with_session(app, move |s| s.delete_entry(id, Instant::now())).await
}

// ----- Groups (US-12) ---------------------------------------------------------------

#[tauri::command]
pub async fn add_group<R: Runtime>(
    app: AppHandle<R>,
    name: String,
) -> Result<ChangeResult, CommandError> {
    with_session(app, move |s| s.add_group(&name)).await
}

#[tauri::command]
pub async fn rename_group<R: Runtime>(
    app: AppHandle<R>,
    id: Uuid,
    name: String,
) -> Result<ChangeResult, CommandError> {
    with_session(app, move |s| s.rename_group(id, &name)).await
}

/// Dragging a row onto a group (US-12 AC 9).
#[tauri::command]
pub async fn move_entry<R: Runtime>(
    app: AppHandle<R>,
    id: Uuid,
    group_id: Uuid,
) -> Result<ChangeResult, CommandError> {
    with_session(app, move |s| s.move_entry(id, group_id)).await
}

#[tauri::command]
pub async fn delete_group<R: Runtime>(
    app: AppHandle<R>,
    id: Uuid,
) -> Result<ChangeResult, CommandError> {
    with_session(app, move |s| s.delete_group(id)).await
}

/// The heart in the list, the details panel and the menu (US-13).
#[tauri::command]
pub async fn set_favorite<R: Runtime>(
    app: AppHandle<R>,
    id: Uuid,
    favorite: bool,
) -> Result<ChangeResult, CommandError> {
    with_session(app, move |s| s.set_favorite(id, favorite)).await
}

#[tauri::command]
pub async fn undo_delete<R: Runtime>(
    app: AppHandle<R>,
    id: Uuid,
) -> Result<ChangeResult, CommandError> {
    with_session(app, move |s| s.undo_delete(id, Instant::now())).await
}

// ----- Clipboard and links (US-09, US-06 AC 5) ---------------------------------------

#[tauri::command]
pub async fn copy_username<R: Runtime>(app: AppHandle<R>, id: Uuid) -> Result<(), CommandError> {
    with_session(app, move |s| s.copy_username(id, Instant::now())).await
}

#[tauri::command]
pub async fn copy_password<R: Runtime>(app: AppHandle<R>, id: Uuid) -> Result<(), CommandError> {
    with_session(app, move |s| s.copy_password(id, Instant::now())).await
}

/// Opens the entry's stored website in the default browser. The URL is read from the
/// vault, never taken from the UI, and only http/https is opened.
#[tauri::command]
pub fn open_entry_url<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    id: Uuid,
) -> Result<(), CommandError> {
    let stored = state.lock().entry_url(id)?;
    let url = openable_url(&stored).ok_or_else(CommandError::invalid_url)?;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(CommandError::internal)
}

// ----- Generator (US-10) -------------------------------------------------------------

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneratorArgs {
    pub length: usize,
    pub upper: bool,
    pub lower: bool,
    pub digits: bool,
    pub symbols: bool,
}

/// The generated password is shown in the UI: an allowed case in TD-03.
#[tauri::command]
pub fn generate_password(options: GeneratorArgs) -> Result<String, CommandError> {
    use fevlock_core::ExposeSecret;
    let options = GeneratorOptions {
        length: options.length,
        upper: options.upper,
        lower: options.lower,
        digits: options.digits,
        symbols: options.symbols,
    };
    Ok(fevlock_core::generate(&options)?.expose_secret().to_owned())
}

// ----- Save problems (US-17) --------------------------------------------------------

#[tauri::command]
pub async fn retry_save<R: Runtime>(app: AppHandle<R>) -> Result<VaultOverview, CommandError> {
    with_session(app, Session::retry_save).await
}

/// "Save it here again" and "Overwrite with my version".
#[tauri::command]
pub async fn force_save<R: Runtime>(app: AppHandle<R>) -> Result<VaultOverview, CommandError> {
    with_session(app, Session::force_save).await
}

/// "Save it again…" (US-18 AC 11–14): the picker file is gone and FevLock lost its
/// permission for the address, so the "create file" picker opens with the old file name.
/// `None`: the picker was cancelled and nothing was written.
#[tauri::command]
pub async fn save_again_as<R: Runtime>(
    app: AppHandle<R>,
) -> Result<Option<VaultOverview>, CommandError> {
    let (name, old_uri) = with_session(app.clone(), |s| s.save_again_target()).await?;
    let Some(dest) = pick_again(app.clone(), name, old_uri).await? else {
        return Ok(None);
    };
    with_session(app, move |s| s.save_again_at(dest).map(Some)).await
}

#[cfg(target_os = "android")]
async fn pick_again<R: Runtime>(
    app: AppHandle<R>,
    name: String,
    old_uri: String,
) -> Result<Option<Location>, CommandError> {
    blocking(move || crate::android::create_document_again(&app, &name, &old_uri)).await?
}

/// Desktop has no picker files, so it never offers "Save it again…".
#[cfg(not(target_os = "android"))]
async fn pick_again<R: Runtime>(
    _app: AppHandle<R>,
    _name: String,
    _old_uri: String,
) -> Result<Option<Location>, CommandError> {
    Err(CommandError::internal("picker files are Android only"))
}

/// "Save a copy as…" / "Save my version as a copy". `None`: the dialog was cancelled.
#[tauri::command]
pub async fn save_copy_as<R: Runtime>(
    app: AppHandle<R>,
) -> Result<Option<VaultOverview>, CommandError> {
    let Some(dest) = pick_copy_location(app.clone(), "Save a copy as").await? else {
        return Ok(None);
    };
    with_session(app, move |s| s.save_copy_as(dest).map(Some)).await
}

/// "Save a copy…" (US-16 AC 12): the vault, encrypted as a copy with a new vault id,
/// goes to a file the user picks. FevLock keeps working on the open vault. `None`:
/// the picker was cancelled.
#[tauri::command]
pub async fn save_backup_copy<R: Runtime>(
    app: AppHandle<R>,
) -> Result<Option<VaultOverview>, CommandError> {
    let (bytes, name) = with_session(app.clone(), Session::backup_copy).await?;
    if !write_backup(app.clone(), bytes, name).await? {
        return Ok(None);
    }
    with_session(app, Session::clear_stored_only_here)
        .await
        .map(Some)
}

/// "Dismiss" on "This vault is stored only on this phone" (US-16 AC 13).
#[tauri::command]
pub async fn dismiss_stored_only_here<R: Runtime>(
    app: AppHandle<R>,
) -> Result<VaultOverview, CommandError> {
    with_session(app, Session::clear_stored_only_here).await
}

/// Phone: whether the page has a layer open that back closes (US-16 AC 3). While it has,
/// MainActivity hands the back gesture to the page (the `fevlock-back` event); with none,
/// it moves the app to the background. Desktop: nothing to do.
#[tauri::command]
pub async fn set_back_layers<R: Runtime>(
    app: AppHandle<R>,
    open: bool,
) -> Result<(), CommandError> {
    #[cfg(target_os = "android")]
    {
        crate::android::set_back_layers(&app, open)
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, open);
        Ok(())
    }
}

/// Called when the window gets focus (US-17 AC 7).
#[tauri::command]
pub async fn check_external_change<R: Runtime>(app: AppHandle<R>) -> Result<bool, CommandError> {
    with_session(app, |s| Ok(s.external_change())).await
}

/// "Reload". `None`: the new file could not be read with the current key, so the vault
/// was locked.
#[tauri::command]
pub async fn reload_vault<R: Runtime>(
    app: AppHandle<R>,
) -> Result<Option<VaultOverview>, CommandError> {
    let result = with_session(app.clone(), Session::reload).await?;
    if result.is_none() {
        emit_locked(&app, LockReason::External);
    }
    Ok(result)
}

// ----- Helpers -------------------------------------------------------------------

/// Spike S1 (technical-decisions.md): how long Argon2 takes with the default params and
/// the alternatives. Only in builds made with `FEVLOCK_KDF_BENCH` set (the phone test
/// APK), so the result can be read on the phone itself, without a cable.
pub const KDF_BENCH_ENABLED: bool = option_env!("FEVLOCK_KDF_BENCH").is_some();

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KdfTiming {
    pub memory_mib: u32,
    pub iterations: u32,
    pub parallelism: u32,
    /// The faster of two runs; the first also pays for allocating the memory.
    pub millis: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KdfBenchmark {
    pub cpu_threads: usize,
    pub timings: Vec<KdfTiming>,
}

#[tauri::command]
pub async fn kdf_benchmark() -> Result<KdfBenchmark, CommandError> {
    if !KDF_BENCH_ENABLED {
        return Err(CommandError::internal(
            "the unlock speed test is not in this build",
        ));
    }
    blocking(|| {
        let candidates = [
            KdfParams::DEFAULT,
            KdfParams {
                parallelism: 4,
                ..KdfParams::DEFAULT
            },
            KdfParams::OWASP_46M,
            KdfParams::OWASP_19M,
        ];
        let salt = [7; fevlock_core::header::SALT_LEN];
        let timings = candidates
            .into_iter()
            .map(|params| {
                let millis = (0..2)
                    .map(|_| {
                        let started = Instant::now();
                        let _ = fevlock_core::crypto::derive_key(b"speed test", &salt, params);
                        started.elapsed().as_millis() as u64
                    })
                    .min()
                    .unwrap_or_default();
                KdfTiming {
                    memory_mib: params.memory_kib / 1024,
                    iterations: params.iterations,
                    parallelism: params.parallelism,
                    millis,
                }
            })
            .collect();
        KdfBenchmark {
            cpu_threads: std::thread::available_parallelism().map_or(1, |n| n.get()),
            timings,
        }
    })
    .await
}

/// The URL to open for a stored website, or `None` if it isn't a web address.
/// A bare domain such as `github.com/login` gets `https://`.
pub fn openable_url(stored: &str) -> Option<String> {
    let stored = stored.trim();
    if stored.is_empty() {
        return None;
    }
    let web = |u: &url::Url| matches!(u.scheme(), "http" | "https") && u.host().is_some();
    if let Ok(u) = url::Url::parse(stored)
        && web(&u)
    {
        return Some(u.into());
    }
    // `github.com:443/x` parses with the scheme "github.com"; only try a bare domain
    // when there is no `scheme://`.
    if stored.contains("://") {
        return None;
    }
    url::Url::parse(&format!("https://{stored}"))
        .ok()
        .filter(web)
        .map(Into::into)
}

#[cfg(not(target_os = "android"))]
async fn pick_copy_path<R: Runtime>(
    app: AppHandle<R>,
    title: &'static str,
) -> Result<Option<PathBuf>, CommandError> {
    let documents = app.path().document_dir().ok();
    let picked = blocking(move || {
        let mut dialog = app
            .dialog()
            .file()
            .set_title(title)
            .add_filter("FevLock vault", &["fevlock"])
            .set_file_name("Copy.fevlock");
        if let Some(dir) = documents {
            dialog = dialog.set_directory(dir);
        }
        dialog.blocking_save_file()
    })
    .await?;
    Ok(picked
        .and_then(|p| p.into_path().ok())
        .map(with_vault_extension))
}

/// Where a copy the app continues with goes: a file path, or on Android a new picker
/// file (the system "create file" picker), with a lasting permission like an opened one.
#[cfg(not(target_os = "android"))]
async fn pick_copy_location<R: Runtime>(
    app: AppHandle<R>,
    title: &'static str,
) -> Result<Option<Location>, CommandError> {
    Ok(pick_copy_path(app, title).await?.map(Location::File))
}

#[cfg(target_os = "android")]
async fn pick_copy_location<R: Runtime>(
    app: AppHandle<R>,
    _title: &'static str,
) -> Result<Option<Location>, CommandError> {
    blocking(move || crate::android::create_document(&app, "Copy.fevlock", true)).await?
}

/// Writes a backup copy to a file the user picks. `Ok(false)`: cancelled.
#[cfg(target_os = "android")]
async fn write_backup<R: Runtime>(
    app: AppHandle<R>,
    bytes: Vec<u8>,
    name: String,
) -> Result<bool, CommandError> {
    blocking(move || {
        let Some(location) = crate::android::create_document(&app, &name, false)? else {
            return Ok(false);
        };
        crate::android::write_document(&app, &location, &bytes)?;
        Ok(true)
    })
    .await?
}

/// Writes a backup copy to a file the user picks. `Ok(false)`: cancelled.
#[cfg(not(target_os = "android"))]
async fn write_backup<R: Runtime>(
    app: AppHandle<R>,
    bytes: Vec<u8>,
    _name: String,
) -> Result<bool, CommandError> {
    let Some(dest) = pick_copy_path(app, "Save a copy").await? else {
        return Ok(false);
    };
    blocking(move || fevlock_core::store::write_atomic(&dest, &bytes, false))
        .await?
        .map_err(CommandError::from)?;
    Ok(true)
}

/// A file name from the vault name: no characters Windows forbids, never empty.
pub fn safe_file_stem(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .filter(|c| {
            !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') && !c.is_control()
        })
        .collect();
    let cleaned = cleaned.trim().trim_end_matches('.').trim();
    if cleaned.is_empty() {
        "Vault".to_owned()
    } else {
        cleaned.to_owned()
    }
}

/// Adds `.fevlock` if the chosen name has no extension.
pub fn with_vault_extension(path: PathBuf) -> PathBuf {
    if path.extension().is_some() {
        path
    } else {
        path.with_extension("fevlock")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_stems() {
        assert_eq!(safe_file_stem("Personal"), "Personal");
        assert_eq!(safe_file_stem("  Work: 2026 / Q4  "), "Work 2026  Q4");
        assert_eq!(safe_file_stem("???"), "Vault");
        assert_eq!(safe_file_stem("name."), "name");
        assert_eq!(safe_file_stem(""), "Vault");
    }

    #[test]
    fn urls_to_open() {
        let open = |s: &str| openable_url(s);
        assert_eq!(
            open("https://github.com/login").as_deref(),
            Some("https://github.com/login")
        );
        assert_eq!(
            open("http://intranet/").as_deref(),
            Some("http://intranet/")
        );
        assert_eq!(
            open("  github.com/login ").as_deref(),
            Some("https://github.com/login")
        );
        assert_eq!(
            open("localhost:8080").as_deref(),
            Some("https://localhost:8080/")
        );
        for refused in [
            "",
            "   ",
            "javascript:alert(1)",
            "file:///C:/Windows/system32/calc.exe",
            "ftp://example.com/",
            "data:text/html,hi",
            "vbscript:msgbox",
        ] {
            assert_eq!(open(refused), None, "{refused:?}");
        }
    }

    #[test]
    fn extensions() {
        assert_eq!(
            with_vault_extension("a/b".into()),
            PathBuf::from("a/b.fevlock")
        );
        assert_eq!(
            with_vault_extension("a/b.fevlock".into()),
            PathBuf::from("a/b.fevlock")
        );
        assert_eq!(
            with_vault_extension("a/b.kdbx".into()),
            PathBuf::from("a/b.kdbx")
        );
    }
}
