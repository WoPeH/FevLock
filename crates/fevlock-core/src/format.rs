//! Creating, opening and sealing vault files in memory (TD-01, TD-02 step 1).
//! Writing to disk lives in `store` (desktop) or in the Android plugin (SAF).

use secrecy::{ExposeSecret, SecretString};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::crypto::{self, Key};
use crate::error::OpenError;
use crate::header::{HEADER_LEN, Header, KdfParams, NO_PARENT, Nonce};
use crate::payload::Payload;
use crate::vault::UnlockedVault;

/// Encrypted bytes ready to be written, plus the header they carry.
/// After a successful write, pass it to [`UnlockedVault::mark_saved`].
#[derive(Debug)]
pub struct PendingSave {
    pub header: Header,
    pub bytes: Vec<u8>,
}

/// Parses and checks only the header. Use it for the change check (TD-02 step 2).
pub fn check_header(bytes: &[u8]) -> Result<Header, OpenError> {
    Header::decode(bytes)
}

/// Creates a new, empty vault in memory (US-01). It is not on disk until saved
/// with `store::save_new` (or the Android equivalent).
pub fn create(name: &str, master_password: &SecretString, kdf: KdfParams) -> UnlockedVault {
    assert!(
        kdf.is_within_limits(),
        "KDF params must be within the safe limits"
    );
    let salt = crypto::random_salt();
    let key = crypto::derive_key(master_password.expose_secret().as_bytes(), &salt, kdf)
        .expect("params within limits are valid for Argon2");
    let mut vault = UnlockedVault {
        key,
        vault_id: Uuid::new_v4(),
        kdf,
        salt,
        last_nonce: NO_PARENT,
        payload: Payload::new(name, OffsetDateTime::now_utc()),
        dirty: true,
    };
    vault.payload.repair();
    vault
}

/// Opens a vault file with the master password (US-02). Slow (Argon2): run it
/// off the UI thread. The bytes are never changed.
pub fn open(bytes: &[u8], master_password: &SecretString) -> Result<UnlockedVault, OpenError> {
    let header = Header::decode(bytes)?;
    let key = crypto::derive_key(
        master_password.expose_secret().as_bytes(),
        &header.salt,
        header.kdf,
    )?;
    let mut payload = decrypt_payload(bytes, &header, &key)?;
    let repaired = payload.repair();
    Ok(UnlockedVault {
        key,
        vault_id: header.vault_id,
        kdf: header.kdf,
        salt: header.salt,
        last_nonce: header.nonce,
        payload,
        dirty: repaired,
    })
}

/// A version of the vault decrypted with an existing key (a recovery copy, or the
/// vault file after an outside change). No Argon2 run.
#[derive(Debug)]
pub struct DecryptedVersion {
    pub header: Header,
    pub payload: Payload,
}

/// Decrypts another file of the same vault with the key already in memory.
/// Works only if it uses the same salt and KDF params (same master password);
/// otherwise it returns `WrongPassword`.
pub fn open_with_key(bytes: &[u8], vault: &UnlockedVault) -> Result<DecryptedVersion, OpenError> {
    let header = Header::decode(bytes)?;
    if header.salt != vault.salt || header.kdf != vault.kdf {
        return Err(OpenError::WrongPassword);
    }
    let mut payload = decrypt_payload(bytes, &header, &vault.key)?;
    payload.repair();
    Ok(DecryptedVersion { header, payload })
}

fn decrypt_payload(bytes: &[u8], header: &Header, key: &Key) -> Result<Payload, OpenError> {
    let (header_bytes, body) = bytes.split_at(HEADER_LEN);
    let json = crypto::open(key, &header.nonce, header_bytes, body)?;
    Payload::from_json(&json)
}

impl UnlockedVault {
    /// Encrypts the whole vault for the next save (TD-02 step 1): a new nonce,
    /// `parent nonce` = the version on disk, `saved_at` = now.
    pub fn prepare_save(&mut self) -> PendingSave {
        self.seal_with(self.vault_id, self.last_nonce)
    }

    /// Encrypts the vault as a **copy** (TD-02 "Copies"): a new vault id and no parent.
    pub fn prepare_copy(&mut self) -> PendingSave {
        self.seal_with(Uuid::new_v4(), NO_PARENT)
    }

    /// Call after the bytes of `saved` were written safely. The app then continues
    /// with that file (for a copy: the copy's id).
    pub fn mark_saved(&mut self, saved: &PendingSave) {
        self.vault_id = saved.header.vault_id;
        self.last_nonce = saved.header.nonce;
        self.dirty = false;
    }

    /// The nonce of the version FevLock last read or wrote (for the change check).
    pub fn last_nonce(&self) -> &Nonce {
        &self.last_nonce
    }

    fn seal_with(&mut self, vault_id: Uuid, parent_nonce: Nonce) -> PendingSave {
        self.payload.saved_at = OffsetDateTime::now_utc();
        let header = Header {
            vault_id,
            kdf: self.kdf,
            salt: self.salt,
            nonce: crypto::random_nonce(),
            parent_nonce,
        };
        let header_bytes = header.encode();
        let json = self.payload.to_json();
        let ciphertext = crypto::seal(&self.key, &header.nonce, &header_bytes, &json);
        let mut bytes = Vec::with_capacity(HEADER_LEN + ciphertext.len());
        bytes.extend_from_slice(&header_bytes);
        bytes.extend_from_slice(&ciphertext);
        PendingSave { header, bytes }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::NewEntry;

    fn pw(s: &str) -> SecretString {
        SecretString::from(s.to_owned())
    }

    #[test]
    fn create_seal_open_round_trip() {
        let mut v = create("Personal", &pw("master-pass"), KdfParams::MINIMUM);
        v.add_entry(NewEntry {
            title: "GitHub".into(),
            password: Some(pw("gh-secret")),
            ..NewEntry::default()
        })
        .unwrap();
        let saved = v.prepare_save();
        assert_eq!(saved.header.parent_nonce, NO_PARENT);
        v.mark_saved(&saved);
        assert!(!v.is_dirty());

        let opened = open(&saved.bytes, &pw("master-pass")).unwrap();
        assert_eq!(opened.payload, v.payload);
        assert_eq!(opened.vault_id(), v.vault_id());
        assert_eq!(opened.last_nonce(), &saved.header.nonce);
        assert!(!opened.is_dirty());
    }

    #[test]
    fn wrong_password() {
        let mut v = create("V", &pw("right-password"), KdfParams::MINIMUM);
        let saved = v.prepare_save();
        assert_eq!(
            open(&saved.bytes, &pw("wrong-password")).unwrap_err(),
            OpenError::WrongPassword
        );
    }

    #[test]
    fn changed_header_byte_looks_like_wrong_password() {
        let mut v = create("V", &pw("right-password"), KdfParams::MINIMUM);
        let saved = v.prepare_save();
        // Flip a byte in the vault id and one in the parent nonce: both are authenticated.
        for at in [12, 100] {
            let mut b = saved.bytes.clone();
            b[at] ^= 0x01;
            assert_eq!(
                open(&b, &pw("right-password")).unwrap_err(),
                OpenError::WrongPassword
            );
        }
    }

    #[test]
    fn plaintext_not_in_file() {
        let mut v = create("V", &pw("master"), KdfParams::MINIMUM);
        v.add_entry(NewEntry {
            title: "Bank".into(),
            password: Some(pw("UNIQUE-PLAINTEXT-123")),
            ..NewEntry::default()
        })
        .unwrap();
        let saved = v.prepare_save();
        let needle = b"UNIQUE-PLAINTEXT-123";
        assert!(!saved.bytes.windows(needle.len()).any(|w| w == needle));
    }

    #[test]
    fn every_save_has_a_new_nonce_and_links_parent() {
        let mut v = create("V", &pw("master"), KdfParams::MINIMUM);
        let first = v.prepare_save();
        v.mark_saved(&first);
        let second = v.prepare_save();
        assert_ne!(first.header.nonce, second.header.nonce);
        assert_eq!(second.header.parent_nonce, first.header.nonce);
        assert_eq!(second.header.vault_id, first.header.vault_id);
    }

    #[test]
    fn copy_has_new_id_and_no_parent() {
        let mut v = create("V", &pw("master"), KdfParams::MINIMUM);
        let first = v.prepare_save();
        v.mark_saved(&first);
        let copy = v.prepare_copy();
        assert_ne!(copy.header.vault_id, first.header.vault_id);
        assert_eq!(copy.header.parent_nonce, NO_PARENT);
        v.mark_saved(&copy);
        assert_eq!(v.vault_id(), copy.header.vault_id);
    }

    #[test]
    fn open_with_key_uses_existing_key() {
        let mut v = create("V", &pw("master"), KdfParams::MINIMUM);
        let first = v.prepare_save();
        v.mark_saved(&first);
        v.add_entry(NewEntry {
            title: "New".into(),
            ..NewEntry::default()
        })
        .unwrap();
        let next = v.prepare_save();
        let version = open_with_key(&next.bytes, &v).unwrap();
        assert_eq!(version.payload.entries.len(), 1);

        let other = create("V", &pw("other"), KdfParams::MINIMUM).prepare_save();
        assert_eq!(
            open_with_key(&other.bytes, &v).unwrap_err(),
            OpenError::WrongPassword
        );
    }
}
