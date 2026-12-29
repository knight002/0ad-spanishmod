#!/usr/bin/env python3
"""
Local translation service for spanishmod.

The in-game JS (no network access) drops one request file per phrase into a
queue directory and reads translations back from a shared JSON cache. This
service watches the queue dir, translates each phrase with a local Ollama
model (thinking disabled), and atomically appends the result to the cache so
the game picks it up on its next poll.

Cache format (moddata/spanishmod/dictionary.json):
    { "es_en": { "<normalized es>": "<en>" },
      "en_es": { "<normalized en>": "<es>" } }

Request file format (moddata/spanishmod/queue_<n>.json):
    { "id": "<n>", "dir": "es_en"|"en_es", "text": "<phrase>" }
"""

import argparse
import json
import os
import re
import shutil
import sys
import time
import unicodedata
import urllib.request

DEFAULT_OLLAMA = "http://192.168.0.74:11434"
DEFAULT_MODEL = "qwen3.8:27b"

# A cached value equal to this means "we asked, the model declined (the phrase
# was not translatable - e.g. already in the target language, or gibberish).
# The JS uses it to leave the line unchanged."
SKIP_MARKER = "###SPANISHMOD_SKIP###"

SYSTEM_PROMPT = (
    "Translate the user's game-chat message into the target language. "
    "If it is written in a different language than the target, translate it "
    "faithfully. "
    "If it is already written in the target language (even with typos or "
    "informal grammar), leave it as is and output only SKIP. "
    "Keep proper nouns, player names and nicknames EXACTLY as written - "
    "never substitute digits for letters (0 for o, 1 for l, 3 for e, etc.). "
    "Casual, short tone. Single word -> most common meaning. "
    "One line only. No quotes, no labels, no reasoning."
)


def norm(text):
    """Normalize a phrase for use as a cache key: strip accents, lowercase,
    collapse whitespace and surrounding punctuation.

    MUST produce the same key as the JS norm() in
    gui/session/chat/ChatMessageFormatPlayer.js so lookups line up."""
    text = unicodedata.normalize("NFKD", text)
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = text.lower().strip()
    text = re.sub(r"\s+", " ", text)
    return text.strip(".,!?;:¿¡")


def moddata_path():
    if os.name == "nt":
        base = os.path.expanduser(r"~\Documents\My Games\0ad")
    else:
        home = os.environ.get("HOME", os.path.expanduser("~"))
        # When 0 A.D. runs as a snap, its $HOME is $HOME/snap/0ad/current, so
        # that is where the game reads/writes moddata - check it first.
        candidates = [
            os.path.join(home, "snap", "0ad", "current", ".local", "share", "0ad"),
            os.path.join(home, ".local", "share", "0ad"),
            os.path.join(home, ".config", "0ad"),
        ]
        base = None
        for cand in candidates:
            if os.path.isdir(os.path.join(cand, "mods", "user", "moddata")):
                base = cand
                break
        if base is None:
            base = candidates[0]
    return os.path.join(base, "mods", "user", "moddata", "spanishmod")


def read_json(path, default):
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def atomic_write_json(path, data):
    tmp = path + ".tmp"
    # ensure_ascii=True: 0 A.D.'s C++ JSON parser rejects raw multi-byte UTF-8
    # bytes (> 0x7F), while Python's json accepts them. Writing non-ASCII as
    # \uXXXX escapes keeps the file readable by the engine; the values decode
    # back to the correct accented characters on load.
    with open(tmp, "w", encoding="ascii") as f:
        json.dump(data, f, indent=2, ensure_ascii=True)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def load_cache(path):
    cache = read_json(path, {})
    if not isinstance(cache, dict):
        cache = {}
    cache.setdefault("es_en", {})
    cache.setdefault("en_es", {})
    return cache


def save_cache(path, cache):
    atomic_write_json(path, prune_cache(cache))


# Per-direction budgets for dictionary.json. The engine's JSON reader once
# failed on a ~145 KB file and that error escaped into the chat handler, so the
# cache must stay small. Budgets are PER DIRECTION so a flood of incoming chat
# (es_en) can never drain the /tr cache (en_es) - an earlier global byte cap
# did exactly that and emptied en_es to 0.
#
# SKIP markers are KEPT (capped): they are what stops a phrase like "gg"/"xd"
# from being re-inferred every time it appears in chat. Dropping them all (as
# an earlier version did) caused exactly that re-inference churn.
MAX_ENTRIES_PER_DIR = 400        # entry backstop per direction
MAX_BYTES_PER_DIR   = 20 * 1024  # byte budget per direction (~40 KB total)


def _section_bytes(section):
    return len(json.dumps(section, indent=2, ensure_ascii=True).encode("ascii"))


def _drop_oldest(section, count):
    for _ in range(count):
        if not section:
            break
        del section[next(iter(section))]


def prune_cache(cache):
    """Bound dictionary.json per direction so the engine can always read it.

    Eviction is PURE LRU: oldest entries first (dict insertion order), regardless
    of type. Do NOT preferentially drop SKIP markers here - an earlier version did
    that and it ate freshly-added SKIP markers (the only SKIP in the section was
    the new one), so every SKIP-able phrase ("gg", "xd") was re-inferred on every
    appearance. With pure LRU, new entries (SKIP or real) always survive and old
    ones age out. Each direction has its own budget, so one direction flooding
    cannot empty the other.

    The file is written atomically (temp + rename) so the game never sees a
    partial one.
    """
    for direction in ("es_en", "en_es"):
        section = cache.get(direction)
        if not isinstance(section, dict):
            continue
        # Entry backstop: drop the oldest until within the cap.
        if len(section) > MAX_ENTRIES_PER_DIR:
            _drop_oldest(section, len(section) - MAX_ENTRIES_PER_DIR)
        # Byte budget: drop the oldest until it fits.
        while section and _section_bytes(section) > MAX_BYTES_PER_DIR:
            _drop_oldest(section, 1)
    return cache


def _sanitize(content):
    """Strip thinking-model leakage and collapse to a single clean line.

    Handles Qwen3-style thinking that leaks into the output despite
    think:false (reasoning tags and a repeated final line)."""
    think_close = content.rfind("</thinking>")
    if think_close >= 0:
        content = content[think_close + len("</thinking>"):]
    # Remove any leftover thinking tags (closed or not).
    content = re.sub(r"<\s*/?\s*think(?:ing)?\s*>", " ", content, flags=re.I)
    # Drop a leading "thinking:" label if present.
    content = re.sub(r"^\s*thinking\s*:\s*", "", content, flags=re.I)
    # Some models still wrap in quotes or add labels; strip common wrappers.
    content = re.sub(r"^(translation|translated|target)\s*:\s*", "", content, flags=re.I)
    content = content.strip()
    if len(content) >= 2 and content[0] == content[-1] and content[0] in "\"'":
        content = content[1:-1].strip()
    # Collapse to a single line, de-duplicating repeated identical lines
    # (the model sometimes repeats the translation around the leak).
    parts = [p.strip() for p in re.split(r"[\n\r]+", content) if p.strip()]
    seen = set()
    uniq = []
    for p in parts:
        key = p.lower()
        if key not in seen:
            seen.add(key)
            uniq.append(p)
    if uniq:
        content = uniq[-1]
    return content


# Common Spanish words (accents stripped) that essentially never appear in an
# English sentence. Used ONLY as a "this is probably Spanish" hint so that if
# the LLM wrongly says SKIP on a genuine Spanish line, we force one retry.
SPANISH_WORDS = {
    "hola", "adios", "chao", "saludos", "que", "como", "cuando", "donde",
    "cuales", "cuanto", "cuanta", "cuantos", "cuantas", "cual", "quien",
    "quienes", "porque", "asi", "aqui", "ahi", "luego", "despues", "antes",
    "ahora", "mismo", "pues", "pero", "tambien", "igualmente", "igual",
    "nada", "todo", "todos", "todas", "mucha", "mucho", "poco", "pocos",
    "poca", "juego", "jugar", "jugando", "jugamos", "jugadores", "vamos",
    "venga", "vengan", "puedo", "puedes", "pueden", "puede", "poder",
    "quiero", "quieres", "quiere", "queremos", "hago", "haces", "hacemos",
    "hacen", "hacer", "poner", "ponemos", "pongo", "pones", "ponte",
    "joder", "jodido", "jodida", "jodes", "nuevo", "nueva", "nuevos",
    "nuevas", "rapido", "rapida", "lento", "lenta", "grande", "peque",
    "fuerte", "debil", "mejor", "peor", "bueno", "buena", "malo", "mala",
    "facil", "dificil", "claro", "siempre", "nunca", "para", "por", "con",
    "sin", "entre", "hacia", "hasta", "desde", "tengo", "tienes", "tiene",
    "tenemos", "tienen", "tener", "dame", "dalo", "dan", "dar", "es",
    "soy", "somos", "eres", "son", "anda", "andando", "correr", "corre",
    "ganar", "gano", "ganas", "ganamos", "ganaron", "perder", "pierdo",
    "pierdes", "perdimos", "victoria", "derrota", "momento", "pienso",
    "pensar", "pensamos", "creo", "crees", "creemos", "equipo", "equipos",
    "mapa", "mapas", "pueblo", "gracias", "amigo", "amigos", "amiga",
    "espanol", "espanola", "espanoles", "espanolas", "espanoles",
}


def _looks_spanish(text):
    """Cheap hint: does the (accent-stripped) text contain a Spanish word?"""
    if re.search(r"[áéíóúñ¿¡]", text):
        return True
    words = norm(text).split()
    return any(w in SPANISH_WORDS for w in words)


def _is_skip(result, source):
    """True when the model declined / produced nothing usable to translate.

    Covers: empty, the literal SKIP token, an identical echo, and a refusal.
    'Correcting' an already-English phrase (e.g. 'i belive' -> 'I believe') is
    handled at the prompt level - the strict prompt makes the model output SKIP
    for such input instead of a correction."""
    if not result:
        return True
    r = result.strip()
    if r.upper() == "SKIP":
        return True
    # "Translation" identical to the source means it wasn't translated.
    if norm(r) == norm(source):
        return True
    return _is_refusal(source, r)


def _is_refusal(source, target):
    """True when the model refused instead of translating (e.g. a profanity).

    We don't want a refusal sentence to be stored as a 'translation' and shown
    to players in chat."""
    if not target:
        return True
    low = target.lower()
    # Explicit refusal phrases in either language.
    markers = (
        "no puedo", "no puedo generar", "no puedo responder",
        "no puedo ayudarte", "no puedo decir", "lo siento, no puedo",
        "lo siento, pero", "no me es posible", "como asistente",
        "i can't", "i cannot", "i'm unable", "i am unable",
        "i'm sorry", "i apologize", "as an ai",
    )
    if any(m in low for m in markers):
        return True
    # A real one-line chat translation is short; a refusal is a long sentence
    # that is much longer than what it was asked to translate.
    if len(target) > max(48, 6 * len(source or "")):
        return True
    return False


def call_ollama(ollama_url, model, text, target_lang):
    """Translate text to target_lang via Ollama chat API, thinking disabled.

    Uses the ``/no_think`` marker (the supported way to switch off thinking on
    Qwen3-style hybrid models) plus low temperature and a token cap, and a
    robust sanitizer so any residual reasoning can't reach the cache."""
    payload = {
        "model": model,
        "stream": False,
        "think": False,
        "options": {"temperature": 0, "num_predict": 256},
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT + " Target language: " + target_lang + "."},
            # /no_think is the Qwen3 marker that disables thinking for this turn.
            {"role": "user", "content": "/no_think\n" + text},
        ],
    }
    req = urllib.request.Request(
        ollama_url.rstrip("/") + "/api/chat",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    content = (data.get("message") or {}).get("content") or ""
    return _sanitize(content)


def call_ollama_forced(ollama_url, model, text, target_lang):
    """Second attempt when the first call said SKIP but the text looks Spanish.

    Explicitly assert the message is a real sentence to translate, and forbid
    the SKIP token, so a genuine Spanish line is not dropped."""
    payload = {
        "model": model,
        "stream": False,
        "think": False,
        "options": {"temperature": 0, "num_predict": 256},
        "messages": [
            {
                "role": "system",
                "content": (
                    "You are a professional translator. The user's message is "
                    "a real sentence in a source language and MUST be "
                    "translated into " + target_lang + ". It is NOT already in "
                    "the target language. Do not output SKIP. Output ONLY the "
                    "translation, on a single line, no quotes, no explanations, "
                    "no labels, no reasoning."
                ),
            },
            {"role": "user", "content": "/no_think\n" + text},
        ],
    }
    req = urllib.request.Request(
        ollama_url.rstrip("/") + "/api/chat",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    content = (data.get("message") or {}).get("content") or ""
    content = _sanitize(content)
    # Even in the forced pass, a literal SKIP or a verbatim echo is not usable.
    if content.strip().upper() == "SKIP":
        return ""
    return content


def main():
    parser = argparse.ArgumentParser(description="spanishmod local translation service")
    parser.add_argument("--ollama", default=os.environ.get("OLLAMA_URL", DEFAULT_OLLAMA),
                        help="Ollama base URL (default: %(default)s)")
    parser.add_argument("--model", default=os.environ.get("OLLAMA_MODEL", DEFAULT_MODEL),
                        help="Ollama model name (default: %(default)s)")
    parser.add_argument("--moddata", default=moddata_path(),
                        help="moddata/spanishmod directory (default: %(default)s)")
    parser.add_argument("--poll", type=float, default=0.5,
                        help="queue poll interval in seconds (default: %(default)s)")
    args = parser.parse_args()

    base = args.moddata
    cache_file = os.path.join(base, "dictionary.json")
    os.makedirs(base, exist_ok=True)

    print("spanishmod translation service")
    print("  moddata : %s" % base)
    print("  cache   : %s" % cache_file)
    print("  ollama  : %s (model %s)" % (args.ollama, args.model))
    sys.stdout.flush()

    while True:
        try:
            names = sorted(
                (f for f in os.listdir(base) if f.startswith("queue_") and f.endswith(".json")),
                key=lambda name: int(re.sub(r"\D", "", name) or 0),
            )
        except Exception:
            names = []

        if names:
            # Batch the cache I/O: load the cache ONCE per poll cycle, process
            # every queue file against that single in-memory cache, then save ONCE
            # (atomically) at the end. The old per-file load+save rewrote the whole
            # dictionary once per queued phrase (~1000 rewrites during a backlog
            # burst), and the game's JSON reader intermittently fails to parse
            # dictionary.json WHILE it is being rewritten - which emptied the
            # game-side cache and made it re-queue everything. Fewer writes =
            # smaller race window and a much faster backlog drain.
            cache = load_cache(cache_file)
            dirty = False
            done = []

            for name in names:
                req_path = os.path.join(base, name)
                req = read_json(req_path, None)
                if not isinstance(req, dict) or not req.get("text"):
                    os.replace(req_path, req_path + ".bad")
                    continue

                direction = req.get("dir", "es_en")
                text = req["text"]
                key = norm(text)
                target_lang = "English" if direction == "es_en" else "Spanish"

                if not key or key in cache.get(direction, {}):
                    # Empty after normalization, or ALREADY CACHED (a real
                    # translation, or a cached SKIP): drop the request without
                    # any inference. This is the "skip cached, only go for the
                    # untranslated" behaviour - cached phrases never reach the
                    # LLM, no matter how many queue files pile up.
                    done.append(req_path)
                    continue

                # Ask the LLM (it may return a translation or SKIP).
                translation = ""
                try:
                    translation = call_ollama(args.ollama, args.model, text, target_lang)
                except Exception as e:
                    print("translate failed for %r: %s" % (text[:40], e))
                    # Leave the request in place; retry next cycle.
                    continue

                # The model declined. If the phrase actually looks Spanish, force
                # one explicit retry - the model sometimes wrongly SKIPs real
                # Spanish. Only trust a SKIP when the text isn't Spanish.
                if _is_skip(translation, text) and _looks_spanish(text):
                    try:
                        translation = call_ollama_forced(args.ollama, args.model, text, target_lang)
                    except Exception as e:
                        print("forced retry failed for %r: %s" % (text[:40], e))
                        translation = ""

                if _is_skip(translation, text) or _is_refusal(text, translation):
                    # Not translatable (already the target language, gibberish, or
                    # a refusal). Cache a SKIP marker so we don't re-ask, and leave
                    # the line unchanged in chat.
                    cache[direction][key] = SKIP_MARKER
                    dirty = True
                    print("  [%s] %r -> (skip, cached)" % (direction, text[:40]))
                    sys.stdout.flush()
                    done.append(req_path)
                    continue

                cache[direction][key] = translation
                dirty = True
                print("  [%s] %r -> %r" % (direction, text[:40], translation[:40]))
                sys.stdout.flush()
                done.append(req_path)

            # One atomic write per cycle (only when something changed), THEN drop
            # the processed queue files. If the service dies between the save and
            # the removals, the next start just re-processes them (cache hits,
            # instant - no inference).
            if dirty:
                save_cache(cache_file, cache)
            for req_path in done:
                try:
                    os.remove(req_path)
                except OSError:
                    pass

        time.sleep(args.poll)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nstopped")
        sys.exit(0)
