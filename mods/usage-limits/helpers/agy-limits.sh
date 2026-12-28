#!/bin/sh
NOT_INSTALLED=127
NO_REPLY=1
DEADLINE_S=${HERDR_USAGE_AGY_DEADLINE_S:-25}
USAGE_SINCE=1001011

AGY=$(command -v "${HERDR_USAGE_AGY_BIN:-agy}" 2>/dev/null) || AGY="$HOME/.local/bin/agy"
[ -x "$AGY" ] || exit "$NOT_INSTALLED"

dir=$(mktemp -d "${TMPDIR:-/tmp}/herdr-agy-limits.XXXXXX") || exit "$NO_REPLY"
trap 'rm -rf "$dir"' EXIT INT TERM
cd "$dir" || exit "$NO_REPLY"
end=$(($(date +%s) + DEADLINE_S))

export AGY_CLI_DISABLE_AUTO_UPDATE=true

ask() {
  "$AGY" "$@" </dev/null >out 2>err &
  pid=$!
  while [ "$(date +%s)" -lt "$end" ]; do
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.2
  done
  if kill -0 "$pid" 2>/dev/null; then
    kill "$pid" 2>/dev/null
    sleep 0.2
    kill -9 "$pid" 2>/dev/null
  fi
  wait "$pid" 2>/dev/null
}

stop_with() {
  printf '{"problem":"%s"}\n' "$1"
  exit 0
}

if ! ask usage --json; then
  if grep -qi 'sign in' out err; then stop_with signed-out; fi
  stop_with unreachable
fi
grep -m1 '^{' out || exit "$NO_REPLY"
