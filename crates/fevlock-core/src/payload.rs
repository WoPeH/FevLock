//! The decrypted vault payload (TD-01): JSON with its own `payload_version`.

use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use uuid::Uuid;
use zeroize::{Zeroize, ZeroizeOnDrop};

use crate::error::OpenError;
use crate::secret::SecretText;

pub const PAYLOAD_VERSION: u32 = 1;
pub const DEFAULT_GROUP_NAME: &str = "General";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Payload {
    pub payload_version: u32,
    pub name: String,
    #[serde(with = "time::serde::rfc3339")]
    pub saved_at: OffsetDateTime,
    /// Marks the default group (TD-04). Missing or dangling ids are fixed by [`Payload::repair`].
    #[serde(default)]
    pub default_group_id: Uuid,
    #[serde(default)]
    pub groups: Vec<Group>,
    #[serde(default)]
    pub entries: Vec<Entry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Zeroize, ZeroizeOnDrop)]
pub struct Group {
    #[zeroize(skip)]
    pub id: Uuid,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Zeroize, ZeroizeOnDrop)]
pub struct Entry {
    #[zeroize(skip)]
    pub id: Uuid,
    #[zeroize(skip)]
    pub group_id: Uuid,
    pub title: String,
    #[serde(default)]
    pub username: SecretText,
    #[serde(default)]
    pub password: SecretText,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub notes: SecretText,
    #[serde(default)]
    pub favorite: bool,
    #[zeroize(skip)]
    #[serde(with = "time::serde::rfc3339")]
    pub created: OffsetDateTime,
    #[zeroize(skip)]
    #[serde(with = "time::serde::rfc3339")]
    pub modified: OffsetDateTime,
}

impl Payload {
    /// A new, empty vault with one default group named "General" (US-12 AC 1).
    pub fn new(name: &str, now: OffsetDateTime) -> Self {
        let general = Group {
            id: Uuid::new_v4(),
            name: DEFAULT_GROUP_NAME.to_owned(),
        };
        Payload {
            payload_version: PAYLOAD_VERSION,
            name: name.to_owned(),
            saved_at: now,
            default_group_id: general.id,
            groups: vec![general],
            entries: Vec::new(),
        }
    }

    /// Parses decrypted JSON. A newer `payload_version` is reported before the full parse.
    pub fn from_json(json: &[u8]) -> Result<Payload, OpenError> {
        #[derive(Deserialize)]
        struct VersionProbe {
            payload_version: u32,
        }
        let probe: VersionProbe = serde_json::from_slice(json).map_err(|_| OpenError::NotAVault)?;
        if probe.payload_version > PAYLOAD_VERSION {
            return Err(OpenError::NewerVersion);
        }
        serde_json::from_slice(json).map_err(|_| OpenError::NotAVault)
    }

    /// Serializes into a buffer that is wiped on drop. The buffer is sized up front,
    /// so it does not grow and leave copies of the plaintext behind in freed memory.
    pub fn to_json(&self) -> zeroize::Zeroizing<Vec<u8>> {
        let estimate = 256
            + self.name.len()
            + self
                .groups
                .iter()
                .map(|g| g.name.len() * 2 + 96)
                .sum::<usize>()
            + self
                .entries
                .iter()
                .map(|e| {
                    // Escaping can at most double plain text (6x only for control chars).
                    2 * (e.title.len()
                        + e.username.expose().len()
                        + e.password.expose().len()
                        + e.url.len()
                        + e.notes.expose().len())
                        + 320
                })
                .sum::<usize>();
        let mut buf = zeroize::Zeroizing::new(Vec::with_capacity(estimate));
        serde_json::to_writer(&mut *buf, self).expect("payload serialization cannot fail");
        buf
    }

    /// Fixes broken references on load (TD-01). Returns `true` if anything changed,
    /// so the repair gets written on the next save.
    pub fn repair(&mut self) -> bool {
        let mut changed = false;
        if !self.groups.iter().any(|g| g.id == self.default_group_id) {
            // Reuse an existing "General" group, so group names stay unique (TD-04).
            let existing = self
                .groups
                .iter()
                .find(|g| g.name.to_lowercase() == DEFAULT_GROUP_NAME.to_lowercase())
                .map(|g| g.id);
            self.default_group_id = existing.unwrap_or_else(|| {
                let general = Group {
                    id: Uuid::new_v4(),
                    name: DEFAULT_GROUP_NAME.to_owned(),
                };
                let id = general.id;
                self.groups.push(general);
                id
            });
            changed = true;
        }
        let default = self.default_group_id;
        let groups: Vec<Uuid> = self.groups.iter().map(|g| g.id).collect();
        for entry in &mut self.entries {
            if !groups.contains(&entry.group_id) {
                entry.group_id = default;
                changed = true;
            }
        }
        changed
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use time::macros::datetime;

    fn entry(group_id: Uuid) -> Entry {
        let t = datetime!(2026-12-08 10:00 UTC);
        Entry {
            id: Uuid::new_v4(),
            group_id,
            title: "GitHub".into(),
            username: "dev@mail.com".into(),
            password: "s3cret".into(),
            url: "https://github.com".into(),
            notes: "".into(),
            favorite: false,
            created: t,
            modified: t,
        }
    }

    #[test]
    fn json_round_trip_matches_doc_shape() {
        let mut p = Payload::new("Personal", datetime!(2026-12-08 14:32 UTC));
        p.entries.push(entry(p.default_group_id));
        let json = p.to_json();
        let v: serde_json::Value = serde_json::from_slice(&json).unwrap();
        assert_eq!(v["payload_version"], 1);
        assert_eq!(v["saved_at"], "2026-12-08T14:32:00Z");
        assert_eq!(v["groups"][0]["name"], "General");
        assert_eq!(v["entries"][0]["password"], "s3cret");
        assert_eq!(Payload::from_json(&json).unwrap(), p);
    }

    #[test]
    fn newer_payload_version() {
        let json = br#"{"payload_version": 2, "something": "else"}"#;
        assert_eq!(Payload::from_json(json), Err(OpenError::NewerVersion));
        assert_eq!(Payload::from_json(b"not json"), Err(OpenError::NotAVault));
    }

    #[test]
    fn repair_creates_default_and_moves_orphans() {
        let mut p = Payload::new("V", OffsetDateTime::now_utc());
        p.groups.clear();
        p.groups.push(Group {
            id: Uuid::new_v4(),
            name: "Work".into(),
        });
        let work = p.groups[0].id;
        p.entries.push(entry(Uuid::new_v4())); // unknown group
        p.entries.push(entry(work));
        assert!(p.repair());
        let default = p
            .groups
            .iter()
            .find(|g| g.id == p.default_group_id)
            .unwrap();
        assert_eq!(default.name, "General");
        assert_eq!(p.entries[0].group_id, p.default_group_id);
        assert_eq!(p.entries[1].group_id, work);
        assert!(!p.repair(), "second repair changes nothing");
    }

    #[test]
    fn repair_reuses_existing_general_group() {
        let mut p = Payload::new("V", OffsetDateTime::now_utc());
        let general = p.default_group_id;
        p.default_group_id = Uuid::nil();
        assert!(p.repair());
        assert_eq!(p.default_group_id, general);
        assert_eq!(p.groups.len(), 1);
    }

    #[test]
    fn missing_default_group_id_field_is_repaired() {
        let json = br#"{"payload_version":1,"name":"V","saved_at":"2026-12-08T14:32:00Z",
            "groups":[],"entries":[]}"#;
        let mut p = Payload::from_json(json).unwrap();
        assert!(p.repair());
        assert_eq!(p.groups.len(), 1);
    }
}
