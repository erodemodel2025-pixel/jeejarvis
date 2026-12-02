# Security Architecture — JEE JARVIS

Created and developed by **SHARAN V | Class 11-A1**.

JEE JARVIS is engineered with defense-in-depth safeguards across AI orchestration, desktop control, screen vision, research verification, and secret storage.

---

## 1. Zero Arbitrary Shell Execution

- Neither the Node.js server nor the Python Local Companion ever passes raw AI-generated strings into `eval`, `exec`, `cmd /c`, `/bin/sh -c`, or `subprocess(..., shell=True)`.
- All inputs containing shell metacharacters (`;`, `&`, `|`, `` ` ``, `$`, `<`, `>`, `\`, `$(...)`, newlines) are immediately rejected by `hasRawShellInjectionRisk()` and `has_shell_injection_risk()`, logged to SQLite `pc_action_audit_logs`, and returned as HTTP `403`.
- Application launching uses strictly mapped executables from `APPROVED_APPS` invoked as explicit argument lists (`shell=False`).

---

## 2. Application, Website, and File-Path Allowlists

- **Applications:** Only explicitly registered applications (`chrome`, `firefox`, `edge`, `vscode`, `notepad`, `calculator`, `files`, `terminal`) can be targeted. Arbitrary binaries (`powershell`, `bash`, custom `.exe`) are blocked.
- **Websites:** Only allowlisted safe domains (`google.com`, `en.wikipedia.org`, `isro.gov.in`, `nasa.gov`, `jeemain.nta.nic.in`, `nta.ac.in`, `josaa.nic.in`, `tneaonline.org`, `github.com`, `arxiv.org`, `scholar.google.com`, `youtube.com`) may be opened.
- **Path Confinement:** `isPathConfinedToRoots()` canonicalizes all file paths via `path.resolve()`, blocks null bytes, rejects `.env*`, `.git`, `node_modules`, `dist`, `.ssh`, `.key`, `.pem`, and files containing `secret`, and limits file deletion exclusively to explicitly configured `JARVIS_ALLOWED_DIRS`.

---

## 3. Single-Use Confirmation Token Gate

- Sensitive actions (`open_app`, `close_app`, `switch_app`, `open_website`, `open_file`, `delete_file`, `volume_*`, and state-modifying workflows) do **not** execute automatically.
- Instead, JARVIS creates a cryptographically random UUID token in SQLite `pending_confirmations` with a short expiry and renders an explicit **Approve / Cancel** banner (or waits for explicit user confirmation `"confirm"` / `"cancel"`).
- Replay attacks with an already-approved, rejected, or expired token are rejected (`status: "blocked"`).

---

## 4. Authenticated Local Companion Bridge

- The Python Local Desktop Companion binds strictly to loopback `127.0.0.1:8765` (never exposed on `0.0.0.0`).
- Every mutating or sensitive request requires `Authorization: Bearer <JARVIS_COMPANION_TOKEN>`, verified with timing-safe `hmac.compare_digest`.
- `PcControlEngine.getCompanionConfig()` refuses any non-localhost URL to prevent SSRF.

---

## 5. Explicit Screen Capture Authorization

- JEE JARVIS **never** captures the user's screen silently in the background.
- Asking *"What's on my screen?"* without an attached capture returns `needsScreenCaptureAuthorization: true` and prompts the user to authorize capture via browser `navigator.mediaDevices.getDisplayMedia()`.
- Immediately after extracting a single frame in `src/App.tsx`, all media stream tracks are stopped (`stream.getTracks().forEach(t => t.stop())`) so screen sharing ends at once.

---

## 6. API Key Isolation & Free-Only Cost Protection

- `GEMINI_API_KEY`, `GROQ_API_KEY`, `CEREBRAS_API_KEY`, `FISH_API_KEY`, `GOOGLE_CSE_API_KEY`, and `JARVIS_COMPANION_TOKEN` remain exclusively on the backend in `process.env` — never in frontend bundles.
- The model router locks inference to free-tier Gemini models (`gemini-4-hydrogen`, `gemini-3.1-flash-lite`) unless explicitly overridden in server configuration.
