//! The website domain shown in list rows (US-04), taken from an entry's URL.

use url::Url;

/// Returns the host of `url` without a leading `www.`. Text without a scheme
/// ("github.com/login") is read as `https://`. Anything that has no host is
/// returned trimmed, as typed.
pub fn domain_of(url: &str) -> String {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let host = Url::parse(trimmed)
        .ok()
        .and_then(|u| u.host_str().map(str::to_owned))
        .or_else(|| {
            Url::parse(&format!("https://{trimmed}"))
                .ok()
                .and_then(|u| u.host_str().map(str::to_owned))
        });
    match host {
        Some(h) => h.strip_prefix("www.").map(str::to_owned).unwrap_or(h),
        None => trimmed.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::domain_of;

    #[test]
    fn domains() {
        assert_eq!(domain_of("https://github.com/x"), "github.com");
        assert_eq!(
            domain_of("https://www.netflix.com/login?a=b"),
            "netflix.com"
        );
        assert_eq!(domain_of("example.com"), "example.com");
        assert_eq!(domain_of("example.com/path"), "example.com");
        assert_eq!(domain_of("localhost:8080"), "localhost");
        assert_eq!(domain_of("http://192.168.1.1:8080"), "192.168.1.1");
        assert_eq!(
            domain_of("  HTTPS://Mail.Example.org  "),
            "mail.example.org"
        );
        assert_eq!(domain_of(""), "");
        assert_eq!(domain_of("   "), "");
        assert_eq!(domain_of("not a url"), "not a url");
    }
}
