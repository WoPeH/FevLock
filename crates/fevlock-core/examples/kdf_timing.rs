//! Spike S1 helper: how long does Argon2id take with each parameter set?
//!
//! Run in release: `cargo run -p fevlock-core --release --example kdf_timing`
//! Target: about 1 s on a mid-range Android phone (US-02 AC 10).

use std::time::{Duration, Instant};

use fevlock_core::KdfParams;
use fevlock_core::crypto::derive_key;

fn time(params: KdfParams) -> Duration {
    const RUNS: u32 = 3;
    let salt = [7u8; 32];
    let mut best = Duration::MAX;
    for _ in 0..RUNS {
        let start = Instant::now();
        let _key = derive_key(b"spike s1 password", &salt, params).expect("valid params");
        best = best.min(start.elapsed());
    }
    best
}

fn main() {
    if cfg!(debug_assertions) {
        eprintln!("warning: debug build; run with --release for real numbers");
    }
    let sets = [
        ("default (64 MiB, t=3, p=1)", KdfParams::DEFAULT),
        (
            "default with p=4 (the old default)",
            KdfParams {
                parallelism: 4,
                ..KdfParams::DEFAULT
            },
        ),
        ("OWASP 46 MiB, t=1, p=1", KdfParams::OWASP_46M),
        ("OWASP 19 MiB, t=2, p=1", KdfParams::OWASP_19M),
    ];
    println!("{:<30} {:>10}", "params", "best of 3");
    for (name, params) in sets {
        println!("{name:<30} {:>10.0?}", time(params));
    }
    println!();
    println!(
        "If `default` is not clearly faster than `default with p=1`, the argon2 crate is \
         not using several threads: use p=1 (TD-01, spike S1)."
    );
}
