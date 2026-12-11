#!/usr/bin/env python3
"""GBlock backend: static hosting plus a small JSON API.

The public site is plain static files, so GitHub Pages can host it on its own.
This server adds the optional live layer used locally and on a small VPS:

    GET  /api/health   service status
    POST /api/leads    store an email request (JSON)
    GET  /api/stats    aggregate, non-personal counters
    GET  /api/leads    admin export (requires GB_ADMIN_TOKEN)

Only the Python standard library is used.
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import os
import re
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("GB_DATA_DIR", ROOT / "backend" / "data")).expanduser().resolve()
LEADS_FILE = DATA_DIR / "leads.jsonl"

EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$")
MAX_BODY = 16 * 1024
MAX_EMAIL = 254
RATE_LIMIT = 10
RATE_WINDOW = 600
ALLOWED_SOURCES = {
    "home-join",
    "projects",
    "scoring",
    "ambassador",
    "login",
    "site",
}

_lock = threading.Lock()
_rate: dict[str, list[float]] = {}

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "geolocation=(), microphone=(), camera=()",
}


def utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def ensure_store() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if not LEADS_FILE.exists():
        LEADS_FILE.touch()


def read_leads() -> list[dict]:
    ensure_store()
    leads = []
    with LEADS_FILE.open("r", encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if not line:
                continue
            try:
                item = json.loads(line)
            except json.JSONDecodeError:
                continue
            if isinstance(item, dict):
                leads.append(item)
    return leads


def append_lead(payload: dict) -> dict:
    ensure_store()
    record = {
        "id": uuid.uuid4().hex[:12],
        "created_at": utc_now(),
        "email": payload["email"],
        "consent": bool(payload.get("consent")),
        "locale": payload.get("locale", "en") if payload.get("locale") in {"en", "ru"} else "en",
        "source": payload.get("source") if payload.get("source") in ALLOWED_SOURCES else "site",
        "page": str(payload.get("page", "site"))[:64],
        "user_agent": str(payload.get("user_agent", ""))[:240],
    }
    line = json.dumps(record, ensure_ascii=False) + "\n"
    with _lock:
        with LEADS_FILE.open("a", encoding="utf-8") as handle:
            handle.write(line)
    return record


def validate_lead(payload: object) -> tuple[dict | None, dict[str, str]]:
    errors: dict[str, str] = {}
    if not isinstance(payload, dict):
        return None, {"body": "Expected a JSON object."}
    email = str(payload.get("email", "")).strip()
    consent = payload.get("consent") is True
    if not email:
        errors["email"] = "Email is required."
    elif len(email) > MAX_EMAIL or not EMAIL_RE.match(email):
        errors["email"] = "Enter a valid email address."
    if not consent:
        errors["consent"] = "Consent is required."
    if errors:
        return None, errors
    return {
        "email": email.lower(),
        "consent": consent,
        "locale": payload.get("locale"),
        "source": payload.get("source"),
        "page": payload.get("page"),
        "user_agent": payload.get("user_agent"),
    }, {}


def rate_limited(ip: str) -> bool:
    now = time.time()
    with _lock:
        stamps = [stamp for stamp in _rate.get(ip, []) if now - stamp < RATE_WINDOW]
        if len(stamps) >= RATE_LIMIT:
            _rate[ip] = stamps
            return True
        stamps.append(now)
        _rate[ip] = stamps
    return False


def stats() -> dict:
    leads = read_leads()
    week_ago = datetime.now(timezone.utc) - timedelta(days=7)
    recent = 0
    sources: dict[str, int] = {}
    for lead in leads:
        created = lead.get("created_at")
        if isinstance(created, str):
            try:
                if datetime.fromisoformat(created) >= week_ago:
                    recent += 1
            except ValueError:
                pass
        source = str(lead.get("source", "site"))
        sources[source] = sources.get(source, 0) + 1
    return {
        "total": len(leads),
        "last7days": recent,
        "bySource": dict(sorted(sources.items())),
        "updatedAt": utc_now(),
    }


class GBlockHandler(BaseHTTPRequestHandler):
    server_version = "GBlock/1.0"
    protocol_version = "HTTP/1.1"

    # ------------------------------------------------------------------ utils
    def _headers(self, status: int, content_type: str, length: int) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", "no-store" if self.path.startswith("/api/") else "no-cache")
        for key, value in SECURITY_HEADERS.items():
            self.send_header(key, value)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.end_headers()

    def _json(self, data: object, status: int = HTTPStatus.OK) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self._headers(status, "application/json; charset=utf-8", len(body))
        self.wfile.write(body)

    def _error(self, status: int, message: str, errors: dict | None = None) -> None:
        payload = {"ok": False, "message": message}
        if errors:
            payload["errors"] = errors
        self._json(payload, status)

    def _read_json(self) -> tuple[object | None, str | None]:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return None, "Invalid Content-Length."
        if length <= 0:
            return None, "Empty request body."
        if length > MAX_BODY:
            return None, "Request body is too large."
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8")), None
        except (UnicodeDecodeError, json.JSONDecodeError):
            return None, "Invalid JSON."

    def _ip(self) -> str:
        forwarded = self.headers.get("X-Forwarded-For", "")
        if forwarded:
            return forwarded.split(",")[0].strip()[:64]
        return self.client_address[0]

    # ----------------------------------------------------------------- routes
    def do_OPTIONS(self) -> None:  # noqa: N802
        self._headers(HTTPStatus.NO_CONTENT, "text/plain; charset=utf-8", 0)

    def do_GET(self) -> None:  # noqa: N802
        path = urlparse(self.path).path
        if path == "/api/health":
            self._json({"status": "ok", "service": "gblock", "time": utc_now()})
            return
        if path == "/api/stats":
            self._json({"ok": True, **stats()})
            return
        if path == "/api/leads":
            self._admin_leads()
            return
        if path.startswith("/api/"):
            self._error(HTTPStatus.NOT_FOUND, "Unknown API endpoint.")
            return
        self._static(path)

    def do_POST(self) -> None:  # noqa: N802
        path = urlparse(self.path).path
        if path != "/api/leads":
            if path.startswith("/api/"):
                self._error(HTTPStatus.NOT_FOUND, "Unknown API endpoint.")
            else:
                self._error(HTTPStatus.METHOD_NOT_ALLOWED, "Method not allowed.")
            return

        if rate_limited(self._ip()):
            self._error(HTTPStatus.TOO_MANY_REQUESTS, "Too many attempts. Try again a little later.")
            return

        payload, error = self._read_json()
        if error:
            self._error(HTTPStatus.BAD_REQUEST, error)
            return
        lead, errors = validate_lead(payload)
        if errors:
            self._error(HTTPStatus.UNPROCESSABLE_ENTITY, "Please check the form.", errors)
            return
        assert lead is not None
        record = append_lead(lead)
        self._json(
            {"ok": True, "id": record["id"], "message": "Thank you. Your request is in."},
            HTTPStatus.CREATED,
        )

    # ------------------------------------------------------------------ admin
    def _admin_leads(self) -> None:
        token = os.environ.get("GB_ADMIN_TOKEN", "")
        supplied = self.headers.get("Authorization", "")
        if not token or supplied != f"Bearer {token}":
            self._error(HTTPStatus.NOT_FOUND, "Not found.")
            return
        self._json({"ok": True, "leads": read_leads()})

    # ----------------------------------------------------------------- static
    def _static(self, raw_path: str) -> None:
        if raw_path in {"", "/"}:
            raw_path = "/index.html"
        safe_path = unquote(raw_path)
        target = (ROOT / safe_path.lstrip("/")).resolve()
        try:
            target.relative_to(ROOT.resolve())
        except ValueError:
            self._error(HTTPStatus.FORBIDDEN, "Forbidden.")
            return

        blocked_parts = {"backend", "src", "tests", "scripts", ".git", ".github"}
        if any(part in blocked_parts or part.startswith(".") for part in target.relative_to(ROOT).parts):
            self._error(HTTPStatus.NOT_FOUND, "Not found.")
            return
        if target.is_dir():
            target = target / "index.html"
        if not target.is_file():
            fallback = ROOT / "404.html"
            if fallback.is_file():
                self._send_file(fallback, HTTPStatus.NOT_FOUND)
            else:
                self._error(HTTPStatus.NOT_FOUND, "Not found.")
            return
        self._send_file(target)

    def _send_file(self, path: Path, status: int = HTTPStatus.OK) -> None:
        try:
            data = path.read_bytes()
        except OSError:
            self._error(HTTPStatus.INTERNAL_SERVER_ERROR, "Could not read the file.")
            return
        ctype = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        if path.suffix == ".webmanifest":
            ctype = "application/manifest+json"
        elif path.suffix in {".html", ".css", ".js", ".json", ".svg", ".txt", ".xml"}:
            ctype += "; charset=utf-8"
        self._headers(status, ctype, len(data))
        self.wfile.write(data)

    def log_message(self, fmt: str, *args) -> None:  # quieter, structured logs
        print(f"{datetime.now().strftime('%H:%M:%S')} {self._ip()} {fmt % args}")


def create_server(host: str = "127.0.0.1", port: int = 8000) -> ThreadingHTTPServer:
    ensure_store()
    mimetypes.add_type("image/svg+xml", ".svg")
    mimetypes.add_type("application/manifest+json", ".webmanifest")
    return ThreadingHTTPServer((host, port), GBlockHandler)


def main() -> int:
    parser = argparse.ArgumentParser(description="Run the GBlock site and API")
    parser.add_argument("--host", default=os.environ.get("HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8000")))
    args = parser.parse_args()
    server = create_server(args.host, args.port)
    print(f"GBlock is running at http://{args.host}:{args.port}/")
    print("Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping.")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
