#!/usr/bin/env bash
# Bundle the metabot CLI into a self-contained tarball + sync the installer
# script. Output lands under `packages/server/static/cli/` (or
# METABOT_CLI_PACK_OUTPUT_DIR). Served at `<host>/cli/{latest.tgz,install.sh}`
# and packaged independently in GitHub Releases as `metabot-cli.tgz` +
# `install-cli.sh`.
#
# Inputs (resolved at runtime):
#   - bin/metabot (repo root — the full bash CLI, shipped as the package bin)
#   - packages/cli/src/index.ts (+ scripts/standalone-entry.ts wrapper → lib/core-cli.mjs)
#   - packages/cli/install-cli.sh
#   - complete packages/skills/metabot/ bundle
#   - root package.json version
#
# Outputs:
#   - <output>/latest.tgz  (atomic write via .new + mv)
#   - <output>/releases/<release>/latest.tgz
#   - <output>/install.sh  (atomic copy)
#
# Assumes `tsc -b` has already produced dist/ for the workspace deps esbuild
# resolves through (`@xvirobotics/cli-core`, `metamemory`, `skill-hub` all
# point at dist/index.js via "main"). Root build script orders this step
# after `tsc -b --force`.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLI_PKG_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
REPO_ROOT="$(cd "$CLI_PKG_DIR/../.." && pwd)"
SERVER_STATIC_DIR="${METABOT_CLI_PACK_OUTPUT_DIR:-$REPO_ROOT/packages/server/static/cli}"
SKILL_SRC_DIR="$REPO_ROOT/packages/skills/metabot"

# Stage dir is overridable so parallel test runs never share one location.
STAGE_DIR="${METABOT_CLI_PACK_STAGE_DIR:-$CLI_PKG_DIR/dist-pack}"
TARBALL_NAME="latest.tgz"

VERSION="$(node -e "process.stdout.write(require('$REPO_ROOT/package.json').version)")"
RELEASE_VERSION="${METABOT_RELEASE_VERSION:-$VERSION}"
RELEASE_DIR="$SERVER_STATIC_DIR/releases/$RELEASE_VERSION"

echo "==> Cleaning stage dir: $STAGE_DIR"
rm -rf "$STAGE_DIR"
mkdir -p "$STAGE_DIR/bin" "$STAGE_DIR/lib" "$STAGE_DIR/skills/metabot"

# The tarball ships the FULL bash CLI (repo-root bin/metabot) as the `metabot`
# bin, with the TypeScript feature CLI bundled alongside as its delegation
# target (lib/core-cli.mjs, resolved script-relatively by _resolve_core_cli).
# Both standalone CLI installs and full Bridge installs share one command surface.
echo "==> Copying full bash CLI (repo-root bin/metabot)"
cp "$REPO_ROOT/bin/metabot" "$STAGE_DIR/bin/metabot"
chmod +x "$STAGE_DIR/bin/metabot"

# esbuild is hoisted into the root node_modules (Vite brings it in). We resolve
# the binary explicitly so this script doesn't depend on PATH or a workspace
# install having happened in packages/cli/.
ESBUILD_BIN="$REPO_ROOT/node_modules/.bin/esbuild"
if [[ ! -x "$ESBUILD_BIN" ]]; then
  echo "error: esbuild not found at $ESBUILD_BIN — run 'npm install' at repo root first" >&2
  exit 1
fi

echo "==> Bundling core feature CLI with esbuild (target=node22, format=esm)"
"$ESBUILD_BIN" \
  "$CLI_PKG_DIR/scripts/standalone-entry.ts" \
  --bundle \
  --platform=node \
  --target=node22 \
  --format=esm \
  --outfile="$STAGE_DIR/lib/core-cli.mjs" \
  --log-level=warning

echo "==> Writing tarball package.json (no deps, bin=metabot)"
cat > "$STAGE_DIR/package.json" <<EOF
{
  "name": "metabot-cli",
  "version": "$RELEASE_VERSION",
  "description": "metabot — standalone CLI (full bash dispatcher + bundled core feature CLI).",
  "bin": { "metabot": "./bin/metabot" },
  "files": ["bin", "lib", "skills"],
  "engines": { "node": ">=20" }
}
EOF

echo "==> Copying complete bundled metabot Skill"
cp -R "$SKILL_SRC_DIR/." "$STAGE_DIR/skills/metabot/"
[[ -f "$STAGE_DIR/skills/metabot/SKILL.md" ]] || { echo "error: bundled CLI Skill is missing SKILL.md" >&2; exit 1; }
for link in $(grep -o 'references/[a-z0-9-]*\.md' "$STAGE_DIR/skills/metabot/SKILL.md" | sort -u); do
  required="$STAGE_DIR/skills/metabot/$link"
  [[ -f "$required" ]] || { echo "error: bundled CLI Skill is missing $required" >&2; exit 1; }
done

echo "==> Running npm pack in stage dir"
mkdir -p "$SERVER_STATIC_DIR"
PACKED_FILE="$(cd "$STAGE_DIR" && npm pack --silent)"
PACKED_PATH="$STAGE_DIR/$PACKED_FILE"

# Atomic publish: write the .new sibling, then mv.
echo "==> Publishing to $SERVER_STATIC_DIR/$TARBALL_NAME (atomic)"
mv "$PACKED_PATH" "$SERVER_STATIC_DIR/$TARBALL_NAME.new"
mv "$SERVER_STATIC_DIR/$TARBALL_NAME.new" "$SERVER_STATIC_DIR/$TARBALL_NAME"

mkdir -p "$RELEASE_DIR"
cp "$SERVER_STATIC_DIR/$TARBALL_NAME" "$RELEASE_DIR/$TARBALL_NAME.new"
mv "$RELEASE_DIR/$TARBALL_NAME.new" "$RELEASE_DIR/$TARBALL_NAME"

# Sync the installer script as well — single source of truth lives next to the
# CLI sources so changes flow through the same PR.
echo "==> Publishing install.sh"
cp "$CLI_PKG_DIR/install-cli.sh" "$SERVER_STATIC_DIR/install.sh.new"
mv "$SERVER_STATIC_DIR/install.sh.new" "$SERVER_STATIC_DIR/install.sh"
chmod +x "$SERVER_STATIC_DIR/install.sh"

# Clean up stage dir — keeps `npm run clean` minimal.
rm -rf "$STAGE_DIR"

SIZE="$(ls -lh "$SERVER_STATIC_DIR/$TARBALL_NAME" | awk '{print $5}')"
echo "==> Done. metabot-cli@$RELEASE_VERSION → $SERVER_STATIC_DIR/$TARBALL_NAME ($SIZE)"
echo "==> Versioned copy → $RELEASE_DIR/$TARBALL_NAME"
