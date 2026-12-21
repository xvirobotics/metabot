#!/usr/bin/env bash
# Build the public GitHub Release assets:
#   - metabot-runtime.tgz + install.sh     (full Personal Edition: Bridge + Core + Console + CLI)
#   - metabot-cli.tgz     + install-cli.sh (standalone CLI only, no Bridge/PM2 required)
#   - SHA256SUMS                           (checksums for both tarballs)

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
OUTPUT_DIR="${METABOT_GITHUB_RELEASE_OUTPUT_DIR:-$REPO_ROOT/dist/github-release}"
PACK_SCRIPT="$REPO_ROOT/packages/server/scripts/pack-metabot.sh"
CLI_PACK_SCRIPT="$REPO_ROOT/packages/cli/scripts/pack.sh"
TMP_DIR="$(mktemp -d -t metabot-github-release.XXXXXX)"
GITHUB_RUNTIME_URL="https://github.com/xvirobotics/metabot/releases/latest/download/metabot-runtime.tgz"
GITHUB_CLI_URL="https://github.com/xvirobotics/metabot/releases/latest/download/metabot-cli.tgz"
GITHUB_CHECKSUMS_URL="https://github.com/xvirobotics/metabot/releases/latest/download/SHA256SUMS"

cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

mkdir -p "$OUTPUT_DIR"
rm -f \
  "$OUTPUT_DIR/metabot-runtime.tgz.new" \
  "$OUTPUT_DIR/install.sh.new" \
  "$OUTPUT_DIR/metabot-cli.tgz.new" \
  "$OUTPUT_DIR/install-cli.sh.new" \
  "$OUTPUT_DIR/SHA256SUMS.new"

# Public releases are the complete self-hosted personal edition. Fail closed
# if an internal default-env injection leaks into the caller environment.
if [[ -n "${METABOT_PACKAGE_DEFAULT_ENV_FILE:-}" || -n "${METABOT_INTERNAL_DEFAULT_ENV_FILE:-}" ]]; then
  echo "error: public GitHub packages may not embed default env files" >&2
  exit 1
fi

# 1. Full Personal Edition runtime tarball (Bridge + Core + Web UI + CLI)
METABOT_PACKAGE_FLAVOR=personal METABOT_PACK_OUTPUT_DIR="$TMP_DIR" bash "$PACK_SCRIPT"
cp "$TMP_DIR/latest.tgz" "$OUTPUT_DIR/metabot-runtime.tgz.new"

awk -v url="$GITHUB_RUNTIME_URL" -v checksums="$GITHUB_CHECKSUMS_URL" '
  NR == 1 {
    print
    print "export METABOT_PACKAGE_TARBALL_URL=\"${METABOT_PACKAGE_TARBALL_URL:-" url "}\""
    print "export METABOT_PACKAGE_CHECKSUMS_URL=\"${METABOT_PACKAGE_CHECKSUMS_URL:-" checksums "}\""
    next
  }
  { print }
' "$TMP_DIR/install.sh" > "$OUTPUT_DIR/install.sh.new"
chmod +x "$OUTPUT_DIR/install.sh.new"

# 2. Standalone CLI tarball (no Bridge / Core / PM2 required)
if [[ ! -f "$REPO_ROOT/packages/cli/dist/index.js" ]]; then
  npm run build -w @xvirobotics/cli
fi
mkdir -p "$TMP_DIR/cli"
METABOT_CLI_PACK_OUTPUT_DIR="$TMP_DIR/cli" \
  METABOT_CLI_PACK_STAGE_DIR="$TMP_DIR/cli-stage" \
  bash "$CLI_PACK_SCRIPT"
cp "$TMP_DIR/cli/latest.tgz" "$OUTPUT_DIR/metabot-cli.tgz.new"

awk -v url="$GITHUB_CLI_URL" -v checksums="$GITHUB_CHECKSUMS_URL" '
  NR == 1 {
    print
    print "export METABOT_CLI_TARBALL_URL=\"${METABOT_CLI_TARBALL_URL:-" url "}\""
    print "export METABOT_CLI_CHECKSUMS_URL=\"${METABOT_CLI_CHECKSUMS_URL:-" checksums "}\""
    next
  }
  { print }
' "$TMP_DIR/cli/install.sh" > "$OUTPUT_DIR/install-cli.sh.new"
chmod +x "$OUTPUT_DIR/install-cli.sh.new"

# 3. Checksums for both public tarballs
(
  cd "$OUTPUT_DIR"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum metabot-runtime.tgz.new | sed 's/metabot-runtime\.tgz\.new/metabot-runtime.tgz/'
    sha256sum metabot-cli.tgz.new | sed 's/metabot-cli\.tgz\.new/metabot-cli.tgz/'
  else
    shasum -a 256 metabot-runtime.tgz.new | sed 's/metabot-runtime\.tgz\.new/metabot-runtime.tgz/'
    shasum -a 256 metabot-cli.tgz.new | sed 's/metabot-cli\.tgz\.new/metabot-cli.tgz/'
  fi
) > "$OUTPUT_DIR/SHA256SUMS.new"

mv "$OUTPUT_DIR/metabot-runtime.tgz.new" "$OUTPUT_DIR/metabot-runtime.tgz"
mv "$OUTPUT_DIR/install.sh.new" "$OUTPUT_DIR/install.sh"
mv "$OUTPUT_DIR/metabot-cli.tgz.new" "$OUTPUT_DIR/metabot-cli.tgz"
mv "$OUTPUT_DIR/install-cli.sh.new" "$OUTPUT_DIR/install-cli.sh"
mv "$OUTPUT_DIR/SHA256SUMS.new" "$OUTPUT_DIR/SHA256SUMS"

echo "==> GitHub Release assets written to $OUTPUT_DIR"
