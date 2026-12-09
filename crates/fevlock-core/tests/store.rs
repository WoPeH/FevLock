//! Saving, change detection and recovery on a real file system (TD-02, US-17).

use std::fs;
use std::path::{Path, PathBuf};

use fevlock_core::recovery::{self, RecoveryCase};
use fevlock_core::store::{self, bak_path, tmp_path};
use fevlock_core::{
    KdfParams, NewEntry, OpenError, OpenFileError, SaveError, SecretString, UnlockedVault, View,
    check_header, create,
};
use tempfile::TempDir;

const MASTER: &str = "master password";
const SECRET: &str = "PLAINTEXT-PASSWORD-MARKER";

fn pw(s: &str) -> SecretString {
    SecretString::from(s.to_owned())
}

fn add(v: &mut UnlockedVault, title: &str) {
    v.add_entry(NewEntry {
        title: title.into(),
        password: Some(pw(SECRET)),
        ..NewEntry::default()
    })
    .unwrap();
}

fn new_vault(dir: &TempDir) -> (PathBuf, UnlockedVault) {
    let path = dir.path().join("Personal.fevlock");
    let mut v = create("Personal", &pw(MASTER), KdfParams::MINIMUM);
    store::save_new(&path, &mut v).unwrap();
    (path, v)
}

fn titles(v: &UnlockedVault) -> Vec<String> {
    v.summaries(View::All)
        .into_iter()
        .map(|s| s.title)
        .collect()
}

fn header(path: &Path) -> fevlock_core::Header {
    check_header(&fs::read(path).unwrap()).unwrap()
}

#[test]
fn create_save_reopen() {
    let dir = TempDir::new().unwrap();
    let (path, mut v) = new_vault(&dir);
    assert!(!v.is_dirty());
    add(&mut v, "GitHub");
    assert!(v.is_dirty());
    store::save(&path, &mut v).unwrap();
    assert!(!v.is_dirty());

    let reopened = store::open_file(&path, &pw(MASTER)).unwrap();
    assert_eq!(titles(&reopened), ["GitHub"]);
    assert_eq!(reopened.vault_id(), v.vault_id());
    assert!(!tmp_path(&path).exists());
}

#[test]
fn open_errors() {
    let dir = TempDir::new().unwrap();
    let (path, _) = new_vault(&dir);
    assert!(matches!(
        store::open_file(&path, &pw("wrong")),
        Err(OpenFileError::Vault(OpenError::WrongPassword))
    ));
    assert!(matches!(
        store::open_file(&dir.path().join("missing.fevlock"), &pw(MASTER)),
        Err(OpenFileError::NotFound)
    ));
    let junk = dir.path().join("junk.fevlock");
    fs::write(&junk, b"just some text").unwrap();
    assert!(matches!(
        store::open_file(&junk, &pw(MASTER)),
        Err(OpenFileError::Vault(OpenError::NotAVault))
    ));
    assert_eq!(
        fs::read(&junk).unwrap(),
        b"just some text",
        "file never changed"
    );
}

#[test]
fn bak_holds_previous_version() {
    let dir = TempDir::new().unwrap();
    let (path, mut v) = new_vault(&dir);
    add(&mut v, "First");
    store::save(&path, &mut v).unwrap();
    add(&mut v, "Second");
    store::save(&path, &mut v).unwrap();

    let bak = store::open_file(&bak_path(&path), &pw(MASTER)).unwrap();
    assert_eq!(titles(&bak), ["First"]);
    let current = store::open_file(&path, &pw(MASTER)).unwrap();
    assert_eq!(titles(&current), ["First", "Second"]);
}

#[test]
fn leftover_tmp_is_removed() {
    let dir = TempDir::new().unwrap();
    let (path, mut v) = new_vault(&dir);
    fs::write(tmp_path(&path), b"half-written junk from a crash").unwrap();
    add(&mut v, "x");
    store::save(&path, &mut v).unwrap();
    assert!(!tmp_path(&path).exists());
    assert!(store::open_file(&path, &pw(MASTER)).is_ok());
}

#[test]
fn outside_change_is_a_conflict_and_nothing_is_written() {
    let dir = TempDir::new().unwrap();
    let (path, mut mine) = new_vault(&dir);

    // "Another device" opens the same file and saves a change.
    let mut theirs = store::open_file(&path, &pw(MASTER)).unwrap();
    add(&mut theirs, "Theirs");
    store::save(&path, &mut theirs).unwrap();
    let on_disk = fs::read(&path).unwrap();

    add(&mut mine, "Mine");
    assert!(matches!(
        store::save(&path, &mut mine),
        Err(SaveError::Conflict)
    ));
    assert!(mine.is_dirty(), "changes stay in the app");
    assert_eq!(fs::read(&path).unwrap(), on_disk, "file not touched");

    // "Overwrite with my version".
    store::save_new(&path, &mut mine).unwrap();
    assert_eq!(
        titles(&store::open_file(&path, &pw(MASTER)).unwrap()),
        ["Mine"]
    );
    // Later normal saves work again.
    add(&mut mine, "More");
    store::save(&path, &mut mine).unwrap();
}

#[test]
fn file_replaced_by_non_vault_is_a_conflict() {
    let dir = TempDir::new().unwrap();
    let (path, mut v) = new_vault(&dir);
    fs::write(&path, b"something else").unwrap();
    add(&mut v, "x");
    assert!(matches!(
        store::save(&path, &mut v),
        Err(SaveError::Conflict)
    ));
    assert_eq!(fs::read(&path).unwrap(), b"something else");
}

#[test]
fn reload_after_outside_change() {
    let dir = TempDir::new().unwrap();
    let (path, mut mine) = new_vault(&dir);
    let mut theirs = store::open_file(&path, &pw(MASTER)).unwrap();
    add(&mut theirs, "Theirs");
    store::save(&path, &mut theirs).unwrap();

    // US-17 AC 7: no unsaved changes, file changed → Reload with the current key.
    let version = fevlock_core::open_with_key(&fs::read(&path).unwrap(), &mine).unwrap();
    mine.reload(version);
    assert_eq!(titles(&mine), ["Theirs"]);
    add(&mut mine, "Mine");
    store::save(&path, &mut mine).unwrap();
}

#[test]
fn deleted_file_is_missing_and_not_recreated() {
    let dir = TempDir::new().unwrap();
    let (path, mut v) = new_vault(&dir);
    fs::remove_file(&path).unwrap();
    add(&mut v, "x");
    assert!(matches!(
        store::save(&path, &mut v),
        Err(SaveError::Missing)
    ));
    assert!(!path.exists());
    assert!(v.is_dirty());

    // "Save it here again".
    store::save_new(&path, &mut v).unwrap();
    assert_eq!(
        titles(&store::open_file(&path, &pw(MASTER)).unwrap()),
        ["x"]
    );
}

#[test]
fn save_copy_as_gets_new_id_and_app_continues_with_copy() {
    let dir = TempDir::new().unwrap();
    let (path, mut v) = new_vault(&dir);
    let original_id = v.vault_id();
    let copy = dir.path().join("Copy.fevlock");
    store::save_copy_as(&copy, &mut v).unwrap();

    let h = header(&copy);
    assert_ne!(h.vault_id, original_id);
    assert_eq!(h.parent_nonce, [0u8; 24]);
    assert_eq!(v.vault_id(), h.vault_id);

    // Continuing with the copy: saves go to the copy without conflict.
    add(&mut v, "x");
    store::save(&copy, &mut v).unwrap();
    // The original file still has the original id.
    assert_eq!(header(&path).vault_id, original_id);
}

#[test]
fn no_plaintext_on_disk() {
    let dir = TempDir::new().unwrap();
    let (path, mut v) = new_vault(&dir);
    add(&mut v, "Bank");
    store::save(&path, &mut v).unwrap();
    add(&mut v, "Bank 2");
    store::save(&path, &mut v).unwrap();
    let app_data = dir.path().join("appdata");
    recovery::write_recovery(&app_data, &mut v).unwrap();

    let files = [
        path.clone(),
        bak_path(&path),
        recovery::recovery_path(&app_data, v.vault_id()),
    ];
    for f in files {
        let bytes = fs::read(&f).unwrap();
        for needle in [SECRET.as_bytes(), MASTER.as_bytes(), b"Bank".as_slice()] {
            assert!(
                !bytes.windows(needle.len()).any(|w| w == needle),
                "plaintext found in {}",
                f.display()
            );
        }
    }
}

// ----- Recovery (TD-02, US-02 AC 11, US-17 AC 4) ------------------------------

#[test]
fn recovery_is_next_version() {
    let dir = TempDir::new().unwrap();
    let app_data = dir.path().join("appdata");
    let (path, mut v) = new_vault(&dir);
    add(&mut v, "Saved");
    store::save(&path, &mut v).unwrap();

    // A save failed; the vault auto-locks and writes a recovery copy.
    add(&mut v, "Unsaved");
    recovery::write_recovery(&app_data, &mut v).unwrap();
    assert!(v.is_dirty());
    drop(v); // lock

    // Next unlock.
    let mut v = store::open_file(&path, &pw(MASTER)).unwrap();
    let found = recovery::find_recovery(&app_data, &v, &header(&path))
        .unwrap()
        .unwrap();
    assert_eq!(found.case, RecoveryCase::RecoveryIsNext);
    v.restore(found.version);
    store::save(&path, &mut v).unwrap();
    recovery::delete_recovery(&app_data, v.vault_id()).unwrap();

    let v = store::open_file(&path, &pw(MASTER)).unwrap();
    assert_eq!(titles(&v), ["Saved", "Unsaved"]);
    assert!(
        recovery::find_recovery(&app_data, &v, &header(&path))
            .unwrap()
            .is_none()
    );
}

#[test]
fn recovery_diverged_when_vault_changed_since() {
    let dir = TempDir::new().unwrap();
    let app_data = dir.path().join("appdata");
    let (path, mut v) = new_vault(&dir);
    add(&mut v, "Unsaved");
    recovery::write_recovery(&app_data, &mut v).unwrap();
    drop(v);

    // Someone else changed the vault file afterwards.
    let mut other = store::open_file(&path, &pw(MASTER)).unwrap();
    add(&mut other, "Other");
    store::save(&path, &mut other).unwrap();

    let mut v = store::open_file(&path, &pw(MASTER)).unwrap();
    let found = recovery::find_recovery(&app_data, &v, &header(&path))
        .unwrap()
        .unwrap();
    assert_eq!(found.case, RecoveryCase::Diverged);

    // "Restore anyway" overwrites the other changes with a normal save.
    v.restore(found.version);
    store::save(&path, &mut v).unwrap();
    assert_eq!(
        titles(&store::open_file(&path, &pw(MASTER)).unwrap()),
        ["Unsaved"]
    );
}

#[test]
fn recovery_same_version_is_ignored() {
    // Android picker files: the recovery copy is written with the same bytes as the vault.
    let dir = TempDir::new().unwrap();
    let app_data = dir.path().join("appdata");
    let path = dir.path().join("picked.fevlock");
    let mut v = create("Picked", &pw(MASTER), KdfParams::MINIMUM);
    let pending = v.prepare_save();
    fs::create_dir_all(recovery::recovery_dir(&app_data)).unwrap();
    store::write_atomic(
        &recovery::recovery_path(&app_data, v.vault_id()),
        &pending.bytes,
        false,
    )
    .unwrap();
    fs::write(&path, &pending.bytes).unwrap(); // stands in for the content-URI write
    v.mark_saved(&pending);

    assert_eq!(
        recovery::compare(&header(&path), &pending.header),
        RecoveryCase::SameVersion
    );
    assert!(
        recovery::find_recovery(&app_data, &v, &header(&path))
            .unwrap()
            .is_none()
    );
}

#[test]
fn recovery_with_other_password_is_ignored() {
    let dir = TempDir::new().unwrap();
    let app_data = dir.path().join("appdata");
    let (path, v) = new_vault(&dir);
    // A stray file under this vault's id, made with a different password.
    let mut stranger = create("X", &pw("another password"), KdfParams::MINIMUM);
    let bytes = stranger.prepare_save().bytes;
    fs::create_dir_all(recovery::recovery_dir(&app_data)).unwrap();
    fs::write(recovery::recovery_path(&app_data, v.vault_id()), bytes).unwrap();
    assert!(
        recovery::find_recovery(&app_data, &v, &header(&path))
            .unwrap()
            .is_none()
    );
}

#[test]
fn copy_never_shares_recovery_with_original() {
    let dir = TempDir::new().unwrap();
    let app_data = dir.path().join("appdata");
    let (_path, mut v) = new_vault(&dir);
    let original = v.vault_id();
    store::save_copy_as(&dir.path().join("copy.fevlock"), &mut v).unwrap();
    add(&mut v, "x");
    let written = recovery::write_recovery(&app_data, &mut v).unwrap();
    assert_eq!(written, recovery::recovery_path(&app_data, v.vault_id()));
    assert!(!recovery::recovery_path(&app_data, original).exists());
}

fn set_readonly(path: &Path, on: bool) {
    let mut perms = fs::metadata(path).unwrap().permissions();
    #[allow(clippy::permissions_set_readonly_false)]
    perms.set_readonly(on);
    fs::set_permissions(path, perms).unwrap();
}

/// A vault that was read-only for a while (some save failed or not, depending on the
/// OS) saves normally once it is writable again: `.bak` must not stay read-only.
#[test]
fn saves_again_after_the_vault_was_read_only() {
    let dir = TempDir::new().unwrap();
    let (path, mut v) = new_vault(&dir);
    add(&mut v, "A");
    store::save(&path, &mut v).unwrap();
    set_readonly(&path, true);
    add(&mut v, "B");
    let _ = store::save(&path, &mut v);
    if path.exists() && fs::metadata(&path).unwrap().permissions().readonly() {
        set_readonly(&path, false);
    }
    add(&mut v, "C");
    store::save(&path, &mut v).unwrap();
    add(&mut v, "D");
    store::save(&path, &mut v).unwrap();
    assert!(
        !fs::metadata(bak_path(&path))
            .unwrap()
            .permissions()
            .readonly()
    );
    let reopened = store::open_file(&path, &pw(MASTER)).unwrap();
    assert_eq!(titles(&reopened), ["A", "B", "C", "D"]);
}
