#!/usr/bin/env bash
# Builds release/SplitLens_*.AppImage, .rpm and .deb in an Ubuntu 22.04 container
# (podman), so the output runs on older distros than the one you build on.
# Dependency caches live in podman volumes, so rebuilds are much faster.
set -euo pipefail
cd "$(dirname "$0")/.."

# Release builds sign each package for the in-app updater. CI passes the key
# as a secret; a local build reads it from ~/.tauri.
if [ -z "${TAURI_SIGNING_PRIVATE_KEY:-}" ] && [ -f "$HOME/.tauri/splitlens-updater.key" ]; then
    TAURI_SIGNING_PRIVATE_KEY=$(cat "$HOME/.tauri/splitlens-updater.key")
fi
[ -n "${TAURI_SIGNING_PRIVATE_KEY:-}" ] || {
    echo "TAURI_SIGNING_PRIVATE_KEY isn't set and ~/.tauri/splitlens-updater.key doesn't exist." >&2
    echo "Release builds are signed for the in-app updater. Make a key with:" >&2
    echo "  npx tauri signer generate -w ~/.tauri/splitlens-updater.key" >&2
    echo "then put its public half in src-tauri/tauri.conf.json (plugins.updater.pubkey)." >&2
    exit 1
}
export TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD="${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}"

IMAGE=splitlens-build:ubuntu22.04
podman build -t "$IMAGE" -f packaging/Containerfile packaging

# SELinux labelling is disabled for this container: linuxdeploy copies system
# files with their labels, which a later run's container may not access.
podman run --rm --security-opt label=disable \
    -e TAURI_SIGNING_PRIVATE_KEY -e TAURI_SIGNING_PRIVATE_KEY_PASSWORD -e GITHUB_REPOSITORY \
    -v "$PWD:/src" \
    -v splitlens-build-node-modules:/src/node_modules \
    -v splitlens-build-target:/src/src-tauri/target \
    -v splitlens-build-cargo:/root/.cargo/registry \
    -v splitlens-build-venv:/opt/venv \
    -w /src "$IMAGE" packaging/build-in-container.sh
