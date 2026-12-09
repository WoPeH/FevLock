//! Tauri commands: thin wrappers over [`crate::session`].
//!
//! Slow work (Argon2, dialogs) runs on a blocking thread **without** the session
//! lock, so cheap commands stay responsive (US-02 AC 10, US-15 AC 6).

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Instant;

use fevlock_core::{SecretString, StrengthReport};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime, State};
use tauri_plugin_dialog::DialogExt;

use crate::error::CommandError;
use crate::session::{self, RecoveryChoice, Session, StartupState, UnlockResult, VaultOverview};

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

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LockReason {
    Manual,
    Idle,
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

// ----- Startup -----------------------------------------------------------------

#[tauri::command]
pub fn startup_state(state: State<'_, AppState>) -> StartupState {
    state.lock().startup_state()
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
    path: String,
    password: String,
    overwrite: bool,
) -> Result<VaultOverview, CommandError> {
    let password = SecretString::from(password);
    let path = with_vault_extension(PathBuf::from(path));
    session::validate_create(&name, &path, &password, overwrite)?;
    let kdf = state.lock().kdf();
    let (path, vault) = blocking(move || {
        let vault = session::create_vault_file(&name, &path, &password, kdf)?;
        Ok::<_, CommandError>((path, vault))
    })
    .await??;
    Ok(state.lock().install_created(path, vault))
}

// ----- Unlock (US-02) ----------------------------------------------------------

#[tauri::command]
pub async fn unlock_vault(
    state: State<'_, AppState>,
    password: String,
) -> Result<UnlockResult, CommandError> {
    let password = SecretString::from(password);
    let path = state.lock().unlock_target()?;
    let (path, vault) = blocking(move || {
        let vault = session::open_vault_file(&path, &password)?;
        Ok::<_, CommandError>((path, vault))
    })
    .await??;
    Ok(state.lock().install_unlocked(path, vault))
}

#[tauri::command]
pub async fn choose_existing_vault<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
) -> Result<Option<StartupState>, CommandError> {
    let picked = blocking(move || {
        app.dialog()
            .file()
            .set_title("Open vault")
            .add_filter("FevLock vault", &["fevlock"])
            .blocking_pick_file()
    })
    .await?;
    let Some(path) = picked.and_then(|p| p.into_path().ok()) else {
        return Ok(None);
    };
    state.lock().remember_existing(path).map(Some)
}

#[tauri::command]
pub async fn save_recovery_copy_as<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
) -> Result<Option<StartupState>, CommandError> {
    let Some(dest) = pick_copy_path(app, "Save recovery copy as").await? else {
        return Ok(None);
    };
    state.lock().save_recovery_copy_as(dest).map(Some)
}

#[tauri::command]
pub async fn resolve_recovery<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    choice: RecoveryChoice,
) -> Result<Option<VaultOverview>, CommandError> {
    let copy_path = if choice == RecoveryChoice::SaveAsCopy {
        match pick_copy_path(app, "Save my version as a copy").await? {
            Some(p) => Some(p),
            None => return Ok(None), // dialog cancelled: the question stays open
        }
    } else {
        None
    };
    state.lock().resolve_recovery(choice, copy_path).map(Some)
}

// ----- Main view and lock (US-03) ------------------------------------------------

#[tauri::command]
pub fn vault_overview(state: State<'_, AppState>) -> Result<VaultOverview, CommandError> {
    state.lock().overview()
}

#[tauri::command]
pub fn lock_vault<R: Runtime>(app: AppHandle<R>, state: State<'_, AppState>) {
    if state.lock().lock() {
        emit_locked(&app, LockReason::Manual);
    }
}

#[tauri::command]
pub fn activity(state: State<'_, AppState>) {
    state.lock().touch(Instant::now());
}

// ----- Helpers -------------------------------------------------------------------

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
