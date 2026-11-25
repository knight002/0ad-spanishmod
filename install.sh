#!/bin/bash
# Installation script for spanishmod

echo "spanishmod - Installation"
echo "======================================"
echo ""

# Detect OS and set mod path
if [[ "$OSTYPE" == "linux-gnu"* ]]; then
    MOD_PATH="$HOME/.local/share/0ad/mods"
    if [ ! -d "$MOD_PATH" ]; then
        MOD_PATH="$HOME/.config/0ad/mods"
    fi
elif [[ "$OSTYPE" == "darwin"* ]]; then
    MOD_PATH="$HOME/Library/Application Support/0ad/mods"
elif [[ "$OSTYPE" == "msys" ]] || [[ "$OSTYPE" == "cygwin" ]]; then
    MOD_PATH="$USERPROFILE/Documents/My Games/0ad/mods"
else
    echo "Unknown OS. Please manually copy the spanishmod folder to your 0 A.D. mods directory."
    exit 1
fi

echo "Mod path: $MOD_PATH"
echo ""

# Create mods directory if it doesn't exist
mkdir -p "$MOD_PATH"

# Copy mod
if [ -d "$MOD_PATH/spanishmod" ]; then
    echo "Existing installation found. Overwriting..."
    rm -rf "$MOD_PATH/spanishmod"
fi

cp -r . "$MOD_PATH/spanishmod"

if [ $? -eq 0 ]; then
    echo ""
    echo "Mod installed successfully!"
    echo ""
    echo "Next steps:"
    echo "1. Start the translation service:  cd $MOD_PATH/spanishmod && ./run-translator.sh"
    echo "   (requires a running Ollama server with the model pulled)"
    echo "2. Launch 0 A.D."
    echo "3. Go to Settings → Mod Selection"
    echo "4. Enable 'Spanish Chat Translator'"
    echo "5. Click 'Reload'"
else
    echo "Installation failed!"
    exit 1
fi
