//! Password generator (US-10). Runs in the core with the OS random source.

use rand::Rng;
use rand::rngs::OsRng;
use rand::seq::SliceRandom;
use secrecy::SecretString;
use thiserror::Error;
use zeroize::Zeroizing;

pub const UPPER: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ";
pub const LOWER: &[u8] = b"abcdefghijklmnopqrstuvwxyz";
pub const DIGITS: &[u8] = b"0123456789";
/// Symbols that are easy to type on common keyboards. No space and no quotes, so a
/// password survives copying into forms and config files.
pub const SYMBOLS: &[u8] = b"!#$%&()*+,-./:;<=>?@[]^_{|}~";

pub const MIN_LENGTH: usize = 8;
pub const MAX_LENGTH: usize = 64;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct GeneratorOptions {
    pub length: usize,
    pub upper: bool,
    pub lower: bool,
    pub digits: bool,
    pub symbols: bool,
}

impl Default for GeneratorOptions {
    /// 20 characters with all four sets on (US-10 AC 2).
    fn default() -> Self {
        GeneratorOptions {
            length: 20,
            upper: true,
            lower: true,
            digits: true,
            symbols: true,
        }
    }
}

#[derive(Debug, Error, Clone, Copy, PartialEq, Eq)]
pub enum GeneratorError {
    #[error("Length must be between 8 and 64")]
    LengthOutOfRange,
    #[error("At least one character set must be on")]
    NoCharacterSet,
}

impl GeneratorOptions {
    fn sets(&self) -> Vec<&'static [u8]> {
        [
            (self.upper, UPPER),
            (self.lower, LOWER),
            (self.digits, DIGITS),
            (self.symbols, SYMBOLS),
        ]
        .into_iter()
        .filter_map(|(on, set)| on.then_some(set))
        .collect()
    }
}

/// Generates a password with at least one character from every set that is on
/// (US-10 AC 6). Uniform choice (no modulo bias), then a shuffle.
pub fn generate(options: &GeneratorOptions) -> Result<SecretString, GeneratorError> {
    if !(MIN_LENGTH..=MAX_LENGTH).contains(&options.length) {
        return Err(GeneratorError::LengthOutOfRange);
    }
    let sets = options.sets();
    if sets.is_empty() {
        return Err(GeneratorError::NoCharacterSet);
    }
    let all: Vec<u8> = sets.iter().flat_map(|s| s.iter().copied()).collect();
    let mut rng = OsRng;
    let mut out = Zeroizing::new(Vec::with_capacity(options.length));
    for set in &sets {
        out.push(set[rng.gen_range(0..set.len())]);
    }
    while out.len() < options.length {
        out.push(all[rng.gen_range(0..all.len())]);
    }
    out.shuffle(&mut rng);
    let text = String::from_utf8(std::mem::take(&mut *out)).expect("all characters are ASCII");
    Ok(SecretString::from(text))
}

#[cfg(test)]
mod tests {
    use super::*;
    use secrecy::ExposeSecret;

    #[test]
    fn defaults() {
        let p = generate(&GeneratorOptions::default()).unwrap();
        let s = p.expose_secret();
        assert_eq!(s.len(), 20);
        assert!(s.bytes().any(|b| UPPER.contains(&b)));
        assert!(s.bytes().any(|b| LOWER.contains(&b)));
        assert!(s.bytes().any(|b| DIGITS.contains(&b)));
        assert!(s.bytes().any(|b| SYMBOLS.contains(&b)));
    }

    #[test]
    fn only_digits() {
        let opts = GeneratorOptions {
            upper: false,
            lower: false,
            symbols: false,
            ..Default::default()
        };
        let p = generate(&opts).unwrap();
        assert!(p.expose_secret().bytes().all(|b| b.is_ascii_digit()));
    }

    #[test]
    fn errors() {
        let none = GeneratorOptions {
            upper: false,
            lower: false,
            digits: false,
            symbols: false,
            length: 20,
        };
        assert_eq!(generate(&none).unwrap_err(), GeneratorError::NoCharacterSet);
        for length in [0, 7, 65] {
            let o = GeneratorOptions {
                length,
                ..Default::default()
            };
            assert_eq!(generate(&o).unwrap_err(), GeneratorError::LengthOutOfRange);
        }
        assert!(
            generate(&GeneratorOptions {
                length: 8,
                ..Default::default()
            })
            .is_ok()
        );
        assert!(
            generate(&GeneratorOptions {
                length: 64,
                ..Default::default()
            })
            .is_ok()
        );
    }

    #[test]
    fn results_differ() {
        let a = generate(&GeneratorOptions::default()).unwrap();
        let b = generate(&GeneratorOptions::default()).unwrap();
        assert_ne!(a.expose_secret(), b.expose_secret());
    }
}
