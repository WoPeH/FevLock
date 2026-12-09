//! Performance checks for 1,000 entries (US-04 AC 7, US-11 AC 7).
//! Run with: `cargo test -p fevlock-core --release --test performance -- --ignored`

use std::time::{Duration, Instant};

use fevlock_core::{KdfParams, NewEntry, SecretString, View, create};

#[test]
#[ignore = "timing test: run in release with --ignored"]
fn search_and_list_1000_entries() {
    let mut v = create(
        "Big",
        &SecretString::from("master".to_owned()),
        KdfParams::MINIMUM,
    );
    for i in 0..1000 {
        v.add_entry(NewEntry {
            title: format!("Service {i} Ärzte"),
            username: format!("user{i}@mail.example"),
            url: format!("https://service{i}.example.com/login"),
            notes: "Some notes about this account. ".repeat(10),
            ..NewEntry::default()
        })
        .unwrap();
    }

    let queries = [
        "s",
        "se",
        "ser",
        "serv",
        "999",
        "ärz",
        "notes about",
        "zzz-nothing",
    ];
    let mut worst = Duration::ZERO;
    for q in queries {
        let start = Instant::now();
        let hits = v.search(q);
        let took = start.elapsed();
        worst = worst.max(took);
        println!("search {q:>12}: {:>4} hits in {took:?}", hits.len());
    }
    let start = Instant::now();
    let rows = v.summaries(View::All);
    let list_time = start.elapsed();
    println!("list: {} rows in {list_time:?}", rows.len());

    // The UI budget is 50 ms including the round trip; the core should use a fraction.
    assert!(
        worst < Duration::from_millis(10),
        "slowest search took {worst:?}"
    );
    assert!(
        list_time < Duration::from_millis(10),
        "list took {list_time:?}"
    );
}
