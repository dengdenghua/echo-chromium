#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
SRC_DIR="${REPO_ROOT}/src"

ARCH="x64"
TARGET="echo"
JOBS="$(nproc 2>/dev/null || echo 8)"
GEN_ONLY=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --arch)
      ARCH="${2:?--arch requires x64|arm64}"
      shift 2
      ;;
    --target)
      TARGET="${2:?--target requires echo|browser|all}"
      shift 2
      ;;
    --jobs|-j)
      JOBS="${2:?--jobs requires integer}"
      shift 2
      ;;
    --gen-only)
      GEN_ONLY=1
      shift
      ;;
    -h|--help)
      cat <<'EOF'
Usage: scripts/build-linux.sh [--arch x64|arm64] [--target echo|browser|all] [--jobs N] [--gen-only]
EOF
      exit 0
      ;;
    *)
      echo "[ERROR] Unknown argument: $1" >&2
      exit 2
      ;;
  esac
done

case "${ARCH}" in
  x64)
    ARGS_SRC="${REPO_ROOT}/config/args.linux-x64.gn"
    OUT_DIR="out/Lean-Linux-x64"
    ;;
  arm64)
    ARGS_SRC="${REPO_ROOT}/config/args.linux-arm64.gn"
    OUT_DIR="out/Lean-Linux-arm64"
    ;;
  *)
    echo "[ERROR] Unsupported --arch: ${ARCH} (expected x64 or arm64)" >&2
    exit 2
    ;;
esac

if [[ ! -f "${ARGS_SRC}" ]]; then
  echo "[ERROR] Missing GN args file: ${ARGS_SRC}" >&2
  exit 1
fi
if [[ ! -d "${SRC_DIR}/.git" ]]; then
  echo "[ERROR] Chromium checkout not found at ${SRC_DIR}" >&2
  exit 1
fi
if [[ -d "${REPO_ROOT}/depot_tools" ]]; then
  export PATH="${REPO_ROOT}/depot_tools:${PATH}"
fi

cd "${SRC_DIR}"
mkdir -p "${OUT_DIR}"
cp -f "${ARGS_SRC}" "${OUT_DIR}/args.gn"

echo "[INFO] Arch   : ${ARCH}"
echo "[INFO] OutDir : ${OUT_DIR}"
echo "[INFO] Target : ${TARGET}"
echo "[INFO] Jobs   : ${JOBS}"

gn gen "${OUT_DIR}" --fail-on-unused-args
if [[ "${GEN_ONLY}" -eq 1 ]]; then
  echo "[DONE] GN generation succeeded for ${OUT_DIR}."
  exit 0
fi

case "${TARGET}" in
  echo)
    NINJA_TARGETS="echo_shell"
    ;;
  browser)
    NINJA_TARGETS="chrome"
    ;;
  all)
    NINJA_TARGETS="chrome echo_shell"
    ;;
  *)
    echo "[ERROR] Unsupported --target: ${TARGET}" >&2
    exit 2
    ;;
esac

autoninja -C "${OUT_DIR}" -j "${JOBS}" ${NINJA_TARGETS}
