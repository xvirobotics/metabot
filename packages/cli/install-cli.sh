#!/usr/bin/env bash
# Standalone installer for the MetaBot CLI (separate from MetaBot Bridge / Core).
#
# GitHub Release (recommended, zero Bridge/PM2 required):
#   curl -fsSL https://github.com/xvirobotics/metabot/releases/latest/download/install-cli.sh | bash
#
# Self-hosted Core mirror:
#   curl -fsSL http://localhost:9200/cli/install.sh | METABOT_CORE_TOKEN=mt_xxx bash
#
# Installs:
#   - Node.js 22 LTS locally (no sudo) if Node.js 20+ or npm is unavailable
#   - `metabot` CLI on PATH (npm global or ~/.local fallback)
#   - $HOME/.metabot-core/token (chmod 600) if METABOT_CORE_TOKEN is set
#   - Bundled /metabot Skill into user-global Codex / Agent discovery roots
#
# Engine selection:
#   --engine codex|kimi|antigravity|all|both   which skill path(s) to populate
#   METABOT_CLI_ENGINE=...                     env equivalent; flag wins
#
# Version pinning:
#   --version <ver> / METABOT_CLI_VERSION=...  (self-hosted Core releases path)
#
# Does NOT install MetaBot Bridge, local Core, PM2, or IM channels.
# For the full Personal Edition runtime, use install.sh instead.

set -euo pipefail

CORE_URL_DEFAULT="http://localhost:9200"
CORE_URL="${METABOT_CORE_URL:-$CORE_URL_DEFAULT}"
CORE_URL="${CORE_URL%/}"
NODE_DIST_BASE="${METABOT_NODE_DIST_URL:-https://nodejs.org/dist/latest-v22.x}"
PACKAGE_VERSION="${METABOT_CLI_VERSION:-}"
TARBALL_URL="${METABOT_CLI_TARBALL_URL:-}"
CHECKSUMS_URL="${METABOT_CLI_CHECKSUMS_URL:-}"
TARBALL_TMP="$(mktemp -t metabot-cli.XXXXXX.tgz)"
CHECKSUMS_TMP=""
NODE_WORK_TMP=""
LOCAL_PATH_HINT=0
trap 'rm -f "$TARBALL_TMP"; if [[ -n "$CHECKSUMS_TMP" ]]; then rm -f "$CHECKSUMS_TMP"; fi; if [[ -n "$NODE_WORK_TMP" ]]; then rm -rf "$NODE_WORK_TMP"; fi' EXIT

ENGINE="${METABOT_CLI_ENGINE:-both}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --engine)
      ENGINE="${2:-}"
      shift 2
      ;;
    --engine=*)
      ENGINE="${1#--engine=}"
      shift
      ;;
    --version)
      PACKAGE_VERSION="${2:-}"
      shift 2
      ;;
    --version=*)
      PACKAGE_VERSION="${1#--version=}"
      shift
      ;;
    *)
      shift
      ;;
  esac
done

case "$ENGINE" in
  codex|kimi|antigravity|all|both) ;;
  *)
    printf 'error: --engine must be codex|kimi|antigravity|all|both (got %q)\n' "$ENGINE" >&2
    exit 1
    ;;
esac

if [[ -z "$TARBALL_URL" ]]; then
  if [[ -n "$PACKAGE_VERSION" && "$PACKAGE_VERSION" != "latest" ]]; then
    if [[ ! "$PACKAGE_VERSION" =~ ^[A-Za-z0-9._+-]+$ ]]; then
      printf 'error: invalid CLI package version: %s\n' "$PACKAGE_VERSION" >&2
      exit 1
    fi
    TARBALL_URL="$CORE_URL/cli/releases/$PACKAGE_VERSION/latest.tgz"
  else
    TARBALL_URL="$CORE_URL/cli/latest.tgz"
  fi
fi

c_red()   { printf '\033[31m%s\033[0m' "$*"; }
c_green() { printf '\033[32m%s\033[0m' "$*"; }
c_dim()   { printf '\033[2m%s\033[0m' "$*"; }
info()    { printf '%s %s\n' "$(c_dim '==>')" "$*"; }
warn()    { printf '%s %s\n' "$(c_red 'warn:')" "$*" >&2; }
fail()    { printf '%s %s\n' "$(c_red 'error:')" "$*" >&2; exit 1; }

sha256_file() {
  local output
  if command -v sha256sum >/dev/null 2>&1; then
    output="$(sha256sum "$1")"
  elif command -v shasum >/dev/null 2>&1; then
    output="$(shasum -a 256 "$1")"
  else
    fail "sha256sum or shasum is required to verify download checksums"
  fi
  printf '%s\n' "${output%% *}"
}

install_node_local() {
  local platform archive checksum filename expected actual node_root cmd
  case "$(uname -s)" in
    Linux) platform=linux ;;
    Darwin) platform=darwin ;;
    *) fail "unsupported OS for automatic Node.js installation: $(uname -s). Install Node.js 20+ manually." ;;
  esac
  case "$(uname -m)" in
    x86_64|amd64) platform="$platform-x64" ;;
    arm64|aarch64) platform="$platform-arm64" ;;
    *) fail "unsupported CPU for automatic Node.js installation: $(uname -m). Install Node.js 20+ manually." ;;
  esac
  command -v curl >/dev/null 2>&1 || fail "curl is required to download Node.js"
  command -v tar >/dev/null 2>&1 || fail "tar is required to unpack Node.js"

  info "Node.js 20+ with npm is required; installing Node.js 22 LTS locally (no sudo)..."
  NODE_WORK_TMP="$(mktemp -d -t metabot-node.XXXXXX)"
  if ! curl -fsSL "$NODE_DIST_BASE/SHASUMS256.txt" -o "$NODE_WORK_TMP/SHASUMS256.txt"; then
    fail "failed to download Node.js checksums from $NODE_DIST_BASE — install Node.js 20+ manually"
  fi

  archive=""
  expected=""
  while read -r checksum filename; do
    case "$filename" in
      node-v*-"$platform.tar.gz")
        archive="$filename"
        expected="$checksum"
        break
        ;;
    esac
  done < "$NODE_WORK_TMP/SHASUMS256.txt"
  [[ -n "$archive" && "$expected" =~ ^[a-fA-F0-9]{64}$ ]] || fail "no verified Node.js 22 LTS build found for $platform"

  info "Downloading $NODE_DIST_BASE/$archive"
  if ! curl -fsSL "$NODE_DIST_BASE/$archive" -o "$NODE_WORK_TMP/$archive"; then
    fail "failed to download Node.js from $NODE_DIST_BASE/$archive"
  fi
  actual="$(sha256_file "$NODE_WORK_TMP/$archive")"
  [[ "$actual" == "$expected" ]] || fail "Node.js checksum mismatch; refusing to install the downloaded archive"

  node_root="$HOME/.local/opt/${archive%.tar.gz}"
  if [[ ! -x "$node_root/bin/node" ]]; then
    mkdir -p "$HOME/.local/opt"
    tar -xzf "$NODE_WORK_TMP/$archive" -C "$HOME/.local/opt" || fail "failed to unpack Node.js to $HOME/.local/opt"
  fi
  mkdir -p "$HOME/.local/bin"
  for cmd in node npm npx corepack; do
    if [[ -e "$node_root/bin/$cmd" ]]; then
      ln -sf "$node_root/bin/$cmd" "$HOME/.local/bin/$cmd"
    fi
  done
  export PATH="$HOME/.local/bin:$PATH"
  LOCAL_PATH_HINT=1
  hash -r
  command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1 || fail "Node.js was unpacked but node/npm are unavailable; install Node.js 20+ manually"
  NODE_MAJOR="$(node -e 'process.stdout.write(String(process.versions.node.split(".")[0]))')"
  [[ "$NODE_MAJOR" -ge 20 ]] || fail "installed Node.js is too old; install Node.js 20+ manually"
  info "$(c_green 'Node.js ready') $(node --version) with npm $(npm --version) → $node_root"
}

persist_local_bin_path() {
  local rc_file path_line
  path_line='export PATH="$HOME/.local/bin:$PATH"'
  for rc_file in "$HOME/.bashrc" "$HOME/.zshrc" "$HOME/.profile"; do
    if [[ ! -f "$rc_file" ]] || ! grep -Fqx "$path_line" "$rc_file" 2>/dev/null; then
      printf '\n# MetaBot CLI and local Node.js\n%s\n' "$path_line" >> "$rc_file"
    fi
  done
  info "PATH saved to ~/.bashrc, ~/.zshrc and ~/.profile"
}

# --- Step 1: prepare node 20+ and npm ---------------------------------------
NODE_MAJOR=0
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -e 'process.stdout.write(String(process.versions.node.split(".")[0]))' 2>/dev/null || printf '0')"
fi
if [[ "$NODE_MAJOR" -lt 20 ]] || ! command -v npm >/dev/null 2>&1; then
  install_node_local
fi

# --- Step 2: download tarball (and verify checksum when configured) ---------
info "Downloading $TARBALL_URL"
if ! curl -fsSL "$TARBALL_URL" -o "$TARBALL_TMP"; then
  fail "failed to download tarball from $TARBALL_URL — check network or METABOT_CORE_URL"
fi
if [[ ! -s "$TARBALL_TMP" ]]; then
  fail "downloaded tarball is empty"
fi

if [[ -n "$CHECKSUMS_URL" ]]; then
  CHECKSUMS_TMP="$(mktemp -t metabot-cli-sums.XXXXXX)"
  info "Verifying checksum from $CHECKSUMS_URL"
  if ! curl -fsSL "$CHECKSUMS_URL" -o "$CHECKSUMS_TMP"; then
    fail "failed to download checksums from $CHECKSUMS_URL"
  fi
  expected_sum="$(awk '$2 == "metabot-cli.tgz" || $2 == "*metabot-cli.tgz" { print $1; exit }' "$CHECKSUMS_TMP")"
  [[ "$expected_sum" =~ ^[a-fA-F0-9]{64}$ ]] || fail "metabot-cli.tgz checksum missing from $CHECKSUMS_URL"
  actual_sum="$(sha256_file "$TARBALL_TMP")"
  [[ "$actual_sum" == "$expected_sum" ]] || fail "Release checksum mismatch for metabot-cli.tgz; refusing to install"
fi

# --- Step 3: npm install -g (with ~/.local fallback on EACCES) -------------
INSTALL_PREFIX=""
install_global() {
  npm install -g --no-audit --no-fund "$TARBALL_TMP" 2>&1
}
install_local() {
  mkdir -p "$HOME/.local"
  npm install --prefix "$HOME/.local" -g --no-audit --no-fund "$TARBALL_TMP" 2>&1
}

info "Installing metabot-cli with npm..."
if NPM_OUT="$(install_global)"; then
  info "$(c_green 'installed') to npm global prefix ($(npm prefix -g 2>/dev/null || echo '?'))"
else
  if echo "$NPM_OUT" | grep -qE 'EACCES|EPERM|permission denied'; then
    warn "global npm prefix not writable — falling back to \$HOME/.local"
    if NPM_OUT="$(install_local)"; then
      INSTALL_PREFIX="$HOME/.local"
      info "$(c_green 'installed') to $INSTALL_PREFIX"
    else
      echo "$NPM_OUT" >&2
      fail "local install also failed; see npm output above"
    fi
  else
    echo "$NPM_OUT" >&2
    fail "npm install failed; see output above"
  fi
fi

# --- Step 4: locate the installed package + skill --------------------------
if [[ -n "$INSTALL_PREFIX" ]]; then
  PKG_ROOT="$INSTALL_PREFIX/lib/node_modules/metabot-cli"
  BIN_DIR="$INSTALL_PREFIX/bin"
else
  NPM_GLOBAL_ROOT="$(npm root -g 2>/dev/null || true)"
  PKG_ROOT="$NPM_GLOBAL_ROOT/metabot-cli"
  BIN_DIR="$(npm prefix -g 2>/dev/null || true)/bin"
fi

if [[ ! -d "$PKG_ROOT" ]]; then
  warn "could not locate installed metabot-cli at $PKG_ROOT — skill copy may be skipped"
fi

# --- Step 5: write token + url (if env vars set) ---------------------------
CONFIG_DIR="$HOME/.metabot-core"
mkdir -p "$CONFIG_DIR"
chmod 700 "$CONFIG_DIR"

if [[ -n "${METABOT_CORE_TOKEN:-}" ]]; then
  printf '%s\n' "$METABOT_CORE_TOKEN" > "$CONFIG_DIR/token"
  chmod 600 "$CONFIG_DIR/token"
  info "wrote token → $CONFIG_DIR/token"
else
  info "no METABOT_CORE_TOKEN set; configure later or visit $CORE_URL/cli"
fi

if [[ -n "${METABOT_CORE_URL:-}" && "$METABOT_CORE_URL" != "$CORE_URL_DEFAULT" ]]; then
  printf '%s\n' "$METABOT_CORE_URL" > "$CONFIG_DIR/url"
  info "wrote url → $CONFIG_DIR/url ($METABOT_CORE_URL)"
fi

# --- Step 6: install /metabot skill (per engine, zero Claude paths) --------
SKILL_SRC="$PKG_ROOT/skills/metabot"

install_skill_to() {
  local dst="$1"
  local parent
  parent="$(dirname "$dst")"
  if [[ ! -d "$SKILL_SRC" ]]; then
    warn "bundled skill not found at $SKILL_SRC — skipped $dst"
    return
  fi
  mkdir -p "$parent"
  if [[ -d "$dst" ]] && diff -qr "$SKILL_SRC" "$dst" >/dev/null 2>&1; then
    info "current /metabot skill already installed → $dst"
    return
  fi
  if [[ -e "$dst" || -L "$dst" ]]; then
    local backup_root="$HOME/.metabot/skill-backups"
    local backup
    mkdir -p "$backup_root"
    backup="$(mktemp -d "$backup_root/metabot.XXXXXX")"
    rmdir "$backup"
    mv "$dst" "$backup"
    info "backed up existing skill → $backup"
  fi
  mkdir -p "$dst"
  cp -R "$SKILL_SRC/." "$dst/"
  info "installed /metabot skill → $dst"
}

if [[ "$ENGINE" == "codex" || "$ENGINE" == "all" || "$ENGINE" == "both" ]]; then
  install_skill_to "$HOME/.codex/skills/metabot"
fi
if [[ "$ENGINE" == "kimi" || "$ENGINE" == "antigravity" || "$ENGINE" == "all" || "$ENGINE" == "both" ]]; then
  install_skill_to "$HOME/.agents/skills/metabot"
fi

# --- Step 7: graceful self-check -------------------------------------------
METABOT_BIN=""
if command -v metabot >/dev/null 2>&1; then
  METABOT_BIN="$(command -v metabot)"
elif [[ -x "$BIN_DIR/metabot" ]]; then
  METABOT_BIN="$BIN_DIR/metabot"
fi

if [[ -z "$METABOT_BIN" ]]; then
  warn "metabot binary not on PATH yet. Bin dir: $BIN_DIR"
else
  info "running self-check: $METABOT_BIN agents whoami"
  if SELF_CHECK_OUT="$("$METABOT_BIN" agents whoami 2>&1)"; then
    printf '%s\n' "$SELF_CHECK_OUT"
  else
    warn "Core self-check skipped or unreachable (normal before connecting a Core server):"
    printf '%s\n' "$SELF_CHECK_OUT" >&2
  fi
fi

# --- Step 8: success banner ------------------------------------------------
echo
echo "$(c_green '✓ metabot standalone CLI installed.')"
if [[ -n "$INSTALL_PREFIX" || "$LOCAL_PATH_HINT" == 1 ]]; then
  persist_local_bin_path
  echo
  echo "For this terminal, run:"
  echo "  export PATH=\"\$HOME/.local/bin:\$PATH\""
fi
echo
echo "Token persistence:"
echo "  $CONFIG_DIR/token is auto-read by every metabot subcommand."
echo "  Connect to any Core server with METABOT_CORE_URL and METABOT_CORE_TOKEN."
echo
echo "Next steps:"
echo "  metabot --help            # full subcommand list"
echo "  metabot projects list     # manage PM Workspace projects"
echo "  metabot memory list       # browse MetaMemory"
echo "  metabot agents            # list registered bots"
echo "  metabot t5t board         # view T5T updates"
echo
case "$ENGINE" in
  codex)       echo "Engine: codex       (skill at ~/.codex/skills/metabot)" ;;
  kimi)        echo "Engine: kimi        (skill at ~/.agents/skills/metabot)" ;;
  antigravity) echo "Engine: antigravity (skill at ~/.agents/skills/metabot)" ;;
  all|both)    echo "Engine: all         (skills at ~/.codex/skills/metabot + ~/.agents/skills/metabot)" ;;
esac
