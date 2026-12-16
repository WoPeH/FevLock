//! FevLock desktop app: the Tauri shell around `fevlock-core`.

#[cfg(target_os = "android")]
mod android;
mod clipboard;
mod commands;
mod config;
mod error;
mod location;
mod session;
#[cfg(desktop)]
mod window_state;

use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime};

use fevlock_core::KdfParams;
use tauri::{AppHandle, Emitter, Manager, Runtime, WindowEvent};

use commands::{AppState, LockReason};
use session::{Paths, Session};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    // Must be the first plugin: a second launch focuses the running window, so two
    // processes never write the same vault (TD-04).
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }));
    }

    // The Kotlin side: clipboard (US-09) and more (US-16).
    #[cfg(target_os = "android")]
    {
        builder = builder.plugin(android::init());
    }

    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let paths = Paths {
                config_file: app.path().app_config_dir()?.join("config.json"),
                app_data_dir: app.path().app_data_dir()?,
            };
            #[cfg(not(target_os = "android"))]
            let board: Box<dyn clipboard::Clipboard> = Box::new(clipboard::SystemClipboard);
            #[cfg(target_os = "android")]
            let board: Box<dyn clipboard::Clipboard> = Box::new(android::AndroidClipboard::new(
                app.state::<android::Bridge<tauri::Wry>>().0.clone(),
            ));
            let session = Session::new(paths, KdfParams::DEFAULT, board);
            // Picker files (SAF) through the Kotlin plugin (US-16 AC 11).
            #[cfg(target_os = "android")]
            let session = session.with_picked_files(std::sync::Arc::new(
                android::AndroidFiles::new(app.state::<android::Bridge<tauri::Wry>>().0.clone()),
            ));
            let session = session.with_idle_after(idle_after());
            let window = app
                .get_webview_window("main")
                .expect("the main window is defined in tauri.conf.json");
            #[cfg(desktop)]
            window_state::restore(&window, session.config.window.as_ref());
            app.manage(AppState(Mutex::new(session)));
            window.show()?;

            #[cfg(debug_assertions)]
            if std::env::var_os("FEVLOCK_DEVTOOLS").is_some() {
                window.open_devtools();
            }

            spawn_timers(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            // Android onPause / onResume: 30 s in the background locks (US-03 AC 3).
            #[cfg(mobile)]
            match event {
                WindowEvent::Suspended => {
                    window
                        .state::<AppState>()
                        .lock()
                        .went_to_background(SystemTime::now());
                }
                WindowEvent::Resumed => {
                    // Locking saves, and saving a picker file calls Kotlin, which can't
                    // be waited for on the main thread: do it on another thread.
                    let app = window.app_handle().clone();
                    std::thread::spawn(move || {
                        let locked = app
                            .state::<AppState>()
                            .lock()
                            .came_to_foreground(SystemTime::now());
                        if locked {
                            commands::emit_locked(&app, LockReason::Background);
                        }
                    });
                }
                _ => {}
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                let Some(webview) = window.app_handle().get_webview_window(window.label()) else {
                    return;
                };
                let state = window.state::<AppState>();
                let mut session = state.lock();
                // "Your changes aren't saved" (US-17 AC 3): the UI asks, then calls
                // `close_app`, which locks and closes again.
                if session.has_unsaved_changes() {
                    api.prevent_close();
                    let _ = window.emit(commands::CLOSE_BLOCKED_EVENT, ());
                    return;
                }
                #[cfg(desktop)]
                if let Some(geometry) = window_state::capture(&webview) {
                    session.config.window = Some(geometry);
                    session.save_config();
                }
                #[cfg(not(desktop))]
                let _ = webview;
                // Wipe the key and data now, not whenever the process ends (TD-01), and
                // clear a copied password (US-09).
                session.lock();
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::startup_state,
            commands::check_strength,
            commands::choose_new_vault_path,
            commands::create_vault,
            commands::unlock_vault,
            commands::choose_existing_vault,
            commands::phone_vaults,
            commands::choose_phone_vault,
            commands::save_recovery_copy_as,
            commands::resolve_recovery,
            commands::vault_overview,
            commands::lock_vault,
            commands::close_app,
            commands::activity,
            commands::list_entries,
            commands::search_entries,
            commands::entry_detail,
            commands::reveal_password,
            commands::add_entry,
            commands::update_entry,
            commands::delete_entry,
            commands::undo_delete,
            commands::set_favorite,
            commands::add_group,
            commands::rename_group,
            commands::delete_group,
            commands::move_entry,
            commands::copy_username,
            commands::copy_password,
            commands::open_entry_url,
            commands::generate_password,
            commands::retry_save,
            commands::force_save,
            commands::save_again_as,
            commands::save_copy_as,
            commands::save_backup_copy,
            commands::dismiss_stored_only_here,
            commands::set_back_layers,
            commands::check_external_change,
            commands::reload_vault,
            commands::kdf_benchmark,
        ])
        .run(tauri::generate_context!())
        .expect("error while running FevLock");
}

/// 5 minutes (US-03 AC 2). Debug builds can shorten it with `FEVLOCK_IDLE_SECS`, read
/// when the app starts (desktop) or else when it is built (Android apps get no
/// environment; `npm run android:e2e` builds with 60 s).
fn idle_after() -> Duration {
    #[cfg(debug_assertions)]
    if let Some(secs) = std::env::var("FEVLOCK_IDLE_SECS")
        .ok()
        .or_else(|| option_env!("FEVLOCK_IDLE_SECS").map(String::from))
        .and_then(|s| s.parse::<u64>().ok())
    {
        return Duration::from_secs(secs);
    }
    session::IDLE_LOCK_AFTER
}

/// The timers (auto-lock, clipboard clearing, "Undo" windows) run in Rust, not in the
/// webview, so they keep working when the window is minimized or hidden
/// (US-03 AC 7, US-09 AC 6, TD-04).
fn spawn_timers<R: Runtime>(app: AppHandle<R>) {
    std::thread::Builder::new()
        .name("timers".into())
        .spawn(move || {
            loop {
                std::thread::sleep(Duration::from_secs(1));
                let state = app.state::<AppState>();
                let (tick, background_lock) = {
                    let mut session = state.lock();
                    let tick = session.tick(Instant::now());
                    (tick, session.lock_if_long_in_background(SystemTime::now()))
                };
                if tick.clipboard_released {
                    let _ = app.emit(commands::CLIPBOARD_CLEARED_EVENT, ());
                }
                if tick.locked {
                    commands::emit_locked(&app, LockReason::Idle);
                }
                if background_lock {
                    commands::emit_locked(&app, LockReason::Background);
                }
            }
        })
        .expect("could not start the timer thread");
}
