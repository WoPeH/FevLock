//! Property tests: round trip, tamper detection, generator guarantees (TD-03 "Testing").

use std::sync::OnceLock;

use fevlock_core::generator::{DIGITS, LOWER, SYMBOLS, UPPER};
use fevlock_core::{
    ExposeSecret, GeneratorOptions, KdfParams, NewEntry, PendingSave, SecretString, UnlockedVault,
    View, create, generate, open, open_with_key,
};
use proptest::prelude::*;

const MASTER: &str = "property master";

fn pw(s: &str) -> SecretString {
    SecretString::from(s.to_owned())
}

/// One vault (one Argon2 run) shared by the round-trip cases.
fn base_vault() -> &'static std::sync::Mutex<UnlockedVault> {
    static V: OnceLock<std::sync::Mutex<UnlockedVault>> = OnceLock::new();
    V.get_or_init(|| std::sync::Mutex::new(create("P", &pw(MASTER), KdfParams::MINIMUM)))
}

/// A small sealed vault for the tamper cases.
fn sealed_sample() -> &'static PendingSave {
    static S: OnceLock<PendingSave> = OnceLock::new();
    S.get_or_init(|| {
        let mut v = create("Tamper", &pw(MASTER), KdfParams::MINIMUM);
        v.add_entry(NewEntry {
            title: "Entry".into(),
            password: Some(pw("secret")),
            ..NewEntry::default()
        })
        .unwrap();
        v.prepare_save()
    })
}

fn any_text() -> impl Strategy<Value = String> {
    // Any Unicode, including quotes, backslashes, control characters and emoji.
    proptest::collection::vec(any::<char>(), 0..40).prop_map(|c| c.into_iter().collect())
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(64))]

    #[test]
    fn seal_open_round_trip(
        entries in proptest::collection::vec(
            (any_text(), any_text(), any_text(), any_text(), any_text(), any::<bool>()),
            0..8
        )
    ) {
        let mut v = base_vault().lock().unwrap();
        for id in v.summaries(View::All).into_iter().map(|s| s.id).collect::<Vec<_>>() {
            v.delete_entry(id).unwrap();
        }
        for (title, username, password, url, notes, fav) in &entries {
            let title = if title.trim().is_empty() { format!("t{title}") } else { title.clone() };
            let id = v.add_entry(NewEntry {
                title,
                username: username.clone(),
                password: Some(pw(password)),
                url: url.clone(),
                notes: notes.clone(),
                ..NewEntry::default()
            }).unwrap();
            v.set_favorite(id, *fav).unwrap();
        }
        let sealed = v.prepare_save();
        let back = open_with_key(&sealed.bytes, &v).unwrap();
        let mut reloaded = create("tmp", &pw("x"), KdfParams::MINIMUM);
        // Compare through the public API: summaries, details and passwords.
        let before: Vec<_> = v.summaries(View::All).into_iter()
            .map(|s| (v.detail(s.id).unwrap(), v.reveal_password(s.id).unwrap().expose_secret().to_owned()))
            .collect();
        reloaded.restore(back);
        let after: Vec<_> = reloaded.summaries(View::All).into_iter()
            .map(|s| (reloaded.detail(s.id).unwrap(), reloaded.reveal_password(s.id).unwrap().expose_secret().to_owned()))
            .collect();
        prop_assert_eq!(before, after);
    }

    #[test]
    fn any_single_byte_change_is_rejected(position in any::<prop::sample::Index>(), mask in 1u8..=255) {
        let sealed = sealed_sample();
        let mut bytes = sealed.bytes.clone();
        let at = position.index(bytes.len());
        bytes[at] ^= mask;
        prop_assert!(open(&bytes, &pw(MASTER)).is_err(), "byte {} changed but file opened", at);
    }

    #[test]
    fn truncated_files_are_rejected(len in 0usize..200) {
        let sealed = sealed_sample();
        let len = len.min(sealed.bytes.len() - 1);
        prop_assert!(open(&sealed.bytes[..len], &pw(MASTER)).is_err());
    }

    #[test]
    fn generator_guarantees(
        length in 8usize..=64,
        upper in any::<bool>(), lower in any::<bool>(), digits in any::<bool>(), symbols in any::<bool>()
    ) {
        prop_assume!(upper || lower || digits || symbols);
        let opts = GeneratorOptions { length, upper, lower, digits, symbols };
        let p = generate(&opts).unwrap();
        let s = p.expose_secret().as_bytes();
        prop_assert_eq!(s.len(), length);
        for (on, set) in [(upper, UPPER), (lower, LOWER), (digits, DIGITS), (symbols, SYMBOLS)] {
            let has = s.iter().any(|b| set.contains(b));
            prop_assert_eq!(has, on, "set {:?} on={}", std::str::from_utf8(set).unwrap(), on);
        }
    }
}
