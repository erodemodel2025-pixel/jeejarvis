"""
Safe OS-level PC Control Operations for the Local Companion.
Enforces strict allowlists, shell=False execution, and directory confinement.
"""

from __future__ import annotations

import base64
import hashlib
import io
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import webbrowser
from pathlib import Path
from typing import Any, Dict, List

try:
    import psutil  # type: ignore
except ImportError:  # pragma: no cover
    psutil = None  # type: ignore

from companion.config import (
    APPROVED_APPS,
    APPROVED_KEY_SHORTCUTS,
    APPROVED_WEBSITE_PREFIXES,
    BLOCKED_SEGMENTS,
    READABLE_TEXT_EXTENSIONS,
    SUPPORTED_FILE_EXTENSIONS,
    get_allowed_directories,
    has_shell_injection_risk,
    is_path_confined,
)


def _platform_key() -> str:
    sys_name = sys.platform.lower()
    if sys_name.startswith("win"):
        return "win32"
    if sys_name == "darwin":
        return "darwin"
    return "linux"


def open_approved_app(app_id: str) -> Dict[str, Any]:
    clean = (app_id or "").strip().lower()
    if not clean or has_shell_injection_risk(clean) or clean not in APPROVED_APPS:
        return {"ok": False, "status": "blocked", "error": f"Application '{app_id}' is not in the approved allowlist."}

    entry = APPROVED_APPS[clean]
    pkey = _platform_key()
    cmd = list(entry[pkey])  # type: ignore[index]

    # Duplicate-launch check: focus existing window instead of spawning duplicate process if already active
    if psutil is not None:
        targets = {p.lower() for p in entry["process_names"]}  # type: ignore[attr-defined]
        already_running = any((proc.info.get("name") or "").lower() in targets for proc in psutil.process_iter(["name"]))
        if already_running and clean not in ("terminal", "cmd", "powershell", "notepad"):
            focus = control_app_window(clean, "switch")
            if focus.get("ok"):
                return {
                    "ok": True,
                    "status": "executed",
                    "appId": clean,
                    "alreadyRunning": True,
                    "message": f"{entry['label']} was already running; brought its window to focus.",
                }

    exe = shutil.which(cmd[0])
    if exe is None and pkey == "linux":
        return {
            "ok": False,
            "status": "unavailable",
            "error": f"Executable '{cmd[0]}' was not found on this host.",
        }

    try:
        proc = subprocess.Popen(
            cmd,
            shell=False,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
        )
        return {
            "ok": True,
            "status": "executed",
            "appId": clean,
            "pid": proc.pid,
            "message": f"Launched {entry['label']} (PID {proc.pid}).",
        }
    except OSError as exc:
        return {"ok": False, "status": "failed", "error": f"Failed to launch {entry['label']}: {exc}"}


def close_approved_app(app_id: str) -> Dict[str, Any]:
    clean = (app_id or "").strip().lower()
    if not clean or has_shell_injection_risk(clean) or clean not in APPROVED_APPS:
        return {"ok": False, "status": "blocked", "error": f"Application '{app_id}' is not in the approved allowlist."}

    if psutil is None:
        return {"ok": False, "status": "unavailable", "error": "psutil is not installed; install companion/requirements.txt."}

    entry = APPROVED_APPS[clean]
    targets = {p.lower() for p in entry["process_names"]}  # type: ignore[attr-defined]
    terminated = 0
    for proc in psutil.process_iter(["name"]):
        pname = (proc.info.get("name") or "").lower()
        if pname in targets:
            try:
                proc.terminate()
                terminated += 1
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                pass

    return {
        "ok": True,
        "status": "executed",
        "terminatedCount": terminated,
        "message": (
            f"Terminated {terminated} running {entry['label']} process(es)."
            if terminated > 0
            else f"No active {entry['label']} processes were running."
        ),
    }


def check_approved_app_status(app_id: str) -> Dict[str, Any]:
    clean = (app_id or "").strip().lower()
    if not clean or has_shell_injection_risk(clean) or clean not in APPROVED_APPS:
        return {"ok": False, "status": "blocked", "error": f"Application '{app_id}' is not in the approved allowlist."}

    entry = APPROVED_APPS[clean]
    running = False
    if psutil is not None:
        targets = {p.lower() for p in entry["process_names"]}  # type: ignore[attr-defined]
        for proc in psutil.process_iter(["name"]):
            pname = (proc.info.get("name") or "").lower()
            if pname in targets:
                running = True
                break

    return {
        "ok": True,
        "status": "executed",
        "appId": clean,
        "running": running,
        "message": f"{entry['label']} is currently {'running' if running else 'not running'}.",
    }


def list_running_apps(limit: int = 16) -> Dict[str, Any]:
    if psutil is None:
        return {"ok": False, "status": "unavailable", "apps": [], "error": "psutil is required to list running apps."}

    safe_limit = max(1, min(40, int(limit)))
    # Build reverse lookup from process_name -> approved appId
    proc_to_app: Dict[str, str] = {}
    for app_id, meta in APPROVED_APPS.items():
        for pname in meta.get("process_names", []):  # type: ignore[attr-defined]
            proc_to_app[str(pname).lower()] = app_id

    aggregated: Dict[str, Dict[str, Any]] = {}
    for proc in psutil.process_iter(["pid", "name", "memory_info"]):
        try:
            name = str(proc.info.get("name") or "").strip()
            if not name:
                continue
            mem = proc.info.get("memory_info")
            mem_mb = round((mem.rss / (1024 * 1024)), 1) if mem else 0.0
            key = name.lower()
            existing = aggregated.get(key)
            if existing is None:
                aggregated[key] = {
                    "pid": proc.info.get("pid"),
                    "name": name,
                    "instances": 1,
                    "memoryMb": mem_mb,
                    "appId": proc_to_app.get(key),
                }
            else:
                existing["instances"] += 1
                existing["memoryMb"] = round(existing["memoryMb"] + mem_mb, 1)
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            continue

    apps = sorted(aggregated.values(), key=lambda x: x["memoryMb"], reverse=True)[:safe_limit]
    return {"ok": True, "status": "executed", "apps": apps}


def control_app_window(app_id: str, mode: str) -> Dict[str, Any]:
    clean_app = (app_id or "").strip().lower()
    clean_mode = (mode or "").strip().lower()
    if clean_mode not in ("minimize", "maximize", "switch"):
        return {"ok": False, "status": "blocked", "error": "Unsupported window control mode."}
    if not clean_app or has_shell_injection_risk(clean_app) or clean_app not in APPROVED_APPS:
        return {"ok": False, "status": "blocked", "error": f"Application '{app_id}' is not in the approved allowlist."}

    entry = APPROVED_APPS[clean_app]
    pkey = _platform_key()

    if pkey == "win32":
        # Safe static PowerShell snippet matching allowlisted process base name
        proc_stems = [Path(str(p)).stem for p in entry["process_names"]]  # type: ignore[attr-defined]
        sw_cmd = 6 if clean_mode == "minimize" else 3 if clean_mode == "maximize" else 9
        ps_filter = " -or ".join(f"$_.ProcessName -eq '{re.sub(r'[^A-Za-z0-9_.-]', '', s)}'" for s in proc_stems)
        script = (
            "Add-Type -Name WinCtl -Namespace Jarvis -MemberDefinition '"
            "[DllImport(\"user32.dll\")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);"
            "[DllImport(\"user32.dll\")] public static extern bool SetForegroundWindow(IntPtr hWnd);"
            "'; "
            f"$p = Get-Process | Where-Object {{ ({ps_filter}) -and $_.MainWindowHandle -ne 0 }} | Select-Object -First 1; "
            "if (-not $p) { exit 2 }; "
            f"[Jarvis.WinCtl]::ShowWindowAsync($p.MainWindowHandle, {sw_cmd}) | Out-Null; "
            + ("[Jarvis.WinCtl]::SetForegroundWindow($p.MainWindowHandle) | Out-Null;" if clean_mode != "minimize" else "")
        )
        res = subprocess.run(["powershell", "-NoProfile", "-Command", script], shell=False, capture_output=True, text=True, timeout=4)
        if res.returncode == 0:
            return {"ok": True, "status": "executed", "message": f"{clean_mode.capitalize()}d {entry['label']} window."}
        if clean_mode == "switch" and res.returncode == 2:
            return open_approved_app(clean_app)
        return {"ok": False, "status": "failed", "error": f"No active {entry['label']} window found to {clean_mode}."}

    if pkey == "linux" and clean_mode == "switch":
        return open_approved_app(clean_app)

    return {"ok": False, "status": "unavailable", "error": f"Window {clean_mode} requires Windows desktop or wmctrl."}


def open_approved_website(url: str) -> Dict[str, Any]:
    clean = (url or "").strip()
    if not clean or has_shell_injection_risk(clean):
        return {"ok": False, "status": "blocked", "error": "Invalid or unsafe URL rejected."}

    if not any(clean.startswith(prefix) for prefix in APPROVED_WEBSITE_PREFIXES):
        return {"ok": False, "status": "blocked", "error": "URL is not in the approved website allowlist."}

    try:
        opened = webbrowser.open(clean, new=2)
        return {
            "ok": bool(opened),
            "status": "executed" if opened else "failed",
            "url": clean,
            "message": f"Opened {clean}." if opened else f"Browser handler unavailable for {clean}.",
        }
    except Exception as exc:
        return {"ok": False, "status": "failed", "error": str(exc)}


def open_confined_file(file_path: str, allowed_roots: List[Path] | None = None) -> Dict[str, Any]:
    clean = (file_path or "").strip()
    if not clean or has_shell_injection_risk(clean) or not is_path_confined(clean, allowed_roots):
        return {"ok": False, "status": "blocked", "error": "Access denied: path must remain inside approved directories."}

    resolved = Path(clean).resolve()
    if not resolved.exists() or not resolved.is_file():
        return {"ok": False, "status": "failed", "error": "Requested file does not exist."}

    pkey = _platform_key()
    try:
        if pkey == "win32":
            os.startfile(str(resolved))  # type: ignore[attr-defined]
        elif pkey == "darwin":
            subprocess.Popen(["open", str(resolved)], shell=False)
        else:
            subprocess.Popen(["xdg-open", str(resolved)], shell=False)
        return {"ok": True, "status": "executed", "path": str(resolved), "message": f"Opened {resolved.name}."}
    except Exception as exc:
        return {"ok": False, "status": "failed", "error": f"Unable to launch desktop file viewer: {exc}"}


def open_confined_folder(folder_path: str, allowed_roots: List[Path] | None = None) -> Dict[str, Any]:
    clean = (folder_path or "").strip()
    if not clean or has_shell_injection_risk(clean) or not is_path_confined(clean, allowed_roots):
        return {"ok": False, "status": "blocked", "error": "Access denied: folder must remain inside approved directories."}
    resolved = Path(clean).resolve()
    if not resolved.exists() or not resolved.is_dir():
        return {"ok": False, "status": "failed", "error": "Requested folder does not exist."}

    pkey = _platform_key()
    try:
        if pkey == "win32":
            os.startfile(str(resolved))  # type: ignore[attr-defined]
        elif pkey == "darwin":
            subprocess.Popen(["open", str(resolved)], shell=False)
        else:
            subprocess.Popen(["xdg-open", str(resolved)], shell=False)
        return {"ok": True, "status": "executed", "path": str(resolved), "message": f"Opened folder {resolved.name}."}
    except Exception as exc:
        return {"ok": False, "status": "failed", "error": f"Unable to open folder: {exc}"}


def search_confined_files(
    query: str = "",
    extension: str = "",
    recent_only: bool = False,
    limit: int = 25,
    allowed_roots: List[Path] | None = None,
) -> Dict[str, Any]:
    roots = allowed_roots if allowed_roots is not None else get_allowed_directories()
    raw_q = (query or "").strip().lower()
    raw_ext = (extension or "").strip().lower().lstrip(".")
    if raw_ext and raw_ext not in SUPPORTED_FILE_EXTENSIONS:
        return {"ok": False, "status": "blocked", "error": f"Unsupported file extension '.{raw_ext}'."}

    safe_limit = max(1, min(60, int(limit)))
    seen = set()
    results: List[Dict[str, Any]] = []

    for root in roots:
        if not root.exists():
            continue
        for current_root, dirs, files in os.walk(root):
            dirs[:] = [d for d in dirs if d not in BLOCKED_SEGMENTS and not d.startswith(".env")]
            for fname in files:
                full = Path(current_root) / fname
                key = str(full)
                if key in seen:
                    continue
                seen.add(key)
                if not is_path_confined(key, roots):
                    continue
                ext = full.suffix.lstrip(".").lower()
                if ext not in SUPPORTED_FILE_EXTENSIONS:
                    continue
                if raw_ext and ext != raw_ext:
                    continue
                if raw_q and raw_q not in fname.lower() and raw_q not in key.lower():
                    continue
                try:
                    st = full.stat()
                except OSError:
                    continue
                results.append(
                    {
                        "name": fname,
                        "path": str(full.resolve()),
                        "directory": str(full.parent.resolve()),
                        "extension": ext,
                        "sizeBytes": st.st_size,
                        "modifiedAt": st.st_mtime,
                    }
                )
                if len(results) >= 150:
                    break

    results.sort(key=lambda item: item["modifiedAt"], reverse=True)
    return {
        "ok": True,
        "status": "executed",
        "roots": [str(r) for r in roots],
        "results": results[:safe_limit],
    }


def list_confined_directory(dir_path: str = "", allowed_roots: List[Path] | None = None) -> Dict[str, Any]:
    roots = allowed_roots if allowed_roots is not None else get_allowed_directories()
    target = Path(dir_path).resolve() if (dir_path or "").strip() else roots[0]
    if not is_path_confined(str(target), roots):
        return {"ok": False, "status": "blocked", "error": "Access denied: directory outside approved roots."}
    if not target.exists() or not target.is_dir():
        return {"ok": False, "status": "failed", "error": "Directory does not exist."}

    entries: List[Dict[str, Any]] = []
    for child in sorted(target.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower())):
        if child.name in BLOCKED_SEGMENTS or child.name.startswith(".env"):
            continue
        if not is_path_confined(str(child), roots):
            continue
        try:
            st = child.stat()
        except OSError:
            continue
        entries.append(
            {
                "name": child.name,
                "path": str(child.resolve()),
                "isDirectory": child.is_dir(),
                "sizeBytes": st.st_size if child.is_file() else 0,
                "modifiedAt": st.st_mtime,
            }
        )
    return {"ok": True, "status": "executed", "path": str(target), "entries": entries[:120]}


def create_confined_folder(folder_path: str, allowed_roots: List[Path] | None = None) -> Dict[str, Any]:
    clean = (folder_path or "").strip()
    if not clean or has_shell_injection_risk(clean) or not is_path_confined(clean, allowed_roots):
        return {"ok": False, "status": "blocked", "error": "Access denied: folder path must remain inside approved roots."}
    resolved = Path(clean).resolve()
    try:
        resolved.mkdir(parents=True, exist_ok=True)
        return {"ok": True, "status": "executed", "path": str(resolved), "message": f"Created folder {resolved.name}."}
    except OSError as exc:
        return {"ok": False, "status": "failed", "error": str(exc)}


def create_confined_file(
    file_path: str, content: str = "", overwrite: bool = False, allowed_roots: List[Path] | None = None
) -> Dict[str, Any]:
    clean = (file_path or "").strip()
    if not clean or has_shell_injection_risk(clean) or not is_path_confined(clean, allowed_roots):
        return {"ok": False, "status": "blocked", "error": "Access denied: file path must remain inside approved roots."}
    resolved = Path(clean).resolve()
    if resolved.exists() and not overwrite:
        return {"ok": False, "status": "failed", "error": f"File '{resolved.name}' already exists (overwrite disabled)."}
    try:
        resolved.parent.mkdir(parents=True, exist_ok=True)
        resolved.write_text(str(content or ""), encoding="utf-8")
        return {"ok": True, "status": "executed", "path": str(resolved), "message": f"Created file {resolved.name}."}
    except OSError as exc:
        return {"ok": False, "status": "failed", "error": str(exc)}


def rename_confined_path(source_path: str, new_name: str, allowed_roots: List[Path] | None = None) -> Dict[str, Any]:
    clean_src = (source_path or "").strip()
    clean_new = (new_name or "").strip()
    if (
        not clean_src
        or not clean_new
        or "/" in clean_new
        or "\\" in clean_new
        or has_shell_injection_risk(clean_src)
        or has_shell_injection_risk(clean_new)
        or not is_path_confined(clean_src, allowed_roots)
    ):
        return {"ok": False, "status": "blocked", "error": "Invalid source path or filename."}
    src = Path(clean_src).resolve()
    dest = (src.parent / clean_new).resolve()
    if not is_path_confined(str(dest), allowed_roots):
        return {"ok": False, "status": "blocked", "error": "Target name violates directory confinement rules."}
    if not src.exists():
        return {"ok": False, "status": "failed", "error": "Source file or folder does not exist."}
    if dest.exists():
        return {"ok": False, "status": "failed", "error": f"Destination '{clean_new}' already exists."}
    try:
        src.rename(dest)
        return {"ok": True, "status": "executed", "path": str(dest), "message": f"Renamed {src.name} to {dest.name}."}
    except OSError as exc:
        return {"ok": False, "status": "failed", "error": str(exc)}


def copy_confined_file(
    source_path: str, dest_path: str, overwrite: bool = False, allowed_roots: List[Path] | None = None
) -> Dict[str, Any]:
    clean_src = (source_path or "").strip()
    clean_dst = (dest_path or "").strip()
    if (
        not clean_src
        or not clean_dst
        or has_shell_injection_risk(clean_src)
        or has_shell_injection_risk(clean_dst)
        or not is_path_confined(clean_src, allowed_roots)
        or not is_path_confined(clean_dst, allowed_roots)
    ):
        return {"ok": False, "status": "blocked", "error": "Source and destination must stay inside approved folders."}
    src = Path(clean_src).resolve()
    dst = Path(clean_dst).resolve()
    if not src.exists() or not src.is_file():
        return {"ok": False, "status": "failed", "error": "Source file does not exist."}
    if dst.is_dir():
        dst = (dst / src.name).resolve()
    if not is_path_confined(str(dst), allowed_roots):
        return {"ok": False, "status": "blocked", "error": "Destination violates confinement."}
    if dst.exists() and not overwrite:
        return {"ok": False, "status": "failed", "error": f"Destination '{dst.name}' already exists."}
    try:
        shutil.copy2(src, dst)
        return {"ok": True, "status": "executed", "path": str(dst), "message": f"Copied {src.name} to {dst}."}
    except OSError as exc:
        return {"ok": False, "status": "failed", "error": str(exc)}


def move_confined_file(
    source_path: str, dest_path: str, overwrite: bool = False, allowed_roots: List[Path] | None = None
) -> Dict[str, Any]:
    clean_src = (source_path or "").strip()
    clean_dst = (dest_path or "").strip()
    if (
        not clean_src
        or not clean_dst
        or has_shell_injection_risk(clean_src)
        or has_shell_injection_risk(clean_dst)
        or not is_path_confined(clean_src, allowed_roots)
        or not is_path_confined(clean_dst, allowed_roots)
    ):
        return {"ok": False, "status": "blocked", "error": "Source and destination must stay inside approved folders."}
    src = Path(clean_src).resolve()
    dst = Path(clean_dst).resolve()
    if not src.exists():
        return {"ok": False, "status": "failed", "error": "Source file or folder does not exist."}
    if dst.is_dir():
        dst = (dst / src.name).resolve()
    if not is_path_confined(str(dst), allowed_roots):
        return {"ok": False, "status": "blocked", "error": "Destination violates confinement."}
    if dst.exists() and not overwrite:
        return {"ok": False, "status": "failed", "error": f"Destination '{dst.name}' already exists."}
    try:
        shutil.move(str(src), str(dst))
        return {"ok": True, "status": "executed", "path": str(dst), "message": f"Moved {src.name} to {dst}."}
    except OSError as exc:
        return {"ok": False, "status": "failed", "error": str(exc)}


def scan_confined_projects(query: str = "", allowed_roots: List[Path] | None = None) -> Dict[str, Any]:
    roots = allowed_roots if allowed_roots is not None else get_allowed_directories()
    markers = ("package.json", "pyproject.toml", "requirements.txt", "Cargo.toml")
    raw_q = (query or "").strip().lower()
    seen = set()
    projects: List[Dict[str, Any]] = []

    for root in roots:
        if not root.exists():
            continue
        for current_root, dirs, files in os.walk(root):
            rel_depth = len(Path(current_root).relative_to(root).parts) if Path(current_root) != root else 0
            dirs[:] = [d for d in dirs if d not in BLOCKED_SEGMENTS and not d.startswith(".") and rel_depth < 3]
            found_markers = [m for m in markers if m in files]
            if found_markers:
                proj_path = str(Path(current_root).resolve())
                if proj_path in seen or not is_path_confined(proj_path, roots):
                    continue
                seen.add(proj_path)
                name = Path(current_root).name
                if raw_q and raw_q not in name.lower() and raw_q not in proj_path.lower():
                    continue
                projects.append(
                    {
                        "name": name,
                        "path": proj_path,
                        "markers": found_markers,
                        "kind": "node" if "package.json" in found_markers else "python",
                    }
                )
    return {"ok": True, "status": "executed", "projects": projects[:25]}


def run_confined_project(project_path: str, mode: str = "open", allowed_roots: List[Path] | None = None) -> Dict[str, Any]:
    clean = (project_path or "").strip()
    if not clean or has_shell_injection_risk(clean) or not is_path_confined(clean, allowed_roots):
        return {"ok": False, "status": "blocked", "error": "Project path must stay inside approved roots."}
    proj = Path(clean).resolve()
    if not proj.exists() or not proj.is_dir():
        return {"ok": False, "status": "failed", "error": "Project folder does not exist."}

    if mode == "open":
        code_exe = shutil.which("code")
        if code_exe:
            subprocess.Popen([code_exe, str(proj)], shell=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return {"ok": True, "status": "executed", "path": str(proj), "message": f"Opened project {proj.name} in VS Code."}
        return open_confined_folder(str(proj), allowed_roots)

    # Strict fixed runner allowlist (never runs arbitrary strings)
    pkg = proj / "package.json"
    if pkg.exists():
        npm_exe = shutil.which("npm")
        if not npm_exe:
            return {"ok": False, "status": "unavailable", "error": "npm executable not found on host."}
        subprocess.Popen([npm_exe, "run", "dev"], cwd=str(proj), shell=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return {"ok": True, "status": "executed", "path": str(proj), "message": f"Started development server (npm run dev) for {proj.name}."}

    main_py = proj / "main.py"
    if main_py.exists():
        subprocess.Popen([sys.executable, str(main_py)], cwd=str(proj), shell=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return {"ok": True, "status": "executed", "path": str(proj), "message": f"Started Python entrypoint main.py for {proj.name}."}

    return {"ok": False, "status": "failed", "error": f"No approved Node (package.json) or Python (main.py) entrypoint found in {proj.name}."}


def set_system_volume(action: str, level: int = 75, muted: bool = False) -> Dict[str, Any]:
    safe_level = max(0, min(100, int(level)))
    pkey = _platform_key()

    if pkey == "win32":
        # Prefer pycaw when installed; fall back cleanly to CoreAudio PowerShell COM wrapper
        try:
            from ctypes import POINTER, cast  # type: ignore
            from comtypes import CLSCTX_ALL  # type: ignore
            from pycaw.pycaw import AudioUtilities, IAudioEndpointVolume  # type: ignore

            devices = AudioUtilities.GetSpeakers()
            interface = devices.Activate(IAudioEndpointVolume._iid_, CLSCTX_ALL, None)
            volume = cast(interface, POINTER(IAudioEndpointVolume))
            if action in ("volume_mute", "volume_unmute"):
                volume.SetMute(1 if muted else 0, None)
            else:
                volume.SetMasterVolumeLevelScalar(safe_level / 100.0, None)
                volume.SetMute(1 if muted or safe_level == 0 else 0, None)
            return {"ok": True, "status": "executed", "level": safe_level, "muted": muted, "backend": "windows_pycaw"}
        except Exception:
            try:
                ps_script = (
                    "Add-Type -TypeDefinition '"
                    "using System.Runtime.InteropServices;"
                    "[Guid(\"5CDF2C82-841E-4546-9722-0CF74078229A\"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]"
                    "interface IAudioEndpointVolume { int _0(); int _1(); int _2(); int _3(); int SetMasterVolumeLevelScalar(float fLevel, System.Guid pguidEventContext); int _5(); int GetMasterVolumeLevelScalar(out float pfLevel); int _7(); int _8(); int _9(); int _10(); int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, System.Guid pguidEventContext); int GetMute(out bool pbMute); }"
                    "[Guid(\"D666063F-1587-4E43-81F1-B948E807363F\"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]"
                    "interface IMMDevice { int Activate(ref System.Guid iid, int dwClsCtx, System.IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface); }"
                    "[Guid(\"A95664D2-9614-4F35-A746-DE8DB63617E6\"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]"
                    "interface IMMDeviceEnumerator { int _0(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice); }"
                    "[ComImport, Guid(\"BCDE0395-E52F-467C-8E3D-C4579291692E\")] class MMDeviceEnumerator {}"
                    "public class AudioCtl { public static void Set(float lvl, bool mute, bool muteOnly) {"
                    "var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumerator()); IMMDevice dev; enumerator.GetDefaultAudioEndpoint(0, 1, out dev);"
                    "object o; var iid = typeof(IAudioEndpointVolume).GUID; dev.Activate(ref iid, 23, System.IntPtr.Zero, out o);"
                    "var vol = (IAudioEndpointVolume)o; if (!muteOnly) vol.SetMasterVolumeLevelScalar(lvl, System.Guid.Empty); vol.SetMute(mute, System.Guid.Empty); } }'; "
                    f"[AudioCtl]::Set({safe_level / 100.0}, {'$true' if muted else '$false'}, {'$true' if action in ('volume_mute', 'volume_unmute') else '$false'});"
                )
                res = subprocess.run(["powershell", "-NoProfile", "-Command", ps_script], shell=False, capture_output=True, timeout=5)
                if res.returncode == 0:
                    return {"ok": True, "status": "executed", "level": safe_level, "muted": muted, "backend": "windows_coreaudio"}
            except Exception as exc:
                return {"ok": False, "status": "failed", "error": str(exc)}

    if pkey == "linux":
        pactl = shutil.which("pactl")
        amixer = shutil.which("amixer")
        if pactl:
            try:
                if action in ("volume_mute", "volume_unmute"):
                    subprocess.run(
                        [pactl, "set-sink-mute", "@DEFAULT_SINK@", "1" if muted else "0"],
                        shell=False,
                        check=False,
                        timeout=3,
                    )
                else:
                    subprocess.run(
                        [pactl, "set-sink-volume", "@DEFAULT_SINK@", f"{safe_level}%"],
                        shell=False,
                        check=False,
                        timeout=3,
                    )
                return {"ok": True, "status": "executed", "level": safe_level, "muted": muted, "backend": "pactl"}
            except Exception as exc:
                return {"ok": False, "status": "failed", "error": str(exc)}
        if amixer:
            try:
                arg = "mute" if action == "volume_mute" else "unmute" if action == "volume_unmute" else f"{safe_level}%"
                subprocess.run([amixer, "sset", "Master", arg], shell=False, check=False, timeout=3)
                return {"ok": True, "status": "executed", "level": safe_level, "muted": muted, "backend": "amixer"}
            except Exception as exc:
                return {"ok": False, "status": "failed", "error": str(exc)}

    if pkey == "darwin":
        osa = shutil.which("osascript")
        if osa:
            script = (
                f"set volume output muted {'true' if muted else 'false'}"
                if action in ("volume_mute", "volume_unmute")
                else f"set volume output volume {safe_level}"
            )
            subprocess.run([osa, "-e", script], shell=False, check=False, timeout=3)
            return {"ok": True, "status": "executed", "level": safe_level, "muted": muted, "backend": "osascript"}

    return {
        "ok": False,
        "status": "unavailable",
        "error": f"No OS audio mixer CLI available on {pkey}.",
    }


def set_screen_brightness(level: int) -> Dict[str, Any]:
    safe_level = max(5, min(100, int(level)))
    pkey = _platform_key()

    if pkey == "win32":
        script = (
            "$b = Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods -ErrorAction SilentlyContinue; "
            f"if (-not $b) {{ exit 2 }}; $b.WmiSetBrightness(1, {safe_level});"
        )
        res = subprocess.run(["powershell", "-NoProfile", "-Command", script], shell=False, capture_output=True, timeout=4)
        if res.returncode == 0:
            return {"ok": True, "status": "executed", "level": safe_level, "message": f"Screen brightness set to {safe_level}%."}
        return {"ok": False, "status": "unavailable", "error": "Display brightness WMI control unavailable on external desktop monitors."}

    if pkey == "linux":
        bctl = shutil.which("brightnessctl")
        if bctl:
            subprocess.run([bctl, "set", f"{safe_level}%"], shell=False, check=False, timeout=3)
            return {"ok": True, "status": "executed", "level": safe_level, "message": f"Screen brightness set to {safe_level}%."}

    return {"ok": False, "status": "unavailable", "error": f"Brightness CLI unavailable on {pkey}."}


def perform_input_action(
    action: str,
    text: str = "",
    shortcut: str = "",
    delta: int = 0,
    button: str = "left",
    x: int | None = None,
    y: int | None = None,
) -> Dict[str, Any]:
    allowed_input = (
        "keyboard_type",
        "keyboard_shortcut",
        "mouse_move",
        "mouse_scroll",
        "mouse_click",
        "mouse_double_click",
        "mouse_right_click",
    )
    if action not in allowed_input:
        return {"ok": False, "status": "blocked", "error": f"Unsupported input action '{action}'."}

    if action == "keyboard_type":
        clean_text = (text or "")[:300]
        if not clean_text:
            return {"ok": False, "status": "failed", "error": "Text to type is required."}
        if has_shell_injection_risk(clean_text):
            return {"ok": False, "status": "blocked", "error": "Disallowed control characters rejected from keyboard typing."}

    if action == "keyboard_shortcut":
        clean_sc = (shortcut or "").strip().lower()
        if clean_sc not in APPROVED_KEY_SHORTCUTS:
            return {"ok": False, "status": "blocked", "error": f"Shortcut '{shortcut}' is not in APPROVED_KEY_SHORTCUTS."}

    try:
        import pyautogui  # type: ignore
        pyautogui.FAILSAFE = True
    except ImportError:
        return {"ok": False, "status": "unavailable", "error": "pyautogui is not installed on the local companion."}

    if action == "keyboard_type":
        clean_text = (text or "")[:300]
        pyautogui.write(clean_text, interval=0.02)
        return {"ok": True, "status": "executed", "message": f"Typed {len(clean_text)} characters."}

    if action == "keyboard_shortcut":
        clean_sc = (shortcut or "").strip().lower()
        keys = [k.strip() for k in clean_sc.split("+")]
        if len(keys) == 1:
            pyautogui.press(keys[0])
        else:
            pyautogui.hotkey(*keys)
        return {"ok": True, "status": "executed", "message": f"Executed shortcut {clean_sc}."}

    if action == "mouse_move":
        if x is None or y is None:
            return {"ok": False, "status": "failed", "error": "Mouse move requires x and y coordinates."}
        pyautogui.moveTo(max(0, int(x)), max(0, int(y)), duration=0.25)
        return {"ok": True, "status": "executed", "message": f"Moved cursor to ({int(x)}, {int(y)})."}

    if action == "mouse_scroll":
        safe_delta = max(-10, min(10, int(delta)))
        pyautogui.scroll(safe_delta * 120)
        return {"ok": True, "status": "executed", "message": f"Scrolled mouse by {safe_delta}."}

    if action == "mouse_double_click":
        if x is not None and y is not None:
            pyautogui.doubleClick(x=max(0, int(x)), y=max(0, int(y)))
        else:
            pyautogui.doubleClick()
        return {"ok": True, "status": "executed", "message": "Performed mouse double click."}

    if action == "mouse_right_click":
        if x is not None and y is not None:
            pyautogui.rightClick(x=max(0, int(x)), y=max(0, int(y)))
        else:
            pyautogui.rightClick()
        return {"ok": True, "status": "executed", "message": "Performed mouse right click."}

    safe_btn = "right" if str(button).lower() == "right" else "left"
    if x is not None and y is not None:
        pyautogui.click(x=max(0, int(x)), y=max(0, int(y)), button=safe_btn)
    else:
        pyautogui.click(button=safe_btn)
    return {"ok": True, "status": "executed", "message": f"Performed {safe_btn} mouse click."}


def _read_wifi_status() -> Dict[str, Any]:
    pkey = _platform_key()
    if pkey == "win32":
        try:
            res = subprocess.run(["netsh", "wlan", "show", "interfaces"], shell=False, capture_output=True, text=True, timeout=3)
            if res.returncode == 0 and res.stdout:
                ssid = re.search(r"^\s*SSID\s*:\s*(.+)$", res.stdout, re.MULTILINE)
                state = re.search(r"^\s*State\s*:\s*(.+)$", res.stdout, re.MULTILINE)
                signal = re.search(r"^\s*Signal\s*:\s*(.+)$", res.stdout, re.MULTILINE)
                connected = bool(state and "connected" in state.group(1).lower())
                return {
                    "connected": connected,
                    "ssid": ssid.group(1).strip() if ssid else None,
                    "signal": signal.group(1).strip() if signal else None,
                }
        except Exception:
            pass
    if psutil is not None:
        stats = psutil.net_if_stats()
        active_ifaces = [name for name, st in stats.items() if st.isup and not name.lower().startswith("lo")]
        return {"connected": len(active_ifaces) > 0, "interfaces": active_ifaces[:5]}
    return {"connected": False}


def collect_system_metrics() -> Dict[str, Any]:
    if psutil is not None:
        vm = psutil.virtual_memory()
        disk = psutil.disk_usage(str(Path.cwd()))
        bat = psutil.sensors_battery() if hasattr(psutil, "sensors_battery") else None
        running_res = list_running_apps(12)
        return {
            "ok": True,
            "platform": platform.system().lower(),
            "arch": platform.machine(),
            "cpuPct": psutil.cpu_percent(interval=0.1),
            "memoryTotalMb": round(vm.total / (1024 * 1024)),
            "memoryUsedMb": round(vm.used / (1024 * 1024)),
            "memoryAvailableMb": round(vm.available / (1024 * 1024)),
            "memoryUsedPct": vm.percent,
            "diskFreeGb": round(disk.free / (1024**3), 2),
            "diskTotalGb": round(disk.total / (1024**3), 2),
            "wifi": _read_wifi_status(),
            "runningApps": running_res.get("apps", []),
            "battery": (
                {"available": True, "percent": bat.percent, "charging": bat.power_plugged}
                if bat is not None
                else {"available": False, "percent": None, "charging": None}
            ),
        }

    return {
        "ok": True,
        "platform": platform.system().lower(),
        "arch": platform.machine(),
        "note": "Install psutil for detailed desktop telemetry.",
    }


def get_active_window() -> Dict[str, Any]:
    pkey = _platform_key()
    if pkey == "win32":
        script = (
            "Add-Type -Name WinFg -Namespace Jarvis -MemberDefinition '"
            "[DllImport(\"user32.dll\")] public static extern IntPtr GetForegroundWindow();"
            "[DllImport(\"user32.dll\", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder text, int count);"
            "[DllImport(\"user32.dll\")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);"
            "'; "
            "$h = [Jarvis.WinFg]::GetForegroundWindow(); "
            "if ($h -eq [IntPtr]::Zero) { exit 2 }; "
            "$sb = New-Object System.Text.StringBuilder 512; "
            "[Jarvis.WinFg]::GetWindowText($h, $sb, 512) | Out-Null; "
            "[uint32]$pidOut = 0; "
            "[Jarvis.WinFg]::GetWindowThreadProcessId($h, [ref]$pidOut) | Out-Null; "
            "$proc = Get-Process -Id $pidOut -ErrorAction SilentlyContinue; "
            "@{ title = $sb.ToString(); pid = [int]$pidOut; processName = if ($proc) { $proc.ProcessName } else { '' } } | ConvertTo-Json -Compress"
        )
        try:
            res = subprocess.run(["powershell", "-NoProfile", "-Command", script], shell=False, capture_output=True, text=True, timeout=4)
            if res.returncode == 0 and res.stdout.strip():
                parsed = json.loads(res.stdout.strip())
                return {
                    "ok": True,
                    "status": "executed",
                    "platform": "win32",
                    "title": str(parsed.get("title") or ""),
                    "processName": str(parsed.get("processName") or ""),
                    "pid": parsed.get("pid"),
                }
        except Exception as exc:
            return {"ok": False, "status": "failed", "error": f"Active window inspection failed: {exc}"}
        return {"ok": False, "status": "failed", "error": "No foreground window detected."}

    if pkey == "linux":
        xdotool = shutil.which("xdotool")
        if xdotool:
            try:
                title_res = subprocess.run([xdotool, "getactivewindow", "getwindowname"], shell=False, capture_output=True, text=True, timeout=2)
                pid_res = subprocess.run([xdotool, "getactivewindow", "getwindowpid"], shell=False, capture_output=True, text=True, timeout=2)
                if title_res.returncode == 0:
                    return {
                        "ok": True,
                        "status": "executed",
                        "platform": "linux",
                        "title": title_res.stdout.strip(),
                        "pid": int(pid_res.stdout.strip()) if pid_res.stdout.strip().isdigit() else None,
                        "processName": "",
                    }
            except Exception as exc:
                return {"ok": False, "status": "failed", "error": str(exc)}

    return {
        "ok": False,
        "status": "unavailable",
        "platform": pkey,
        "error": f"Active window inspection requires Windows desktop or xdotool on {pkey}.",
    }


def inspect_active_ui_controls(limit: int = 15) -> Dict[str, Any]:
    pkey = _platform_key()
    safe_limit = max(1, min(30, int(limit)))
    if pkey != "win32":
        return {
            "ok": False,
            "status": "unavailable",
            "platform": pkey,
            "controls": [],
            "error": "UI Automation element inspection requires a Windows desktop session.",
        }

    script = (
        "Add-Type -AssemblyName UIAutomationClient; "
        "Add-Type -AssemblyName UIAutomationTypes; "
        "$focused = [System.Windows.Automation.AutomationElement]::FocusedElement; "
        "if (-not $focused) { exit 2 }; "
        "$win = $focused; "
        "$walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker; "
        "for ($i = 0; $i -lt 8; $i++) { "
        "  $parent = $walker.GetParent($win); "
        "  if (-not $parent -or $parent.Current.ControlType.ProgrammaticName -eq 'ControlType.Window') { if ($parent) { $win = $parent }; break }; "
        "  $win = $parent; "
        "}; "
        "$children = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition); "
        "$items = @(); "
        f"for ($j = 0; $j -lt [Math]::Min({safe_limit}, $children.Count); $j++) {{ "
        "  $el = $children.Item($j); "
        "  $items += @{ name = $el.Current.Name; controlType = $el.Current.ControlType.ProgrammaticName; automationId = $el.Current.AutomationId }; "
        "}; "
        "@{ focused = @{ name = $focused.Current.Name; controlType = $focused.Current.ControlType.ProgrammaticName }; controls = $items } | ConvertTo-Json -Compress -Depth 4"
    )
    try:
        res = subprocess.run(["powershell", "-NoProfile", "-Command", script], shell=False, capture_output=True, text=True, timeout=6)
        if res.returncode == 0 and res.stdout.strip():
            parsed = json.loads(res.stdout.strip())
            controls = parsed.get("controls") or []
            if isinstance(controls, dict):
                controls = [controls]
            return {
                "ok": True,
                "status": "executed",
                "platform": "win32",
                "focused": parsed.get("focused") or {},
                "controls": controls,
            }
        return {"ok": False, "status": "failed", "controls": [], "error": "Unable to read UI Automation tree from active window."}
    except Exception as exc:
        return {"ok": False, "status": "failed", "controls": [], "error": f"UI inspection error: {exc}"}


def read_confined_file(
    file_path: str,
    max_chars: int = 8000,
    allowed_roots: List[Path] | None = None,
) -> Dict[str, Any]:
    clean = (file_path or "").strip()
    if not clean or has_shell_injection_risk(clean) or not is_path_confined(clean, allowed_roots):
        return {"ok": False, "status": "blocked", "error": "Access denied: file path must remain inside approved directories."}

    resolved = Path(clean).resolve()
    if not resolved.exists() or not resolved.is_file():
        return {"ok": False, "status": "failed", "error": "Requested file does not exist."}

    ext = resolved.suffix.lstrip(".").lower()
    if ext not in READABLE_TEXT_EXTENSIONS:
        return {"ok": False, "status": "blocked", "error": f"Reading '.{ext or 'binary'}' files directly is disabled; only plain text/code files are readable."}

    try:
        st = resolved.stat()
    except OSError as exc:
        return {"ok": False, "status": "failed", "error": str(exc)}

    if st.st_size > 1_048_576:
        return {"ok": False, "status": "blocked", "error": "File exceeds 1 MB safe read limit."}

    safe_chars = max(100, min(25_000, int(max_chars)))
    try:
        text = resolved.read_text(encoding="utf-8", errors="replace")
    except OSError as exc:
        return {"ok": False, "status": "failed", "error": str(exc)}

    truncated = len(text) > safe_chars
    return {
        "ok": True,
        "status": "executed",
        "path": str(resolved),
        "name": resolved.name,
        "extension": ext,
        "sizeBytes": st.st_size,
        "truncated": truncated,
        "content": text[:safe_chars],
    }


def find_duplicate_files(
    directory: str = "",
    max_files: int = 300,
    allowed_roots: List[Path] | None = None,
) -> Dict[str, Any]:
    roots = allowed_roots if allowed_roots is not None else get_allowed_directories()
    if not roots:
        return {"ok": False, "status": "failed", "error": "No approved directories configured."}

    target = Path(directory).resolve() if (directory or "").strip() else roots[0]
    if has_shell_injection_risk(str(target)) or not is_path_confined(str(target), roots):
        return {"ok": False, "status": "blocked", "error": "Access denied: directory must remain inside approved roots."}
    if not target.exists() or not target.is_dir():
        return {"ok": False, "status": "failed", "error": "Target directory does not exist."}

    safe_cap = max(10, min(1000, int(max_files)))
    by_size: Dict[int, List[Path]] = {}
    scanned = 0

    for current_root, dirs, files in os.walk(target):
        dirs[:] = [d for d in dirs if d not in BLOCKED_SEGMENTS and not d.startswith(".env")]
        for fname in files:
            full = Path(current_root) / fname
            if not is_path_confined(str(full), roots):
                continue
            try:
                st = full.stat()
            except OSError:
                continue
            if st.st_size <= 0 or st.st_size > 25 * 1024 * 1024:
                continue
            by_size.setdefault(st.st_size, []).append(full.resolve())
            scanned += 1
            if scanned >= safe_cap:
                break
        if scanned >= safe_cap:
            break

    duplicate_groups: List[Dict[str, Any]] = []
    total_duplicate_copies = 0
    reclaimable_bytes = 0

    for size_bytes, paths in by_size.items():
        if len(paths) < 2:
            continue
        by_hash: Dict[str, List[str]] = {}
        for p in paths:
            try:
                h = hashlib.sha256()
                with p.open("rb") as fh:
                    while True:
                        chunk = fh.read(65536)
                        if not chunk:
                            break
                        h.update(chunk)
                digest = h.hexdigest()
                by_hash.setdefault(digest, []).append(str(p))
            except OSError:
                continue

        for digest, group_paths in by_hash.items():
            if len(group_paths) >= 2:
                extra = len(group_paths) - 1
                total_duplicate_copies += extra
                reclaimable_bytes += extra * size_bytes
                duplicate_groups.append(
                    {
                        "sha256": digest,
                        "sizeBytes": size_bytes,
                        "count": len(group_paths),
                        "files": sorted(group_paths),
                    }
                )

    duplicate_groups.sort(key=lambda g: g["sizeBytes"] * (g["count"] - 1), reverse=True)
    return {
        "ok": True,
        "status": "executed",
        "directory": str(target),
        "scannedFiles": scanned,
        "duplicateGroups": duplicate_groups[:50],
        "totalDuplicateCopies": total_duplicate_copies,
        "reclaimableBytes": reclaimable_bytes,
    }


def capture_permitted_screen(permitted: bool = False, max_width: int = 1280) -> Dict[str, Any]:
    if permitted is not True:
        return {
            "ok": False,
            "status": "blocked",
            "error": "Explicit user permission (permitted=true) is required before capturing the screen.",
        }

    try:
        import mss  # type: ignore
        from PIL import Image  # type: ignore
    except ImportError:
        return {
            "ok": False,
            "status": "unavailable",
            "error": "Screen capture requires mss and pillow installed on the companion.",
        }

    try:
        with mss.mss() as sct:
            monitor = sct.monitors[1] if len(sct.monitors) > 1 else sct.monitors[0]
            shot = sct.grab(monitor)
            img = Image.frombytes("RGB", shot.size, shot.rgb)
            safe_max_w = max(320, min(1920, int(max_width)))
            if img.width > safe_max_w:
                ratio = safe_max_w / float(img.width)
                img = img.resize((safe_max_w, max(1, int(img.height * ratio))), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            img.save(buf, format="PNG", optimize=True)
            encoded = base64.b64encode(buf.getvalue()).decode("ascii")
            return {
                "ok": True,
                "status": "executed",
                "mimeType": "image/png",
                "width": img.width,
                "height": img.height,
                "imageBase64": encoded,
            }
    except Exception as exc:
        return {"ok": False, "status": "failed", "error": f"Screen capture failed: {exc}"}

