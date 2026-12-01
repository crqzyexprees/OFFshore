#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod backend;
mod graphics;
mod outside;
mod settings;
mod updates;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use tauri::{AppHandle, Manager, RunEvent, State};

use backend::{Backend, BackendInfo};
use settings::Settings;

/// How long the UI gets to report in before we assume the window is blank
/// (a WebKitGTK/driver problem) and restart in safe mode.
const UI_READY_TIMEOUT: Duration = Duration::from_secs(12);

struct UiReady(AtomicBool);

/// Waits for the Python backend and returns where to reach it.
#[tauri::command]
async fn backend_info(backend: State<'_, Arc<Backend>>) -> Result<BackendInfo, String> {
    let backend = backend.inner().clone();
    tauri::async_runtime::spawn_blocking(move || backend.wait_ready())
        .await
        .map_err(|e| e.to_string())?
}

/// Called by the frontend once it has rendered; disarms the safe-mode watchdog.
#[tauri::command]
fn ui_ready(state: State<'_, UiReady>) {
    state.0.store(true, Ordering::SeqCst);
}

#[tauri::command]
fn get_safe_mode() -> bool {
    Settings::load().safe_mode
}

#[tauri::command]
fn set_safe_mode(enabled: bool) -> Result<(), String> {
    let mut settings = Settings::load();
    settings.safe_mode = enabled;
    settings.save().map_err(|e| e.to_string())
}

/// Opens an email draft (`mailto:`) or a saved file in the desktop's default app.
#[tauri::command]
fn open_outside(target: String) -> Result<(), String> {
    outside::open(&target)
}

#[tauri::command]
fn restart_app(app: AppHandle) {
    restart(&app)
}

/// A newer published version, if there is one.
#[tauri::command]
async fn check_update(
    app: AppHandle,
    pending: State<'_, updates::Pending>,
) -> Result<Option<updates::Available>, String> {
    updates::check(&app, &pending).await
}

/// Installs the update the last check found, then restarts into it.
#[tauri::command]
async fn install_update(app: AppHandle, pending: State<'_, updates::Pending>) -> Result<(), String> {
    updates::install(&app, &pending).await?;
    restart(&app)
}

fn restart(app: &AppHandle) -> ! {
    app.state::<Arc<Backend>>().shutdown();
    app.restart()
}

fn main() {
    let safe_mode =
        Settings::load().safe_mode || std::env::args().any(|arg| arg == "--safe-mode");
    // Must happen before Tauri initialises GTK/WebKit.
    graphics::apply_workarounds(safe_mode);

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(UiReady(AtomicBool::new(false)))
        .manage(updates::Pending::default())
        .invoke_handler(tauri::generate_handler![
            backend_info,
            ui_ready,
            get_safe_mode,
            set_safe_mode,
            restart_app,
            open_outside,
            check_update,
            install_update
        ])
        .setup(move |app| {
            app.manage(Backend::spawn(app.handle()));

            // In dev the first page load waits on Vite, so only arm this in release.
            if !safe_mode && !cfg!(debug_assertions) {
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(UI_READY_TIMEOUT);
                    if handle.state::<UiReady>().0.load(Ordering::SeqCst) {
                        return;
                    }
                    eprintln!("[splitlens] UI did not load in {UI_READY_TIMEOUT:?}; restarting in safe mode");
                    let mut settings = Settings::load();
                    settings.safe_mode = true;
                    match settings.save() {
                        Ok(()) => restart(&handle),
                        Err(e) => eprintln!("[splitlens] could not save safe mode: {e}"),
                    }
                });
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building the SplitLens app");

    app.run(|app, event| {
        if let RunEvent::Exit = event {
            app.state::<Arc<Backend>>().shutdown();
        }
    });
}
