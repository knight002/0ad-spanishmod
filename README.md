# spanishmod - Spanish Chat Translator for 0 A.D. 0.28.0

Automatically translates Spanish chat messages to English in-game.

## Features

- Detects Spanish text using character analysis (áéíóúñ¿¡)
- Translates common Spanish words and phrases to English
- Displays both original and translated text in format: `(ES) original -> (EN) translated`
- Works in multiplayer games
- No internet connection required (dictionary-based)
- Compatible with 0 A.D. 0.28.0

## Installation

### Option 1: Clone with Git (Recommended)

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

## Usage

Once enabled, any chat message that appears to be in Spanish will automatically show with its English translation. For example:

- Input: `¡Hola! ¿Dónde estás?`
- Display: `(ES) ¡Hola! ¿Dónde estás? -> (EN) hello! where are you?`

## Requirements

- 0 A.D. version 0.28.0 or higher

## Translation Coverage

The mod includes 100+ common Spanish words covering:
- Greetings (hola, adiós, buenos días)
- Game terms (atacar, defensa, soldado, ejército)
- Resources (madera, piedra, comida, oro)
- Questions (dónde, cuándo, por qué, quién)
- Common verbs (ir, venir, estar, tener, hacer)

## How It Works

The mod modifies `gui/session/chat/ChatMessageFormatPlayer.js` to intercept chat messages BEFORE they are escaped/formatted. This ensures:
- Spanish text is detected and translated
- The output format `(ES) original -> (EN) translated` avoids markup conflicts
- All original 0 A.D. chat functionality is preserved

## Limitations

- Dictionary-based translation (word-by-word, not grammatical)
- Best for common phrases and gaming terminology
- Complex sentences may not translate perfectly

## Extending the Dictionary

Edit `gui/session/chat/ChatMessageFormatPlayer.js` and add more words to the `spanishWords` object:

```javascript
"your_spanish_word": "english_translation"
```

### 0ad repo

https://gitea.wildfiregames.com/0ad/0ad.git

