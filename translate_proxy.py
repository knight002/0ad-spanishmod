#!/usr/bin/env python3
"""
Translation proxy for spanishmod.
Watches queue.json for sentences and translates via LibreTranslate.
"""

import json
import time
import os
import sys
import argparse
try:
    import requests
except ImportError:
    print("Error: requests library not installed. Install with: pip install requests")
    sys.exit(1)

def get_moddata_path():
    """Get the moddata path for different operating systems."""
    if os.name == 'nt':  # Windows
        return os.path.expanduser(r"~\\Documents\\My Games\\0ad\\moddata\\spanishmod")
    elif os.name == 'posix':  # Linux/macOS
        paths = [
            os.path.expanduser("~/.local/share/0ad/moddata/spanishmod"),
            os.path.expanduser("~/.config/0ad/moddata/spanishmod"),
        ]
        for path in paths:
            if os.path.exists(os.path.dirname(path)):
                return path
        return paths[0]  # Default
    return os.path.expanduser("~/.local/share/0ad/moddata/spanishmod")

def read_json(filepath, default):
    """Read JSON file, return default if error."""
    try:
        if os.path.exists(filepath):
            with open(filepath, 'r', encoding='utf-8') as f:
                return json.load(f)
    except Exception as e:
        print(f"Error reading {filepath}: {e}")
    return default

def write_json(filepath, data):
    """Write JSON file, create directories if needed."""
    try:
        os.makedirs(os.path.dirname(filepath), exist_ok=True)
        with open(filepath, 'w', encoding='utf-8') as f:
            json.dump(data, f, indent=2, ensure_ascii=False)
    except Exception as e:
        print(f"Error writing {filepath}: {e}")

def translate_text(text, api_url):
    """Translate text using LibreTranslate API."""
    try:
        response = requests.post(
            api_url,
            json={
                "q": text,
                "source": "es",
                "target": "en"
            },
            timeout=10
        )
        if response.status_code == 200:
            return response.json().get("translatedText", "")
    except Exception as e:
        print(f"Translation error: {e}")
    return None

def main():
    parser = argparse.ArgumentParser(description='Translation proxy for 0 A.D. spanishmod')
    parser.add_argument('--api-url', default='http://localhost:5000/translate',
                        help='LibreTranslate API URL')
    parser.add_argument('--interval', type=int, default=2,
                        help='Check interval in seconds (default: 2)')
    args = parser.parse_args()

    base_path = get_moddata_path()
    dict_file = os.path.join(base_path, "dictionary.json")
    queue_file = os.path.join(base_path, "queue.json")

    print(f"Translation proxy started")
    print(f"Moddata path: {base_path}")
    print(f"API URL: {args.api_url}")
    print(f"Check interval: {args.interval}s")

    while True:
        queue = read_json(queue_file, [])

        if queue:
            results = read_json(dict_file, {})
            new_queue = []

            for entry in queue:
                text = entry.get("text", "")
                if not text:
                    continue

                # Check if already translated
                if text.lower() in results:
                    continue

                print(f"Translating: {text[:50]}...")

                # Translate the text
                translation = translate_text(text, args.api_url)
                if translation:
                    results[text.lower()] = translation
                    print(f"  -> {translation[:50]}...")
                    # Save immediately after each translation
                    write_json(dict_file, results)
                else:
                    # Keep in queue for retry
                    new_queue.append(entry)

            # Update queue (remove translated items)
            write_json(queue_file, new_queue)

        time.sleep(args.interval)

if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nShutting down...")
        sys.exit(0)
