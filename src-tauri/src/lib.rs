//! FevLock desktop app: the Tauri shell around `fevlock-core`.

mod commands;
mod config;
mod error;
mod session;
mod window_state;

use std::sync::Mutex;
use std::time::{Duration, Instant};

use fevlock_core::KdfParams;
use tauri::{AppHandle, Manager, Runtime, WindowEvent};

use commands::{AppState, LockReason};
use session::{Paths, Session};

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

    builder
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let paths = Paths {
                config_file: app.path().app_config_dir()?.join("config.json"),
                app_data_dir: app.path().app_data_dir()?,
            };
            let session = Session::new(paths, KdfParams::DEFAULT).with_idle_after(idle_after());
            let window = app
                .get_webview_window("main")
                .expect("the main window is defined in tauri.conf.json");
            window_state::restore(&window, session.config.window.as_ref());
            app.manage(AppState(Mutex::new(session)));
            window.show()?;

            #[cfg(debug_assertions)]
            if std::env::var_os("FEVLOCK_DEVTOOLS").is_some() {
                window.open_devtools();
            }

            spawn_auto_lock(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { .. } = event {
                let Some(webview) = window.app_handle().get_webview_window(window.label()) else {
                    return;
                };
                let state = window.state::<AppState>();
                let mut session = state.lock();
                if let Some(geometry) = window_state::capture(&webview) {
                    session.config.window = Some(geometry);
                    session.save_config();
                }
                // Wipe the key and data now, not whenever the process ends (TD-01).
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
            commands::save_recovery_copy_as,
            commands::resolve_recovery,
            commands::vault_overview,
            commands::lock_vault,
            commands::activity,
        ])
        .run(tauri::generate_context!())
        .expect("error while running FevLock");
}

/// 5 minutes (US-03 AC 2). Debug builds can shorten it with `FEVLOCK_IDLE_SECS`
/// for manual testing.
fn idle_after() -> Duration {
    #[cfg(debug_assertions)]
    if let Some(secs) = std::env::var("FEVLOCK_IDLE_SECS")
        .ok()
        .and_then(|s| s.parse::<u64>().ok())
    {
        return Duration::from_secs(secs);
    }
    session::IDLE_LOCK_AFTER
}

/// The auto-lock timer runs in Rust, not in the webview, so it keeps working when the
/// window is minimized or hidden (US-03 AC 7, TD-04).
fn spawn_auto_lock<R: Runtime>(app: AppHandle<R>) {
    std::thread::Builder::new()
        .name("auto-lock".into())
        .spawn(move || {
            loop {
                std::thread::sleep(Duration::from_secs(1));
                let state = app.state::<AppState>();
                let locked = {
                    let mut session = state.lock();
                    session.idle_expired(Instant::now()) && session.lock()
                };
                if locked {
                    commands::emit_locked(&app, LockReason::Idle);
                }
            }
        })
        .expect("could not start the auto-lock thread");
}
