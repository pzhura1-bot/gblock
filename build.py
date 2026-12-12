#!/usr/bin/env python3
"""Build GBlock static pages from shared layout and partials.

The published site is plain HTML/CSS/JS at the repository root so GitHub Pages
can serve it directly. Source templates live in src/.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
LANG = SRC / "lang"
SITE_URL = "https://pzhura1-bot.github.io/gblock/"

PAGES = {
    "index": {
        "title": "GBlock — Good opportunities begin with the right people",
        "description": "A private-markets club for project teams, investors and connectors. Data Rooms, structured scoring and reputation-backed access.",
        "title_key": "meta.home.title",
        "desc_key": "meta.home.desc",
        "extra": "",
    },
    "projects": {
        "title": "Projects — GBlock",
        "description": "Preview GBlock project cards with scoring summaries, public Data Room documents and the investor contact flow.",
        "title_key": "meta.projects.title",
        "desc_key": "meta.projects.desc",
        "extra": "",
    },
    "scoring": {
        "title": "Scoring — GBlock",
        "description": "Structured startup scoring on two axes: Potential and Readiness, each from 0 to 150. Evidence-led reports and a roadmap to the next grade.",
        "title_key": "meta.scoring.title",
        "desc_key": "meta.scoring.desc",
        "extra": "",
    },
    "faq": {
        "title": "Frequently asked questions — GBlock",
        "description": "Everything about GBlock fees, identity verification, invite stakes, deals, disputes and scoring.",
        "title_key": "meta.faq.title",
        "desc_key": "meta.faq.desc",
        "extra": "",
    },
    "ambassador": {
        "title": "Ambassador Programme — GBlock",
        "description": "Bring private-market professionals into GBlock. A 30-point reputation floor, 3 starting invites and a 10–25% referral programme.",
        "title_key": "meta.ambassador.title",
        "desc_key": "meta.ambassador.desc",
        "extra": "",
    },
    "legal": {
        "title": "Legal Centre — GBlock",
        "description": "The GBlock Master Platform Agreement: terms, privacy, cookies, scoring, risk, refunds, referrals, acceptable use, confidentiality and marketing policies.",
        "title_key": "meta.legal.title",
        "desc_key": "meta.legal.desc",
        "extra": "",
    },
    "login": {
        "title": "Sign in — GBlock",
        "description": "Secure email access to GBlock. Enter your account email to receive a one-time sign-in link.",
        "title_key": "meta.login.title",
        "desc_key": "meta.login.desc",
        "extra": "",
    },
    "404": {
        "title": "Page not found — GBlock",
        "description": "This page is still private. Return to GBlock.",
        "title_key": "meta.404.title",
        "desc_key": "meta.404.desc",
        "extra": '    <meta name="robots" content="noindex">\n',
    },
}


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def build_locales() -> Path:
    """Generate the browser translation bundle from JSON sources."""
    locales = {}
    for code in ("en", "ru"):
        path = LANG / f"{code}.json"
        if not path.exists():
            raise SystemExit(f"Missing translation source: {path}")
        try:
            locales[code] = json.loads(read(path))
        except json.JSONDecodeError as error:
            raise SystemExit(f"Invalid JSON in {path}: {error}") from error

    bundle = "window.GB_I18N = " + json.dumps(
        locales, ensure_ascii=False, indent=2
    ) + ";\n"
    out = ROOT / "assets" / "js" / "i18n.js"
    out.write_text(bundle, encoding="utf-8")

    missing = sorted(set(locales["ru"]) - set(locales["en"]))
    if missing:
        # English static copy lives in the HTML and does not need a duplicate
        # entry. Report only keys that look like dynamic UI strings.
        dynamic = [
            key
            for key in missing
            if key.startswith(("toast.", "meta.", "lab.", "count.", "form.status"))
        ]
        if dynamic:
            raise SystemExit(
                "Missing English dynamic strings: " + ", ".join(dynamic)
            )
    return out


def build_styles() -> Path:
    """Concatenate the layered CSS sources into the published stylesheet."""
    parts = sorted((SRC / "css").glob("*.css"))
    if not parts:
        raise SystemExit("No CSS sources found in src/css")
    banner = (
        "/* GBlock — generated from src/css/*.css.\n"
        "   Edit the sources and run python3 build.py. */\n\n"
    )
    bundle = banner + "\n".join(read(part) for part in parts)
    out = ROOT / "assets" / "css" / "styles.css"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(bundle, encoding="utf-8")
    return out


def build() -> list[Path]:
    layout = read(SRC / "layout.html")
    header = read(SRC / "partials" / "header.html")
    footer = read(SRC / "partials" / "footer.html")
    sprite = read(SRC / "partials" / "sprite.html")

    built: list[Path] = []
    for name, config in PAGES.items():
        content = read(SRC / "pages" / f"{name}.html")
        page_url = SITE_URL if name == "index" else f"{SITE_URL}{name}.html"
        html = (
            layout.replace("{{TITLE}}", config["title"])
            .replace("{{DESCRIPTION}}", config["description"])
            .replace("{{TITLE_KEY}}", config["title_key"])
            .replace("{{DESC_KEY}}", config["desc_key"])
            .replace("{{SITE_URL}}", SITE_URL)
            .replace("{{PAGE_URL}}", page_url)
            .replace("{{HEAD_EXTRA}}", config["extra"])
            .replace("{{PAGE}}", name)
            .replace("{{SPRITE}}", sprite)
            .replace("{{HEADER}}", header)
            .replace("{{FOOTER}}", footer)
            .replace("{{CONTENT}}", content)
            .replace("{{SCRIPTS_EXTRA}}", "")
        )
        if "{{" in html:
            raise SystemExit(f"Unresolved template placeholder in page {name}")
        out = ROOT / f"{name}.html"
        out.write_text(html, encoding="utf-8")
        built.append(out)
    return built


def main() -> int:
    parser = argparse.ArgumentParser(description="Build GBlock pages")
    parser.add_argument("--quiet", action="store_true")
    args = parser.parse_args()
    locale_bundle = build_locales()
    styles = build_styles()
    pages = build()
    if not args.quiet:
        print(f"built {locale_bundle.relative_to(ROOT)}")
        print(f"built {styles.relative_to(ROOT)}")
        for page in pages:
            print(f"built {page.relative_to(ROOT)}")
    print(f"Done: {len(pages)} pages")
    return 0


if __name__ == "__main__":
    sys.exit(main())
