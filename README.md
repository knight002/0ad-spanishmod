# spanishmod - Spanish Chat Translator for 0 A.D. 0.28.0

Automatically translates Spanish chat messages to English in-game.

## Features

- Detects Spanish text using character analysis (áéíóúñ¿¡)
- Translates common Spanish words and phrases to English
- **Full sentence translation** via LibreTranslate API (optional)
- **Local caching** - translations are saved and reused
- Displays both original and translated text in format: `(ES) original -> (EN) translated`
- Works in multiplayer games
- **Offline mode** - dictionary-based translation works without internet
- **Online mode** - API provides better full-sentence translations
- Compatible with 0 A.D. 0.28.0

## Quick Start with API Translation (Recommended)

The easiest way to run with full sentence translation:

```bash
cd ~/.local/share/0ad/mods/spanishmod
./run-0ad-with-translator.sh
```

This script automatically starts LibreTranslate and the translation proxy before launching 0 A.D.

## Installation

### Option 1: Clone with Git

```bash
# Clone this repository into your 0 A.D. mods folder
git clone https://github.com/knight002/0ad-spanishmod.git ~/.local/share/0ad/mods/spanishmod
```

### Option 2: Manual Download

1. Download the mod from: https://github.com/knight002/0ad-spanishmod/archive/refs/heads/main.zip
2. Extract and copy the `spanishmod` folder to your 0 A.D. mods directory:
   - **Linux**: `~/.local/share/0ad/mods/` or `~/.config/0ad/mods/`
   - **Windows**: `C:\Users\YourName\Documents\My Games\0ad\mods\`
   - **macOS**: `~/Library/Application Support/0ad/mods`

### Activate the Mod

1. Launch 0 A.D.
2. Go to **Settings → Mod Selection**
3. Enable "Spanish Chat Translator" and click **Reload**

## Translation API Setup (Optional)

The mod supports **full sentence translation** via LibreTranslate for better accuracy.

### Method 1: Automatic (Using Wrapper Script)

```bash
cd ~/.local/share/0ad/mods/spanishmod
./run-0ad-with-translator.sh
```

This will:
1. Start LibreTranslate (using Docker or local install)
2. Start the translation proxy
3. Launch 0 A.D.
4. Clean up everything when you exit

### Method 2: Manual Setup

**Step 1: Install LibreTranslate**

With Docker (recommended):
```bash
docker run -d --name libretranslate -p 5000:5000 libretranslate/libretranslate
```

Or with Python:
```bash
pip install libretranslate
libretranslate
```

**Step 2: Start the translation proxy**
```bash
cd ~/.local/share/0ad/mods/spanishmod
python3 translate_proxy.py
```

**Step 3: Launch 0 A.D.**
```bash
0ad
```

## Usage

Once enabled, any chat message that appears to be in Spanish will automatically show with its English translation. For example:

- Input: `¡Hola! ¿Dónde estás?`
- Display: `(ES) ¡Hola! ¿Dónde estás? -> (EN) hello! where are you?`

With API translation enabled, full sentences are translated more accurately.

## How It Works

The mod modifies `gui/session/chat/ChatMessageFormatPlayer.js` to intercept chat messages.

### Translation Flow

1. **Dictionary Check**: First checks built-in dictionary (100+ words)
2. **API Queue**: If no dictionary match, queues sentence for API translation
3. **Local Cache**: API translations are saved to `moddata/spanishmod/dictionary.json`
4. **Auto-Update**: Chat messages update automatically when translation completes

### Two Modes

| Mode | When | Translation Quality |
|------|------|---------------------|
| **Offline** | No API running | Word-by-word (basic) |
| **Online** | API running | Full sentence (better) |

### File-Based IPC

Since 0 A.D. GUI JavaScript can't make HTTP requests, the mod uses file-based communication:

```
0 A.D. → queue.json → translate_proxy.py → LibreTranslate API
                                     ↓
0 A.D. ← dictionary.json ← translate_proxy.py
```

## Requirements

- 0 A.D. version 0.28.0 or higher
- For API translation: Docker or Python 3 with requests library

## Translation Coverage

The mod includes 100+ common Spanish words covering:
- Greetings (hola, adiós, buenos días)
- Game terms (atacar, defensa, soldado, ejército)
- Resources (madera, piedra, comida, oro)
- Questions (dónde, cuándo, por qué, quién)
- Common verbs (ir, venir, estar, tener, hacer)

## Extending the Dictionary

Edit `gui/session/chat/ChatMessageFormatPlayer.js` and add more words to the `spanishWords` object:

```javascript
"your_spanish_word": "english_translation"
```

Translations from the API are automatically saved to `moddata/spanishmod/dictionary.json` and persist between sessions.
