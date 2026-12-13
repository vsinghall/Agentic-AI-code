import json
import tempfile
import unittest
from pathlib import Path

from scripts.build_site import build_site


class StaticSiteBuildTests(unittest.TestCase):
    def test_build_outputs_static_mode_and_news_without_backend_code(self):
        news = {
            "windowStart": "2026-12-12T09:00+05:30",
            "windowEnd": "2026-12-13T09:00+05:30",
            "isFinal": True,
            "fetchedAt": "2026-12-13T09:00+05:30",
            "items": [],
            "totalMatched": 0,
            "truncated": False,
            "themeCounts": {},
            "feedErrors": [],
            "sources": ["Test RSS"],
        }

        with tempfile.TemporaryDirectory() as temporary_directory:
            output_dir = Path(temporary_directory) / "site"
            build_site(output_dir, news)

            settings = json.loads((output_dir / "deployment.json").read_text(encoding="utf-8"))
            output_news = json.loads((output_dir / "news.json").read_text(encoding="utf-8"))

            self.assertTrue(settings["staticSite"])
            self.assertEqual(output_news, news)
            self.assertTrue((output_dir / "index.html").is_file())
            self.assertFalse((output_dir / "server.py").exists())


if __name__ == "__main__":
    unittest.main()
