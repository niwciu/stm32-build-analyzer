#!/usr/bin/env bash
# Verify the installed VSIX in real isolated VS Code windows, on real ARM ELF/MAP.
set -Eeuo pipefail

vsix="$(realpath "${1:?VSIX path required}")"
output="$(realpath -m "${2:?Screenshot directory required}")"
mkdir -p "$output"
cli="$(find .vscode-test -type f -path '*/bin/code' -print -quit)"
[[ -n "$cli" ]] || { echo "VS Code from the extension-host tests not found"; exit 1; }
cli="$(realpath "$cli")"
code="$(realpath "$(dirname "$cli")/../code")"
profile="$(mktemp -d)"
pid=""
export SMOKE_DEBUG_PORT=9222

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

mkdir -p "$profile/extensions" "$profile/firmware/build/Release" "$profile/firmware/.vscode"
cat > "$profile/firmware/firmware.s" <<'ASM'
.syntax unified
.cpu cortex-m4
.thumb
.section .isr_vector,"a",%progbits
.word 0x20010000
.word Reset_Handler
.section .text,"ax",%progbits
.global Reset_Handler
.thumb_func
.type Reset_Handler,%function
Reset_Handler:
  bl main
1: b 1b
.size Reset_Handler, .-Reset_Handler
.global main
.thumb_func
.type main,%function
main:
  ldr r0, =input_buffer
  ldr r1, =sample_message
  bl process_input
  bx lr
.size main, .-main
.global process_input
.thumb_func
.type process_input,%function
process_input:
  ldrb r2, [r1]
  strb r2, [r0]
  bx lr
.size process_input, .-process_input
.section .rodata,"a",%progbits
.global sample_message
.type sample_message,%object
sample_message: .asciz "Build Analyzer sample"
.size sample_message, .-sample_message
.section .data,"aw",%progbits
.global configuration
.type configuration,%object
configuration: .word 12345
.size configuration, .-configuration
.section .bss,"aw",%nobits
.global input_buffer
.type input_buffer,%object
input_buffer: .space 512
.size input_buffer, .-input_buffer
.section .ccmram,"aw",%nobits
.global scratch_buffer
scratch_buffer: .space 128
ASM
cat > "$profile/firmware/firmware.ld" <<'LD'
ENTRY(Reset_Handler)
MEMORY
{
  FLASH (rx) : ORIGIN = 0x08000000, LENGTH = 512K
  RAM (rwx) : ORIGIN = 0x20000000, LENGTH = 96K
  CCMRAM (rwx) : ORIGIN = 0x10000000, LENGTH = 32K
}
SECTIONS
{
  .isr_vector : { *(.isr_vector) } > FLASH
  .text : { *(.text*) } > FLASH
  .rodata : { *(.rodata*) } > FLASH
  .data : { *(.data*) } > RAM AT > FLASH
  .bss (NOLOAD) : { *(.bss*) *(COMMON) } > RAM
  .ccmram (NOLOAD) : { *(.ccmram*) } > CCMRAM
}
LD
arm-none-eabi-as -g -mcpu=cortex-m4 -mthumb "$profile/firmware/firmware.s" -o "$profile/firmware/build/Release/firmware.o"
arm-none-eabi-ld -T "$profile/firmware/firmware.ld" -Map="$profile/firmware/build/Release/firmware.map" "$profile/firmware/build/Release/firmware.o" -o "$profile/firmware/build/Release/firmware.elf"
arm-none-eabi-objdump -h "$profile/firmware/build/Release/firmware.elf"
cat > "$profile/firmware/.vscode/settings.json" <<'JSON'
{
  "stm32BuildAnalyzerEnhanced.toolchainPath": "/usr/bin",
  "stm32BuildAnalyzerEnhanced.mapFilePath": "build/Release/firmware.map",
  "stm32BuildAnalyzerEnhanced.elfFilePath": "build/Release/firmware.elf"
}
JSON

settings() {
  mkdir -p "$1/User"
  cat > "$1/User/settings.json" <<'JSON'
{
  "workbench.startupEditor": "none",
  "workbench.colorTheme": "Dark Modern",
  "workbench.enableExperiments": false,
  "chat.disableAIFeatures": true,
  "workbench.secondarySideBar.defaultVisibility": "hidden",
  "telemetry.telemetryLevel": "off",
  "update.mode": "none",
  "extensions.autoUpdate": false,
  "extensions.autoCheckUpdates": false,
  "window.newWindowDimensions": "maximized",
  "window.titleBarStyle": "custom",
  "stm32BuildAnalyzerEnhanced.debug": true
}
JSON
}
settings "$profile/user"
settings "$profile/ordinary-close"
settings "$profile/ordinary-restart"

common=(--no-sandbox --disable-gpu --disable-dev-shm-usage
  --extensions-dir "$profile/extensions"
  --disable-extension GitHub.copilot-chat --disable-extension GitHub.copilot --locale en)
"$cli" "${common[@]}" --user-data-dir "$profile/user" --install-extension "$vsix" --force

launch() {
  local data="$1"
  "$code" "${common[@]}" --user-data-dir "$data" --new-window --disable-workspace-trust --skip-welcome --remote-debugging-port="$SMOKE_DEBUG_PORT" --remote-debugging-address=127.0.0.1 --log trace "$profile/firmware" > "$profile/launch.log" 2>&1 &
  pid=$!
  for attempt in $(seq 1 30); do
    sleep 0.5
    if curl --silent --fail "http://127.0.0.1:$SMOKE_DEBUG_PORT/json/list" >/dev/null 2>&1; then break; fi
  done
  sleep 3
}

focus_workbench() {
  local window
  window="$(xdotool search --onlyvisible --name 'Visual Studio Code' | tail -1)" || return 1
  [[ -n "$window" ]] || return 1
  xdotool windowfocus "$window"
}

command_palette() {
  focus_workbench
  xdotool key --clearmodifiers ctrl+shift+p
  sleep 0.4
  xdotool type --clearmodifiers "$1"
  sleep 0.7
  xdotool key Return
  sleep 0.8
}

ui() {
  node --experimental-websocket .github/scripts/community-banner-ui.mjs "$1"
}

open_analyzer() {
  command_palette 'STM32 Build Analyzer'
  local status height
  if [[ "${1:-}" == fresh ]]; then
    # Prove the banner actually appears at first use, BEFORE resizing the panel.
    status="$(ui classic-dark)"
  else
    status="$(ui status)"
  fi
  echo "Analyzer before any further resizing: $status"
  height="$(node -e 'console.log(JSON.parse(process.argv[1]).viewportHeight)' "$status")"
  if [[ "$height" -lt 500 ]]; then
    command_palette 'View: Toggle Maximized Panel'
  fi
}

capture() {
  import -window root "$output/$1"
}

check_state() {
  # Wait for the acknowledged render to be flushed to the editor's persistent storage.
  python3 - "$1/User/globalStorage/state.vscdb" <<'PY'
import json, os, pathlib, sqlite3, sys, time
for _ in range(25):
    try:
        if os.path.exists(sys.argv[1]):
            with sqlite3.connect(sys.argv[1]) as db:
                row = db.execute("SELECT value FROM ItemTable WHERE key = ?", (
                    "niwciu.stm32-build-analyzer-enhanced",
                )).fetchone()
            if row and json.loads(row[0]).get("communityInvitation.universalBuildAnalyzer2026") is True:
                directory = pathlib.Path(sys.argv[1]).parent / 'niwciu.stm32-build-analyzer-enhanced'
                if (directory / 'community-invitation-2026.seen').is_file() and not (directory / 'community-invitation-2026.claim').exists():
                    print("The confirmed render and the cross-window marker were persisted.")
                    break
    except (sqlite3.Error, ValueError):
        pass
    time.sleep(.4)
else:
    raise AssertionError("The invitation's confirmed render was not persisted")
PY
}

diagnostic() {
  capture 'debug-failure.png' || true
  grep -RiE '(communityInvitation|Community invitation|STM32 Webview|doActivateExtension.*niwciu|Failed to parse)' "$profile"/user/logs "$profile"/ordinary-close/logs "$profile"/ordinary-restart/logs 2>/dev/null | tail -80 || true
  find "$profile" -name 'community-invitation-2026.*' -print 2>/dev/null || true
}
trap 'diagnostic' ERR

# The invitation is not a startup toast. Open the analyzer explicitly.
launch "$profile/user"
if grep -RiE 'doActivateExtension.*niwciu\.stm32-build-analyzer-enhanced.*onStartupFinished' "$profile/user/logs" >/dev/null 2>&1; then
  echo "The invitation unexpectedly caused startup activation"; exit 1
fi
open_analyzer fresh
ui classic-dark
check_state "$profile/user"
capture community-banner-classic-dark.png
ui table
ui table-dark
capture community-banner-table-dark.png

# User theme changes without reloading the same analyzer webview.
python3 - "$profile/user/User/settings.json" <<'PY'
import json, sys
p=sys.argv[1]
with open(p) as f: settings=json.load(f)
settings["workbench.colorTheme"]="Light Modern"
with open(p,"w") as f: json.dump(settings,f)
PY
ui table-light
capture community-banner-table-light.png
ui dismiss
ui hidden
capture community-banner-dismissed.png
ui classic
ui classic-hidden
ui table
ui table-hidden
stop_code

launch "$profile/user"
open_analyzer
ui hidden
capture community-banner-after-restart.png
stop_code

# Independent profile: close the panel and VS Code WITHOUT choosing the X/link.
launch "$profile/ordinary-close"
open_analyzer fresh
ui classic-dark
check_state "$profile/ordinary-close"
focus_workbench
xdotool key --clearmodifiers ctrl+j
sleep 1
open_analyzer
ui hidden
capture community-banner-after-panel-close.png
stop_code

# A third profile proves an untouched, still-visible banner is consumed by a normal restart.
launch "$profile/ordinary-restart"
open_analyzer fresh
ui classic-dark
check_state "$profile/ordinary-restart"
stop_code
launch "$profile/ordinary-restart"
open_analyzer
ui hidden
capture community-banner-after-normal-restart.png
echo 'Verified real ARM build data, Classic/Table, dark/light, dismissal, panel closure and restart.'
