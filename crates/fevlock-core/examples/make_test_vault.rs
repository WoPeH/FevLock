//! Writes a vault full of realistic test entries, for performance checks (US-04 AC 7)
//! and UI tests.
//!
//! ```text
//! cargo run -p fevlock-core --release --example make_test_vault -- <file> <count> <password> [seed] [--kdf=minimum|default|slow]
//! ```
//!
//! - Uses the **minimum** KDF settings by default, so unlocking takes milliseconds. Never use
//!   such a vault for real data. `--kdf=default` uses the settings the app creates vaults
//!   with; `--kdf=slow` (128 MiB, 10 passes, within the safe limits) makes unlocking take
//!   about a second on an emulator, long enough to watch the progress (US-02 AC 10).
//! - A few titles start with a lower-case letter, so a case-sensitive sort shows (US-04 AC 3).
//! - The same seed always gives the same entries (titles, groups, times); ids differ.
//! - Entry passwords look like `CANARY-1a2b3c4d-7`: AutoQA scans logs and files for
//!   `CANARY-` after every test (docs/testing/test-strategy.md, "Canary secrets").
//! - Overwrites `<file>` if it exists.

use std::path::PathBuf;
use std::process::ExitCode;

use fevlock_core::payload::{Entry, Group, Payload};
use fevlock_core::secret::SecretText;
use fevlock_core::{DecryptedVersion, KdfParams, SecretString, create, store};
use time::{Duration, OffsetDateTime};
use uuid::Uuid;

const SERVICES: &[(&str, &str)] = &[
    ("GitHub", "github.com"),
    ("GitLab", "gitlab.com"),
    ("Netflix", "netflix.com"),
    ("Spotify", "open.spotify.com"),
    ("Amazon", "amazon.com"),
    ("Google", "accounts.google.com"),
    ("Microsoft", "login.live.com"),
    ("Dropbox", "dropbox.com"),
    ("Slack", "app.slack.com"),
    ("Discord", "discord.com"),
    ("Reddit", "reddit.com"),
    ("Steam", "store.steampowered.com"),
    ("PayPal", "paypal.com"),
    ("Revolut", "revolut.com"),
    ("Booking", "booking.com"),
    ("Airbnb", "airbnb.com"),
    ("Figma", "figma.com"),
    ("Notion", "notion.so"),
    ("Jira", "company.atlassian.net"),
    ("AWS console", "console.aws.amazon.com"),
    ("Hetzner", "accounts.hetzner.com"),
    ("Proton Mail", "account.proton.me"),
    ("Zoom", "zoom.us"),
    ("Duolingo", "duolingo.com"),
    ("eBay", "ebay.com"),
    ("iCloud", "icloud.com"),
    ("Strava", "strava.com"),
    ("Ünïcode Bank", "bank.example"),
    ("Почта", "mail.example"),
    ("東京 Wi-Fi", ""),
];

const PEOPLE: &[&str] = &[
    "alex", "sam", "dev", "me", "j.doe", "kim.lee", "work", "admin",
];
const MAIL: &[&str] = &["mail.com", "example.org", "proton.me", "company.io"];
const GROUPS: &[&str] = &["Work", "Banking", "Shopping"];
const NOTES: &[&str] = &[
    "Recovery codes are in the safe.",
    "Shared with the family account.",
    "Security question: first pet → \"Biscuit\"",
    "2FA via the authenticator app on my phone.",
];

/// A small, seeded xorshift generator: test data only, never for secrets.
struct Rng(u64);

impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }

    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }

    fn chance(&mut self, percent: u64) -> bool {
        self.next() % 100 < percent
    }

    fn pick<'a>(&mut self, items: &[&'a str]) -> &'a str {
        items[self.below(items.len())]
    }
}

fn main() -> ExitCode {
    let (flags, args): (Vec<String>, Vec<String>) =
        std::env::args().skip(1).partition(|a| a.starts_with("--"));
    let kdf = match flags
        .iter()
        .map(String::as_str)
        .collect::<Vec<_>>()
        .as_slice()
    {
        [] | ["--kdf=minimum"] => KdfParams::MINIMUM,
        ["--kdf=default"] => KdfParams::DEFAULT,
        ["--kdf=slow"] => KdfParams {
            memory_kib: 128 * 1024,
            iterations: 10,
            parallelism: 1,
        },
        _ => {
            eprintln!("unknown option: {}", flags.join(" "));
            return ExitCode::FAILURE;
        }
    };
    let (Some(file), Some(count), Some(password)) = (args.first(), args.get(1), args.get(2)) else {
        eprintln!(
            "usage: make_test_vault <file> <count> <password> [seed] [--kdf=minimum|default|slow]"
        );
        return ExitCode::FAILURE;
    };
    let Ok(count) = count.parse::<usize>() else {
        eprintln!("count must be a number");
        return ExitCode::FAILURE;
    };
    let seed = args
        .get(3)
        .and_then(|s| s.parse().ok())
        .unwrap_or(0x5EED_F00D_u64)
        | 1;
    let path = PathBuf::from(file);
    if let Some(dir) = path.parent().filter(|d| !d.as_os_str().is_empty())
        && !dir.is_dir()
    {
        eprintln!("folder not found: {}", dir.display());
        return ExitCode::FAILURE;
    }
    let password = SecretString::from(password.clone());

    match write_vault(&path, count, &password, seed, kdf) {
        Ok(()) => {
            println!("wrote {count} entries to {}", path.display());
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("failed: {e}");
            ExitCode::FAILURE
        }
    }
}

fn write_vault(
    path: &std::path::Path,
    count: usize,
    password: &SecretString,
    seed: u64,
    kdf: KdfParams,
) -> Result<(), Box<dyn std::error::Error>> {
    let name = format!("Test vault ({count})");
    let mut vault = create(&name, password, kdf);
    store::save_new(path, &mut vault)?;
    let header = store::read_header(path)?.ok_or("vault file vanished")??;

    let now = OffsetDateTime::now_utc();
    let mut payload = Payload::new(&name, now);
    let mut group_ids = vec![payload.default_group_id];
    for name in GROUPS {
        let id = Uuid::new_v4();
        payload.groups.push(Group {
            id,
            name: (*name).to_owned(),
        });
        group_ids.push(id);
    }

    let mut rng = Rng(seed);
    let mut used = vec![0usize; SERVICES.len()];
    for i in 0..count {
        let service_index = rng.below(SERVICES.len());
        let (service, domain) = SERVICES[service_index];
        // Repeat services get a number, so titles stay distinct and sortable.
        used[service_index] += 1;
        let title = match used[service_index] {
            1 => service.to_owned(),
            n => format!("{service} {n}"),
        };
        let username = if rng.chance(12) {
            String::new()
        } else {
            format!("{}@{}", rng.pick(PEOPLE), rng.pick(MAIL))
        };
        let password = if rng.chance(5) {
            String::new()
        } else {
            format!("CANARY-{:08x}-{}", rng.next() as u32, i)
        };
        let url = if domain.is_empty() || rng.chance(10) {
            String::new()
        } else {
            format!("https://{domain}/login")
        };
        let notes = match rng.below(10) {
            0 => NOTES.join("\n").repeat(6),
            1..=3 => rng.pick(NOTES).to_owned(),
            _ => String::new(),
        };
        // Spread over the last two years, with a bias to recent changes.
        let age_minutes = (rng.next() % (60 * 24 * 730)) as i64;
        let modified = now - Duration::minutes(age_minutes * age_minutes / (60 * 24 * 730) + 1);
        let created = modified - Duration::days((rng.next() % 400) as i64);
        payload.entries.push(Entry {
            id: Uuid::new_v4(),
            group_id: group_ids[rng.below(group_ids.len())],
            title,
            username: SecretText::new(username),
            password: SecretText::new(password),
            url,
            notes: SecretText::new(notes),
            favorite: rng.chance(10),
            created,
            modified,
        });
    }

    vault.restore(DecryptedVersion { header, payload });
    store::save_new(path, &mut vault)?;
    Ok(())
}
