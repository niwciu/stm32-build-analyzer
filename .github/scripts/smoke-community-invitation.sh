#!/usr/bin/env bash
# Verify the installed VSIX in a real, isolated VS Code window.
# Run under xvfb-run; dependencies: ImageMagick, Tesseract, Python 3.
set -euo pipefail

vsix="$(realpath "${1:?VSIX path required}")"
output="$(realpath -m "${2:?Screenshot directory required}")"
mkdir -p "$output"
cli="$(find .vscode-test -type f -path '*/bin/code' -print -quit)"
[[ -n "$cli" ]] || { echo "VS Code from the extension-host tests not found"; exit 1; }
cli="$(realpath "$cli")"
code="$(realpath "$(dirname "$cli")/../code")"
profile="$(mktemp -d)"
pid=""
stop_code() {
  if [[ -n "$pid" ]]; then
    kill -TERM "$pid" 2>/dev/null || true
    for attempt in $(seq 1 25); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.2
    done
    kill -KILL "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
    pid=""
  fi
}
cleanup() {
  stop_code
  rm -rf "$profile"
}
trap cleanup EXIT

mkdir -p "$profile/user/User" "$profile/extensions"
cat > "$profile/user/User/settings.json" <<'JSON'
{
  "workbench.startupEditor": "none",
  "workbench.colorTheme": "Dark Modern",
  "workbench.enableExperiments": false,
  "telemetry.telemetryLevel": "off",
  "update.mode": "none",
  "extensions.autoUpdate": false,
  "extensions.autoCheckUpdates": false,
  "window.newWindowDimensions": "maximized",
  "window.titleBarStyle": "custom"
}
JSON

common=(--no-sandbox --disable-gpu --disable-dev-shm-usage
  --user-data-dir "$profile/user" --extensions-dir "$profile/extensions")
"$cli" "${common[@]}" --install-extension "$vsix" --force

launch() {
  "$code" "${common[@]}" --new-window --disable-workspace-trust --skip-welcome --log trace > "$profile/launch.log" 2>&1 &
  pid=$!
}

capture() {
  import -window root "$1"
  tesseract "$1" stdout --psm 11 2>/dev/null | tr '\n' ' ' > "$profile/ocr.txt"
}

launch
seen=false
for attempt in $(seq 1 35); do
  sleep 0.75
  if ! kill -0 "$pid" 2>/dev/null; then
    cat "$profile/launch.log"
    exit 1
  fi
  capture "$output/community-invitation.png"
  if grep -Fqi 'Join the discussion' "$profile/ocr.txt"; then
    seen=true
    break
  fi
done
[[ "$seen" == true ]] || { cat "$profile/ocr.txt"; cat "$profile/launch.log"; exit 1; }
echo "The installed VSIX displayed its invitation."
# Allow VS Code to flush its pending global storage write before relaunch.
sleep 2
stop_code

python3 - "$profile/user/User/globalStorage/state.vscdb" <<'PY'
import json, sqlite3, sys
with sqlite3.connect(sys.argv[1]) as db:
    row = db.execute("SELECT value FROM ItemTable WHERE key = ?", (
        "niwciu.stm32-build-analyzer-enhanced",
    )).fetchone()
assert row and json.loads(row[0]).get("communityInvitation.universalBuildAnalyzer2026") is True
print("The campaign key persisted across shutdown.")
PY

launch
for attempt in $(seq 1 12); do
  sleep 1
  if ! kill -0 "$pid" 2>/dev/null; then
    cat "$profile/launch.log"
    exit 1
  fi
  capture "$output/community-invitation-after-restart.png"
  if grep -Fqi 'Join the discussion' "$profile/ocr.txt"; then
    echo "The invitation appeared again after restarting VS Code"
    exit 1
  fi
done
# Confirm that the analyzer actually activated during the second VS Code session.
latest_log_dir="$(find "$profile/user/logs" -mindepth 1 -maxdepth 1 -type d | sort | tail -1)"
grep -RiE 'doActivateExtension.*niwciu\.stm32-build-analyzer-enhanced.*onStartupFinished' "$latest_log_dir" | tail -1
echo "The invitation did not reappear after relaunch."
