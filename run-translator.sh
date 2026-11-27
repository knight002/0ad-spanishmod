#!/bin/bash
# Start the spanishmod local translation service (Ollama-backed).
#
# The Ollama server is expected to already be running (default:
# http://192.168.0.74:11434). Override with OLLAMA_URL / OLLAMA_MODEL env vars.
#
# Usage:
#   ./run-translator.sh            # start the service (foreground)
#   ./run-translator.sh --seed     # also (re)seed the cache first
#   ./run-translator.sh --stop     # stop a service started by --daemon
#   ./run-translator.sh --daemon   # start in background

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVICE="$SCRIPT_DIR/translate_service.py"
SEED="$SCRIPT_DIR/seed_cache.py"

# Locate the moddata/spanishmod dir the game actually uses.
# 0 A.D. on Linux keeps per-user moddata under <data>/mods/user/moddata.
# When 0 A.D. runs as a snap, its $HOME is $HOME/snap/0ad/current, so that is
# where the game reads/writes moddata - check it first.
find_moddata() {
    local candidates=(
        "$HOME/snap/0ad/current/.local/share/0ad"
        "$HOME/.local/share/0ad"
        "$HOME/.config/0ad"
    )
    for base in "${candidates[@]}"; do
        if [ -d "$base/mods/user/moddata" ]; then
            echo "$base/mods/user/moddata/spanishmod"
            return 0
        fi
    done
    # Fall back to the first candidate's expected path.
    echo "${candidates[0]}/mods/user/moddata/spanishmod"
}

MODDATA="$(find_moddata)"
PIDFILE="$MODDATA/.service.pid"

mkdir -p "$MODDATA"

check_ollama() {
    curl -s --connect-timeout 3 "$OLLAMA_URL/api/tags" > /dev/null 2>&1
}

case "$1" in
    --stop)
        if [ -f "$PIDFILE" ]; then
            kill "$(cat "$PIDFILE")" 2>/dev/null && echo "stopped."
            rm -f "$PIDFILE"
        else
            echo "no pidfile at $PIDFILE"
        fi
        exit 0
        ;;
    --daemon)
        nohup python3 "$SERVICE" --moddata "$MODDATA" >> "$MODDATA/service.log" 2>&1 &
        echo $! > "$PIDFILE"
        echo "started in background (pid $(cat "$PIDFILE")), log: $MODDATA/service.log"
        exit 0
        ;;
    --seed)
        python3 "$SEED" --moddata "$MODDATA"
        exit 0
        ;;
esac

echo "spanishmod translation service"
echo "  moddata : $MODDATA"
echo "  ollama  : ${OLLAMA_URL:-http://192.168.0.74:11434} (model ${OLLAMA_MODEL:-qwen3.8:27b})"

if ! check_ollama; then
    echo "warning: cannot reach Ollama at ${OLLAMA_URL:-http://192.168.0.74:11434} - cached phrases still work"
fi

exec python3 "$SERVICE" --moddata "$MODDATA"
