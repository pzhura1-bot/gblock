#!/usr/bin/env python3
"""Static QA for the built GBlock site.

These tests read the generated HTML/CSS/JS in the repository root. They catch
broken local links, missing translation keys, invalid metadata and accidental
secrets. No browser or third-party packages are required.
"""

from __future__ import annotations

import json
import re
import unittest
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent
PAGES = sorted(path.name for path in ROOT.glob("*.html"))
I18N_ATTRS = ("data-i18n", "data-i18n-html", "data-i18n-placeholder", "data-i18n-aria")


class ReferenceCollector(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.references: list[tuple[str, str, str]] = []
        self.ids: list[str] = []
        self.i18n_keys: set[str] = set()
        self.lang_buttons: set[str] = set()
        self.titles: list[str] = []
        self.metas: dict[str, str] = {}
        self._in_title = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        data = {key: value or "" for key, value in attrs}
        if "id" in data:
            self.ids.append(data["id"])
        for key in ("href", "src"):
            if key in data and data[key]:
                self.references.append((tag, key, data[key]))
        for attr in I18N_ATTRS:
            if data.get(attr):
                self.i18n_keys.add(data[attr])
        if data.get("data-lang-btn"):
            self.lang_buttons.add(data["data-lang-btn"])
        if tag == "meta":
            name = data.get("name") or data.get("property")
            if name:
                self.metas[name] = data.get("content", "")
        if tag == "title":
            self._in_title = True

    def handle_endtag(self, tag: str) -> None:
        if tag == "title":
            self._in_title = False

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self.titles.append(data.strip())


def parse_page(name: str) -> ReferenceCollector:
    parser = ReferenceCollector()
    parser.feed((ROOT / name).read_text(encoding="utf-8"))
    return parser


class StaticSiteTestCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.ru = json.loads((ROOT / "src" / "lang" / "ru.json").read_text(encoding="utf-8"))
        cls.en = json.loads((ROOT / "src" / "lang" / "en.json").read_text(encoding="utf-8"))
        cls.legal_source = (ROOT / "assets" / "js" / "legal-data.js").read_text(encoding="utf-8")
        cls.legal_ids = set(re.findall(r'^\s{8}id: "([a-z-]+)"', cls.legal_source, re.MULTILINE))
        cls.project_source = (ROOT / "assets" / "js" / "data.js").read_text(encoding="utf-8")
        cls.project_ids = set(re.findall(r'^\s{8}id: "([a-z-]+)"', cls.project_source, re.MULTILINE))

    def test_page_inventory(self) -> None:
        self.assertEqual(len(PAGES), 8, PAGES)
        for required in ("index.html", "projects.html", "scoring.html", "legal.html", "404.html"):
            self.assertIn(required, PAGES)

    def test_local_references_exist(self) -> None:
        for page in PAGES:
            parsed = parse_page(page)
            page_path = ROOT / page
            for tag, attribute, value in parsed.references:
                if value.startswith(("http://", "https://", "mailto:", "tel:", "data:", "#", "//")):
                    continue
                parts = urlsplit(value)
                target = (page_path.parent / parts.path).resolve() if parts.path else page_path.resolve()
                with self.subTest(page=page, tag=tag, ref=value):
                    self.assertTrue(target.is_file(), f"missing file: {value}")
                    if parts.fragment and target.suffix == ".html":
                        target_text = target.read_text(encoding="utf-8")
                        found = f'id="{parts.fragment}"' in target_text
                        if target.name == "legal.html":
                            found = parts.fragment in self.legal_ids
                        self.assertTrue(found, f"missing anchor: {value}")

    def test_metadata_and_language_switch(self) -> None:
        titles = set()
        for page in PAGES:
            parsed = parse_page(page)
            with self.subTest(page=page):
                self.assertEqual(len(parsed.titles), 1, "exactly one <title>")
                title = parsed.titles[0]
                self.assertTrue(title and "GBlock" in title, title)
                titles.add(title)
                self.assertTrue(parsed.metas.get("description"), "meta description")
                self.assertEqual(
                    parsed.metas.get("viewport"), "width=device-width, initial-scale=1.0"
                )
                base = "https://pzhura1-bot.github.io/gblock/"
                expected = base if page == "index.html" else base + page
                self.assertEqual(parsed.metas.get("og:url"), expected)
                self.assertEqual(
                    parsed.metas.get("og:image"), base + "assets/img/og-cover.png"
                )
                self.assertEqual(
                    parsed.metas.get("twitter:image"), base + "assets/img/og-cover.png"
                )
                raw = (ROOT / page).read_text(encoding="utf-8")
                self.assertIn(f'<link rel="canonical" href="{expected}">', raw)
                self.assertEqual(parsed.lang_buttons, {"en", "ru"})
                self.assertEqual(len(parsed.ids), len(set(parsed.ids)), "duplicate ids")
        self.assertEqual(len(titles), len(PAGES), "page titles should be unique")

    def test_translation_coverage(self) -> None:
        keys: set[str] = set()
        for page in PAGES:
            keys |= parse_page(page).i18n_keys
        missing = sorted(keys - self.ru.keys())
        self.assertFalse(missing, f"missing RU keys: {missing[:20]}")
        self.assertGreaterEqual(len(keys), 500)
        self.assertGreaterEqual(len(self.ru), 650)

        for key, value in self.ru.items():
            with self.subTest(key=key):
                self.assertIsInstance(value, str)
                self.assertTrue(value.strip())
                self.assertNotIn("undefined", value)
                self.assertNotIn("[object Object]", value)

        cyrillic = sum(1 for value in self.ru.values() if re.search(r"[А-Яа-яЁё]", value))
        self.assertGreater(cyrillic / len(self.ru), 0.85, "RU dictionary looks incomplete")

        for key, value in self.en.items():
            with self.subTest(key=key):
                self.assertIn(key, self.ru, f"EN key without RU pair: {key}")
                self.assertIsInstance(value, str)
                self.assertTrue(value.strip())
                self.assertFalse(re.search(r"[А-Яа-яЁё]", value), f"Russian text in EN value: {key}")

    def test_built_assets(self) -> None:
        required = [
            "assets/css/styles.css",
            "assets/js/app.js",
            "assets/js/boot.js",
            "assets/js/i18n.js",
            "assets/js/data.js",
            "assets/js/legal-data.js",
            "assets/img/gblock-mark.svg",
            "assets/img/favicon.svg",
            "assets/img/favicon-32.png",
            "assets/img/apple-touch-icon.png",
            "assets/img/icon-192.png",
            "assets/img/icon-512.png",
            "assets/img/og-cover.png",
            "manifest.webmanifest",
            "robots.txt",
            "sitemap.xml",
            ".nojekyll",
        ]
        for name in required:
            with self.subTest(name=name):
                self.assertTrue((ROOT / name).is_file(), name)

        css = (ROOT / "assets" / "css" / "styles.css").read_text(encoding="utf-8")
        self.assertNotIn("@import", css)
        self.assertIn("prefers-reduced-motion", css)
        self.assertIn("@media (max-width: 640px)", css)
        self.assertIn("--bg:", css)
        self.assertGreater(len(css), 100_000)

    def test_manifest_and_sitemap(self) -> None:
        manifest = json.loads((ROOT / "manifest.webmanifest").read_text(encoding="utf-8"))
        self.assertEqual(manifest["short_name"], "GBlock")
        self.assertEqual(manifest["start_url"], "./index.html")
        self.assertEqual(manifest["scope"], "./")
        sizes = {icon["sizes"] for icon in manifest["icons"]}
        self.assertTrue({"192x192", "512x512"} <= sizes)
        for icon in manifest["icons"]:
            self.assertTrue((ROOT / icon["src"]).is_file(), icon["src"])

        sitemap = ET.parse(ROOT / "sitemap.xml").getroot()
        namespace = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}
        locations = [node.text for node in sitemap.findall(".//s:loc", namespace)]
        self.assertEqual(len(locations), 7)
        self.assertTrue(all(url.startswith("https://pzhura1-bot.github.io/gblock/") for url in locations))
        self.assertIn("https://pzhura1-bot.github.io/gblock/", locations)

        robots = (ROOT / "robots.txt").read_text(encoding="utf-8")
        self.assertIn("Sitemap: https://pzhura1-bot.github.io/gblock/sitemap.xml", robots)

    def test_demo_data_is_marked_and_complete(self) -> None:
        self.assertIn("Synthetic preview data", self.project_source)
        self.assertEqual(len(self.project_ids), 8, self.project_ids)
        self.assertGreaterEqual(len(self.legal_ids), 10, self.legal_ids)
        self.assertIn("Condensed bilingual policy summaries", self.legal_source)
        for legal_id in ("terms", "privacy", "cookies", "risk", "referral"):
            self.assertIn(legal_id, self.legal_ids)
        self.assertIn("No company here is real", self.project_source)

    def test_no_secrets_in_repository(self) -> None:
        secret_patterns = (r"ghp_[A-Za-z0-9]{30,}", r"github_pat_[A-Za-z0-9_]{30,}")
        text_suffixes = {".html", ".css", ".js", ".json", ".py", ".md", ".txt", ".xml", ".yml", ".yaml"}
        for path in ROOT.rglob("*"):
            if not path.is_file() or path.suffix not in text_suffixes:
                continue
            if "backend/data" in path.parts or "__pycache__" in path.parts:
                continue
            text = path.read_text(encoding="utf-8", errors="ignore")
            for pattern in secret_patterns:
                with self.subTest(path=str(path.relative_to(ROOT))):
                    self.assertIsNone(re.search(pattern, text), "possible GitHub token committed")


if __name__ == "__main__":
    unittest.main(verbosity=2)
