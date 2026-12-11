#!/usr/bin/env python3
"""HTTP tests for the optional GBlock backend.

The server is started on a free port with an isolated data directory, so the
tests never touch the real ``backend/data/leads.jsonl`` file.
"""

from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SERVER = ROOT / "backend" / "server.py"
ADMIN_TOKEN = "qa-admin-token"


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


class ServerTestCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.TemporaryDirectory(prefix="gblock-qa-")
        cls.port = free_port()
        cls.base = f"http://127.0.0.1:{cls.port}"
        env = os.environ.copy()
        env["GB_DATA_DIR"] = cls.tmp.name
        env["GB_ADMIN_TOKEN"] = ADMIN_TOKEN
        cls.proc = subprocess.Popen(
            [sys.executable, str(SERVER), "--host", "127.0.0.1", "--port", str(cls.port)],
            cwd=ROOT,
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
        )

        deadline = time.time() + 10
        while time.time() < deadline:
            if cls.proc.poll() is not None:
                output = cls.proc.stdout.read() if cls.proc.stdout else ""
                raise RuntimeError(f"Server exited early:\n{output}")
            try:
                status, _, body = cls.request("GET", "/api/health")
                if status == 200 and json.loads(body)["status"] == "ok":
                    return
            except (urllib.error.URLError, ConnectionError, json.JSONDecodeError):
                time.sleep(0.05)
        raise RuntimeError("Server did not become healthy in time")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.proc.terminate()
        try:
            cls.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            cls.proc.kill()
            cls.proc.wait(timeout=5)
        if cls.proc.stdout:
            cls.proc.stdout.close()
        cls.tmp.cleanup()

    @classmethod
    def request(
        cls,
        method: str,
        path: str,
        payload: object | None = None,
        headers: dict[str, str] | None = None,
        raw: bytes | None = None,
    ) -> tuple[int, dict[str, str], str]:
        data = raw
        if payload is not None:
            data = json.dumps(payload).encode("utf-8")
        request = urllib.request.Request(
            cls.base + path,
            data=data,
            method=method,
            headers={"Content-Type": "application/json", **(headers or {})},
        )
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                return response.status, dict(response.headers), response.read().decode("utf-8")
        except urllib.error.HTTPError as error:
            body = error.read().decode("utf-8")
            error.close()
            return error.code, dict(error.headers), body

    # ------------------------------------------------------------------ API
    def test_health(self) -> None:
        status, headers, body = self.request("GET", "/api/health")
        self.assertEqual(status, 200)
        self.assertTrue(headers.get("Content-Type", "").startswith("application/json"))
        data = json.loads(body)
        self.assertEqual(data["service"], "gblock")
        self.assertIn("time", data)
        self.assertEqual(headers.get("X-Content-Type-Options"), "nosniff")

    def test_lead_lifecycle_and_privacy(self) -> None:
        status, _, body = self.request("GET", "/api/stats")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["total"], 0)

        status, _, body = self.request(
            "POST",
            "/api/leads",
            {
                "email": "  QA.User@Example.COM ",
                "consent": True,
                "locale": "ru",
                "source": "scoring",
                "page": "scoring.html",
                "name": "Should not be stored",
                "message": "Should not be stored",
            },
        )
        self.assertEqual(status, 201, body)
        created = json.loads(body)
        self.assertTrue(created["ok"])
        self.assertEqual(len(created["id"]), 12)

        stored = Path(self.tmp.name) / "leads.jsonl"
        self.assertTrue(stored.is_file())
        record = json.loads(stored.read_text(encoding="utf-8").strip().splitlines()[-1])
        self.assertEqual(record["email"], "qa.user@example.com")
        self.assertEqual(record["source"], "scoring")
        self.assertEqual(record["locale"], "ru")
        self.assertNotIn("name", record)
        self.assertNotIn("message", record)

        status, _, body = self.request("GET", "/api/stats")
        stats = json.loads(body)
        self.assertEqual(status, 200)
        self.assertEqual(stats["total"], 1)
        self.assertEqual(stats["last7days"], 1)
        self.assertEqual(stats["bySource"], {"scoring": 1})
        self.assertNotIn("qa.user@example.com", body)

        status, _, body = self.request("GET", "/api/leads")
        self.assertEqual(status, 404)

        status, _, body = self.request(
            "GET", "/api/leads", headers={"Authorization": "Bearer wrong"}
        )
        self.assertEqual(status, 404)

        status, _, body = self.request(
            "GET", "/api/leads", headers={"Authorization": f"Bearer {ADMIN_TOKEN}"}
        )
        self.assertEqual(status, 200, body)
        leads = json.loads(body)["leads"]
        self.assertEqual(len(leads), 1)
        self.assertEqual(leads[0]["email"], "qa.user@example.com")

    def test_validation(self) -> None:
        status, _, body = self.request(
            "POST", "/api/leads", {"email": "not-an-email", "consent": False}
        )
        self.assertEqual(status, 422, body)
        errors = json.loads(body)["errors"]
        self.assertIn("email", errors)
        self.assertIn("consent", errors)

        status, _, body = self.request("POST", "/api/leads", {"email": "a@b.co", "consent": False})
        self.assertEqual(status, 422)
        self.assertIn("consent", json.loads(body)["errors"])

        status, _, body = self.request("POST", "/api/leads", raw=b"{broken")
        self.assertEqual(status, 400)

        status, _, body = self.request("POST", "/api/leads", payload=[1, 2, 3])
        self.assertEqual(status, 422)
        self.assertIn("body", json.loads(body)["errors"])

    def test_unknown_endpoints_and_options(self) -> None:
        status, _, body = self.request("GET", "/api/does-not-exist")
        self.assertEqual(status, 404)
        self.assertFalse(json.loads(body)["ok"])

        status, _, body = self.request("POST", "/api/does-not-exist", payload={})
        self.assertEqual(status, 404)

        status, headers, _ = self.request("OPTIONS", "/api/leads")
        self.assertEqual(status, 204)
        self.assertEqual(headers.get("Access-Control-Allow-Origin"), "*")

    def test_static_site_and_blocks(self) -> None:
        status, headers, body = self.request("GET", "/")
        self.assertEqual(status, 200)
        self.assertIn("GBlock", body)
        self.assertTrue(headers.get("Content-Type", "").startswith("text/html"))
        self.assertEqual(headers.get("X-Frame-Options"), "SAMEORIGIN")

        status, headers, body = self.request("GET", "/assets/css/styles.css")
        self.assertEqual(status, 200)
        self.assertTrue(headers.get("Content-Type", "").startswith("text/css"))
        self.assertIn("--bg", body)

        status, headers, _ = self.request("GET", "/assets/img/gblock-mark.svg")
        self.assertEqual(status, 200)
        self.assertIn("image/svg+xml", headers.get("Content-Type", ""))

        status, _, body = self.request("GET", "/projects.html")
        self.assertEqual(status, 200)
        self.assertIn("project-grid", body)

        for blocked in ("/src/lang/ru.json", "/backend/server.py", "/.gitignore", "/tests/test_server.py"):
            with self.subTest(blocked=blocked):
                status, _, _ = self.request("GET", blocked)
                self.assertEqual(status, 404)

        status, _, body = self.request("GET", "/no-such-page")
        self.assertEqual(status, 404)
        self.assertIn("<!DOCTYPE html>", body)
        self.assertIn("GBlock", body)

    def test_z_rate_limit(self) -> None:
        statuses = []
        for _ in range(14):
            status, _, _ = self.request(
                "POST", "/api/leads", {"email": "rate@example.com", "consent": True}
            )
            statuses.append(status)
            if status == 429:
                break
        self.assertIn(429, statuses, "Rate limit never triggered")


if __name__ == "__main__":
    unittest.main(verbosity=2)
