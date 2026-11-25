#!/usr/bin/env python3
"""
Pre-seed the spanishmod translation cache with common gaming phrases.

Feeds a curated list of phrases through Ollama (one per direction) and writes
the results into dictionary.json so the game has instant translations for the
most common chat lines. Safe to re-run: phrases already in the cache are
skipped.

Usage:
    python3 seed_cache.py [--ollama URL] [--model NAME] [--moddata DIR]
"""

import argparse
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from translate_service import (  # noqa: E402
    DEFAULT_OLLAMA, DEFAULT_MODEL, call_ollama, load_cache,
    moddata_path, norm, save_cache,
)

# Common 0 A.D. / RTS chat lines. Spanish -> English, English -> Spanish.
SPANISH = [
    "hola", "buenos dias", "buenas tardes", "buenas noches", "adios",
    "gracias", "por favor", "lo siento", "perdon", "ayuda",
    "atacar", "defensa", "soldado", "arquero", "caballo", "ejercito",
    "enemigo", "amigo", "aliado", "victoria", "derrota",
    "construir", "edificio", "muro", "torre", "recurso",
    "madera", "piedra", "metal", "comida", "oro",
    "donde", "cuando", "por que", "quien", "que", "como",
    "vamos", "cuidado", "rapido", "lento", "fuerte", "debil",
    "aqui", "alli", "ahora", "despues", "tambien", "solo",
    "todos", "nada", "algo", "alguien", "nadie",
    "siempre", "nunca", "ya", "aun", "bien", "mal",
    "mucho", "poco", "grande", "pequeno", "bueno", "malo",
    "necesito", "tengo", "voy", "estoy", "eres", "es", "son",
    "mira", "no puedo", "no entiendo", "buen juego", "jugada buena",
    "te ataco ahora", "ve a tu base", "defiende tu base",
]

ENGLISH = [
    "hello", "good morning", "good afternoon", "good night", "goodbye",
    "thank you", "please", "sorry", "excuse me", "help",
    "attack", "defense", "soldier", "archer", "horse", "army",
    "enemy", "friend", "ally", "victory", "defeat",
    "build", "building", "wall", "tower", "resource",
    "wood", "stone", "metal", "food", "gold",
    "where", "when", "why", "who", "what", "how",
    "let's go", "careful", "fast", "slow", "strong", "weak",
    "here", "there", "now", "later", "also", "only",
    "all", "nothing", "something", "someone", "nobody",
    "always", "never", "already", "still", "well", "badly",
    "a lot", "a little", "big", "small", "good", "bad",
    "i need", "i have", "i go", "i am", "you are", "is", "are",
    "look", "i can't", "i don't understand", "good game", "nice move",
    "i'm attacking now", "go to your base", "defend your base",
]


def main():
    parser = argparse.ArgumentParser(description="seed the spanishmod cache")
    parser.add_argument("--ollama", default=os.environ.get("OLLAMA_URL", DEFAULT_OLLAMA))
    parser.add_argument("--model", default=os.environ.get("OLLAMA_MODEL", DEFAULT_MODEL))
    parser.add_argument("--moddata", default=moddata_path())
    parser.add_argument("--only", choices=["es", "en", "both"], default="both")
    args = parser.parse_args()

    cache_file = os.path.join(args.moddata, "dictionary.json")
    cache = load_cache(cache_file)
    os.makedirs(os.path.dirname(cache_file), exist_ok=True)

    jobs = []
    if args.only in ("es", "both"):
        jobs += [("es_en", t, "English") for t in SPANISH]
    if args.only in ("en", "both"):
        jobs += [("en_es", t, "Spanish") for t in ENGLISH]

    todo = [(d, t, lang) for (d, t, lang) in jobs if not cache[d].get(norm(t))]
    print("seeding %d phrases (%d already cached) -> %s" % (len(todo), len(jobs) - len(todo), args.model))
    sys.stdout.flush()

    for i, (direction, text, lang) in enumerate(todo, 1):
        try:
            translation = call_ollama(args.ollama, args.model, text, lang)
        except Exception as e:
            print("  [%d/%d] FAIL %r: %s" % (i, len(todo), text, e))
            continue
        if translation:
            cache[direction][norm(text)] = translation
            save_cache(cache_file, cache)
            print("  [%d/%d] %s %r -> %r" % (i, len(todo), direction, text, translation))
        time.sleep(0.1)
        sys.stdout.flush()

    print("done. cache now has %d es_en and %d en_es entries." % (
        len(cache["es_en"]), len(cache["en_es"])))


if __name__ == "__main__":
    main()
