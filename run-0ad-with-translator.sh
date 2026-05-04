#!/bin/bash
# Wrapper script to run 0 A.D. with Spanish translator support

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MODDATA_DIR="$HOME/.local/share/0ad/moddata/spanishmod"
PID_FILE="$MODDATA_DIR/.pids"
CLEANUP_DONE=0

# Create moddata directory
mkdir -p "$MODDATA_DIR"

# Function to check if LibreTranslate is running
check_libretranslate() {
    curl -s --connect-timeout 2 http://localhost:5000/translate > /dev/null 2>&1
    return $?
}

# Function to start LibreTranslate
start_libretranslate() {
    echo "Starting LibreTranslate..."

    # Check if Docker is available
    if command -v docker &> /dev/null; then
        # Stop any existing container with the same name
        docker stop libretranslate-0ad 2>/dev/null
        docker rm libretranslate-0ad 2>/dev/null

        # Start LibreTranslate with Docker
        docker run -d --name libretranslate-0ad -p 5000:5000 libretranslate/libretranslate

        echo "Waiting for LibreTranslate to start..."
        for i in {1..30}; do
            if check_libretranslate; then
                echo "LibreTranslate is ready!"
                return 0
            fi
            sleep 1
        done
        echo "Warning: LibreTranslate may not have started properly"
        return 1
    else
        # Try running locally with Python
        if command -v libretranslate &> /dev/null; then
            libretranslate &
            LT_PID=$!
            echo "LibreTranslate PID: $LT_PID"
            echo $LT_PID > "$MODDATA_DIR/.lt_pid"

            echo "Waiting for LibreTranslate to start..."
            for i in {1..30}; do
                if check_libretranslate; then
                    echo "LibreTranslate is ready!"
                    return 0
                fi
                sleep 1
            done
        fi
        echo "Warning: Could not start LibreTranslate (Docker or libretranslate not found)"
        echo "Translation API will not be available. Using dictionary only."
        return 1
    fi
}

# Function to start translation proxy
start_proxy() {
    echo "Starting translation proxy..."
    python3 "$SCRIPT_DIR/translate_proxy.py" &
    PROXY_PID=$!
    echo "Proxy PID: $PROXY_PID"
    echo $PROXY_PID > "$MODDATA_DIR/.proxy_pid"
}

# Cleanup function
cleanup() {
    if [ $CLEANUP_DONE -eq 1 ]; then
        return
    fi
    CLEANUP_DONE=1

    echo ""
    echo "Cleaning up..."

    # Stop translation proxy
    if [ -f "$MODDATA_DIR/.proxy_pid" ]; then
        PROXY_PID=$(cat "$MODDATA_DIR/.proxy_pid")
        if [ -n "$PROXY_PID" ]; then
            echo "Stopping translation proxy (PID: $PROXY_PID)..."
            kill $PROXY_PID 2>/dev/null
        fi
        rm -f "$MODDATA_DIR/.proxy_pid"
    fi

    # Stop LibreTranslate (Docker)
    if command -v docker &> /dev/null; then
        docker stop libretranslate-0ad 2>/dev/null
        docker rm libretranslate-0ad 2>/dev/null
    fi

    # Stop local LibreTranslate
    if [ -f "$MODDATA_DIR/.lt_pid" ]; then
        LT_PID=$(cat "$MODDATA_DIR/.lt_pid")
        if [ -n "$LT_PID" ]; then
            echo "Stopping LibreTranslate (PID: $LT_PID)..."
            kill $LT_PID 2>/dev/null
        fi
        rm -f "$MODDATA_DIR/.lt_pid"
    fi

    echo "Cleanup complete."
}

# Set up trap to cleanup on exit
trap cleanup EXIT INT TERM

# Start LibreTranslate (if not already running)
if ! check_libretranslate; then
    start_libretranslate
else
    echo "LibreTranslate is already running."
fi

# Start translation proxy
start_proxy

# Wait a moment for services to initialize
sleep 2

# Start 0 A.D.
echo ""
echo "Starting 0 A.D...."
echo "Press Ctrl+C to stop all services."
echo ""

if command -v 0ad &> /dev/null; then
    0ad
elif [ -f /snap/bin/0ad ]; then
    /snap/bin/0ad
else
    echo "Error: 0 A.D. not found. Please install it or adjust the path."
    exit 1
fi
