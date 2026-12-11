//! Copying usernames and passwords (US-09) and clearing them again (US-03 AC 5).
//!
//! The value goes from the vault to the OS clipboard here, in Rust; it never passes
//! through the webview (TD-03). The 30 s timer is driven by the session's 1 s tick, so
//! it keeps running while the window is hidden (US-09 AC 6, TD-04).

use std::fmt;
use std::time::{Duration, Instant};

use fevlock_core::{ExposeSecret, SecretString};
use zeroize::Zeroizing;

/// How long a copied value stays on the clipboard (US-09 AC 3).
pub const CLEAR_AFTER: Duration = Duration::from_secs(30);

/// The OS clipboard, behind a trait so the rules can be tested with a fake.
pub trait Clipboard: Send {
    /// The current text, or `None` if the clipboard holds no text or can't be read.
    fn read_text(&mut self) -> Option<Zeroizing<String>>;
    /// Writes a secret, kept out of clipboard history where the OS supports it (US-09 AC 7).
    fn write_secret(&mut self, value: &str) -> Result<(), String>;
    fn clear(&mut self) -> Result<(), String>;
}

/// Remembers what FevLock copied, so it can be cleared later **only if the clipboard
/// still holds it** (US-09, desktop rule): anything the user copied since is left alone.
pub struct ClipboardGuard {
    board: Box<dyn Clipboard>,
    copied: Option<(SecretString, Instant)>,
}

impl fmt::Debug for ClipboardGuard {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ClipboardGuard")
            .field("holding", &self.copied.is_some())
            .finish_non_exhaustive()
    }
}

impl ClipboardGuard {
    pub fn new(board: Box<dyn Clipboard>) -> Self {
        ClipboardGuard {
            board,
            copied: None,
        }
    }

    pub fn copy(&mut self, value: SecretString, now: Instant) -> Result<(), String> {
        self.board.write_secret(value.expose_secret())?;
        self.copied = Some((value, now));
        Ok(())
    }

    /// `true` once a copied value is older than [`CLEAR_AFTER`].
    pub fn expired(&self, now: Instant) -> bool {
        self.copied
            .as_ref()
            .is_some_and(|(_, at)| now.saturating_duration_since(*at) >= CLEAR_AFTER)
    }

    /// Forgets the copied value and clears the clipboard if it still holds it.
    /// Returns `true` if a copied value was pending (cleared or not).
    pub fn release(&mut self) -> bool {
        let Some((value, _)) = self.copied.take() else {
            return false;
        };
        let still_ours = self
            .board
            .read_text()
            .is_some_and(|current| current.as_str() == value.expose_secret());
        if still_ours && let Err(e) = self.board.clear() {
            eprintln!("could not clear the clipboard: {e}");
        }
        true
    }
}

/// The real OS clipboard (desktop).
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub struct SystemClipboard;

#[cfg(not(any(target_os = "android", target_os = "ios")))]
impl Clipboard for SystemClipboard {
    // A new handle per call: `arboard::Clipboard` is not `Send` on every platform.
    // On Linux/X11 the content then lives only as long as a clipboard manager keeps
    // it; revisit when Linux is a target.

    fn read_text(&mut self) -> Option<Zeroizing<String>> {
        arboard::Clipboard::new()
            .ok()?
            .get_text()
            .ok()
            .map(Zeroizing::new)
    }

    fn write_secret(&mut self, value: &str) -> Result<(), String> {
        let mut board = arboard::Clipboard::new().map_err(|e| e.to_string())?;
        #[cfg(windows)]
        {
            use arboard::SetExtWindows;
            board
                .set()
                .exclude_from_history()
                .exclude_from_cloud()
                .text(value)
                .map_err(|e| e.to_string())
        }
        #[cfg(not(windows))]
        {
            board.set_text(value).map_err(|e| e.to_string())
        }
    }

    fn clear(&mut self) -> Result<(), String> {
        arboard::Clipboard::new()
            .and_then(|mut board| board.clear())
            .map_err(|e| e.to_string())
    }
}

/// Android: not wired up yet. Copying needs a small Kotlin plugin (the sensitive-content
/// flag and clearing in the background, spike S2); until then it reports an error.
#[cfg(target_os = "android")]
pub struct SystemClipboard;

#[cfg(target_os = "android")]
impl Clipboard for SystemClipboard {
    fn read_text(&mut self) -> Option<Zeroizing<String>> {
        None
    }

    fn write_secret(&mut self, _value: &str) -> Result<(), String> {
        Err("not available on Android yet".into())
    }

    fn clear(&mut self) -> Result<(), String> {
        Ok(())
    }
}

/// A clipboard in memory for tests. Clones share the same content, so a test can
/// look at it or "copy something else" while the session owns the other clone.
#[cfg(test)]
#[derive(Clone, Default)]
pub struct FakeClipboard(std::sync::Arc<std::sync::Mutex<Option<String>>>);

#[cfg(test)]
impl FakeClipboard {
    pub fn content(&self) -> Option<String> {
        self.0.lock().unwrap().clone()
    }

    pub fn user_copies(&self, text: &str) {
        *self.0.lock().unwrap() = Some(text.to_owned());
    }
}

#[cfg(test)]
impl Clipboard for FakeClipboard {
    fn read_text(&mut self) -> Option<Zeroizing<String>> {
        self.content().map(Zeroizing::new)
    }

    fn write_secret(&mut self, value: &str) -> Result<(), String> {
        self.user_copies(value);
        Ok(())
    }

    fn clear(&mut self) -> Result<(), String> {
        *self.0.lock().unwrap() = None;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn guard() -> (ClipboardGuard, FakeClipboard) {
        let fake = FakeClipboard::default();
        (ClipboardGuard::new(Box::new(fake.clone())), fake)
    }

    fn secret(s: &str) -> SecretString {
        SecretString::from(s.to_owned())
    }

    #[test]
    fn clears_after_30_seconds() {
        let (mut g, fake) = guard();
        let t0 = Instant::now();
        g.copy(secret("hunter2"), t0).unwrap();
        assert_eq!(fake.content().as_deref(), Some("hunter2"));
        assert!(!g.expired(t0 + CLEAR_AFTER - Duration::from_millis(1)));
        assert!(g.expired(t0 + CLEAR_AFTER));
        assert!(g.release());
        assert_eq!(fake.content(), None);
        assert!(!g.expired(t0 + CLEAR_AFTER * 2), "nothing pending any more");
        assert!(!g.release());
    }

    #[test]
    fn leaves_something_the_user_copied_later() {
        let (mut g, fake) = guard();
        g.copy(secret("hunter2"), Instant::now()).unwrap();
        fake.user_copies("a link I copied");
        assert!(g.release());
        assert_eq!(fake.content().as_deref(), Some("a link I copied"));
    }

    #[test]
    fn a_new_copy_restarts_the_timer() {
        let (mut g, fake) = guard();
        let t0 = Instant::now();
        g.copy(secret("first"), t0).unwrap();
        g.copy(secret("second"), t0 + Duration::from_secs(20))
            .unwrap();
        assert!(!g.expired(t0 + CLEAR_AFTER));
        g.release();
        assert_eq!(fake.content(), None, "the second value is cleared");
    }

    #[test]
    fn debug_never_shows_the_value() {
        let (mut g, _fake) = guard();
        g.copy(secret("hunter2"), Instant::now()).unwrap();
        let debug = format!("{g:?}");
        assert!(!debug.contains("hunter2"), "{debug}");
    }
}
