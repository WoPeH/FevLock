//! Android: the bridge to `FevLockPlugin.kt` in the Android project (US-16, US-09).
//!
//! Tauri runs a Kotlin plugin call on Android's main thread and waits for the answer,
//! so a call made *from* that thread would never return. Some callers are on it (the
//! sync `lock_vault` command, window events), so every call goes through one worker
//! thread here. Clearing doesn't wait at all.

use std::sync::mpsc::{self, Sender};

use serde::Serialize;
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::{Manager, Runtime};
use zeroize::Zeroizing;

use crate::clipboard::Clipboard;

/// The registered Kotlin plugin.
pub struct Bridge<R: Runtime>(pub PluginHandle<R>);

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("fevlock")
        .setup(|app, api| {
            let handle = api.register_android_plugin("io.github.wopeh.fevlock", "FevLockPlugin")?;
            app.manage(Bridge(handle));
            Ok(())
        })
        .build()
}

#[derive(Serialize)]
struct TextArgs<'a> {
    text: &'a str,
}

enum Request {
    Write(Zeroizing<String>, Sender<Result<(), String>>),
    ClearIfOurs,
    Clear,
}

/// The Android clipboard (US-09). A copied value is flagged as sensitive (Android 13+
/// hides it in the preview). Clearing checks a marker on the clip that it is still
/// FevLock's copy; reading the text would make Android show a "pasted" notice. In the
/// background Android lets no app look at the
/// clipboard, so FevLock then clears it without checking (US-09 table).
pub struct AndroidClipboard {
    requests: Sender<Request>,
}

impl AndroidClipboard {
    pub fn new<R: Runtime>(plugin: PluginHandle<R>) -> Self {
        let (requests, inbox) = mpsc::channel::<Request>();
        std::thread::Builder::new()
            .name("android-clipboard".into())
            .spawn(move || {
                for request in inbox {
                    match request {
                        Request::Write(text, reply) => {
                            let result = plugin
                                .run_mobile_plugin::<serde_json::Value>(
                                    "writeSecret",
                                    TextArgs { text: &text },
                                )
                                .map(|_| ())
                                .map_err(|e| e.to_string());
                            let _ = reply.send(result);
                        }
                        Request::ClearIfOurs => {
                            if let Err(e) =
                                plugin.run_mobile_plugin::<serde_json::Value>("clearIfOurs", ())
                            {
                                eprintln!("could not clear the clipboard: {e}");
                            }
                        }
                        Request::Clear => {
                            if let Err(e) =
                                plugin.run_mobile_plugin::<serde_json::Value>("clear", ())
                            {
                                eprintln!("could not clear the clipboard: {e}");
                            }
                        }
                    }
                }
            })
            .expect("could not start the clipboard thread");
        AndroidClipboard { requests }
    }
}

impl Clipboard for AndroidClipboard {
    /// Not used on Android: `clear_if_ours` checks natively.
    fn read_text(&mut self) -> Option<Zeroizing<String>> {
        None
    }

    fn write_secret(&mut self, value: &str) -> Result<(), String> {
        let (reply, answer) = mpsc::channel();
        self.requests
            .send(Request::Write(Zeroizing::new(value.to_owned()), reply))
            .map_err(|_| "the clipboard thread stopped".to_owned())?;
        answer
            .recv()
            .map_err(|_| "the clipboard thread stopped".to_owned())?
    }

    fn clear(&mut self) -> Result<(), String> {
        self.requests
            .send(Request::Clear)
            .map_err(|_| "the clipboard thread stopped".to_owned())
    }

    /// Kotlin recognises its own copy by a marker on the clip, not by the text.
    fn clear_if_ours(&mut self, _value: &str) -> Result<(), String> {
        self.requests
            .send(Request::ClearIfOurs)
            .map_err(|_| "the clipboard thread stopped".to_owned())
    }
}

// ----- Files (US-16 AC 11, 12; TD-02 B) ------------------------------------------------

#[derive(Serialize)]
struct CreateDocumentArgs<'a> {
    name: &'a str,
}

#[derive(serde::Deserialize)]
struct Picked {
    uri: Option<String>,
}

#[derive(Serialize)]
struct WriteDocumentArgs<'a> {
    uri: &'a str,
    data: String,
}

/// The system "create file" picker, then writes `bytes` there (with the read-back check).
/// `Ok(false)`: cancelled. Blocks until the user is done, so never call it on the main
/// thread. While the picker is up, FevLock doesn't count as in the background.
pub fn save_new_document<R: Runtime>(
    app: &tauri::AppHandle<R>,
    name: &str,
    bytes: &[u8],
) -> Result<bool, crate::error::CommandError> {
    use crate::error::CommandError;
    use base64::Engine;

    let plugin = app.state::<Bridge<R>>().0.clone();
    let state = app.state::<crate::AppState>();
    state.lock().set_picker_open(true);
    let picked = plugin.run_mobile_plugin::<Picked>("createDocument", CreateDocumentArgs { name });
    state.lock().set_picker_open(false);
    let Some(uri) = picked.map_err(CommandError::internal)?.uri else {
        return Ok(false);
    };
    let data = base64::engine::general_purpose::STANDARD.encode(bytes);
    plugin
        .run_mobile_plugin::<serde_json::Value>(
            "writeDocument",
            WriteDocumentArgs { uri: &uri, data },
        )
        .map_err(|e| CommandError::save_copy_failed(e.to_string()))?;
    Ok(true)
}
