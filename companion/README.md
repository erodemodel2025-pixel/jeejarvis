# JEE JARVIS 4.0 — Local Windows / Desktop Companion & Floating HUD

Created by **SHARAN V | 11-A1**

The Local Desktop Companion lets the web dashboard (`https://jeejarvis.erodemodel2025.workers.dev`, `https://jeejarvis.ai.studio/`, or `http://localhost:3000`) perform real, allowlisted, user-confirmed OS operations on your Windows PC. It also includes a standalone floating desktop HUD that stays active even when Chrome is closed.

## Security Model
- Binds strictly to `127.0.0.1:8765` (localhost only).
- Requires Bearer token matching `JARVIS_COMPANION_TOKEN`.
- Zero arbitrary shell execution: only allowlisted applications, safe websites, confined file directories (`JARVIS_ALLOWED_DIRS` + `Desktop`/`Documents`/`Downloads`/`Projects` + workspace), and allowlisted keyboard shortcuts.
- Confined file reading blocks `.env*`, `*secret*`, `.key`, `.pem`, and binary/oversized files.
- Screen capture strictly refuses unless `permitted=true` is explicitly passed.
- Duplicate scanning is read-only (reports duplicate SHA-256 file groups; never auto-deletes).

## Quick Setup (Windows PowerShell)

```powershell
cd companion
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt

$env:JARVIS_COMPANION_TOKEN = "choose-a-strong-random-token"
# Optional extra directories (semicolon-separated on Windows):
# $env:JARVIS_ALLOWED_DIRS = "C:\Users\YourName\Projects;D:\StudyNotes"

# 1. Start the local companion service:
python -m companion.jarvis_companion

# 2. (Optional, in a second PowerShell window) Start the persistent floating Desktop Orb HUD (Ctrl+Space):
python -m companion.desktop_hud
```

Once running, open **Computer Operator -> Companion Connection** in JEE JARVIS and paste your companion URL (`http://127.0.0.1:8765`) and pairing token (kept in browser session memory only).

## Endpoints
- `GET /health`, `GET /pc/system`, `GET /pc/running-apps`
- `GET /pc/active-window`, `GET /pc/ui/inspect`
- `POST /pc/open-app`, `/pc/close-app`, `/pc/window`, `/pc/open-website`
- `POST /pc/files/search`, `/pc/files/list`, `/pc/files/read`, `/pc/files/duplicates`, `/pc/files/create-folder`, `/pc/files/create-file`, `/pc/files/rename`, `/pc/files/copy`, `/pc/files/move`
- `POST /pc/screen/capture` (requires `{"permitted": true}`)
- `POST /pc/volume`, `/pc/brightness`, `/pc/input`
