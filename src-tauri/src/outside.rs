//! Hands an email draft or a saved file to the desktop's default app.

use std::path::Path;
use std::process::{Command, Stdio};

/// Variables an AppImage sets for its own libraries; the desktop's apps must
/// not inherit them, or they load the wrong libraries and fail to start.
const BUNDLE_VARS: &[&str] = &[
    "LD_LIBRARY_PATH", "LD_PRELOAD", "GIO_MODULE_DIR", "GIO_EXTRA_MODULES",
    "GDK_PIXBUF_MODULE_FILE", "GDK_PIXBUF_MODULEDIR", "GTK_PATH", "GTK_EXE_PREFIX",
    "GTK_DATA_PREFIX", "GSETTINGS_SCHEMA_DIR", "PYTHONHOME", "PYTHONPATH", "APPDIR",
];

/// Only a `mailto:` URL (already percent-encoded: no spaces or control
/// characters) or an existing absolute path; nothing else can be opened.
pub fn check(target: &str) -> Result<(), String> {
    if let Some(rest) = target.strip_prefix("mailto:") {
        if rest.chars().all(|c| c.is_ascii_graphic()) {
            return Ok(());
        }
        return Err("That email link isn't encoded.".into());
    }
    let path = Path::new(target);
    if path.is_absolute() && path.exists() {
        return Ok(());
    }
    Err("Only an email draft or a saved file can be opened.".into())
}

pub fn open(target: &str) -> Result<(), String> {
    check(target)?;
    let mut cmd = Command::new("xdg-open");
    cmd.arg(target).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    for var in BUNDLE_VARS {
        cmd.env_remove(var);
    }
    cmd.spawn().map(|_| ()).map_err(|e| format!("Couldn't open it: {e}"))
}

#[cfg(test)]
mod tests {
    use super::check;

    #[test]
    fn allows_only_encoded_mailto_and_existing_paths() {
        assert!(check("mailto:alex@example.com?subject=Hi%20there").is_ok());
        assert!(check("mailto:alex@example.com?subject=Hi there").is_err());
        assert!(check("https://example.com").is_err());
        assert!(check("/").is_ok());
        assert!(check("relative/file.pdf").is_err());
        assert!(check("/no/such/file/anywhere").is_err());
    }
}
