# spanishmod - Spanish ↔ English Chat Translator for 0 A.D.

**Repository:** <https://github.com/knight002/0ad-spanishmod>

Bidirectional Spanish/English chat translation for 0 A.D. 0.28, powered by a
local [Ollama](https://ollama.com) model. Works both **in-game** and in the
**Match Set-up / ready room**. Other players' chat is auto-translated when it's
translatable (the LLM decides); you can also send English and have it delivered
as Spanish. A shared translation cache grows over time, so repeated phrases are
instant.

## How it works

The in-game JavaScript sandbox has **no network access**, so the mod talks to a
small local service through plain files in your `moddata/spanishmod/` folder:

- `dictionary.json` - the shared translation cache (grows as you play).
- `queue_<n>.json`  - one request per new phrase the game wants translated.

```
 in-game JS  ──writes queue_*.json──▶  translate_service.py  ──▶  Ollama (qwen3.8:27b)
 in-game JS  ◀──polls dictionary.json──  (appends result to cache, atomically)
```

**The model is the language detector.** There is no local heuristic deciding
"this looks Spanish." Every other-player phrase is sent to the LLM, which
either returns a translation or a `SKIP` token (meaning "already in the target
language / not translatable"). `SKIP` results are cached too, so a phrase like
`gg` or `ok` costs one call and is then left alone forever. A small safety net
re-prompts the model if it wrongly `SKIP`s a genuine Spanish line.

Both the JS `norm()` and the Python `norm()` produce the same cache key
(accents stripped, lowercased, whitespace collapsed, edge punctuation removed),
so lookups always line up.

## Requirements

- 0 A.D. 0.28+
- Python 3.8+ (no third-party packages - stdlib only)
- An [Ollama](https://ollama.com) server with a chat model pulled
  (default `qwen3.8:27b`). It may be on the local machine or the LAN.

Pull the model on the Ollama host:

```bash
ollama pull qwen3.8:27b
```

## Installation

**Option 1: Clone with Git (recommended)**

```bash
git clone https://github.com/knight002/0ad-spanishmod.git <your 0 A.D. mods dir>/spanishmod
```

**Option 2: Download the latest release/zip**

```bash
# e.g. https://github.com/knight002/0ad-spanishmod/archive/refs/heads/main.zip
```

**Option 3: Copy the folder manually** into your 0 A.D. mods directory:

- **Linux (native):** `~/.local/share/0ad/mods/spanishmod`
  (or `~/.config/0ad/mods/spanishmod`)
- **Linux (snap):** `~/snap/0ad/current/.local/share/0ad/mods/spanishmod` -
  the snap keeps its per-user data under its own home (`~/snap/0ad/current`);
  the launcher/service detect this automatically.
- **Windows:** `C:\Users\<you>\Documents\My Games\0ad\mods\spanishmod`
- **macOS:** `~/Library/Application Support/0ad/mods/spanishmod`

Then in 0 A.D.: **Settings → Mod Selection → enable "Spanish Chat Translator" → Reload**.

## Starting the service

Start the service in a terminal (keep it running while you play):

```bash
cd <path-to>/spanishmod
./run-translator.sh            # foreground
./run-translator.sh --daemon   # background (logs to <moddata>/service.log)
./run-translator.sh --stop     # stop a daemon started above
```

Optional environment overrides:

```bash
OLLAMA_URL=http://192.168.0.74:11434 OLLAMA_MODEL=qwen3.8:27b ./run-translator.sh
```

> **Note on path detection:** the service targets the `mods/user/moddata/spanishmod`
> directory that the *running game* actually uses. When 0 A.D. is a snap, that is
> `~/snap/0ad/current/.local/share/0ad/mods/user/moddata/spanishmod` (the snap's
> per-user home); the launcher and service both prefer the snap location over a
> host install. If you run 0 A.D. from a non-standard location, pass the directory
> explicitly:
> `python3 translate_service.py --moddata /path/to/mods/user/moddata/spanishmod`.

### (Optional) Seed the cache

`seed_cache.py` pre-fills the cache with ~80 common in-game phrases in both
directions, so the first few minutes of play translate instantly:

```bash
./run-translator.sh --seed
```

## Where it works

- **In-game (session)** — other players' chat auto-translated when translatable;
  `/tr <english>` sends Spanish to the selected addressee.
- **Match Set-up / ready room (pre-match multiplayer)** — the same: other
  players' chat is translated, and `/tr <english>` sends Spanish.

Both share one cache and one service. The lobby / matchmaking XMPP chat is a
separate system and is **not** covered.

## Usage in chat

Type these in the chat box (in-game or ready room):

| Command | Effect |
|---|---|
| `/tr <english text>` | Translate to Spanish and send it to the current addressee. Your own copy shows `que pasa (EN) what's up`. If the phrase isn't translatable (e.g. `gg`, `lol`) the original text is sent as-is. |
| `/tr on` | Turn ON auto-translation of incoming chat (default). |
| `/tr off` | Turn OFF auto-translation of incoming chat. |
| `/tr status` | Show status and cache size. |
| `/tr` or `/tr help` | Show help / usage. |

Other players' translatable lines are shown as:

```
<player> (EN) <english> (ES) <original>
```

Lines the model considers already-in-English or not translatable are left
unchanged (the `SKIP` decision is cached, so it's decided once per phrase). A
phrase not yet in the cache appears as-is first, then the translation is added
once the service produces it (instant for cached phrases, typically well under a
second for new ones).

## Files

| File | Purpose |
|---|---|
| `gui/common/zz_spanishmod.js` | Shared `SpanishTranslator`, `/tr` core + wiring (session *and* ready room), poll loop. Named `zz_…` so it loads **after** `timer.js` (which defines `setTimeout`) in 0 A.D.'s alphabetical `gui/common/` load order. |
| `gui/session/chat/ChatMessageFormatPlayer.js` | In-game incoming hook (formats Spanish lines, keeps the on-screen line *and* the scrollable chat window in sync, attaches pending updates). |
| `gui/gamesetup/.../Panels/Chat/ChatMessages/ClientChat.js` | Ready-room (Match Set-up) incoming hook. Overrides the base file so the constructor binds our translated handler — the base binds `onClientChat` at construction, so a runtime patch would never take effect. |
| `translate_service.py` | Local Ollama translation service (queue watcher). |
| `seed_cache.py` | One-time cache seeder. |
| `run-translator.sh` | Launcher (foreground / daemon / stop / seed). |
| `mod.json` | Mod metadata. |

## Troubleshooting

- **"translation not ready (is translate_service.py running?)"** - start the
  service, or point it at the correct `--moddata` directory.
- **Service can't reach Ollama** - check `OLLAMA_URL` and that the model is
  pulled (`ollama pull qwen3.8:27b`). Cached phrases still work without it.
- **Cache not updating** - confirm the service and the game share the same
  `moddata/spanishmod` directory (see path note above).
- **A Spanish line isn't translated** - the model may have `SKIP`ed it. The
   service logs each decision to `<moddata>/service.log`; re-queue the phrase
   and it will be re-decided. If it keeps `SKIP`-ing, a stronger model
   (`OLLAMA_MODEL=…`) tends to classify it correctly.

## 0 A.D. upstream

This mod is built for 0 A.D. 0.28. The upstream engine repository is at
<https://gitea.wildfiregames.com/0ad/0ad>.
