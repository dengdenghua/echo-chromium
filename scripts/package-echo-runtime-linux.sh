#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

ARCH="${1:-x64}"
OUT_DIR="${2:-${REPO_ROOT}/src/out/Lean-Linux-${ARCH}}"
DIST_DIR="${3:-${REPO_ROOT}/dist/echo-runtime-linux-${ARCH}}"
ARCHIVE_PATH="${REPO_ROOT}/dist/echo-runtime-linux-${ARCH}.tar.xz"

if [[ ! -f "${OUT_DIR}/echo_shell" ]]; then
  echo "[ERROR] echo_shell binary not found at ${OUT_DIR}/echo_shell" >&2
  exit 1
fi

rm -rf "${DIST_DIR}"
mkdir -p "${DIST_DIR}"

FILES=(
  "echo_shell"
  "echo_shell.pak"
  "icudtl.dat"
  "v8_context_snapshot.bin"
  "libEGL.so"
  "libGLESv2.so"
  "libvk_swiftshader.so"
  "vk_swiftshader_icd.json"
  "libvulkan.so.1"
)

for f in "${FILES[@]}"; do
  if [[ -f "${OUT_DIR}/${f}" ]]; then
    cp -L "${OUT_DIR}/${f}" "${DIST_DIR}/${f}"
  fi
done
chmod +x "${DIST_DIR}/echo_shell"

mkdir -p "$(dirname "${ARCHIVE_PATH}")"
rm -f "${ARCHIVE_PATH}"
tar -C "${DIST_DIR}" -cJf "${ARCHIVE_PATH}" .

ls -lh "${ARCHIVE_PATH}"
echo "[DONE] Packaged ${ARCHIVE_PATH}"
