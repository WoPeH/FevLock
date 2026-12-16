//! Android: the bridge to `FevLockPlugin.kt` in the Android project (US-16, US-09).
//!
//! Tauri runs a Kotlin plugin call on Android's main thread and waits for the answer,
//! so a call made *from* that thread would never return. Some callers are on it (the
//! sync `lock_vault` command, window events), so every call goes through one worker
//! thread here. Clearing doesn't wait at all.

use std::io;
use std::sync::mpsc::{self, Sender};

use serde::Serialize;
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::{Manager, Runtime};
use zeroize::Zeroizing;

use crate::clipboard::Clipboard;
use crate::error::CommandError;
use crate::location::{Location, PickedFiles};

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
//
// These calls wait for Kotlin, and the pickers wait for the user: never call them on
// the main thread.

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CreateDocumentArgs<'a> {
    name: &'a str,
    keep: bool,
    /// Where the picker should start, if Android can still find it.
    initial_uri: Option<&'a str>,
}

#[derive(serde::Deserialize)]
struct Picked {
    uri: Option<String>,
    name: Option<String>,
}

#[derive(Serialize)]
struct UriArgs<'a> {
    uri: &'a str,
}

#[derive(Serialize)]
struct WriteDocumentArgs<'a> {
    uri: &'a str,
    data: String,
}

#[derive(serde::Deserialize)]
struct DocumentData {
    data: String,
}

#[derive(serde::Deserialize)]
struct DocumentName {
    name: String,
}

#[derive(serde::Deserialize)]
struct Rewritable {
    writable: bool,
}

#[derive(Serialize)]
struct BackLayersArgs {
    open: bool,
}

/// Turns MainActivity's back handling for the page's layers on or off (US-16 AC 3).
pub fn set_back_layers<R: Runtime>(
    app: &tauri::AppHandle<R>,
    open: bool,
) -> Result<(), CommandError> {
    app.state::<Bridge<R>>()
        .0
        .run_mobile_plugin::<serde_json::Value>("setBackLayers", BackLayersArgs { open })
        .map(|_| ())
        .map_err(|e| CommandError::internal(rejection(&e)))
}

/// Runs a system picker. While it is up, FevLock doesn't count as in the background.
fn run_picker<R: Runtime, A: Serialize>(
    app: &tauri::AppHandle<R>,
    command: &str,
    args: A,
) -> Result<Option<Location>, CommandError> {
    let plugin = app.state::<Bridge<R>>().0.clone();
    let state = app.state::<crate::commands::AppState>();
    state.lock().set_picker_open(true);
    let picked = plugin.run_mobile_plugin::<Picked>(command, args);
    state.lock().set_picker_open(false);
    let picked = picked.map_err(|e| CommandError::internal(rejection(&e)))?;
    Ok(picked.uri.map(|uri| Location::Picked {
        uri,
        name: picked.name.unwrap_or_else(|| "Vault.fevlock".to_owned()),
    }))
}

/// "Open existing vault": the system "open file" picker. Kotlin takes a lasting
/// read/write permission (US-16 AC 11). `Ok(None)`: cancelled.
pub fn open_document<R: Runtime>(
    app: &tauri::AppHandle<R>,
) -> Result<Option<Location>, CommandError> {
    run_picker(app, "openDocument", ())
}

/// The system "create file" picker. `Ok(None)`: cancelled. With `keep`, FevLock goes on
/// with the new file and takes a lasting permission for it, as for an opened file; a
/// backup copy is written once and needs none.
pub fn create_document<R: Runtime>(
    app: &tauri::AppHandle<R>,
    name: &str,
    keep: bool,
) -> Result<Option<Location>, CommandError> {
    let initial_uri = None;
    run_picker(
        app,
        "createDocument",
        CreateDocumentArgs {
            name,
            keep,
            initial_uri,
        },
    )
}

/// "Save it again…" (US-18 AC 11): the "create file" picker with the old file name,
/// starting at the old address where Android still finds its folder. FevLock goes on
/// with the new file.
pub fn create_document_again<R: Runtime>(
    app: &tauri::AppHandle<R>,
    name: &str,
    old_uri: &str,
) -> Result<Option<Location>, CommandError> {
    let args = CreateDocumentArgs {
        name,
        keep: true,
        initial_uri: Some(old_uri),
    };
    run_picker(app, "createDocument", args)
}

/// Writes bytes to a picker file ("Save a copy…", US-16 AC 12).
pub fn write_document<R: Runtime>(
    app: &tauri::AppHandle<R>,
    location: &Location,
    bytes: &[u8],
) -> Result<(), CommandError> {
    let Location::Picked { uri, .. } = location else {
        return Err(CommandError::internal("not a picker file"));
    };
    AndroidFiles::new(app.state::<Bridge<R>>().0.clone())
        .write(uri, bytes)
        .map_err(CommandError::save_copy_failed)
}

/// Kotlin's rejection message, without the plugin error wrapping.
fn rejection(e: &tauri::plugin::mobile::PluginInvokeError) -> String {
    match e {
        tauri::plugin::mobile::PluginInvokeError::InvokeRejected(response) => {
            response.message.clone().unwrap_or_else(|| e.to_string())
        }
        other => other.to_string(),
    }
}

/// Picker files through `FevLockPlugin.kt` (TD-02 B).
pub struct AndroidFiles<R: Runtime> {
    plugin: PluginHandle<R>,
}

impl<R: Runtime> AndroidFiles<R> {
    pub fn new(plugin: PluginHandle<R>) -> Self {
        AndroidFiles { plugin }
    }

    /// Kotlin rejects with code "NotFound" or "PermissionLost" where it can tell.
    fn io_error(e: tauri::plugin::mobile::PluginInvokeError) -> io::Error {
        let kind = match &e {
            tauri::plugin::mobile::PluginInvokeError::InvokeRejected(r) => {
                match r.code.as_deref() {
                    Some("NotFound") => io::ErrorKind::NotFound,
                    Some("PermissionLost") => io::ErrorKind::PermissionDenied,
                    _ => io::ErrorKind::Other,
                }
            }
            _ => io::ErrorKind::Other,
        };
        io::Error::new(kind, rejection(&e))
    }
}

impl<R: Runtime> PickedFiles for AndroidFiles<R> {
    fn read(&self, uri: &str) -> io::Result<Vec<u8>> {
        use base64::Engine;
        let doc = self
            .plugin
            .run_mobile_plugin::<DocumentData>("readDocument", UriArgs { uri })
            .map_err(Self::io_error)?;
        base64::engine::general_purpose::STANDARD
            .decode(doc.data)
            .map_err(io::Error::other)
    }

    fn write(&self, uri: &str, bytes: &[u8]) -> io::Result<()> {
        use base64::Engine;
        let data = base64::engine::general_purpose::STANDARD.encode(bytes);
        self.plugin
            .run_mobile_plugin::<serde_json::Value>(
                "writeDocument",
                WriteDocumentArgs { uri, data },
            )
            .map(|_| ())
            .map_err(Self::io_error)
    }

    fn name(&self, uri: &str) -> io::Result<String> {
        self.plugin
            .run_mobile_plugin::<DocumentName>("documentName", UriArgs { uri })
            .map(|d| d.name)
            .map_err(Self::io_error)
    }

    fn release(&self, uri: &str) {
        let _ = self
            .plugin
            .run_mobile_plugin::<serde_json::Value>("releaseDocument", UriArgs { uri });
    }

    fn can_write(&self, uri: &str) -> bool {
        self.plugin
            .run_mobile_plugin::<Rewritable>("canRewriteDocument", UriArgs { uri })
            .is_ok_and(|r| r.writable)
    }
}
