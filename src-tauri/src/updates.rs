//! Updates: is a newer SplitLens published, and installing it.
//!
//! Releases on GitHub carry `latest.json`, naming each package's download and
//! its signature. An update installs only if its signature matches the public
//! key built into this app (tauri.conf.json), so a tampered download, or one
//! not signed with the project's private key, is refused.

use std::sync::Mutex;

use serde::Serialize;
use tauri::utils::config::BundleType;
use tauri::utils::platform::bundle_type;
use tauri::{AppHandle, Emitter, Runtime};
use tauri_plugin_updater::{Update, UpdaterExt};

/// The update found by the last check, kept so installing it needs no second check.
#[derive(Default)]
pub struct Pending(Mutex<Option<Update>>);

#[derive(Serialize)]
pub struct Available {
    pub version: String,
    pub current_version: String,
    pub notes: Option<String>,
    /// False when this copy can't replace itself (run from source, or from an
    /// unpacked AppImage): the UI offers the download page instead.
    pub can_install: bool,
}

#[derive(Clone, Serialize)]
struct Progress {
    downloaded: u64,
    total: Option<u64>,
}

/// Whether this copy of the app was installed in a way the updater can replace.
pub fn can_install() -> bool {
    match bundle_type() {
        Some(BundleType::AppImage) => std::env::var_os("APPIMAGE").is_some(),
        Some(BundleType::Deb) | Some(BundleType::Rpm) => true,
        _ => false,
    }
}

pub async fn check<R: Runtime>(app: &AppHandle<R>, pending: &Pending) -> Result<Option<Available>, String> {
    let mut builder = app.updater_builder();
    // For testing against another release feed (it must still be https and signed).
    if let Ok(url) = std::env::var("SPLITLENS_UPDATE_URL") {
        let url = url.parse().map_err(|e| format!("SPLITLENS_UPDATE_URL: {e}"))?;
        builder = builder.endpoints(vec![url]).map_err(|e| e.to_string())?;
    }
    let update = builder
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| format!("Couldn't check for updates: {e}"))?;
    let available = update.as_ref().map(|u| Available {
        version: u.version.clone(),
        current_version: u.current_version.clone(),
        notes: u.body.clone(),
        can_install: can_install(),
    });
    *pending.0.lock().unwrap() = update;
    Ok(available)
}

/// Downloads the update found by `check`, verifies its signature and installs
/// it, reporting progress as `update-progress` events. The caller restarts.
pub async fn install<R: Runtime>(app: &AppHandle<R>, pending: &Pending) -> Result<(), String> {
    if !can_install() {
        return Err("This copy of SplitLens can't update itself. Download the new version instead.".into());
    }
    let update = pending
        .0
        .lock()
        .unwrap()
        .take()
        .ok_or("Check for updates first.")?;
    let mut downloaded = 0u64;
    let events = app.clone();
    update
        .download_and_install(
            move |chunk, total| {
                downloaded += chunk as u64;
                let _ = events.emit("update-progress", Progress { downloaded, total });
            },
            || {},
        )
        .await
        .map_err(|e| format!("The update couldn't be installed: {e}"))
}
