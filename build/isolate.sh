#!/usr/bin/env bash
# Run a command as another user in a closed-off view of this machine. In that view nothing can
# be changed except the user's home folder and a private /tmp, no other home folder and no other
# program is visible, and no program can gain rights. When the command ends, everything it
# started is stopped.
#
# This is how the workflow runs outside code (the python-holidays package and whatever its
# installation brings along, see build/attempt.sh): it can leave files in its home folder, and
# nothing else.
# Usage, as root: isolate.sh USER COMMAND [ARGUMENT...]
set -euo pipefail
user=$1; shift
home=$(getent passwd "$user" | cut -d: -f6)
group=$(getent passwd "$user" | cut -d: -f4)
homes=$(dirname "$home")
if [ ! -d "$home" ] || [ "$homes" = / ] || [ "$(id -u "$user")" = 0 ]; then
  echo "isolate: $user needs to be an ordinary user with a home folder" >&2
  exit 1
fi
exec unshare --mount --pid --fork --kill-child --mount-proc --propagation private -- \
  bash --noprofile --norc -euo pipefail -c '
    user=$1 group=$2 home=$3 homes=$4; shift 4
    as_user() { setpriv --reuid "$user" --regid "$group" --init-groups --no-new-privs -- "$@"; }

    mount -t tmpfs -o mode=1777,nosuid,nodev tmpfs /tmp
    mount -t tmpfs -o mode=1777,nosuid,nodev tmpfs /dev/shm
    mkdir /tmp/home                          # the user sees its own home folder and no other
    mount --bind "$home" /tmp/home
    mount -t tmpfs -o mode=755 tmpfs "$homes"
    mkdir -p "$home"
    mount --move /tmp/home "$home"
    rmdir /tmp/home

    while read -r at; do                     # everything else becomes read-only, in this view only
      case "$at" in "$home" | /tmp | /dev/shm | /proc | /proc/* | /dev/pts) continue ;; esac
      mount -o remount,bind,ro -- "$at" 2>/dev/null || echo "isolate: left as it is: $at" >&2
    done < <(findmnt -rno TARGET)

    IFS=: read -ra dirs <<<"$PATH"           # make sure of it where it matters most, by trying
    for dir in / /etc /opt /usr/share /usr/local/bin "$homes" "${dirs[@]}"; do
      [ -d "$dir" ] || continue
      probe="$dir/.isolate-probe"
      if as_user mkdir -- "$probe" 2>/dev/null; then
        rmdir -- "$probe" 2>/dev/null || true
        echo "isolate: $dir can still be written" >&2
        findmnt -no TARGET,FSTYPE,VFS-OPTIONS -T "$dir" >&2 || true
        exit 1
      fi
    done
    cd "$home"
    exec setpriv --reuid "$user" --regid "$group" --init-groups --no-new-privs -- "$@"
  ' isolate "$user" "$group" "$home" "$homes" "$@"
