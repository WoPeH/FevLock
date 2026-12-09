//! Search over the decrypted vault in memory (US-11, TD-03).
//!
//! Matches any part of title, username, URL and notes, ignoring case, across all
//! entries. Notes are searched but never returned. Match positions are UTF-16
//! code-unit offsets, so the UI can slice JavaScript strings with them directly.

use serde::Serialize;

use crate::vault::{EntrySummary, UnlockedVault, summary_of};

/// A highlighted span: `[start, end)` in UTF-16 code units.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Range16 {
    pub start: u32,
    pub end: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    #[serde(flatten)]
    pub summary: EntrySummary,
    pub title_ranges: Vec<Range16>,
    pub username_ranges: Vec<Range16>,
}

impl UnlockedVault {
    /// Results in list order (title A–Z). An empty query returns nothing: the app
    /// shows the normal view instead. The query is not stored (US-11 AC 8).
    pub fn search(&self, query: &str) -> Vec<SearchHit> {
        let needle = fold_query(query);
        if needle.is_empty() {
            return Vec::new();
        }
        self.sorted_entries()
            .into_iter()
            .filter_map(|e| {
                let title_ranges = find_all(&fold(&e.title), &needle);
                let username_ranges = find_all(&fold(e.username.expose()), &needle);
                let matched = !title_ranges.is_empty()
                    || !username_ranges.is_empty()
                    || contains(&e.url, &needle)
                    || contains(e.notes.expose(), &needle);
                matched.then(|| SearchHit {
                    summary: summary_of(e),
                    title_ranges,
                    username_ranges,
                })
            })
            .collect()
    }
}

/// Lower-cased text, with the original UTF-16 span of every lower-cased char.
struct Folded {
    chars: Vec<char>,
    spans: Vec<(u32, u32)>,
}

fn fold(s: &str) -> Folded {
    let mut chars = Vec::with_capacity(s.len());
    let mut spans = Vec::with_capacity(s.len());
    let mut offset = 0u32;
    for c in s.chars() {
        let end = offset + c.len_utf16() as u32;
        if c.is_ascii() {
            chars.push(c.to_ascii_lowercase());
            spans.push((offset, end));
        } else {
            // One char can lower-case to several (e.g. 'İ' → "i̇"); all map back to it.
            for lc in c.to_lowercase() {
                chars.push(lc);
                spans.push((offset, end));
            }
        }
        offset = end;
    }
    Folded { chars, spans }
}

fn fold_query(q: &str) -> Vec<char> {
    if q.trim().is_empty() {
        return Vec::new();
    }
    fold(q).chars
}

/// All non-overlapping matches, left to right.
fn find_all(hay: &Folded, needle: &[char]) -> Vec<Range16> {
    let mut out = Vec::new();
    let n = needle.len();
    if n == 0 || hay.chars.len() < n {
        return out;
    }
    let mut i = 0;
    while i + n <= hay.chars.len() {
        if hay.chars[i..i + n] == *needle {
            out.push(Range16 {
                start: hay.spans[i].0,
                end: hay.spans[i + n - 1].1,
            });
            i += n;
        } else {
            i += 1;
        }
    }
    out
}

fn contains(hay: &str, needle: &[char]) -> bool {
    if hay.is_empty() {
        return false;
    }
    let folded = fold(hay);
    folded.chars.len() >= needle.len() && folded.chars.windows(needle.len()).any(|w| w == needle)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::format::create;
    use crate::header::KdfParams;
    use crate::vault::NewEntry;
    use secrecy::SecretString;

    fn vault_with(entries: &[(&str, &str, &str, &str)]) -> UnlockedVault {
        let mut v = create(
            "V",
            &SecretString::from("master".to_owned()),
            KdfParams::MINIMUM,
        );
        for (title, username, url, notes) in entries {
            v.add_entry(NewEntry {
                title: (*title).into(),
                username: (*username).into(),
                url: (*url).into(),
                notes: (*notes).into(),
                password: Some(SecretString::from("NEVER-MATCH-PASSWORD".to_owned())),
                ..NewEntry::default()
            })
            .unwrap();
        }
        v
    }

    fn r(start: u32, end: u32) -> Range16 {
        Range16 { start, end }
    }

    #[test]
    fn matches_all_fields_ignoring_case_in_list_order() {
        let v = vault_with(&[
            ("Netflix", "me@mail.com", "https://netflix.com", ""),
            ("GitHub", "dev@mail.com", "https://github.com", ""),
            (
                "Bank",
                "acc",
                "https://bank.example",
                "pin is in the GIT drawer",
            ),
            ("Other", "x", "", ""),
        ]);
        let hits = v.search("GiT");
        let titles: Vec<_> = hits.iter().map(|h| h.summary.title.as_str()).collect();
        assert_eq!(titles, ["Bank", "GitHub"]);
        assert!(
            hits[0].title_ranges.is_empty(),
            "matched through notes only"
        );
        assert_eq!(hits[1].title_ranges, [r(0, 3)]);

        assert_eq!(v.search("MAIL.COM").len(), 2);
        assert_eq!(v.search("netflix.com").len(), 1);
        assert!(v.search("nothing-like-this").is_empty());
    }

    #[test]
    fn passwords_are_not_searched_and_notes_not_returned() {
        let v = vault_with(&[("A", "", "", "SECRET-NOTE")]);
        assert!(v.search("NEVER-MATCH").is_empty());
        let hits = v.search("secret-note");
        assert_eq!(hits.len(), 1);
        let json = serde_json::to_string(&hits).unwrap();
        assert!(!json.contains("SECRET-NOTE"));
        assert!(json.contains("titleRanges"));
    }

    #[test]
    fn empty_query_returns_nothing() {
        let v = vault_with(&[("A", "", "", "")]);
        assert!(v.search("").is_empty());
        assert!(v.search("   ").is_empty());
    }

    #[test]
    fn multiple_ranges_in_one_field() {
        let v = vault_with(&[("abcABCabc", "", "", "")]);
        assert_eq!(v.search("abc")[0].title_ranges, [r(0, 3), r(3, 6), r(6, 9)]);
        let v = vault_with(&[("aaaa", "", "", "")]);
        assert_eq!(v.search("aa")[0].title_ranges, [r(0, 2), r(2, 4)]);
    }

    #[test]
    fn non_ascii_ranges() {
        let v = vault_with(&[("Ärzte Bürgeramt", "ÜBER", "", "")]);
        let hit = &v.search("ärz")[0];
        assert_eq!(hit.title_ranges, [r(0, 3)]);
        let hit = &v.search("BÜRG")[0];
        assert_eq!(hit.title_ranges, [r(6, 10)]);
        assert_eq!(v.search("über")[0].username_ranges, [r(0, 4)]);
    }

    #[test]
    fn utf16_offsets_after_emoji() {
        // "🔐" is 2 UTF-16 code units.
        let v = vault_with(&[("🔐 Vault key", "", "", "")]);
        assert_eq!(v.search("vault")[0].title_ranges, [r(3, 8)]);
    }

    #[test]
    fn special_lowercase_maps_back_to_original_char() {
        // 'İ' (U+0130) lower-cases to "i̇" (two chars), one UTF-16 unit in the original.
        let v = vault_with(&[("İstanbul", "", "", "")]);
        let hit = &v.search("stanbul")[0];
        assert_eq!(hit.title_ranges, [r(1, 8)]);
    }
}
