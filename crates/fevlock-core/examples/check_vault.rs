//! Test oracle: opens a vault file independently of the app and prints what it holds, as
//! one JSON line (AutoQA, docs/testing).
//!
//! ```text
//! cargo run -p fevlock-core --example check_vault -- <file> <password>
//! ```
//!
//! Success (exit 0): `{"ok":true,"vaultId":…,"name":…,"entries":N,"favorites":N,"groups":N,
//! "titles":[…],"contentHash":…}`. `titles` is sorted. `contentHash` is a SHA-256 of the name,
//! groups and entries (all fields, sorted by id), so it changes with any content change and
//! stays the same when a save changes nothing (nonces and `saved_at` are left out).
//!
//! Failure (exit 1): `{"ok":false,"error":"<kind>","message":"<the app's text>"}`, `kind`
//! being `NotFound`, `Io`, `NotAVault`, `NewerVersion`, `UnsupportedSettings` or
//! `WrongPassword`. No secret is ever printed.

use std::process::ExitCode;

use fevlock_core::{OpenError, OpenFileError, SecretString, format, payload::Payload};
use serde_json::json;
use sha2::{Digest, Sha256};

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (Some(file), Some(password)) = (args.first(), args.get(1)) else {
        eprintln!("usage: check_vault <file> <password>");
        return ExitCode::from(2);
    };
    let password = SecretString::from(password.clone());
    match check(file, &password) {
        Ok(report) => {
            println!("{report}");
            ExitCode::SUCCESS
        }
        Err(e) => {
            println!(
                "{}",
                json!({ "ok": false, "error": kind(&e), "message": e.to_string() })
            );
            ExitCode::FAILURE
        }
    }
}

fn check(file: &str, password: &SecretString) -> Result<serde_json::Value, OpenFileError> {
    let bytes = std::fs::read(file).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => OpenFileError::NotFound,
        _ => OpenFileError::Io(fevlock_core::IoProblem::from_io(&e)),
    })?;
    let vault = format::open(&bytes, password)?;
    let version = format::open_with_key(&bytes, &vault)?;
    let payload = &version.payload;

    let mut titles: Vec<&str> = payload.entries.iter().map(|e| e.title.as_str()).collect();
    titles.sort_unstable();
    Ok(json!({
        "ok": true,
        "vaultId": version.header.vault_id,
        "name": payload.name,
        "entries": payload.entries.len(),
        "favorites": payload.entries.iter().filter(|e| e.favorite).count(),
        "groups": payload.groups.len(),
        "titles": titles,
        "contentHash": content_hash(payload),
    }))
}

fn content_hash(payload: &Payload) -> String {
    let mut groups: Vec<_> = payload.groups.iter().collect();
    groups.sort_by_key(|g| g.id);
    let mut entries: Vec<_> = payload.entries.iter().collect();
    entries.sort_by_key(|e| e.id);
    let content = json!({
        "name": payload.name,
        "defaultGroupId": payload.default_group_id,
        "groups": groups,
        "entries": entries,
    });
    let digest = Sha256::digest(content.to_string().as_bytes());
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

fn kind(e: &OpenFileError) -> &'static str {
    match e {
        OpenFileError::NotFound => "NotFound",
        OpenFileError::Io(_) => "Io",
        OpenFileError::Vault(OpenError::NotAVault) => "NotAVault",
        OpenFileError::Vault(OpenError::NewerVersion) => "NewerVersion",
        OpenFileError::Vault(OpenError::UnsupportedSettings) => "UnsupportedSettings",
        OpenFileError::Vault(OpenError::WrongPassword) => "WrongPassword",
    }
}
