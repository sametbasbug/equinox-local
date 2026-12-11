#!/bin/bash
set -euo pipefail
umask 077


SECONDS=0
ACCENT='' SUCCESS='' RESET=''
if [ -t 1 ] && [ "${TERM:-dumb}" != dumb ] && [ -z "${NO_COLOR+x}" ]; then
  ACCENT=$'\033[36m' SUCCESS=$'\033[32m' RESET=$'\033[0m'
fi

fail() {
  printf '\n[ERROR] %s\n' "$*" >&2
  exit 1
}

info() {
  printf '       %s (+%ss)\n' "$*" "$SECONDS"
}

step() {
  local number="$1"
  shift
  printf '%s[%s/5]  %s (+%ss)%s\n' "$ACCENT" "$number" "$*" "$SECONDS" "$RESET"
}

require_command() {
  [ -x "$1" ] || fail "required macOS tool is unavailable: $1"
}

require_private_directory() {
  local directory="$1"
  /bin/mkdir -p "$directory"
  [ -d "$directory" ] && [ ! -L "$directory" ] || fail "unsafe managed directory: $directory"
  local owner
  owner="$(/usr/bin/stat -f '%u' "$directory")"
  [ "$owner" = "$CURRENT_UID" ] || fail "managed directory is not owned by the current user: $directory"
  /bin/chmod 700 "$directory" 2>/dev/null || true
}

for argument in "$@"; do
  case "$argument" in
    --help|-h)
      printf '%s\n' 'Usage: install-equinox-local.sh' \
        'Downloads the newest production-signed Main and reinstalls only program files.' \
        'User settings and data are retained; the prior installed version is irrelevant.'
      exit 0 ;;
    *) fail "unknown argument: $argument (use --help)" ;;
  esac
done

[ "$(/usr/bin/uname -s)" = "Darwin" ] || fail "macOS is required"
CURRENT_UID="$(/usr/bin/id -u)"
[ "$CURRENT_UID" -gt 0 ] || fail "do not run this installer with sudo or as root"
CURRENT_USER="$(/usr/bin/id -un)"

HOME_DIR="${HOME:-}"
case "$HOME_DIR" in
  /*) ;;
  *) fail "a trusted absolute HOME directory is required" ;;
esac
[ -d "$HOME_DIR" ] && [ ! -L "$HOME_DIR" ] || fail "the current HOME directory is unsafe"
[ "$(/usr/bin/stat -f '%u' "$HOME_DIR")" = "$CURRENT_UID" ] || fail "the current HOME directory is not owned by the current user"
CONTROL_CENTER_APP="$HOME_DIR/Applications/Equinox Local.app"

for command in /usr/bin/curl /usr/bin/shasum /usr/bin/stat /usr/bin/tar /usr/bin/mktemp /usr/bin/uname /usr/bin/id /usr/bin/env /usr/bin/open /usr/bin/grep /usr/bin/awk; do
  require_command "$command"
done
/usr/bin/curl --help all 2>/dev/null | /usr/bin/grep -q -- '--max-filesize' || fail "this macOS curl is too old for bounded downloads"

ARCH="$(/usr/bin/uname -m)"
case "$ARCH" in
  arm64) TARGET="darwin-arm64" ;;
  x86_64) TARGET="darwin-x64" ;;
  *) fail "unsupported Mac architecture: $ARCH" ;;
esac

# Same original pinned signed Main archive verifier used by PowerShell.
MAIN_VERIFY_URL="https://local.sametbasbug.dev/downloads/updates/install-main-verify-v5.mjs"
MAIN_VERIFY_SHA256="11944b9b6c575325b3012fdfde198ebc8292433e0e884750bb0a8ac68b9e37b7"
MAIN_VERIFY_BYTES=12402
MAIN_NODE_VERSION="26.15.0"
case "$TARGET" in
  darwin-arm64)
    MAIN_NODE_ARCHIVE_BYTES=58355930
    MAIN_NODE_ARCHIVE_SHA256="6de622de10ad1bd66a25d6d5d9cef09aafc9b9985a79e83dfa0d52f0c93be406" ;;
  darwin-x64)
    MAIN_NODE_ARCHIVE_BYTES=59860348
    MAIN_NODE_ARCHIVE_SHA256="4cb7bb2d4757f21159359588d340a77df31c6055af4948e0891de910474f7f06" ;;
  *) fail "unsupported Main bootstrap architecture" ;;
esac

# No trust is given to JavaScript merely because it arrives over HTTPS.
# Source digest and pinned Node official distribution are verified BEFORE
# either binary or downloaded JS code executes.
prepare_verified_main() {
  local verifier="$TEMP_ROOT/install-main-verify.mjs"
  local node_archive="$TEMP_ROOT/node.tar.gz"
  local node_root="node-v$MAIN_NODE_VERSION-$TARGET"
  local node_url="https://nodejs.org/dist/v$MAIN_NODE_VERSION/$node_root.tar.gz"
  step 1 "Preparing secure installer"
  /usr/bin/curl --fail --silent --show-error --proto '=https' --tlsv1.2 \
    --connect-timeout 15 --max-time 40 --max-filesize "$MAIN_VERIFY_BYTES" \
    --output "$verifier" "$MAIN_VERIFY_URL" || fail "Main verifier download failed"
  [ "$(/usr/bin/stat -f '%z' "$verifier")" = "$MAIN_VERIFY_BYTES" ] ||
    fail "Main verifier byte count mismatch"
  [ "$(/usr/bin/shasum -a 256 "$verifier" | /usr/bin/awk '{print $1}')" = "$MAIN_VERIFY_SHA256" ] ||
    fail "Main verifier trusted code SHA-256 mismatch"
  step 2 "Preparing verified runtime"
  /usr/bin/curl --fail --silent --show-error --proto '=https' --tlsv1.2 \
    --connect-timeout 15 --speed-limit 1 --speed-time 120 --max-filesize "$MAIN_NODE_ARCHIVE_BYTES" \
    --output "$node_archive" "$node_url" || fail "pinned Node download failed"
  [ "$(/usr/bin/stat -f '%z' "$node_archive")" = "$MAIN_NODE_ARCHIVE_BYTES" ] ||
    fail "pinned Node byte count mismatch"
  [ "$(/usr/bin/shasum -a 256 "$node_archive" | /usr/bin/awk '{print $1}')" = "$MAIN_NODE_ARCHIVE_SHA256" ] ||
    fail "pinned Node SHA-256 mismatch"
  /usr/bin/tar -xzf "$node_archive" -C "$TEMP_ROOT" --no-same-owner ||
    fail "verified Node archive extraction failed"
  local node="$TEMP_ROOT/$node_root/bin/node"
  [ -f "$node" ] && [ ! -L "$node" ] && [ -x "$node" ] ||
    fail "verified Node executable missing"
  local archive="$TEMP_ROOT/main-native.tar.gz"
  step 3 "Downloading and verifying Equinox Local"
  local receipt
  receipt="$(/usr/bin/env -i HOME="$HOME_DIR" PATH="/usr/bin:/bin:/usr/sbin:/sbin" \
    "$node" "$verifier" --target "$TARGET" --output "$archive" \
    --pointer-output "$TEMP_ROOT/main-signed-pointer.json")" ||
    fail "production-signed Main selector or native archive verification failed"
  [ -f "$archive" ] && [ ! -L "$archive" ] ||
    fail "verified Main native archive was not produced"
  local signed_fields
  signed_fields="$(printf '%s' "$receipt" | /usr/bin/env -i HOME="$HOME_DIR" PATH="/usr/bin:/bin:/usr/sbin:/sbin" "$node" -e '
    const fs=require("node:fs");
    const entry=JSON.parse(fs.readFileSync(0,"utf8"));
    if (!/^[a-f0-9]{40}$/.test(entry.sourceSha) ||
        !/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(entry.version) ||
        entry.target!==process.argv[1]) process.exit(1);
    process.stdout.write(entry.sourceSha+" "+entry.version);
  ' "$TARGET")" || fail "signed Main receipt has an invalid source identity"
  local signed_sha signed_version
  read -r signed_sha signed_version <<< "$signed_fields"
  info "Signed archive download and SHA-256 verified"
  local extracted="$TEMP_ROOT/main-extracted"
  /bin/mkdir -m 700 "$extracted" ||
    fail "could not create Main native inspection directory"
  /usr/bin/tar -xzf "$archive" -C "$extracted" --no-same-owner ||
    fail "could not unpack verified Main candidate"
  info "Signed archive unpacked"
  local candidate="$extracted/release"
  local inspector="$candidate/equinox-local-first-install.js"
  [ -d "$candidate" ] && [ ! -L "$candidate" ] &&
    [ -f "$inspector" ] && [ ! -L "$inspector" ] ||
    fail "verified Main candidate lacks a normal native release/inspector"
  local inspection
  inspection="$(/usr/bin/env -i HOME="$HOME_DIR" PATH="/usr/bin:/bin:/usr/sbin:/sbin" "$node" "$inspector" --inspect-signed-main     --staged-release "$candidate" --source-sha "$signed_sha"     --version "$signed_version" --target "$TARGET" \
    --signed-pointer-file "$TEMP_ROOT/main-signed-pointer.json" --desktop-lifecycle electron-v1 )" ||
    fail "Main native release metadata does not match the signed full SHA"
  RETIREMENT_RECOVERY="$(printf '%s' "$inspection" | "$node" -e 'const r=JSON.parse(require("node:fs").readFileSync(0,"utf8"));process.stdout.write(r.retirementRecovery==="v1"?"true":"false")')" ||
    fail "Main native inspection receipt is invalid"
  VERIFIED_MAIN_SHA="$signed_sha"
  VERIFIED_MAIN_VERSION="$signed_version"
  info "Verified version $signed_version ($TARGET)"
}

# Node canonicalizes macOS /tmp to /private/tmp when evaluating import.meta.url.
# The pinned verifier checks its entrypoint against process.argv[1]; staging
# under the real path is required or it silently exits without downloading.
TEMP_ROOT="$(/usr/bin/mktemp -d /private/tmp/equinox-local-install.XXXXXX)" || fail "could not create a private temporary directory"

# Preserve the previous product-owned executable roots until the exact signed
# replacement has returned its healthy completion receipt. This is failure
# recovery for the SAME installer, not a separate updater or version rollback.
REINSTALL_BACKUP_ROOT=""
REINSTALL_BACKUP_OWNED=false
REINSTALL_SERVICE_STOPPED=false
REINSTALL_NEW_INSTALL_STARTED=false
REINSTALL_COMMITTED=false
# These are only the product-owned executables/launchers that the signed
# bootstrap rewrites. User configuration, TCC grants and download data stay.
owned_executable_path() {
  case "$1" in
    current|releases|runtime|main-update|equinox-local-app-runtime|equinox-browser-native-host)
      printf '%s/%s' "$INSTALL_ROOT" "$1" ;;
    control-center-app) printf '%s' "$CONTROL_CENTER_APP" ;;
    launch-agent) printf '%s' "$HOME_DIR/Library/LaunchAgents/dev.equinox.local.plist" ;;
    native-host-manifest) printf '%s' "$HOME_DIR/Library/Application Support/Google/Chrome/NativeMessagingHosts/dev.equinox.browser.json" ;;
    *) return 1 ;;
  esac
}
REINSTALL_EXECUTABLES=(current releases runtime main-update control-center-app equinox-local-app-runtime launch-agent equinox-browser-native-host native-host-manifest)
# Only signed, independently admitted candidate code owns these finite operations.
mac_installer() {
  /usr/bin/env -i HOME="$HOME_DIR" USER="$CURRENT_USER" LOGNAME="$CURRENT_USER" \
    PATH="/usr/bin:/bin:/usr/sbin:/sbin" "$MAIN_NODE" "$MAIN_INSTALLER" \
    --mac-installer "$1" "$REINSTALL_CONTEXT"
}
cleanup() {
  local recovery_ok=true
  if [ "$REINSTALL_COMMITTED" != true ] && [ "$REINSTALL_BACKUP_OWNED" = true ] &&
     [ -n "$REINSTALL_BACKUP_ROOT" ] &&
     [ -d "$REINSTALL_BACKUP_ROOT" ] && [ ! -L "$REINSTALL_BACKUP_ROOT" ]; then
    # Observe replacement exit and unregister only a newly introduced app-login
    # item BEFORE restoring any executable. No broad kill or launchd fallback.
    if [ "$REINSTALL_NEW_INSTALL_STARTED" = true ]; then
      if ! mac_installer stop-replacement; then
        recovery_ok=false
        printf '[WARNING] Replacement cleanup unverified; leaving all preserved files untouched.\n' >&2
      fi
    fi
    if [ "$recovery_ok" = true ]; then
      for entry in "${REINSTALL_EXECUTABLES[@]}"; do
        saved="$REINSTALL_BACKUP_ROOT/$entry"
        if [ -e "$saved" ] || [ -L "$saved" ]; then
          current="$(owned_executable_path "$entry")"
          if ! { /bin/rm -rf "$current" && /bin/mv "$saved" "$current"; }; then
            recovery_ok=false
            printf '[WARNING] Recovery failed; preserved %s at %s\n' "$entry" "$saved" >&2
          fi
        elif [ "$REINSTALL_NEW_INSTALL_STARTED" = true ]; then
          if ! /bin/rm -rf "$(owned_executable_path "$entry")"; then
            recovery_ok=false
            printf '[WARNING] Failed to clean new executable: %s\n' "$entry" >&2
          fi
        fi
      done
      # Restoration must be complete before restarting the prior owner. The
      # context was persisted before shutdown, including the before-move gap.
      if [ "$recovery_ok" = true ] && [ "$REINSTALL_SERVICE_STOPPED" = true ]; then
        if ! mac_installer restart; then
          recovery_ok=false
          printf '[WARNING] Files restored but prior owner restart unverified.\n' >&2
        fi
      fi
    fi
    if [ "$recovery_ok" = true ]; then
      /bin/rmdir "$REINSTALL_BACKUP_ROOT" || recovery_ok=false
    fi
  fi
  if [ "$recovery_ok" = true ]; then
    /bin/rm -rf "$TEMP_ROOT" 2>/dev/null || true
  else
    printf '[WARNING] Recovery incomplete; retained preservation at %s and private diagnostics/context at %s\n' "$REINSTALL_BACKUP_ROOT" "$TEMP_ROOT" >&2
  fi
}

handle_signal() {
  trap - HUP INT TERM
  exit 130
}

trap cleanup EXIT
trap handle_signal HUP INT TERM

printf '\n%sEquinox Local | Installer%s\n' "$ACCENT" "$RESET"
printf 'macOS / %s\n\n' "$ARCH"
prepare_verified_main
MAIN_NODE="$TEMP_ROOT/node-v$MAIN_NODE_VERSION-$TARGET/bin/node"
MAIN_INSTALLER="$TEMP_ROOT/main-extracted/release/equinox-local-first-install.js"
MAIN_ARCHIVE="$TEMP_ROOT/main-native.tar.gz"
MAIN_POINTER="$TEMP_ROOT/main-signed-pointer.json"
REINSTALL_CONTEXT="$TEMP_ROOT/managed-owner-context.json"
step 4 "Installing Equinox Local $VERIFIED_MAIN_VERSION"
info "Your settings and data will be preserved."
INSTALL_ROOT="$HOME_DIR/Library/Application Support/Equinox Local"
require_private_directory "$INSTALL_ROOT"
# Never remove user state/config, workspace, secrets, downloads or logs.
# Native executable roots are retained by same-volume rename. If the new
# signed installer or its health receipt fails, the EXIT handler restores A.
REINSTALL_BACKUP_ROOT="$INSTALL_ROOT/.equinox-main-reinstall-preserved"
if [ "${RETIREMENT_RECOVERY:-false}" = true ]; then
  /usr/bin/env -i HOME="$HOME_DIR" USER="$CURRENT_USER" LOGNAME="$CURRENT_USER" TMPDIR="/private/tmp" PATH="/usr/bin:/bin:/usr/sbin:/sbin" "$MAIN_NODE" "$MAIN_INSTALLER" --retire-completed-reinstall recover ||
    fail "previous preserved executable retirement was not verified"
fi
if [ -e "$REINSTALL_BACKUP_ROOT" ] || [ -L "$REINSTALL_BACKUP_ROOT" ]; then
  fail "previous interrupted installation may be recoverable; refusing to replace $REINSTALL_BACKUP_ROOT"
fi
# Reject unsafe prior entries BEFORE stopping the currently healthy service.
# `mv` must be a same-volume rename, not a slow copy-and-delete of a live app.
REINSTALL_VOLUME="$(/usr/bin/stat -f '%d' "$INSTALL_ROOT")" || fail "cannot identify installer volume"
for entry in "${REINSTALL_EXECUTABLES[@]}"; do
  old="$(owned_executable_path "$entry")"
  if [ -L "$old" ] && [ "$entry" != "current" ]; then
    fail "unsafe prior executable entry: $entry"
  fi
  if [ -e "$old" ] || [ -L "$old" ]; then
    [ "$(/usr/bin/stat -f '%u' "$old" 2>/dev/null)" = "$CURRENT_UID" ] ||
      fail "prior executable belongs to another user: $entry"
    [ "$(/usr/bin/stat -f '%d' "$old" 2>/dev/null)" = "$REINSTALL_VOLUME" ] ||
      fail "prior executable is not on the installation volume: $entry"
  fi
done
# Candidate admission and managed/source ownership are independent gates.
# Snapshot only owner/login intent into private transient context, never config.
mac_installer preflight || fail "managed ownership preflight failed; Source/Factory and ambiguous installations are not replaced"
# Make the recovery directory BEFORE touching the running service. Failure
# here must leave the previous healthy installation running.
/bin/mkdir -m 700 "$REINSTALL_BACKUP_ROOT" || fail "cannot preserve previous executable roots"
REINSTALL_BACKUP_OWNED=true
# Set recovery intent BEFORE the request, including lost acknowledgement and
# interruption immediately after shutdown but before any root is renamed.
REINSTALL_SERVICE_STOPPED=true
mac_installer stop || fail "exact prior owner exit was not verified; refusing executable replacement"
for entry in "${REINSTALL_EXECUTABLES[@]}"; do
  old="$(owned_executable_path "$entry")"
  if [ -L "$old" ] && [ "$entry" != "current" ]; then
    fail "unsafe prior executable directory: $entry"
  fi
  if [ -e "$old" ] || [ -L "$old" ]; then
    [ "$(/usr/bin/stat -f '%u' "$old" 2>/dev/null)" = "$CURRENT_UID" ] ||
      fail "prior executable belongs to another user: $entry"
    /bin/mv "$old" "$REINSTALL_BACKUP_ROOT/$entry" || fail "could not preserve previous executable: $entry"
  fi
done
# Every old entry has now been moved; a failed replacement may safely remove
# new product-owned entries that did not exist before this installation.
REINSTALL_NEW_INSTALL_STARTED=true
# Exit code alone cannot prove installation: a prior pinned verifier once
# silently returned success without executing its entrypoint. Require the
# exact signed SHA/version/target completion receipt before retiring A.
fresh_completion="$(/usr/bin/env -i HOME="$HOME_DIR" USER="$CURRENT_USER" LOGNAME="$CURRENT_USER" \
  TMPDIR="/private/tmp" PATH="/usr/bin:/bin:/usr/sbin:/sbin" EQUINOX_LOCAL_INSTALLER_TIMINGS=1 \
  "$MAIN_NODE" "$MAIN_INSTALLER" --install-main-fresh \
  --mac-installer-context "$REINSTALL_CONTEXT" \
  --signed-pointer-file "$MAIN_POINTER" --archive "$MAIN_ARCHIVE")" ||
  fail "fresh signed Main installation failed; attempting to restore previous executables"
step 5 "Confirming healthy installation"
printf '%s' "$fresh_completion" | /usr/bin/env -i HOME="$HOME_DIR" PATH="/usr/bin:/bin:/usr/sbin:/sbin" \
  "$MAIN_NODE" -e '
    const fs=require("node:fs");
    const result=JSON.parse(fs.readFileSync(0,"utf8"));
    if (!result || typeof result!=="object" || Array.isArray(result) ||
        result.status!=="installed" || result.channel!=="main" ||
        result.sourceSha!==process.argv[2] || result.version!==process.argv[3] ||
        result.target!==process.argv[1]) process.exit(1);
  ' "$TARGET" "$VERIFIED_MAIN_SHA" "$VERIFIED_MAIN_VERSION" ||
  fail "signed Main completion receipt missing or differs from the admitted release; restoring previous executables"
REINSTALL_COMMITTED=true
# Cleanup failures never invalidate a healthy exact-SHA signed installation.
if [ "${RETIREMENT_RECOVERY:-false}" = true ]; then
  /usr/bin/env -i HOME="$HOME_DIR" USER="$CURRENT_USER" LOGNAME="$CURRENT_USER" TMPDIR="/private/tmp" PATH="/usr/bin:/bin:/usr/sbin:/sbin" "$MAIN_NODE" "$MAIN_INSTALLER" --retire-completed-reinstall commit "$VERIFIED_MAIN_SHA" ||
    printf '[WARNING] Old executable cleanup deferred: %s\n' "$REINSTALL_BACKUP_ROOT" >&2
else
  /bin/rm -rf "$REINSTALL_BACKUP_ROOT" ||
    printf '[WARNING] Old executable cleanup deferred: %s\n' "$REINSTALL_BACKUP_ROOT" >&2
fi
if [ -d "$CONTROL_CENTER_APP" ] && [ ! -L "$CONTROL_CENTER_APP" ]; then
  /usr/bin/open "$CONTROL_CENTER_APP" >/dev/null 2>&1 || true
fi
printf '\n%s[OK] Equinox Local %s is installed and ready.%s\n\n' "$SUCCESS" "$VERIFIED_MAIN_VERSION" "$RESET"
exit 0
