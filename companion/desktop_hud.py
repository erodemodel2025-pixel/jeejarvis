"""
JEE JARVIS 4.0 — Persistent Floating Desktop Orb & Global Hotkey HUD
Created by SHARAN V (Class 11-A1).

Runs as a standalone desktop process independent of Chrome/browser windows,
providing a draggable glowing orb, quick AI prompt bar, local Windows companion actions,
position persistence (~/.jeejarvis/hud_state.json), and optional global Ctrl+Space hotkey.
"""

from __future__ import annotations

import base64
import io
import json
import os
import sys
import threading
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple


DEFAULT_COMPANION_URL = os.environ.get("JARVIS_COMPANION_URL", "http://127.0.0.1:8765").strip().rstrip("/")
DEFAULT_AI_API_URL = os.environ.get("JEE_JARVIS_API_URL", "https://jeejarvis.edgms.workers.dev").strip().rstrip("/")


def get_hud_state_path() -> Path:
    return Path.home() / ".jeejarvis" / "hud_state.json"


def load_hud_position(state_path: Path | None = None) -> Tuple[int, int]:
    path = state_path or get_hud_state_path()
    try:
        if path.exists():
            data = json.loads(path.read_text(encoding="utf-8"))
            x = int(data.get("x", 48))
            y = int(data.get("y", 48))
            return max(0, x), max(0, y)
    except Exception:
        pass
    return 48, 48


def save_hud_position(x: int, y: int, state_path: Path | None = None) -> None:
    path = state_path or get_hud_state_path()
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"x": max(0, int(x)), "y": max(0, int(y))}), encoding="utf-8")
    except Exception:
        pass


def send_companion_command(
    path: str,
    body: Optional[Dict[str, Any]] = None,
    companion_url: str = DEFAULT_COMPANION_URL,
    token: str | None = None,
) -> Dict[str, Any]:
    tok = (token if token is not None else os.environ.get("JARVIS_COMPANION_TOKEN", "")).strip()
    if not tok:
        return {"ok": False, "error": "JARVIS_COMPANION_TOKEN is not set."}
    data_bytes = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Authorization": f"Bearer {tok}"}
    if data_bytes is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(
        f"{companion_url}{path}",
        data=data_bytes,
        headers=headers,
        method="POST" if data_bytes is not None else "GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=5.0) as resp:
            return json.loads(resp.read().decode("utf-8", errors="replace"))
    except urllib.error.HTTPError as exc:
        try:
            return json.loads(exc.read().decode("utf-8", errors="replace"))
        except Exception:
            return {"ok": False, "error": f"Companion HTTP {exc.code}"}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def send_ai_prompt(
    message: str,
    api_url: str = DEFAULT_AI_API_URL,
) -> Dict[str, Any]:
    clean = (message or "").strip()
    if not clean:
        return {"ok": False, "error": "Prompt cannot be empty."}
    payload = json.dumps(
        {
            "message": clean,
            "languageMode": "auto",
            "responseLength": "short",
            "isVoiceQuery": False,
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        f"{api_url}/api/chat",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20.0) as resp:
            return json.loads(resp.read().decode("utf-8", errors="replace"))
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def send_universal_command(
    command: str,
    project_id: Optional[str] = None,
    api_url: str = DEFAULT_AI_API_URL,
    user_id: Optional[str] = None,
) -> Dict[str, Any]:
    clean = (command or "").strip()
    if not clean:
        return {"ok": False, "error": "Command cannot be empty."}
    payload = json.dumps(
        {
            "command": clean,
            "projectId": project_id,
            "sessionId": "windows_desktop_hud",
            "intelligenceMode": "balanced",
        }
    ).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if user_id:
        headers["x-jarvis-user-id"] = user_id
    req = urllib.request.Request(
        f"{api_url}/api/universal-command",
        data=payload,
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=25.0) as resp:
            return json.loads(resp.read().decode("utf-8", errors="replace"))
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def list_projects(
    api_url: str = DEFAULT_AI_API_URL,
    user_id: Optional[str] = None,
) -> List[Dict[str, Any]]:
    headers = {}
    if user_id:
        headers["x-jarvis-user-id"] = user_id
    req = urllib.request.Request(f"{api_url}/api/projects", headers=headers, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=10.0) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="replace"))
            projects = data.get("projects")
            return projects if isinstance(projects, list) else []
    except Exception:
        return []


def capture_active_screen_base64() -> Optional[str]:
    """Explicitly capture a single desktop frame ONLY when triggered by the user."""
    try:
        from PIL import ImageGrab  # type: ignore

        img = ImageGrab.grab()
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return base64.b64encode(buf.getvalue()).decode("ascii")
    except Exception:
        return None


def send_screen_analyze(
    prompt: str = "Inspect this explicit screen capture.",
    project_id: Optional[str] = None,
    api_url: str = DEFAULT_AI_API_URL,
    image_base64: Optional[str] = None,
) -> Dict[str, Any]:
    b64 = image_base64 or capture_active_screen_base64()
    if not b64:
        return {"ok": False, "error": "Screen capture unavailable (Pillow ImageGrab not installed or display inaccessible)."}
    payload = json.dumps(
        {
            "imageBase64": b64,
            "mimeType": "image/png",
            "captureSource": "screen_capture",
            "prompt": prompt,
            "projectId": project_id,
            "saveToProject": bool(project_id),
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        f"{api_url}/api/vision/screen-analyze",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=25.0) as resp:
            return json.loads(resp.read().decode("utf-8", errors="replace"))
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _start_global_hotkey_listener(on_toggle: Callable[[], None]) -> None:
    """
    Registers Ctrl+Space globally on Windows using RegisterHotKey (no elevated rights needed),
    or falls back cleanly to pynput if installed.
    """
    if sys.platform.startswith("win"):
        def _win_hotkey_loop() -> None:
            try:
                import ctypes
                from ctypes import wintypes

                user32 = ctypes.windll.user32
                mod_control = 0x0002
                vk_space = 0x20
                wm_hotkey = 0x0312
                if not user32.RegisterHotKey(None, 1, mod_control, vk_space):
                    return
                msg = wintypes.MSG()
                while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) != 0:
                    if msg.message == wm_hotkey and msg.wParam == 1:
                        on_toggle()
                user32.UnregisterHotKey(None, 1)
            except Exception:
                return

        t = threading.Thread(target=_win_hotkey_loop, daemon=True)
        t.start()
        return

    try:
        from pynput import keyboard  # type: ignore

        hk = keyboard.GlobalHotKeys({"<ctrl>+<space>": on_toggle})
        hk.daemon = True
        hk.start()
    except Exception:
        pass


def launch_desktop_hud() -> None:
    try:
        import tkinter as tk
    except ImportError as exc:
        print(f"[JEE JARVIS HUD] Tkinter is unavailable: {exc}", file=sys.stderr)
        sys.exit(1)

    root = tk.Tk()
    root.title("JEE JARVIS")
    root.overrideredirect(True)
    root.attributes("-topmost", True)
    try:
        root.attributes("-alpha", 0.96)
    except Exception:
        pass

    start_x, start_y = load_hud_position()
    root.geometry(f"68x68+{start_x}+{start_y}")
    root.configure(bg="#06101e")

    drag_state = {"x": 0, "y": 0, "moved": False}
    panel_open = {"value": False}

    orb_canvas = tk.Canvas(root, width=68, height=68, bg="#06101e", highlightthickness=0, cursor="hand2")
    orb_canvas.pack(side="top", fill="none", expand=False)
    orb_canvas.create_oval(6, 6, 62, 62, fill="#0b1f3a", outline="#22d3ee", width=2)
    orb_canvas.create_oval(16, 16, 52, 52, fill="#0e3a5f", outline="#67e8f9", width=1)
    orb_canvas.create_text(34, 34, text="JJ", fill="#e0f2fe", font=("Segoe UI", 12, "bold"))

    drawer = tk.Frame(root, bg="#071324", highlightbackground="#22d3ee", highlightthickness=1, padx=10, pady=8)

    header = tk.Frame(drawer, bg="#071324")
    header.pack(fill="x")
    tk.Label(header, text="JEE JARVIS HUD", fg="#67e8f9", bg="#071324", font=("Segoe UI", 10, "bold")).pack(side="left")
    tk.Button(header, text="Exit", command=root.destroy, bg="#1e293b", fg="#cbd5e1", relief="flat", padx=6, font=("Segoe UI", 8)).pack(side="right")

    prompt_var = tk.StringVar()
    entry = tk.Entry(drawer, textvariable=prompt_var, bg="#0f172a", fg="#f8fafc", insertbackground="#22d3ee", relief="flat", font=("Segoe UI", 10))
    entry.pack(fill="x", pady=(6, 4))

    output_lbl = tk.Label(drawer, text="Ready (Ctrl+Space to toggle).", fg="#cbd5e1", bg="#071324", justify="left", wraplength=280, font=("Segoe UI", 9))
    output_lbl.pack(fill="x", pady=(2, 6))

    def _run_prompt(_ev: Any = None) -> None:
        q = prompt_var.get().strip()
        if not q:
            return
        output_lbl.config(text="Thinking via Universal Command...")

        def _worker() -> None:
            res = send_universal_command(q)
            text = str(res.get("summary") or res.get("reply") or res.get("error") or "No response.")
            root.after(0, lambda: output_lbl.config(text=text[:420]))

        threading.Thread(target=_worker, daemon=True).start()

    def _run_screen_capture() -> None:
        output_lbl.config(text="Capturing explicit screen frame...")

        def _worker() -> None:
            res = send_screen_analyze(prompt=prompt_var.get().strip() or "Analyze active screen frame.")
            text = str(res.get("analysisSummary") or res.get("error") or "Capture complete.")
            root.after(0, lambda: output_lbl.config(text=text[:420]))

        threading.Thread(target=_worker, daemon=True).start()

    entry.bind("<Return>", _run_prompt)

    btns = tk.Frame(drawer, bg="#071324")
    btns.pack(fill="x")
    tk.Button(btns, text="Run Cmd", command=_run_prompt, bg="#0891b2", fg="#ffffff", relief="flat", padx=7, font=("Segoe UI", 8, "bold")).pack(side="left", padx=(0, 4))
    tk.Button(btns, text="See Screen", command=_run_screen_capture, bg="#0f766e", fg="#ffffff", relief="flat", padx=7, font=("Segoe UI", 8, "bold")).pack(side="left", padx=(0, 4))
    tk.Button(
        btns,
        text="Window",
        command=lambda: output_lbl.config(text=str(send_companion_command("/pc/active-window").get("title") or "Unavailable")),
        bg="#1e293b",
        fg="#e2e8f0",
        relief="flat",
        padx=7,
        font=("Segoe UI", 8),
    ).pack(side="left", padx=(0, 4))
    tk.Button(
        btns,
        text="Mute",
        command=lambda: send_companion_command("/pc/volume", {"action": "volume_mute", "muted": True}),
        bg="#1e293b",
        fg="#e2e8f0",
        relief="flat",
        padx=7,
        font=("Segoe UI", 8),
    ).pack(side="left")

    def toggle_drawer() -> None:
        panel_open["value"] = not panel_open["value"]
        x, y = root.winfo_x(), root.winfo_y()
        if panel_open["value"]:
            drawer.pack(fill="both", expand=True, padx=4, pady=(2, 4))
            root.geometry(f"320x220+{x}+{y}")
            entry.focus_set()
        else:
            drawer.pack_forget()
            root.geometry(f"68x68+{x}+{y}")

    def on_press(ev: Any) -> None:
        drag_state["x"] = ev.x
        drag_state["y"] = ev.y
        drag_state["moved"] = False

    def on_motion(ev: Any) -> None:
        dx = ev.x - drag_state["x"]
        dy = ev.y - drag_state["y"]
        if abs(dx) > 3 or abs(dy) > 3:
            drag_state["moved"] = True
        nx = max(0, root.winfo_x() + dx)
        ny = max(0, root.winfo_y() + dy)
        root.geometry(f"+{nx}+{ny}")

    def on_release(_ev: Any) -> None:
        save_hud_position(root.winfo_x(), root.winfo_y())
        if not drag_state["moved"]:
            toggle_drawer()

    orb_canvas.bind("<ButtonPress-1>", on_press)
    orb_canvas.bind("<B1-Motion>", on_motion)
    orb_canvas.bind("<ButtonRelease-1>", on_release)

    _start_global_hotkey_listener(lambda: root.after(0, toggle_drawer))
    root.mainloop()


if __name__ == "__main__":
    launch_desktop_hud()
