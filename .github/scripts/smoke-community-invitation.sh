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
  "chat.disableAIFeatures": true,
  "workbench.secondarySideBar.defaultVisibility": "hidden",
  "telemetry.telemetryLevel": "off",
  "stm32BuildAnalyzerEnhanced.debug": true,
  "update.mode": "none",
  "extensions.autoUpdate": false,
  "extensions.autoCheckUpdates": false,
  "window.newWindowDimensions": "maximized",
  "window.titleBarStyle": "custom"
}
JSON

common=(--no-sandbox --disable-gpu --disable-dev-shm-usage
  --user-data-dir "$profile/user" --extensions-dir "$profile/extensions"
  --disable-extension GitHub.copilot-chat --disable-extension GitHub.copilot --locale en)
"$cli" "${common[@]}" --install-extension "$vsix" --force

launch() {
  "$code" "${common[@]}" --new-window --disable-workspace-trust --skip-welcome --log trace > "$profile/launch.log" 2>&1 &
  pid=$!
}

capture() {
  import -window root "$1"
  convert "$1" -resize 150% "$profile/ocr.png"
  tesseract "$profile/ocr.png" stdout --psm 11 2>/dev/null | tr '\n' ' ' > "$profile/ocr.txt"
}

show_notification_center() {
  local window
  window="$(xdotool search --onlyvisible --name 'Visual Studio Code' | tail -1)" || return 0
  [[ -n "$window" ]] || return 0
  xdotool windowfocus "$window" || return 0
  xdotool key --clearmodifiers ctrl+k ctrl+n || true
}

is_invitation_visible() {
  grep -Eqi 'Join (the )?discussion|Help make Build Analyzer|This message will only appear once' "$profile/ocr.txt"
}

diagnostic() {
  echo "OCR:"
  cat "$profile/ocr.txt" || true
  echo "Analyzer activation log:"
  grep -RiE '(doActivateExtension.*niwciu|Unable to show or open the community invitation|STM32 Extension.*Activating|STM32 Provider.*Initialized)' "$profile/user/logs" || true
  echo "Current extension storage:"
  python3 - "$profile/user/User/globalStorage/state.vscdb" <<'PY'
import os, sqlite3, sys
if os.path.exists(sys.argv[1]):
    with sqlite3.connect(sys.argv[1]) as db:
        print(db.execute("SELECT value FROM ItemTable WHERE key = ?", (
            "niwciu.stm32-build-analyzer-enhanced",
        )).fetchone())
PY
}

launch
seen=false
mkdir -p "$output/debug-frames"
for attempt in $(seq 1 30); do
  sleep 0.75
  if ! kill -0 "$pid" 2>/dev/null; then
    diagnostic
    exit 1
  fi
  capture "$output/community-invitation.png"
  if [[ "$attempt" -le 12 ]]; then
    cp "$output/community-invitation.png" "$output/debug-frames/frame-$attempt.png"
  fi
  if is_invitation_visible; then
    seen=true
    break
  fi
  if [[ "$attempt" == 7 ]]; then
    show_notification_center
  fi
done
[[ "$seen" == true ]] || { diagnostic; exit 1; }
rm -rf "$output/debug-frames"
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
  if [[ "$attempt" == 7 ]]; then
    show_notification_center
  fi
  if ! kill -0 "$pid" 2>/dev/null; then
    cat "$profile/launch.log"
    exit 1
  fi
  capture "$output/community-invitation-after-restart.png"
  if is_invitation_visible; then
    echo "The invitation appeared again after restarting VS Code"
    exit 1
  fi
done
# Confirm that the analyzer actually activated during the second VS Code session.
latest_log_dir="$(find "$profile/user/logs" -mindepth 1 -maxdepth 1 -type d | sort | tail -1)"
grep -RiE 'doActivateExtension.*niwciu\.stm32-build-analyzer-enhanced' "$latest_log_dir" | tail -1
echo "The invitation did not reappear after relaunch."
