#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
pid=""
cleanup(){ [[ -z "$pid" ]] || sudo kill "$pid" 2>/dev/null || true; rm -rf "$work"; }
trap cleanup EXIT
ssh-keygen -q -t ed25519 -N '' -f "$work/host"
ssh-keygen -q -t rsa -b 3072 -m PEM -N '' -f "$work/client"
port=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
cat > "$work/config" <<EOF
Port $port
ListenAddress 127.0.0.1
HostKey $work/host
AuthorizedKeysFile $work/client.pub
PidFile $work/pid
StrictModes no
UsePAM yes
PasswordAuthentication no
AllowUsers $(id -un)
EOF
sudo mkdir -p /run/sshd
sudo /usr/sbin/sshd -f "$work/config"
pid=$(cat "$work/pid")
hash=$(python3 -c 'import base64,hashlib,sys; print(hashlib.sha256(base64.b64decode(open(sys.argv[1]).read().split()[1])).hexdigest())' "$work/host.pub")
cc -std=gnu11 -Wall -Wextra -Werror Core/Transport.c Tests/transport.c -lssh2 -lpthread -o "$work/probe"
"$work/probe" "$port" "$(id -un)" "$work/client" "$hash"

