#!/usr/bin/env python3
"""Build a GitHub Pages site with a read-only RSS snapshot."""

import argparse
import json
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from server import NewsFeedError, fetch_morning_news


PUBLIC_FILES = (
    "index.html",
    "styles.css",
    "app.js",
    "manifest.json",
    "icon.svg",
    "service-worker.js",
)


def build_site(output_dir, news):
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    for filename in PUBLIC_FILES:
        (output_dir / filename).write_bytes((ROOT / filename).read_bytes())

    (output_dir / "deployment.json").write_text(
        json.dumps({"staticSite": True}, indent=2) + "\n",
        encoding="utf-8",
    )
    (output_dir / "news.json").write_text(
        json.dumps(news, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return output_dir


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", default=str(ROOT / "_site"))
    args = parser.parse_args()

    try:
        news = fetch_morning_news(force=True)
    except NewsFeedError as error:
        parser.error(str(error))

    output_dir = build_site(args.output_dir, news)
    print(f"Built public static site in {output_dir}")
    print(f"Included {len(news['items'])} headlines from {len(news['sources'])} RSS sources.")


if __name__ == "__main__":
    main()
