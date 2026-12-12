//! `config.json` in the app config folder (TD-04). It holds the remembered vault
//! location, its id and display name, and the window size and position.
//! **Never secrets.** A missing or broken file is ignored.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use uuid::Uuid;

pub const CONFIG_VERSION: u32 = 1;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Config {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default)]
    pub vault: Option<RememberedVault>,
    #[serde(default)]
    pub window: Option<WindowGeometry>,
    /// Android: the vault (by id) that still shows "This vault is stored only on this
    /// phone" (US-16 AC 13), until it is dismissed or a copy is saved.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stored_only_here: Option<Uuid>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RememberedVault {
    /// A file path, or for an Android picker file its `content://` URI.
    pub path: PathBuf,
    pub vault_id: Uuid,
    pub display_name: String,
    /// Android picker files: the file's name in its provider (the URI isn't readable).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file_name: Option<String>,
}

/// Inner size and outer position in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowGeometry {
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
    #[serde(default)]
    pub maximized: bool,
}

fn default_version() -> u32 {
    CONFIG_VERSION
}

impl Default for Config {
    fn default() -> Self {
        Config {
            version: CONFIG_VERSION,
            vault: None,
            window: None,
            stored_only_here: None,
        }
    }
}

impl Config {
    /// Reads the config. A missing, unreadable or broken file gives the defaults,
    /// so the welcome screen is shown (TD-04).
    pub fn load(path: &Path) -> Config {
        fs::read(path)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    /// Writes the config atomically.
    pub fn save(&self, path: &Path) -> io::Result<()> {
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir)?;
        }
        let json = serde_json::to_vec_pretty(self).map_err(io::Error::other)?;
        fevlock_core::store::write_atomic(path, &json, false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn missing_file_gives_defaults() {
        let dir = TempDir::new().unwrap();
        assert_eq!(
            Config::load(&dir.path().join("config.json")),
            Config::default()
        );
    }

    #[test]
    fn broken_file_gives_defaults() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("config.json");
        fs::write(&path, b"{ not json").unwrap();
        assert_eq!(Config::load(&path), Config::default());
        fs::write(&path, br#"{"vault": 42}"#).unwrap();
        assert_eq!(Config::load(&path), Config::default());
    }

    #[test]
    fn round_trip_in_a_new_folder() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("nested").join("config.json");
        let config = Config {
            version: CONFIG_VERSION,
            vault: Some(RememberedVault {
                path: PathBuf::from(r"C:\Users\me\Documents\Personal.fevlock"),
                vault_id: Uuid::new_v4(),
                display_name: "Personal".into(),
                file_name: None,
            }),
            window: Some(WindowGeometry {
                width: 1200,
                height: 760,
                x: -1500,
                y: 40,
                maximized: false,
            }),
            stored_only_here: Some(Uuid::new_v4()),
        };
        config.save(&path).unwrap();
        assert_eq!(Config::load(&path), config);
        let text = fs::read_to_string(&path).unwrap();
        assert!(text.contains("\"displayName\": \"Personal\""));
    }

    #[test]
    fn unknown_fields_are_ignored() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("config.json");
        fs::write(&path, br#"{"version":1,"future":"field"}"#).unwrap();
        assert_eq!(Config::load(&path), Config::default());
    }
}
