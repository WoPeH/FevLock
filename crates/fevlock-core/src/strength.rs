//! Master password strength (US-01 AC 4–6, TD-04).

use secrecy::{ExposeSecret, SecretString};
use serde::Serialize;

/// The only hard rule: at least 8 characters.
pub const MIN_MASTER_PASSWORD_CHARS: usize = 8;

/// zxcvbn gets slow on very long input; the first 100 characters are enough to score.
const MAX_SCORED_CHARS: usize = 100;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum Strength {
    Weak,
    Fair,
    Strong,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StrengthReport {
    pub strength: Strength,
    /// `false` → *Create* is disabled (US-01 AC 4). A *Weak* password is still allowed.
    pub long_enough: bool,
}

/// Scores with zxcvbn: 0–1 = Weak, 2 = Fair, 3–4 = Strong.
pub fn check_master_password(password: &SecretString) -> StrengthReport {
    let pw = password.expose_secret();
    let chars = pw.chars().count();
    let long_enough = chars >= MIN_MASTER_PASSWORD_CHARS;
    if pw.is_empty() {
        return StrengthReport {
            strength: Strength::Weak,
            long_enough,
        };
    }
    let scored: &str = match pw.char_indices().nth(MAX_SCORED_CHARS) {
        Some((cut, _)) => &pw[..cut],
        None => pw,
    };
    let score: u8 = zxcvbn::zxcvbn(scored, &[]).score().into();
    let strength = match score {
        0 | 1 => Strength::Weak,
        2 => Strength::Fair,
        _ => Strength::Strong,
    };
    StrengthReport {
        strength,
        long_enough,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn check(s: &str) -> StrengthReport {
        check_master_password(&SecretString::from(s.to_owned()))
    }

    #[test]
    fn buckets() {
        assert_eq!(check("password").strength, Strength::Weak);
        assert_eq!(check("").strength, Strength::Weak);
        assert_eq!(
            check("correct horse battery staple tulip").strength,
            Strength::Strong
        );
        assert_eq!(check("x7#Qp!2vLm9@Rt4&").strength, Strength::Strong);
    }

    #[test]
    fn minimum_length_counts_characters() {
        assert!(!check("1234567").long_enough);
        assert!(check("12345678").long_enough);
        assert!(check("ääääääää").long_enough);
        assert!(!check("äääääää").long_enough);
    }

    #[test]
    fn very_long_input_is_scored_quickly() {
        let start = std::time::Instant::now();
        let report = check(&"aB3$".repeat(1000));
        assert!(start.elapsed() < std::time::Duration::from_secs(1));
        // A repeated pattern is correctly seen as weak.
        assert_eq!(report.strength, Strength::Weak);
        assert!(report.long_enough);
    }
}
