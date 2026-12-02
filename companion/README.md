# JEE JARVIS 2.0 — Local Windows / Desktop Companion

Created by **SHARAN V | 11-A1**

The Local Desktop Companion lets the web dashboard (`https://jeejarvis.ai.studio/` or `http://localhost:3000`) perform real, allowlisted, user-confirmed OS operations on your Windows PC.

## Security Model
- Binds strictly to `127.0.0.1:8765` (localhost only).
- Requires Bearer token matching `JARVIS_COMPANION_TOKEN`.
- Zero arbitrary shell execution: only allowlisted applications, safe websites, confined file directories (`JARVIS_ALLOWED_DIRS` + `Desktop`/`Documents`/`Downloads` + workspace), and allowlisted keyboard shortcuts.
- All state-changing actions require explicit confirmation from the JEE JARVIS UI before execution.

## Quick Setup (Windows PowerShell)

```powershell
cd companion
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt

$env:JARVIS_COMPANION_TOKEN = "choose-a-strong-random-token"
# Optional extra directories (semicolon-separated on Windows):
# $env:JARVIS_ALLOWED_DIRS = "C:\Users\YourName\Projects;D:\StudyNotes"

python -m companion.jarvis_companion
```

Once running, open **Computer Operator -> Companion Connection** in JEE JARVIS and paste your companion URL (`http://127.0.0.1:8765`) and pairing token (kept in browser session memory only).
