//! Key derivation (Argon2id) and authenticated encryption (XChaCha20-Poly1305), TD-01.

use argon2::{Algorithm, Argon2, Params, Version};
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use rand::RngCore;
use rand::rngs::OsRng;
use secrecy::{ExposeSecret, ExposeSecretMut, SecretBox};
use zeroize::Zeroizing;

use crate::error::OpenError;
use crate::header::{KdfParams, NONCE_LEN, Nonce, SALT_LEN, Salt};

pub const KEY_LEN: usize = 32;

/// The 32-byte key derived from the master password. Wiped on drop, never printed.
pub struct Key(SecretBox<[u8; KEY_LEN]>);

impl std::fmt::Debug for Key {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Key([redacted])")
    }
}

impl Key {
    fn bytes(&self) -> &[u8; KEY_LEN] {
        self.0.expose_secret()
    }
}

/// Derives the key with Argon2id. This is slow by design: run it off the UI thread.
/// `params` must already be checked with [`KdfParams::is_within_limits`].
pub fn derive_key(password: &[u8], salt: &Salt, params: KdfParams) -> Result<Key, OpenError> {
    let argon_params = Params::new(
        params.memory_kib,
        params.iterations,
        params.parallelism,
        Some(KEY_LEN),
    )
    .map_err(|_| OpenError::NotAVault)?;
    let argon = Argon2::new(Algorithm::Argon2id, Version::V0x13, argon_params);
    let mut key = SecretBox::new(Box::new([0u8; KEY_LEN]));
    argon
        .hash_password_into(password, salt, key.expose_secret_mut())
        .map_err(|_| OpenError::NotAVault)?;
    Ok(Key(key))
}

/// Encrypts `plaintext`, authenticating `header` as associated data.
pub fn seal(key: &Key, nonce: &Nonce, header: &[u8], plaintext: &[u8]) -> Vec<u8> {
    let cipher = XChaCha20Poly1305::new(key.bytes().into());
    cipher
        .encrypt(
            XNonce::from_slice(nonce),
            Payload {
                msg: plaintext,
                aad: header,
            },
        )
        // Only fails for inputs larger than the cipher's limit (~256 GiB).
        .expect("vault payload is far below the XChaCha20-Poly1305 size limit")
}

/// Decrypts and checks the tag. Any failure means wrong key or a changed file.
pub fn open(
    key: &Key,
    nonce: &Nonce,
    header: &[u8],
    ciphertext: &[u8],
) -> Result<Zeroizing<Vec<u8>>, OpenError> {
    let cipher = XChaCha20Poly1305::new(key.bytes().into());
    cipher
        .decrypt(
            XNonce::from_slice(nonce),
            Payload {
                msg: ciphertext,
                aad: header,
            },
        )
        .map(Zeroizing::new)
        .map_err(|_| OpenError::WrongPassword)
}

pub fn random_nonce() -> Nonce {
    let mut n = [0u8; NONCE_LEN];
    OsRng.fill_bytes(&mut n);
    n
}

pub fn random_salt() -> Salt {
    let mut s = [0u8; SALT_LEN];
    OsRng.fill_bytes(&mut s);
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seal_open_round_trip() {
        let key = derive_key(b"correct horse", &[1; SALT_LEN], KdfParams::MINIMUM).unwrap();
        let nonce = random_nonce();
        let ct = seal(&key, &nonce, b"hdr", b"hello");
        assert_eq!(
            open(&key, &nonce, b"hdr", &ct).unwrap().as_slice(),
            b"hello"
        );
        assert_eq!(
            open(&key, &nonce, b"HDR", &ct),
            Err(OpenError::WrongPassword)
        );
    }

    #[test]
    fn different_password_or_salt_gives_different_key() {
        let a = derive_key(b"a", &[1; SALT_LEN], KdfParams::MINIMUM).unwrap();
        let b = derive_key(b"b", &[1; SALT_LEN], KdfParams::MINIMUM).unwrap();
        let c = derive_key(b"a", &[2; SALT_LEN], KdfParams::MINIMUM).unwrap();
        assert_ne!(a.bytes(), b.bytes());
        assert_ne!(a.bytes(), c.bytes());
    }

    #[test]
    fn nonces_are_random() {
        assert_ne!(random_nonce(), random_nonce());
        assert_ne!(random_salt(), random_salt());
    }

    #[test]
    fn key_debug_is_redacted() {
        let k = derive_key(b"x", &[1; SALT_LEN], KdfParams::MINIMUM).unwrap();
        assert_eq!(format!("{k:?}"), "Key([redacted])");
    }
}
