//! Test oracle: opens a vault file independently of the app and prints what it holds, as
//! one JSON line (AutoQA, docs/testing).
//!
//! ```text
//! cargo run -p fevlock-core --example check_vault -- <file> <password> [--entries]
//! ```
//!
//! Success (exit 0): `{"ok":true,"vaultId":…,"name":…,"entries":N,"favorites":N,"groups":N,
//! "titles":[…],"contentHash":…}`. `titles` is sorted. `contentHash` is a SHA-256 of the name,
//! groups and entries (all fields, sorted by id), so it changes with any content change and
//! stays the same when a save changes nothing (nonces and `saved_at` are left out).
//!
//! With `--entries` it adds `entryList`, sorted by id: `id`, `title`, `username`, `url`,
//! `group` (its name), `favorite`, `hasPassword`, `notes`, `created`, `modified`. The password
//! itself is never printed. It also adds `groupList`, sorted by id: `id`, `name`, `isDefault`,
//! `entries` (how many entries the group holds).
//!
//! Failure (exit 1): `{"ok":false,"error":"<kind>","message":"<the app's text>"}`, `kind`
//! being `NotFound`, `Io`, `NotAVault`, `NewerVersion`, `UnsupportedSettings` or
//! `WrongPassword`. Passwords are never printed.

use std::process::ExitCode;

use fevlock_core::{OpenError, OpenFileError, SecretString, format, payload::Payload};
use serde_json::json;
use sha2::{Digest, Sha256};

fn main() -> ExitCode {
    let (flags, args): (Vec<String>, Vec<String>) =
        std::env::args().skip(1).partition(|a| a.starts_with("--"));
    let with_entries = match flags.as_slice() {
        [] => false,
        [flag] if flag == "--entries" => true,
        _ => {
            eprintln!("usage: check_vault <file> <password> [--entries]");
            return ExitCode::from(2);
        }
    };
    let (Some(file), Some(password)) = (args.first(), args.get(1)) else {
        eprintln!("usage: check_vault <file> <password> [--entries]");
        return ExitCode::from(2);
    };
    let password = SecretString::from(password.clone());
    match check(file, &password, with_entries) {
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

fn check(
    file: &str,
    password: &SecretString,
    with_entries: bool,
) -> Result<serde_json::Value, OpenFileError> {
    let bytes = std::fs::read(file).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => OpenFileError::NotFound,
        _ => OpenFileError::Io(fevlock_core::IoProblem::from_io(&e)),
    })?;
    let vault = format::open(&bytes, password)?;
    let version = format::open_with_key(&bytes, &vault)?;
    let payload = &version.payload;

    let mut titles: Vec<&str> = payload.entries.iter().map(|e| e.title.as_str()).collect();
    titles.sort_unstable();
    let mut report = json!({
        "ok": true,
        "vaultId": version.header.vault_id,
        "name": payload.name,
        "entries": payload.entries.len(),
        "favorites": payload.entries.iter().filter(|e| e.favorite).count(),
        "groups": payload.groups.len(),
        "titles": titles,
        "contentHash": content_hash(payload),
    });
    if with_entries {
        report["entryList"] = entry_list(payload);
        report["groupList"] = group_list(payload);
    }
    Ok(report)
}

/// Every group, empty ones too, as stored: no sorting by name, so a UI test checks the
/// app's order (US-12 AC 2) against its own rule.
fn group_list(payload: &Payload) -> serde_json::Value {
    let mut groups: Vec<_> = payload.groups.iter().collect();
    groups.sort_by_key(|g| g.id);
    groups
        .iter()
        .map(|g| {
            json!({
                "id": g.id,
                "name": g.name,
                "isDefault": g.id == payload.default_group_id,
                "entries": payload.entries.iter().filter(|e| e.group_id == g.id).count(),
            })
        })
        .collect()
}

/// The fields a UI test compares with the screen. The password only as "present".
fn entry_list(payload: &Payload) -> serde_json::Value {
    let mut entries: Vec<_> = payload.entries.iter().collect();
    entries.sort_by_key(|e| e.id);
    let group_name = |id| {
        payload
            .groups
            .iter()
            .find(|g| g.id == id)
            .map(|g| g.name.as_str())
    };
    let rfc3339 = |t: time::OffsetDateTime| {
        t.format(&time::format_description::well_known::Rfc3339)
            .unwrap_or_default()
    };
    entries
        .iter()
        .map(|e| {
            json!({
                "id": e.id,
                "title": e.title,
                "username": e.username.expose(),
                "url": e.url,
                "group": group_name(e.group_id),
                "favorite": e.favorite,
                "hasPassword": !e.password.is_empty(),
                "notes": e.notes.expose(),
                "created": rfc3339(e.created),
                "modified": rfc3339(e.modified),
            })
        })
        .collect()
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
