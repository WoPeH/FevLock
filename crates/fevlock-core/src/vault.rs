//! The unlocked vault in memory and every operation on it (US-04 to US-08, US-12, US-13).
//!
//! Mutating methods return whether anything changed, so the app writes the file only
//! when needed (US-07 AC 8). Locking the vault is dropping this value: the key and all
//! decrypted data are wiped (US-03 AC 4).

use std::cmp::Ordering;
use std::fmt;

use secrecy::{ExposeSecret, SecretString};
use serde::Serialize;
use time::OffsetDateTime;
use uuid::Uuid;

use crate::crypto::Key;
use crate::domain::domain_of;
use crate::error::VaultError;
use crate::format::DecryptedVersion;
use crate::header::{KdfParams, Nonce, Salt};
use crate::payload::{Entry, Group, Payload};
use crate::secret::SecretText;

pub const GROUP_NAME_MAX_CHARS: usize = 64;

pub struct UnlockedVault {
    pub(crate) key: Key,
    pub(crate) vault_id: Uuid,
    pub(crate) kdf: KdfParams,
    pub(crate) salt: Salt,
    /// Nonce of the version FevLock last read or wrote; all zeros if never saved.
    pub(crate) last_nonce: Nonce,
    pub(crate) payload: Payload,
    pub(crate) dirty: bool,
}

impl fmt::Debug for UnlockedVault {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("UnlockedVault")
            .field("vault_id", &self.vault_id)
            .field("entries", &self.payload.entries.len())
            .field("groups", &self.payload.groups.len())
            .field("dirty", &self.dirty)
            .finish_non_exhaustive()
    }
}

// ---------------------------------------------------------------------------
// Data sent to the UI (TD-03 security boundary). No stored password is ever in here.
// ---------------------------------------------------------------------------

/// A list row (US-04) and a search result (US-11).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EntrySummary {
    pub id: Uuid,
    pub group_id: Uuid,
    pub title: String,
    pub username: String,
    pub domain: String,
    pub favorite: bool,
    #[serde(with = "time::serde::rfc3339")]
    pub modified: OffsetDateTime,
}

/// The details panel and the edit form (US-06, US-07).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryDetail {
    #[serde(flatten)]
    pub summary: EntrySummary,
    pub url: String,
    pub notes: String,
    #[serde(with = "time::serde::rfc3339")]
    pub created: OffsetDateTime,
    pub has_password: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupInfo {
    pub id: Uuid,
    pub name: String,
    pub entry_count: usize,
    pub is_default: bool,
}

/// What the entry list shows (US-04, US-12 AC 6, US-13 AC 3).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum View {
    All,
    Favorites,
    Group(Uuid),
}

// ---------------------------------------------------------------------------
// Input from the UI
// ---------------------------------------------------------------------------

/// A new entry (US-05). `group_id: None` means the default group.
#[derive(Debug, Default)]
pub struct NewEntry {
    pub group_id: Option<Uuid>,
    pub title: String,
    pub username: String,
    pub password: Option<SecretString>,
    pub url: String,
    pub notes: String,
}

/// The password part of an edit (US-07, TD-03).
#[derive(Debug)]
pub enum PasswordUpdate {
    /// The user did not touch the field: keep the stored password.
    Unchanged,
    /// A new value. An empty string removes the password (US-07 AC 6).
    Set(SecretString),
}

/// All fields of the edit form (US-07).
#[derive(Debug)]
pub struct EntryUpdate {
    pub group_id: Uuid,
    pub title: String,
    pub username: String,
    pub password: PasswordUpdate,
    pub url: String,
    pub notes: String,
}

/// A deleted entry, kept by the app while the "Undo" toast is visible (US-08).
/// Dropping it makes the deletion final and wipes the data.
#[derive(Debug)]
pub struct DeletedEntry(Entry);

impl DeletedEntry {
    pub fn id(&self) -> Uuid {
        self.0.id
    }
}

// ---------------------------------------------------------------------------

impl UnlockedVault {
    pub fn vault_id(&self) -> Uuid {
        self.vault_id
    }

    pub fn name(&self) -> &str {
        &self.payload.name
    }

    pub fn saved_at(&self) -> OffsetDateTime {
        self.payload.saved_at
    }

    pub fn entry_count(&self) -> usize {
        self.payload.entries.len()
    }

    /// The count next to *Favorites* in the sidebar (US-13).
    pub fn favorite_count(&self) -> usize {
        self.payload.entries.iter().filter(|e| e.favorite).count()
    }

    /// `true` if there are changes that are not yet written to disk.
    pub fn is_dirty(&self) -> bool {
        self.dirty
    }

    pub fn default_group_id(&self) -> Uuid {
        self.payload.default_group_id
    }

    // ----- Reading ---------------------------------------------------------

    /// List rows for a view, sorted by title A–Z ignoring case (US-04 AC 3).
    pub fn summaries(&self, view: View) -> Vec<EntrySummary> {
        self.sorted_entries()
            .into_iter()
            .filter(|e| match view {
                View::All => true,
                View::Favorites => e.favorite,
                View::Group(id) => e.group_id == id,
            })
            .map(summary_of)
            .collect()
    }

    /// Entries in list order. Shared with search.
    pub(crate) fn sorted_entries(&self) -> Vec<&Entry> {
        let mut entries: Vec<(String, &Entry)> = self
            .payload
            .entries
            .iter()
            .map(|e| (e.title.to_lowercase(), e))
            .collect();
        entries.sort_by(|(a_key, a), (b_key, b)| {
            a_key
                .cmp(b_key)
                .then_with(|| a.title.cmp(&b.title))
                .then_with(|| a.id.cmp(&b.id))
        });
        entries.into_iter().map(|(_, e)| e).collect()
    }

    /// Details without the password (US-06, TD-03).
    pub fn detail(&self, id: Uuid) -> Result<EntryDetail, VaultError> {
        let e = self.entry(id)?;
        Ok(EntryDetail {
            summary: summary_of(e),
            url: e.url.clone(),
            notes: e.notes.expose().to_owned(),
            created: e.created,
            has_password: !e.password.is_empty(),
        })
    }

    /// The stored password, only when the user asks to see it (US-06 AC 4, US-07 AC 4).
    pub fn reveal_password(&self, id: Uuid) -> Result<SecretString, VaultError> {
        Ok(self.entry(id)?.password.to_secret_string())
    }

    /// For the clipboard code in the app shell; never sent to the UI (US-09).
    pub fn password_for_copy(&self, id: Uuid) -> Result<SecretString, VaultError> {
        self.reveal_password(id)
    }

    pub fn username_for_copy(&self, id: Uuid) -> Result<SecretString, VaultError> {
        Ok(self.entry(id)?.username.to_secret_string())
    }

    // ----- Entries ---------------------------------------------------------

    /// Adds an entry and sets its created/modified times (US-05).
    pub fn add_entry(&mut self, new: NewEntry) -> Result<Uuid, VaultError> {
        let title = valid_title(&new.title)?;
        let group_id = match new.group_id {
            Some(id) => {
                self.group(id)?;
                id
            }
            None => self.payload.default_group_id,
        };
        let now = OffsetDateTime::now_utc();
        let entry = Entry {
            id: Uuid::new_v4(),
            group_id,
            title,
            username: SecretText::new(new.username),
            password: new
                .password
                .map(|p| SecretText::from(p.expose_secret()))
                .unwrap_or_default(),
            url: new.url.trim().to_owned(),
            notes: SecretText::new(new.notes),
            favorite: false,
            created: now,
            modified: now,
        };
        let id = entry.id;
        self.payload.entries.push(entry);
        self.dirty = true;
        Ok(id)
    }

    /// Applies an edit (US-07). Returns `false` and changes nothing (not even the
    /// modified time) when every field is the same.
    pub fn update_entry(&mut self, id: Uuid, update: EntryUpdate) -> Result<bool, VaultError> {
        let title = valid_title(&update.title)?;
        self.group(update.group_id)?;
        let url = update.url.trim().to_owned();
        let e = self.entry_mut(id)?;
        let mut changed = false;
        if e.title != title {
            e.title = title;
            changed = true;
        }
        if e.group_id != update.group_id {
            e.group_id = update.group_id;
            changed = true;
        }
        if e.username.expose() != update.username {
            e.username = SecretText::new(update.username);
            changed = true;
        }
        if e.url != url {
            e.url = url;
            changed = true;
        }
        if e.notes.expose() != update.notes {
            e.notes = SecretText::new(update.notes);
            changed = true;
        }
        if let PasswordUpdate::Set(new) = &update.password
            && e.password.expose() != new.expose_secret()
        {
            e.password = SecretText::from(new.expose_secret());
            changed = true;
        }
        if changed {
            e.modified = OffsetDateTime::now_utc();
            self.dirty = true;
        }
        Ok(changed)
    }

    /// Moves an entry to another group (US-12 AC 9, dragging a row onto a group). Like
    /// changing the group in the edit form, it updates the modified time. Returns
    /// `false` and changes nothing if the entry is already in that group.
    pub fn move_entry(&mut self, id: Uuid, group_id: Uuid) -> Result<bool, VaultError> {
        self.group(group_id)?;
        let e = self.entry_mut(id)?;
        if e.group_id == group_id {
            return Ok(false);
        }
        e.group_id = group_id;
        e.modified = OffsetDateTime::now_utc();
        self.dirty = true;
        Ok(true)
    }

    /// Removes an entry. Keep the result for "Undo" (US-08).
    pub fn delete_entry(&mut self, id: Uuid) -> Result<DeletedEntry, VaultError> {
        let index = self
            .payload
            .entries
            .iter()
            .position(|e| e.id == id)
            .ok_or(VaultError::EntryNotFound)?;
        self.dirty = true;
        Ok(DeletedEntry(self.payload.entries.remove(index)))
    }

    /// Puts a deleted entry back with all its fields and original times (US-08 AC 3).
    /// If its group was deleted in the meantime, it goes to the default group.
    pub fn restore_entry(&mut self, deleted: DeletedEntry) {
        let mut entry = deleted.0.clone();
        if self.group(entry.group_id).is_err() {
            entry.group_id = self.payload.default_group_id;
        }
        if self.entry(entry.id).is_err() {
            self.payload.entries.push(entry);
            self.dirty = true;
        }
    }

    /// Turns favorite on or off (US-13). Does not change the modified time.
    pub fn set_favorite(&mut self, id: Uuid, favorite: bool) -> Result<bool, VaultError> {
        let e = self.entry_mut(id)?;
        if e.favorite == favorite {
            return Ok(false);
        }
        e.favorite = favorite;
        self.dirty = true;
        Ok(true)
    }

    // ----- Groups ----------------------------------------------------------

    /// The default group first, then the others A–Z, each with its entry count (TD-04).
    pub fn groups(&self) -> Vec<GroupInfo> {
        let default = self.payload.default_group_id;
        let mut groups: Vec<GroupInfo> = self
            .payload
            .groups
            .iter()
            .map(|g| GroupInfo {
                id: g.id,
                name: g.name.clone(),
                entry_count: self
                    .payload
                    .entries
                    .iter()
                    .filter(|e| e.group_id == g.id)
                    .count(),
                is_default: g.id == default,
            })
            .collect();
        groups.sort_by(|a, b| match (a.is_default, b.is_default) {
            (true, false) => Ordering::Less,
            (false, true) => Ordering::Greater,
            _ => a
                .name
                .to_lowercase()
                .cmp(&b.name.to_lowercase())
                .then_with(|| a.name.cmp(&b.name)),
        });
        groups
    }

    /// Adds a group (US-12 AC 3). Name rules: trimmed, 1–64 characters, unique ignoring case.
    pub fn add_group(&mut self, name: &str) -> Result<Uuid, VaultError> {
        let name = self.valid_group_name(name, None)?;
        let id = Uuid::new_v4();
        self.payload.groups.push(Group { id, name });
        self.dirty = true;
        Ok(id)
    }

    /// Renames a group, including the default group (TD-04).
    pub fn rename_group(&mut self, id: Uuid, name: &str) -> Result<bool, VaultError> {
        self.group(id)?;
        let name = self.valid_group_name(name, Some(id))?;
        let group = self
            .payload
            .groups
            .iter_mut()
            .find(|g| g.id == id)
            .expect("checked above");
        if group.name == name {
            return Ok(false);
        }
        group.name = name;
        self.dirty = true;
        Ok(true)
    }

    /// Deletes a group and moves its entries to the default group (US-12 AC 5).
    /// Returns how many entries were moved. The default group cannot be deleted.
    pub fn delete_group(&mut self, id: Uuid) -> Result<usize, VaultError> {
        self.group(id)?;
        let default = self.payload.default_group_id;
        if id == default {
            return Err(VaultError::CannotDeleteDefaultGroup);
        }
        let mut moved = 0;
        for e in self.payload.entries.iter_mut().filter(|e| e.group_id == id) {
            e.group_id = default;
            moved += 1;
        }
        self.payload.groups.retain(|g| g.id != id);
        self.dirty = true;
        Ok(moved)
    }

    // ----- Recovery and reload (TD-02, US-17) --------------------------------

    /// Restores a recovery copy (TD-02 "Restore"). The data is marked unsaved, so the
    /// next normal save writes it to the vault file.
    pub fn restore(&mut self, version: DecryptedVersion) {
        self.payload = version.payload;
        self.dirty = true;
    }

    /// Replaces the data with a newer vault file that was changed outside FevLock
    /// (US-17 AC 7 "Reload"). The app continues from that file's version.
    pub fn reload(&mut self, version: DecryptedVersion) {
        self.payload = version.payload;
        self.last_nonce = version.header.nonce;
        self.dirty = false;
    }

    // ----- Helpers -----------------------------------------------------------

    fn entry(&self, id: Uuid) -> Result<&Entry, VaultError> {
        self.payload
            .entries
            .iter()
            .find(|e| e.id == id)
            .ok_or(VaultError::EntryNotFound)
    }

    fn entry_mut(&mut self, id: Uuid) -> Result<&mut Entry, VaultError> {
        self.payload
            .entries
            .iter_mut()
            .find(|e| e.id == id)
            .ok_or(VaultError::EntryNotFound)
    }

    fn group(&self, id: Uuid) -> Result<&Group, VaultError> {
        self.payload
            .groups
            .iter()
            .find(|g| g.id == id)
            .ok_or(VaultError::GroupNotFound)
    }

    fn valid_group_name(&self, name: &str, except: Option<Uuid>) -> Result<String, VaultError> {
        let name = name.trim();
        if name.is_empty() {
            return Err(VaultError::GroupNameEmpty);
        }
        if name.chars().count() > GROUP_NAME_MAX_CHARS {
            return Err(VaultError::GroupNameTooLong);
        }
        let lower = name.to_lowercase();
        let taken = self
            .payload
            .groups
            .iter()
            .any(|g| Some(g.id) != except && g.name.to_lowercase() == lower);
        if taken {
            return Err(VaultError::GroupNameTaken);
        }
        Ok(name.to_owned())
    }
}

fn valid_title(title: &str) -> Result<String, VaultError> {
    let title = title.trim();
    if title.is_empty() {
        return Err(VaultError::TitleRequired);
    }
    Ok(title.to_owned())
}

pub(crate) fn summary_of(e: &Entry) -> EntrySummary {
    EntrySummary {
        id: e.id,
        group_id: e.group_id,
        title: e.title.clone(),
        username: e.username.expose().to_owned(),
        domain: domain_of(&e.url),
        favorite: e.favorite,
        modified: e.modified,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::format::create;

    fn pw(s: &str) -> SecretString {
        SecretString::from(s.to_owned())
    }

    fn vault() -> UnlockedVault {
        let mut v = create("Personal", &pw("master"), KdfParams::MINIMUM);
        v.dirty = false;
        v
    }

    fn add(v: &mut UnlockedVault, title: &str, password: &str) -> Uuid {
        v.add_entry(NewEntry {
            title: title.into(),
            username: format!("{title}@mail.com"),
            password: Some(pw(password)),
            url: format!("https://{}.com/login", title.to_lowercase()),
            ..NewEntry::default()
        })
        .unwrap()
    }

    fn unchanged_update(v: &UnlockedVault, id: Uuid) -> EntryUpdate {
        let d = v.detail(id).unwrap();
        EntryUpdate {
            group_id: d.summary.group_id,
            title: d.summary.title,
            username: d.summary.username,
            password: PasswordUpdate::Unchanged,
            url: d.url,
            notes: d.notes,
        }
    }

    #[test]
    fn new_vault_has_general_default_group() {
        let v = vault();
        let groups = v.groups();
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0].name, "General");
        assert!(groups[0].is_default);
    }

    #[test]
    fn add_and_list_sorted_ignoring_case() {
        let mut v = vault();
        add(&mut v, "netflix", "a");
        add(&mut v, "GitHub", "b");
        add(&mut v, "amazon", "c");
        assert!(v.is_dirty());
        let titles: Vec<_> = v
            .summaries(View::All)
            .into_iter()
            .map(|s| s.title)
            .collect();
        assert_eq!(titles, ["amazon", "GitHub", "netflix"]);
        let s = &v.summaries(View::All)[1];
        assert_eq!(s.domain, "github.com");
        assert_eq!(s.username, "GitHub@mail.com");
    }

    #[test]
    fn add_sets_times_and_requires_title() {
        let mut v = vault();
        let id = add(&mut v, "GitHub", "x");
        let d = v.detail(id).unwrap();
        assert_eq!(d.created, d.summary.modified);
        assert!(d.has_password);
        let err = v.add_entry(NewEntry {
            title: "   ".into(),
            ..NewEntry::default()
        });
        assert_eq!(err.unwrap_err(), VaultError::TitleRequired);
        let unknown_group = v.add_entry(NewEntry {
            title: "x".into(),
            group_id: Some(Uuid::new_v4()),
            ..NewEntry::default()
        });
        assert_eq!(unknown_group.unwrap_err(), VaultError::GroupNotFound);
    }

    #[test]
    fn detail_never_contains_password() {
        let mut v = vault();
        let id = add(&mut v, "Bank", "TOP-SECRET-PW");
        let json = serde_json::to_string(&v.detail(id).unwrap()).unwrap();
        assert!(!json.contains("TOP-SECRET-PW"));
        assert!(json.contains("\"hasPassword\":true"));
        let list = serde_json::to_string(&v.summaries(View::All)).unwrap();
        assert!(!list.contains("TOP-SECRET-PW"));
        assert_eq!(
            v.reveal_password(id).unwrap().expose_secret(),
            "TOP-SECRET-PW"
        );
        assert_eq!(
            v.password_for_copy(id).unwrap().expose_secret(),
            "TOP-SECRET-PW"
        );
        assert_eq!(
            v.username_for_copy(id).unwrap().expose_secret(),
            "Bank@mail.com"
        );
    }

    #[test]
    fn update_unchanged_keeps_password_and_time() {
        let mut v = vault();
        let id = add(&mut v, "GitHub", "keep-me");
        v.dirty = false;
        let before = v.detail(id).unwrap().summary.modified;
        assert!(!v.update_entry(id, unchanged_update(&v, id)).unwrap());
        assert!(!v.is_dirty());
        assert_eq!(v.detail(id).unwrap().summary.modified, before);
        assert_eq!(v.reveal_password(id).unwrap().expose_secret(), "keep-me");

        // Setting the same value is not a change either.
        let mut same = unchanged_update(&v, id);
        same.password = PasswordUpdate::Set(pw("keep-me"));
        assert!(!v.update_entry(id, same).unwrap());
    }

    #[test]
    fn update_changes_fields() {
        let mut v = vault();
        let id = add(&mut v, "GitHub", "old");
        let work = v.add_group("Work").unwrap();
        let mut u = unchanged_update(&v, id);
        u.title = "GitHub (work)".into();
        u.group_id = work;
        u.password = PasswordUpdate::Set(pw("new"));
        assert!(v.update_entry(id, u).unwrap());
        let d = v.detail(id).unwrap();
        assert_eq!(d.summary.title, "GitHub (work)");
        assert_eq!(d.summary.group_id, work);
        assert!(d.summary.modified >= d.created);
        assert_eq!(v.reveal_password(id).unwrap().expose_secret(), "new");
    }

    #[test]
    fn update_with_empty_password_clears_it() {
        let mut v = vault();
        let id = add(&mut v, "GitHub", "old");
        let mut u = unchanged_update(&v, id);
        u.password = PasswordUpdate::Set(pw(""));
        assert!(v.update_entry(id, u).unwrap());
        assert!(!v.detail(id).unwrap().has_password);
    }

    #[test]
    fn update_validates() {
        let mut v = vault();
        let id = add(&mut v, "GitHub", "x");
        let mut u = unchanged_update(&v, id);
        u.title = " ".into();
        assert_eq!(
            v.update_entry(id, u).unwrap_err(),
            VaultError::TitleRequired
        );
        let mut u = unchanged_update(&v, id);
        u.group_id = Uuid::new_v4();
        assert_eq!(
            v.update_entry(id, u).unwrap_err(),
            VaultError::GroupNotFound
        );
        let u = unchanged_update(&v, id);
        assert_eq!(
            v.update_entry(Uuid::new_v4(), u).unwrap_err(),
            VaultError::EntryNotFound
        );
    }

    #[test]
    fn delete_and_undo_keeps_everything() {
        let mut v = vault();
        let id = add(&mut v, "GitHub", "pw");
        v.set_favorite(id, true).unwrap();
        let before = v.detail(id).unwrap();
        let deleted = v.delete_entry(id).unwrap();
        assert_eq!(v.entry_count(), 0);
        assert_eq!(v.detail(id).unwrap_err(), VaultError::EntryNotFound);
        v.restore_entry(deleted);
        assert_eq!(v.detail(id).unwrap(), before);
        assert_eq!(v.reveal_password(id).unwrap().expose_secret(), "pw");
    }

    #[test]
    fn undo_into_deleted_group_goes_to_default() {
        let mut v = vault();
        let work = v.add_group("Work").unwrap();
        let id = v
            .add_entry(NewEntry {
                title: "x".into(),
                group_id: Some(work),
                ..NewEntry::default()
            })
            .unwrap();
        let deleted = v.delete_entry(id).unwrap();
        v.delete_group(work).unwrap();
        v.restore_entry(deleted);
        assert_eq!(v.detail(id).unwrap().summary.group_id, v.default_group_id());
    }

    #[test]
    fn move_entry_to_another_group() {
        let mut v = vault();
        let a = add(&mut v, "A", "1");
        let work = v.add_group("Work").unwrap();
        v.dirty = false;
        let before = v.detail(a).unwrap().summary.modified;

        assert!(!v.move_entry(a, v.default_group_id()).unwrap());
        assert!(!v.is_dirty(), "same group: no change");
        assert!(v.move_entry(a, work).unwrap());
        assert!(v.is_dirty());
        let moved = v.detail(a).unwrap().summary;
        assert_eq!(moved.group_id, work);
        assert!(moved.modified >= before);
        assert_eq!(v.summaries(View::Group(work)).len(), 1);

        assert_eq!(
            v.move_entry(a, Uuid::new_v4()).unwrap_err(),
            VaultError::GroupNotFound
        );
        assert_eq!(
            v.move_entry(Uuid::new_v4(), work).unwrap_err(),
            VaultError::EntryNotFound
        );
    }

    #[test]
    fn favorites() {
        let mut v = vault();
        let a = add(&mut v, "A", "1");
        add(&mut v, "B", "2");
        v.dirty = false;
        assert!(v.set_favorite(a, true).unwrap());
        assert!(v.is_dirty());
        assert!(!v.set_favorite(a, true).unwrap());
        let favs = v.summaries(View::Favorites);
        assert_eq!(favs.len(), 1);
        assert_eq!(favs[0].id, a);
        assert_eq!(v.favorite_count(), 1);
        v.set_favorite(a, false).unwrap();
        assert_eq!(v.favorite_count(), 0);
    }

    #[test]
    fn group_name_rules() {
        let mut v = vault();
        let work = v.add_group("Work").unwrap();
        assert_eq!(
            v.add_group(" work ").unwrap_err(),
            VaultError::GroupNameTaken
        );
        assert_eq!(
            v.add_group("GENERAL").unwrap_err(),
            VaultError::GroupNameTaken
        );
        assert_eq!(v.add_group("   ").unwrap_err(), VaultError::GroupNameEmpty);
        assert_eq!(
            v.add_group(&"x".repeat(65)).unwrap_err(),
            VaultError::GroupNameTooLong
        );
        assert!(
            v.add_group(&"ä".repeat(64)).is_ok(),
            "64 characters, not bytes"
        );
        // Renaming a group to a different case of its own name is fine.
        assert!(v.rename_group(work, "WORK").unwrap());
        assert!(!v.rename_group(work, " WORK ").unwrap());
        assert_eq!(
            v.rename_group(work, "general").unwrap_err(),
            VaultError::GroupNameTaken
        );
    }

    #[test]
    fn default_group_can_be_renamed_not_deleted() {
        let mut v = vault();
        let default = v.default_group_id();
        assert!(v.rename_group(default, "Personal stuff").unwrap());
        assert_eq!(v.groups()[0].name, "Personal stuff");
        assert_eq!(
            v.delete_group(default).unwrap_err(),
            VaultError::CannotDeleteDefaultGroup
        );
    }

    #[test]
    fn delete_group_moves_entries_to_default() {
        let mut v = vault();
        let banking = v.add_group("Banking").unwrap();
        for t in ["A", "B"] {
            v.add_entry(NewEntry {
                title: t.into(),
                group_id: Some(banking),
                ..NewEntry::default()
            })
            .unwrap();
        }
        assert_eq!(v.summaries(View::Group(banking)).len(), 2);
        assert_eq!(v.delete_group(banking).unwrap(), 2);
        assert_eq!(v.summaries(View::Group(v.default_group_id())).len(), 2);
        assert_eq!(
            v.delete_group(banking).unwrap_err(),
            VaultError::GroupNotFound
        );
    }

    #[test]
    fn groups_sorted_default_first_with_counts() {
        let mut v = vault();
        v.rename_group(v.default_group_id(), "Zeta").unwrap();
        let work = v.add_group("work").unwrap();
        v.add_group("Banking").unwrap();
        v.add_entry(NewEntry {
            title: "x".into(),
            group_id: Some(work),
            ..NewEntry::default()
        })
        .unwrap();
        let g = v.groups();
        let names: Vec<_> = g.iter().map(|g| g.name.as_str()).collect();
        assert_eq!(names, ["Zeta", "Banking", "work"]);
        assert_eq!(g[2].entry_count, 1);
    }

    #[test]
    fn debug_output_has_no_secrets() {
        let mut v = vault();
        let id = add(&mut v, "Bank", "DEBUG-LEAK-CHECK");
        v.update_entry(id, {
            let mut u = unchanged_update(&v, id);
            u.notes = "NOTES-LEAK-CHECK".into();
            u
        })
        .unwrap();
        let deleted = v.delete_entry(id).unwrap();
        for text in [
            format!("{v:?}"),
            format!("{deleted:?}"),
            format!("{:?}", v.payload),
        ] {
            assert!(!text.contains("DEBUG-LEAK-CHECK"), "{text}");
            assert!(!text.contains("NOTES-LEAK-CHECK"), "{text}");
        }
    }
}
