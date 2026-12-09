//! Secret text that is wiped from memory on drop and never printed.

use std::fmt;

use secrecy::SecretString;
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use zeroize::{Zeroize, Zeroizing};

/// A secret string stored in the vault payload (password, username, notes).
///
/// - Its memory is wiped on drop.
/// - `Debug` prints `[redacted]`; there is no `Display`.
/// - It serializes as a plain JSON string, because it is part of the encrypted payload.
#[derive(Clone, Default, PartialEq, Eq, Zeroize)]
pub struct SecretText(Zeroizing<String>);

impl SecretText {
    pub fn new(value: String) -> Self {
        SecretText(Zeroizing::new(value))
    }

    pub fn expose(&self) -> &str {
        self.0.as_str()
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// A copy as a `SecretString`, for values handed out of the core.
    pub fn to_secret_string(&self) -> SecretString {
        SecretString::from(self.0.as_str().to_owned())
    }
}

impl From<&str> for SecretText {
    fn from(value: &str) -> Self {
        SecretText::new(value.to_owned())
    }
}

impl fmt::Debug for SecretText {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("[redacted]")
    }
}

impl Serialize for SecretText {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.expose())
    }
}

impl<'de> Deserialize<'de> for SecretText {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        String::deserialize(deserializer).map(SecretText::new)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn debug_is_redacted() {
        let s = SecretText::from("hunter2");
        assert_eq!(format!("{s:?}"), "[redacted]");
    }

    #[test]
    fn serde_round_trip() {
        let s = SecretText::from("pa\"ss");
        let json = serde_json::to_string(&s).unwrap();
        assert_eq!(json, r#""pa\"ss""#);
        let back: SecretText = serde_json::from_str(&json).unwrap();
        assert_eq!(back, s);
    }
}
