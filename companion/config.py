"""
Configuration & Security Allowlists for the JEE JARVIS Local Desktop Companion.
Project: JEE JARVIS | Created by SHARAN V (Class 11-A1).
"""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Dict, List

COMPANION_HOST: str = os.environ.get("JARVIS_COMPANION_HOST", "127.0.0.1").strip() or "127.0.0.1"
COMPANION_PORT: int = int(os.environ.get("JARVIS_COMPANION_PORT", "8765"))
COMPANION_TOKEN: str = os.environ.get("JARVIS_COMPANION_TOKEN", "").strip()

SHELL_METACHAR_RE = re.compile(r"[;&|`$<>\\!\n\r]|\$\(")

BLOCKED_SEGMENTS = {
    "node_modules",
    ".git",
    ".env",
    ".env.local",
    ".ssh",
    ".aistudio",
}

APPROVED_APPS: Dict[str, Dict[str, object]] = {
    "chrome": {
        "label": "Google Chrome",
        "win32": ["chrome"],
        "linux": ["google-chrome"],
        "darwin": ["open", "-a", "Google Chrome"],
        "process_names": ["chrome", "chrome.exe", "google-chrome"],
    },
    "firefox": {
        "label": "Mozilla Firefox",
        "win32": ["firefox"],
        "linux": ["firefox"],
        "darwin": ["open", "-a", "Firefox"],
        "process_names": ["firefox", "firefox.exe"],
    },
    "edge": {
        "label": "Microsoft Edge",
        "win32": ["msedge"],
        "linux": ["microsoft-edge"],
        "darwin": ["open", "-a", "Microsoft Edge"],
        "process_names": ["msedge", "msedge.exe", "microsoft-edge"],
    },
    "vscode": {
        "label": "Visual Studio Code",
        "win32": ["code"],
        "linux": ["code"],
        "darwin": ["open", "-a", "Visual Studio Code"],
        "process_names": ["code", "code.exe"],
    },
    "notepad": {
        "label": "Notepad / Text Editor",
        "win32": ["notepad"],
        "linux": ["gedit"],
        "darwin": ["open", "-a", "TextEdit"],
        "process_names": ["notepad.exe", "gedit", "TextEdit"],
    },
    "calculator": {
        "label": "Calculator",
        "win32": ["calc"],
        "linux": ["gnome-calculator"],
        "darwin": ["open", "-a", "Calculator"],
        "process_names": ["calc.exe", "CalculatorApp.exe", "gnome-calculator", "Calculator"],
    },
    "files": {
        "label": "File Explorer",
        "win32": ["explorer"],
        "linux": ["xdg-open", "."],
        "darwin": ["open", "."],
        "process_names": ["explorer.exe", "nautilus", "Finder"],
    },
    "terminal": {
        "label": "System Terminal",
        "win32": ["wt"],
        "linux": ["x-terminal-emulator"],
        "darwin": ["open", "-a", "Terminal"],
        "process_names": ["WindowsTerminal.exe", "wt.exe", "gnome-terminal", "Terminal"],
    },
    "cmd": {
        "label": "Command Prompt (CMD)",
        "win32": ["cmd.exe"],
        "linux": ["xterm"],
        "darwin": ["open", "-a", "Terminal"],
        "process_names": ["cmd.exe", "xterm", "Terminal"],
    },
    "powershell": {
        "label": "Windows PowerShell",
        "win32": ["powershell.exe"],
        "linux": ["pwsh"],
        "darwin": ["pwsh"],
        "process_names": ["powershell.exe", "pwsh.exe", "pwsh"],
    },
}

APPROVED_KEY_SHORTCUTS = {
    "ctrl+c",
    "ctrl+v",
    "ctrl+x",
    "ctrl+s",
    "ctrl+a",
    "ctrl+z",
    "ctrl+f",
    "ctrl+n",
    "ctrl+w",
    "alt+tab",
    "alt+f4",
    "win+d",
    "enter",
    "escape",
    "tab",
    "backspace",
    "space",
}

SUPPORTED_FILE_EXTENSIONS = {
    "pdf",
    "txt",
    "docx",
    "xlsx",
    "pptx",
    "csv",
    "png",
    "jpg",
    "jpeg",
    "md",
    "json",
    "ts",
    "tsx",
    "js",
    "py",
    "html",
    "css",
}

READABLE_TEXT_EXTENSIONS = {
    "txt",
    "md",
    "csv",
    "json",
    "ts",
    "tsx",
    "js",
    "py",
    "html",
    "css",
    "xml",
    "yaml",
    "yml",
    "log",
    "ini",
}

ALLOWED_CORS_PREFIXES = (
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "https://jeejarvis.ai.studio",
    "https://jeejarvis.erodemodel2025.workers.dev",
)

APPROVED_WEBSITE_PREFIXES: List[str] = [
    "https://www.google.com",
    "https://en.wikipedia.org",
    "https://www.isro.gov.in",
    "https://www.nasa.gov",
    "https://jeemain.nta.nic.in",
    "https://www.nta.ac.in",
    "https://josaa.nic.in",
    "https://www.tneaonline.org",
    "https://github.com",
    "https://arxiv.org",
    "https://scholar.google.com",
    "https://www.youtube.com",
]


def has_shell_injection_risk(value: str) -> bool:
    if not isinstance(value, str):
        return True
    return bool(SHELL_METACHAR_RE.search(value))


def get_allowed_directories(extra_dirs: List[str] | None = None) -> List[Path]:
    roots: List[Path] = []
    raw_env = os.environ.get("JARVIS_ALLOWED_DIRS", "").strip()
    if raw_env:
        for part in raw_env.split(os.pathsep):
            clean = part.strip()
            if clean:
                p = Path(clean).resolve()
                if p.exists():
                    roots.append(p)

    cwd = Path.cwd().resolve()
    for sub in ("docs", "src", "companion", "scripts"):
        cand = (cwd / sub).resolve()
        if cand.exists():
            roots.append(cand)
    roots.append(cwd)

    if os.name == "nt" or os.environ.get("JARVIS_INCLUDE_USER_DIRS") == "1":
        home = Path.home().resolve()
        for folder_name in ("Desktop", "Documents", "Downloads", "Projects"):
            cand = (home / folder_name).resolve()
            if cand.exists():
                roots.append(cand)

    if extra_dirs:
        for d in extra_dirs:
            p = Path(d).resolve()
            if p.exists():
                roots.append(p)

    # Deduplicate while preserving order
    unique: List[Path] = []
    seen = set()
    for r in roots:
        key = str(r)
        if key not in seen:
            seen.add(key)
            unique.append(r)
    return unique


def is_path_confined(target: str, allowed_roots: List[Path] | None = None) -> bool:
    if not target or "\x00" in target:
        return False
    try:
        resolved = Path(target).resolve()
    except OSError:
        return False

    name_lower = resolved.name.lower()
    if (
        name_lower.startswith(".env")
        or "secret" in name_lower
        or name_lower.endswith(".key")
        or name_lower.endswith(".pem")
    ):
        return False

    roots = allowed_roots if allowed_roots is not None else get_allowed_directories()
    for root in roots:
        resolved_root = root.resolve()
        try:
            rel = resolved.relative_to(resolved_root)
        except ValueError:
            continue
        if any(part in BLOCKED_SEGMENTS or part.startswith(".env") for part in rel.parts):
            return False
        return True

    return False
