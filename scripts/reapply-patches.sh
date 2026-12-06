#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
SRC_DIR="${REPO_ROOT}/src"
PATCH_DIR="${REPO_ROOT}/patches"

if [[ ! -d "${SRC_DIR}/.git" ]]; then
  echo "[ERROR] Chromium source tree not found at ${SRC_DIR}" >&2
  exit 1
fi

echo "[STEP] Resetting tracked changes in ${SRC_DIR} (preserving out/ build cache)..."
git -C "${SRC_DIR}" checkout -- .
rm -rf "${SRC_DIR}/chrome/browser/ego" "${SRC_DIR}/echo_shell"

for patch in \
  "01-chromium159-lean.patch" \
  "02-chromium159-ego-native.patch" \
  "03-chromium159-echo-shell.patch"
do
  echo "[APPLY] ${patch} ..."
  git -C "${SRC_DIR}" apply --check "${PATCH_DIR}/${patch}"
  git -C "${SRC_DIR}" apply "${PATCH_DIR}/${patch}"
done

echo "[DONE] All 3 Echo-Chromium patches are applied cleanly on Linux."
