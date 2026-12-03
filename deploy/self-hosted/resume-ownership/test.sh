#!/bin/sh
set -eu

if [ "$(id -u)" != 0 ]; then
  echo 'Run as root in an isolated Linux environment (requires chown capability).' >&2
  exit 1
fi
src=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
cc -std=c11 -O2 -Wall -Wextra -Werror -o "$tmp/migrate" "$src/resume-ownership.c"
key=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
key2=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
root="$tmp/volume"
mkdir "$root"

# Fresh empty Docker volumes become private and owned by the app/worker.
"$tmp/migrate" "$root"
[ "$(stat -c '%u:%a' "$root")" = 20002:700 ]
"$tmp/migrate" "$root"

# Existing and already-migrated files retain contents and all permission bits.
chown 1001 "$root"
chmod 750 "$root"
printf 'private content' > "$root/$key"
printf 'already migrated' > "$root/$key2"
chown 1001 "$root/$key"
chown 20002 "$root/$key2"
chmod 640 "$root/$key"
chmod 600 "$root/$key2"
"$tmp/migrate" "$root"
[ "$(stat -c '%u:%a' "$root")" = 20002:750 ]
[ "$(stat -c '%u:%a' "$root/$key")" = 20002:640 ]
[ "$(stat -c '%u:%a' "$root/$key2")" = 20002:600 ]
[ "$(cat "$root/$key")" = 'private content' ]
[ "$(cat "$root/$key2")" = 'already migrated' ]
"$tmp/migrate" "$root"

# Every invalid tree is rejected before any otherwise-valid file is changed.
expect_rejected() {
  if "$tmp/migrate" "$root"; then echo 'unexpected acceptance' >&2; exit 1; fi
  [ "$(stat -c %u "$root")" = 1001 ]
  [ "$(stat -c %u "$root/$key")" = 1001 ]
  [ "$(cat "$root/$key")" = 'private content' ]
}
chown 1001 "$root" "$root/$key"
rm "$root/$key2"
ln -s "$root/$key" "$root/$key2"
expect_rejected
rm "$root/$key2"
printf bad > "$root/$key2"
chown 1234 "$root/$key2"
expect_rejected
rm "$root/$key2"
mkdir "$root/$key2"
expect_rejected
rmdir "$root/$key2"
printf bad > "$root/unexpected"
expect_rejected
rm "$root/unexpected"
ln "$root/$key" "$tmp/external-link"
expect_rejected
rm "$tmp/external-link"

# A root-owned volume is only accepted when empty.
chown 0 "$root"
if "$tmp/migrate" "$root"; then echo 'accepted nonempty fresh volume' >&2; exit 1; fi
[ "$(stat -c %u "$root/$key")" = 1001 ]
chown 1234 "$root"
if "$tmp/migrate" "$root"; then echo 'accepted unexpected root owner' >&2; exit 1; fi
ln -s "$root" "$tmp/symlink-root"
if "$tmp/migrate" "$tmp/symlink-root"; then echo 'accepted symlink root' >&2; exit 1; fi
printf 'resume-ownership tests passed\n'
