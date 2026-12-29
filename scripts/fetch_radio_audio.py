#!/usr/bin/env python3
"""
Downloads authentic public-domain 1950s radio audio clips from Internet Archive
for the 4 Monument Valley local AM stations (cached locally in public/audio/).
"""

import json
from pathlib import Path
import requests

OUT_DIR = Path(__file__).resolve().parent.parent / "public" / "audio"
OUT_DIR.mkdir(parents=True, exist_ok=True)

SESSION = requests.Session()
SESSION.headers.update({"User-Agent": "MonumentValley1957-LocalMVP/1.0"})

# Search queries on Internet Archive for public-domain 1950s audio (prefer compact <5MB mp3s)
STATION_QUERIES = {
    "kcls_country.mp3": 'mediatype:audio AND (subject:"country" OR subject:"western" OR subject:"hillbilly") AND year:[1948 TO 1958]',
    "kob_rockabilly.mp3": 'mediatype:audio AND (subject:"rockabilly" OR subject:"rhythm and blues" OR subject:"rock and roll") AND year:[1950 TO 1958]',
    "ksl_jazz.mp3": 'mediatype:audio AND (subject:"big band" OR subject:"swing" OR subject:"jazz") AND year:[1945 TO 1957]',
    "conelrad_cd.mp3": 'mediatype:audio AND (conelrad OR "civil defense" OR "emergency broadcast")',
}


def find_and_download(filename: str, query: str) -> bool:
    out_path = OUT_DIR / filename
    if out_path.exists() and out_path.stat().st_size > 40000:
        print(f"[SKIP] {filename} already exists ({out_path.stat().st_size // 1024} KB)")
        return True

    print(f"[SEARCH] {filename}: {query}")
    r = SESSION.get(
        "https://archive.org/advancedsearch.php",
        params={
            "q": query,
            "fl[]": ["identifier", "title"],
            "rows": 15,
            "output": "json",
        },
        timeout=20,
    )
    docs = r.json().get("response", {}).get("docs", [])
    for doc in docs:
        ident = doc.get("identifier")
        if not ident:
            continue
        try:
            meta = SESSION.get(f"https://archive.org/metadata/{ident}/files", timeout=15).json()
            files = meta.get("result", [])
            # Find a reasonably sized MP3 (between 200 KB and 6 MB)
            candidates = [
                f for f in files
                if str(f.get("name", "")).lower().endswith(".mp3")
                and 150_000 <= int(f.get("size", 0) or 0) <= 6_500_000
            ]
            if not candidates:
                continue
            pick = candidates[0]
            url = f"https://archive.org/download/{ident}/{pick['name']}"
            print(f"  [DL] {ident} -> {pick['name']} ({int(pick['size']) // 1024} KB)")
            dl = SESSION.get(url, timeout=45, stream=True)
            if dl.status_code == 200:
                data = dl.content
                if len(data) > 50_000:
                    out_path.write_bytes(data)
                    print(f"  [OK] Saved {filename} ({len(data) // 1024} KB) — '{doc.get('title', ident)}'")
                    return True
        except Exception as e:
            print(f"  [WARN] {ident} failed: {e}")
    print(f"[MISS] Could not download {filename}")
    return False


def main():
    results = {}
    for fname, q in STATION_QUERIES.items():
        results[fname] = find_and_download(fname, q)
    print("Summary:", json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
