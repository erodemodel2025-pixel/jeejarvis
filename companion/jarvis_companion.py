"""
JEE JARVIS 2.0 — Optional Local Desktop Companion Server
Created by SHARAN V (Class 11-A1).

Binds strictly to 127.0.0.1 and requires Bearer token authentication matching JARVIS_COMPANION_TOKEN.
"""

from __future__ import annotations

import hmac
import json
import os
import sys
import urllib.error
import urllib.request
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict, Tuple

from companion.config import (
    ALLOWED_CORS_PREFIXES,
    COMPANION_HOST,
    COMPANION_PORT,
    COMPANION_TOKEN,
)
from companion.ocr_engine import extract_text_from_base64
from companion.pc_control import (
    capture_permitted_screen,
    check_approved_app_status,
    close_approved_app,
    collect_system_metrics,
    control_app_window,
    copy_confined_file,
    create_confined_file,
    create_confined_folder,
    find_duplicate_files,
    get_active_window,
    inspect_active_ui_controls,
    list_confined_directory,
    list_running_apps,
    move_confined_file,
    open_approved_app,
    open_approved_website,
    open_confined_file,
    open_confined_folder,
    perform_input_action,
    read_confined_file,
    rename_confined_path,
    run_confined_project,
    scan_confined_projects,
    search_confined_files,
    set_screen_brightness,
    set_system_volume,
)
from companion.scheduler_service import CompanionSchedulerService
from companion.wake_listener import CompanionWakeListener

CAPABILITIES = [
    "app_control",
    "window_control",
    "ui_inspection",
    "website_open",
    "file_ops",
    "project_runner",
    "volume_control",
    "brightness_control",
    "controlled_input",
    "screen_capture",
    "system_metrics",
    "ocr",
    "reminders",
    "wake_listener",
    "desktop_hud",
    "ollama_offline",
]

wake_listener = CompanionWakeListener()


def get_ollama_host() -> str:
    return (os.environ.get("OLLAMA_HOST") or "http://127.0.0.1:11434").strip().rstrip("/")


def check_ollama_status() -> Dict[str, Any]:
    host = get_ollama_host()
    try:
        req = urllib.request.Request(f"{host}/api/tags", method="GET")
        with urllib.request.urlopen(req, timeout=2.0) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            data = json.loads(raw)
            models = [
                str(m.get("name", ""))
                for m in (data.get("models") or [])
                if isinstance(m, dict) and m.get("name")
            ]
            return {"ok": True, "running": True, "host": host, "models": models}
    except Exception as exc:
        return {
            "ok": True,
            "running": False,
            "host": host,
            "models": [],
            "error": f"Ollama not reachable at {host}: {exc}",
        }


def chat_with_ollama(body: Dict[str, Any]) -> Tuple[int, Dict[str, Any]]:
    host = get_ollama_host()
    model = str(body.get("model") or "llama3.2").strip()[:80]
    messages = body.get("messages")
    if not isinstance(messages, list) or len(messages) == 0:
        return 400, {"ok": False, "error": "messages list is required for Ollama chat."}
    payload = json.dumps({"model": model, "messages": messages, "stream": False}).encode("utf-8")
    try:
        req = urllib.request.Request(
            f"{host}/api/chat",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=30.0) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            data = json.loads(raw)
            reply = str((data.get("message") or {}).get("content") or "").strip()
            if not reply:
                return 502, {"ok": False, "error": "Ollama returned an empty reply."}
            return 200, {"ok": True, "model": model, "reply": reply}
    except urllib.error.HTTPError as http_err:
        return 502, {"ok": False, "error": f"Ollama HTTP {http_err.code}: {http_err.reason}"}
    except Exception as exc:
        return 503, {"ok": False, "error": f"Local Ollama is offline at {host}: {exc}"}


def verify_bearer_token(auth_header: str | None, expected_token: str | None = None) -> bool:
    token = expected_token if expected_token is not None else COMPANION_TOKEN
    if not token or not auth_header or not auth_header.startswith("Bearer "):
        return False
    submitted = auth_header[7:].strip()
    if not submitted:
        return False
    return hmac.compare_digest(submitted.encode("utf-8"), token.encode("utf-8"))


def resolve_cors_origin(origin: str | None) -> str | None:
    if not origin:
        return None
    clean = origin.strip().rstrip("/")
    if any(clean.startswith(prefix) for prefix in ALLOWED_CORS_PREFIXES):
        return clean
    if clean.endswith(".run.app") and clean.startswith("https://"):
        return clean
    return None


def dispatch_request(
    method: str,
    path: str,
    body: Dict[str, Any],
    scheduler: CompanionSchedulerService,
) -> Tuple[int, Dict[str, Any]]:
    if method == "GET" and path == "/health":
        return 200, {
            "ok": True,
            "service": "JEE JARVIS Local Companion",
            "creator": "SHARAN V (11-A1)",
            "capabilities": CAPABILITIES,
        }

    if method == "GET" and path == "/pc/system":
        return 200, collect_system_metrics()

    if method == "GET" and path == "/pc/running-apps":
        return 200, list_running_apps(int(body.get("limit", 16) or 16))

    if method == "GET" and path == "/pc/active-window":
        res = get_active_window()
        return (200 if res.get("ok") else 503 if res.get("status") == "unavailable" else 400), res

    if method == "GET" and path == "/pc/ui/inspect":
        res = inspect_active_ui_controls(int(body.get("limit", 15) or 15))
        return (200 if res.get("ok") else 503 if res.get("status") == "unavailable" else 400), res

    if method == "POST" and path == "/pc/open-app":
        res = open_approved_app(str(body.get("appId", "")))
        return (200 if res.get("ok") else 400), res

    if method == "POST" and path == "/pc/close-app":
        res = close_approved_app(str(body.get("appId", "")))
        return (200 if res.get("ok") else 400), res

    if method == "POST" and path == "/pc/switch-app":
        res = control_app_window(str(body.get("appId", "")), "switch")
        return (200 if res.get("ok") else 400), res

    if method == "POST" and path == "/pc/window":
        res = control_app_window(str(body.get("appId", "")), str(body.get("mode", "switch")))
        return (200 if res.get("ok") else 400), res

    if method == "POST" and path == "/pc/app-status":
        res = check_approved_app_status(str(body.get("appId", "")))
        return (200 if res.get("ok") else 400), res

    if method == "POST" and path == "/pc/open-website":
        res = open_approved_website(str(body.get("url", "")))
        return (200 if res.get("ok") else 400), res

    if method == "POST" and path == "/pc/open-file":
        res = open_confined_file(str(body.get("path", "")))
        return (200 if res.get("ok") else 403 if res.get("status") == "blocked" else 400), res

    if method == "POST" and path == "/pc/open-folder":
        res = open_confined_folder(str(body.get("path", "")))
        return (200 if res.get("ok") else 403 if res.get("status") == "blocked" else 400), res

    if method == "POST" and path == "/pc/files/search":
        res = search_confined_files(
            query=str(body.get("query", "")),
            extension=str(body.get("extension", "")),
            recent_only=bool(body.get("recentOnly", False)),
            limit=int(body.get("limit", 25) or 25),
        )
        return (200 if res.get("ok") else 400), res

    if method == "POST" and path == "/pc/files/list":
        res = list_confined_directory(str(body.get("path", "")))
        return (200 if res.get("ok") else 403 if res.get("status") == "blocked" else 400), res

    if method == "POST" and path == "/pc/files/create-folder":
        res = create_confined_folder(str(body.get("path", "")))
        return (200 if res.get("ok") else 403 if res.get("status") == "blocked" else 400), res

    if method == "POST" and path == "/pc/files/create-file":
        res = create_confined_file(
            str(body.get("path", "")),
            str(body.get("content", "")),
            bool(body.get("overwrite", False)),
        )
        return (200 if res.get("ok") else 403 if res.get("status") == "blocked" else 400), res

    if method == "POST" and path == "/pc/files/rename":
        res = rename_confined_path(str(body.get("sourcePath", "")), str(body.get("newName", "")))
        return (200 if res.get("ok") else 403 if res.get("status") == "blocked" else 400), res

    if method == "POST" and path == "/pc/files/copy":
        res = copy_confined_file(str(body.get("sourcePath", "")), str(body.get("destPath", "")), bool(body.get("overwrite", False)))
        return (200 if res.get("ok") else 403 if res.get("status") == "blocked" else 400), res

    if method == "POST" and path == "/pc/files/move":
        res = move_confined_file(str(body.get("sourcePath", "")), str(body.get("destPath", "")), bool(body.get("overwrite", False)))
        return (200 if res.get("ok") else 403 if res.get("status") == "blocked" else 400), res

    if method == "POST" and path == "/pc/files/read":
        res = read_confined_file(str(body.get("path", "")), int(body.get("maxChars", 8000) or 8000))
        return (200 if res.get("ok") else 403 if res.get("status") == "blocked" else 400), res

    if method == "POST" and path == "/pc/files/duplicates":
        res = find_duplicate_files(str(body.get("directory", "")), int(body.get("maxFiles", 300) or 300))
        return (200 if res.get("ok") else 403 if res.get("status") == "blocked" else 400), res

    if method == "POST" and path == "/pc/screen/capture":
        res = capture_permitted_screen(bool(body.get("permitted", False)), int(body.get("maxWidth", 1280) or 1280))
        return (200 if res.get("ok") else 403 if res.get("status") == "blocked" else 503 if res.get("status") == "unavailable" else 400), res

    if method == "POST" and path == "/pc/projects":
        res = scan_confined_projects(str(body.get("query", "")))
        return 200, res

    if method == "POST" and path == "/pc/projects/run":
        res = run_confined_project(str(body.get("path", "")), str(body.get("mode", "open")))
        return (200 if res.get("ok") else 403 if res.get("status") == "blocked" else 400), res

    if method == "POST" and path == "/pc/volume":
        res = set_system_volume(
            str(body.get("action", "volume_set")),
            int(body.get("level", 75)),
            bool(body.get("muted", False)),
        )
        return (200 if res.get("ok") else 400), res

    if method == "POST" and path == "/pc/brightness":
        res = set_screen_brightness(int(body.get("level", 70)))
        return (200 if res.get("ok") else 400), res

    if method == "POST" and path == "/pc/input":
        raw_x = body.get("x")
        raw_y = body.get("y")
        res = perform_input_action(
            action=str(body.get("action", "")),
            text=str(body.get("text", "")),
            shortcut=str(body.get("shortcut", "")),
            delta=int(body.get("delta", 0) or 0),
            button=str(body.get("button", "left")),
            x=int(raw_x) if raw_x is not None else None,
            y=int(raw_y) if raw_y is not None else None,
        )
        return (200 if res.get("ok") else 403 if res.get("status") == "blocked" else 400), res

    if method == "GET" and path == "/wake/status":
        return 200, wake_listener.get_status()

    if method == "POST" and path == "/wake/start":
        return 200, wake_listener.start()

    if method == "POST" and path == "/wake/stop":
        return 200, wake_listener.stop()

    if method == "GET" and path == "/wake/events":
        return 200, {"ok": True, "events": wake_listener.pop_events()}

    if method == "POST" and path == "/ocr":
        res = extract_text_from_base64(str(body.get("imageBase64", "")), bool(body.get("preprocess", True)))
        return (200 if res.get("ok") else 422), res

    if method == "GET" and path == "/reminders":
        return 200, {"ok": True, "reminders": scheduler.list_reminders()}

    if method == "POST" and path == "/reminders":
        title = str(body.get("title", "")).strip()
        due_at = str(body.get("dueAt", "")).strip()
        if not title or not due_at:
            return 400, {"ok": False, "error": "title and dueAt are required."}
        return 200, {"ok": True, "reminder": scheduler.add_reminder(title, due_at)}

    if method == "GET" and path == "/ollama/status":
        return 200, check_ollama_status()

    if method == "POST" and path == "/ollama/chat":
        return chat_with_ollama(body)

    return 404, {"ok": False, "error": f"Unknown route: {path}"}


def run_stdlib_server(host: str = COMPANION_HOST, port: int = COMPANION_PORT) -> None:
    if not COMPANION_TOKEN:
        print("[Companion] ERROR: JARVIS_COMPANION_TOKEN must be set before starting.", file=sys.stderr)
        sys.exit(1)

    scheduler = CompanionSchedulerService()
    scheduler.start()

    class CompanionHandler(BaseHTTPRequestHandler):
        def _write_cors_headers(self) -> None:
            allowed_origin = resolve_cors_origin(self.headers.get("Origin"))
            if allowed_origin:
                self.send_header("Access-Control-Allow-Origin", allowed_origin)
                self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Private-Network", "true")

        def _send_json(self, code: int, payload: Dict[str, Any]) -> None:
            raw = json.dumps(payload).encode("utf-8")
            self.send_response(code)
            self._write_cors_headers()
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_OPTIONS(self) -> None:  # noqa: N802
            self.send_response(HTTPStatus.NO_CONTENT)
            self._write_cors_headers()
            self.end_headers()

        def _handle(self, method: str) -> None:
            if not verify_bearer_token(self.headers.get("Authorization")):
                self._send_json(HTTPStatus.UNAUTHORIZED, {"ok": False, "error": "Unauthorized companion token."})
                return

            body: Dict[str, Any] = {}
            if method == "POST":
                length = int(self.headers.get("Content-Length", "0") or "0")
                if length > 12 * 1024 * 1024:
                    self._send_json(413, {"ok": False, "error": "Payload too large."})
                    return
                if length > 0:
                    try:
                        body = json.loads(self.rfile.read(length).decode("utf-8"))
                    except Exception:
                        self._send_json(400, {"ok": False, "error": "Invalid JSON body."})
                        return

            code, payload = dispatch_request(method, self.path.split("?", 1)[0], body, scheduler)
            self._send_json(code, payload)

        def do_GET(self) -> None:  # noqa: N802
            self._handle("GET")

        def do_POST(self) -> None:  # noqa: N802
            self._handle("POST")

        def log_message(self, format: str, *args: Any) -> None:
            return

    server = ThreadingHTTPServer((host, port), CompanionHandler)
    print(f"[JEE JARVIS Companion] Listening on http://{host}:{port} (Bearer Auth Active)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        wake_listener.stop()
        scheduler.stop()
        server.server_close()


if __name__ == "__main__":
    run_stdlib_server()
