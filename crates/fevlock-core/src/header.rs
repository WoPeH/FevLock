//! The plain (but authenticated) vault file header (TD-01).
//!
//! Version 1 layout, little-endian, 120 bytes:
//!
//! | Offset | Size | Field |
//! |-------:|-----:|-------|
//! | 0   | 8  | magic `FEVLOCK\0` |
//! | 8   | 2  | format version (u16) |
//! | 10  | 16 | vault id (UUID) |
//! | 26  | 1  | KDF id (1 = Argon2id) |
//! | 27  | 4  | KDF memory in KiB (u32) |
//! | 31  | 4  | KDF iterations (u32) |
//! | 35  | 4  | KDF parallelism (u32) |
//! | 39  | 32 | salt |
//! | 71  | 1  | cipher id (1 = XChaCha20-Poly1305) |
//! | 72  | 24 | nonce |
//! | 96  | 24 | parent nonce (all zeros for the first save) |

use uuid::Uuid;

use crate::error::OpenError;

pub const MAGIC: [u8; 8] = *b"FEVLOCK\0";
pub const FORMAT_VERSION: u16 = 1;
pub const HEADER_LEN: usize = 120;
pub const SALT_LEN: usize = 32;
pub const NONCE_LEN: usize = 24;

pub const KDF_ARGON2ID: u8 = 1;
pub const CIPHER_XCHACHA20_POLY1305: u8 = 1;

pub type Nonce = [u8; NONCE_LEN];
pub type Salt = [u8; SALT_LEN];

/// The nonce value meaning "no parent" (first save, or a copy).
pub const NO_PARENT: Nonce = [0u8; NONCE_LEN];

/// Argon2id parameters stored in the header.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct KdfParams {
    pub memory_kib: u32,
    pub iterations: u32,
    pub parallelism: u32,
}

impl KdfParams {
    /// Defaults for new vaults (spike S1, technical-decisions.md): about 0.2 s to unlock on
    /// a Galaxy S23 FE. One lane: the `argon2` crate runs lanes one after another, so more
    /// lanes only add time. Vaults made with other params keep them (they are in the header).
    pub const DEFAULT: KdfParams = KdfParams {
        memory_kib: 64 * 1024,
        iterations: 3,
        parallelism: 1,
    };
    /// OWASP alternative: 46 MiB, t=1, p=1.
    pub const OWASP_46M: KdfParams = KdfParams {
        memory_kib: 46 * 1024,
        iterations: 1,
        parallelism: 1,
    };
    /// OWASP alternative: 19 MiB, t=2, p=1.
    pub const OWASP_19M: KdfParams = KdfParams {
        memory_kib: 19 * 1024,
        iterations: 2,
        parallelism: 1,
    };
    /// The cheapest params a file may use (8 MiB, t=1, p=1). Only for tests.
    pub const MINIMUM: KdfParams = KdfParams {
        memory_kib: MIN_MEMORY_KIB,
        iterations: 1,
        parallelism: 1,
    };

    /// Safe limits (TD-01). A file outside them is rejected before any Argon2 work,
    /// so a crafted file cannot freeze the app or use all its memory.
    pub fn is_within_limits(&self) -> bool {
        (MIN_MEMORY_KIB..=MAX_MEMORY_KIB).contains(&self.memory_kib)
            && (1..=10).contains(&self.iterations)
            && (1..=8).contains(&self.parallelism)
    }
}

const MIN_MEMORY_KIB: u32 = 8 * 1024;
const MAX_MEMORY_KIB: u32 = 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Header {
    pub vault_id: Uuid,
    pub kdf: KdfParams,
    pub salt: Salt,
    pub nonce: Nonce,
    pub parent_nonce: Nonce,
}

impl Header {
    pub fn encode(&self) -> [u8; HEADER_LEN] {
        let mut out = [0u8; HEADER_LEN];
        out[0..8].copy_from_slice(&MAGIC);
        out[8..10].copy_from_slice(&FORMAT_VERSION.to_le_bytes());
        out[10..26].copy_from_slice(self.vault_id.as_bytes());
        out[26] = KDF_ARGON2ID;
        out[27..31].copy_from_slice(&self.kdf.memory_kib.to_le_bytes());
        out[31..35].copy_from_slice(&self.kdf.iterations.to_le_bytes());
        out[35..39].copy_from_slice(&self.kdf.parallelism.to_le_bytes());
        out[39..71].copy_from_slice(&self.salt);
        out[71] = CIPHER_XCHACHA20_POLY1305;
        out[72..96].copy_from_slice(&self.nonce);
        out[96..120].copy_from_slice(&self.parent_nonce);
        out
    }

    /// Parses and checks a header, in the order given in TD-01.
    /// `bytes` may be the whole file; only the first [`HEADER_LEN`] bytes are read.
    pub fn decode(bytes: &[u8]) -> Result<Header, OpenError> {
        if bytes.len() < 10 || bytes[0..8] != MAGIC {
            return Err(OpenError::NotAVault);
        }
        let version = u16::from_le_bytes([bytes[8], bytes[9]]);
        if version == 0 {
            return Err(OpenError::NotAVault);
        }
        if version > FORMAT_VERSION {
            return Err(OpenError::NewerVersion);
        }
        if bytes.len() < HEADER_LEN {
            return Err(OpenError::NotAVault);
        }
        if bytes[26] != KDF_ARGON2ID || bytes[71] != CIPHER_XCHACHA20_POLY1305 {
            return Err(OpenError::UnsupportedSettings);
        }
        let u32_at = |at: usize| u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap());
        let kdf = KdfParams {
            memory_kib: u32_at(27),
            iterations: u32_at(31),
            parallelism: u32_at(35),
        };
        if !kdf.is_within_limits() {
            return Err(OpenError::NotAVault);
        }
        Ok(Header {
            vault_id: Uuid::from_bytes(bytes[10..26].try_into().unwrap()),
            kdf,
            salt: bytes[39..71].try_into().unwrap(),
            nonce: bytes[72..96].try_into().unwrap(),
            parent_nonce: bytes[96..120].try_into().unwrap(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Header {
        Header {
            vault_id: Uuid::new_v4(),
            kdf: KdfParams::DEFAULT,
            salt: [7; SALT_LEN],
            nonce: [9; NONCE_LEN],
            parent_nonce: [3; NONCE_LEN],
        }
    }

    #[test]
    fn round_trip() {
        let h = sample();
        let bytes = h.encode();
        assert_eq!(&bytes[0..8], b"FEVLOCK\0");
        assert_eq!(Header::decode(&bytes).unwrap(), h);
    }

    #[test]
    fn bad_magic() {
        let mut b = sample().encode();
        b[0] = b'X';
        assert_eq!(Header::decode(&b), Err(OpenError::NotAVault));
        assert_eq!(Header::decode(b"hello"), Err(OpenError::NotAVault));
        assert_eq!(Header::decode(&[]), Err(OpenError::NotAVault));
    }

    #[test]
    fn version_checks() {
        let mut b = sample().encode();
        b[8..10].copy_from_slice(&2u16.to_le_bytes());
        assert_eq!(Header::decode(&b), Err(OpenError::NewerVersion));
        b[8..10].copy_from_slice(&0u16.to_le_bytes());
        assert_eq!(Header::decode(&b), Err(OpenError::NotAVault));
    }

    #[test]
    fn newer_version_reported_even_if_short() {
        // A future header may be laid out differently; only magic + version are read.
        let mut b = MAGIC.to_vec();
        b.extend_from_slice(&7u16.to_le_bytes());
        assert_eq!(Header::decode(&b), Err(OpenError::NewerVersion));
    }

    #[test]
    fn truncated() {
        let b = sample().encode();
        assert_eq!(
            Header::decode(&b[..HEADER_LEN - 1]),
            Err(OpenError::NotAVault)
        );
    }

    #[test]
    fn unknown_ids() {
        let mut b = sample().encode();
        b[26] = 9;
        assert_eq!(Header::decode(&b), Err(OpenError::UnsupportedSettings));
        let mut b = sample().encode();
        b[71] = 2;
        assert_eq!(Header::decode(&b), Err(OpenError::UnsupportedSettings));
    }

    #[test]
    fn kdf_limits() {
        let with = |kdf: KdfParams| {
            let mut h = sample();
            h.kdf = kdf;
            Header::decode(&h.encode())
        };
        let d = KdfParams::DEFAULT;
        assert_eq!(
            with(KdfParams {
                memory_kib: MAX_MEMORY_KIB + 1,
                ..d
            }),
            Err(OpenError::NotAVault)
        );
        assert_eq!(
            with(KdfParams {
                memory_kib: MIN_MEMORY_KIB - 1,
                ..d
            }),
            Err(OpenError::NotAVault)
        );
        assert_eq!(
            with(KdfParams {
                iterations: 11,
                ..d
            }),
            Err(OpenError::NotAVault)
        );
        assert_eq!(
            with(KdfParams { iterations: 0, ..d }),
            Err(OpenError::NotAVault)
        );
        assert_eq!(
            with(KdfParams {
                parallelism: 9,
                ..d
            }),
            Err(OpenError::NotAVault)
        );
        assert!(
            with(KdfParams {
                memory_kib: MAX_MEMORY_KIB,
                iterations: 10,
                parallelism: 8
            })
            .is_ok()
        );
        assert!(with(KdfParams::MINIMUM).is_ok());
        assert!(with(KdfParams::OWASP_19M).is_ok());
        assert!(with(KdfParams::OWASP_46M).is_ok());
    }
}
