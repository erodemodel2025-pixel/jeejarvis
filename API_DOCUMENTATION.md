# API Documentation — JEE JARVIS

Created and developed by **SHARAN V | Class 11-A1**.

Base URL (local development & production server): `http://localhost:3000`

---

## 1. System & Health

### `GET /api/health`
Returns server readiness, configured AI providers, active free model policy, creator credit, database stats, companion status, and available endpoints.

**Key response fields:**
```json
{
  "ok": true,
  "creator": "SHARAN V (11-A1)",
  "credits": "Web Developed by SHARAN V | 11-A1",
  "database": { "verifiedKnowledgeCount": 0, "userMemoryCount": 0 },
  "companion": { "configured": false, "online": false }
}
```

---

## 2. Conversational AI & Central Tool Router

### `POST /api/chat` & `POST /api/assistant`
Processes natural-language queries, multi-step compound commands, creator identity queries, screen/image analysis, PC control actions, research, and reminders.

**Request body:**
```json
{
  "message": "Remind me to revise electrostatics tomorrow at 5 PM",
  "sessionId": "session-123",
  "language": "auto",
  "mode": "jee",
  "researchMode": "DEEP_RESEARCH",
  "confirmedActionToken": "optional-uuid",
  "confirmDecision": "approve",
  "imageAttachment": {
    "data": "base64-or-data-url",
    "mimeType": "image/png",
    "captureSource": "screen_capture"
  }
}
```

**Response fields:**
- `reply`: Final assistant text response.
- `sources`: Array of `VerifiedSourceRef`.
- `routing`: Active provider, model ID, free-tier lock status, intent, verification status.
- `pendingConfirmation`: Non-null when a sensitive PC control or workflow action awaits approval.
- `researchReport`: Structured 5-mode research synthesis & conflict report (when applicable).
- `visionAnalysis`: OCR text, engine used (`companion_tesseract` | `local_tesseract` | `gemini_vision_ocr`), and vision model metadata.
- `toolTraces`: Execution trace for each step in single or compound commands.
- `needsScreenCaptureAuthorization`: `true` when user asks about their screen without an attached capture frame.

### `POST /api/chat/stream`
Server-Sent Events (`text/event-stream`) streaming `{ "chunk": "..." }` followed by final `{ "done": true, "fullText": "...", ... }` containing the full metadata above.

---

## 3. Module 1 — PC Control & Workspace Search

### `GET /api/pc/status`
Returns real host OS metrics (`cpuCores`, `loadAverage1m`, `memoryUsedMb`, `memoryTotalMb`, `storage`, `battery`, `volume`, `companion`) and recent `auditLogs` from SQLite.

### `GET /api/pc/files?q=<query>&ext=<ext>&folder=<dir>&recent=true&limit=20`
Searches approved workspace & `JARVIS_ALLOWED_DIRS` directories safely across PDF, TXT, DOCX, XLSX, PPTX, CSV, PNG, JPG, JPEG, MD, JSON, TS, PY, HTML, CSS. Never accesses `.env`, `.git`, `node_modules`, or secret keys.

### `POST /api/pc/action`
Executes or requests confirmation for a PC control action (`open_app`, `close_app`, `switch_app`, `open_website`, `open_file`, `delete_file`, `volume_set`, `volume_mute`, `volume_unmute`, `system_info`, `file_search`, `list_approved_apps`, `companion_status`).

### `GET /api/companion/status`
Probes the configured Python Local Desktop Companion (`JARVIS_COMPANION_URL`).

### `POST /api/confirmations/:token/resolve`
Approves or rejects a pending PC control or workflow confirmation token.
Body: `{ "decision": "approve" | "reject", "sessionId": "..." }`

---

## 4. Module 2 — Live Research & Verification

### `POST /api/research`
Executes one of the 5 research modes directly (`QUICK_SEARCH`, `DEEP_RESEARCH`, `FACT_CHECK`, `LATEST_UPDATES`, `COMPARISON`).
Body: `{ "query": "...", "mode": "DEEP_RESEARCH", "forceRefresh": false }`

Returns `ResearchReport` with `verificationStatus`, `conflictDetected`, `conflictNotes`, `consensusSummary`, `claims`, and clickable `sources`.

---

## 5. Module 3 — Computer Vision & OCR

### `POST /api/vision/analyze`
Validates image MIME/size, classifies task (`ocr` | `vision` | `both`), runs the real OCR cascade, and returns `{ ok, taskMode, captureSource, ocrText, ocrEngineUsed, visionModelUsed }`.

---

## 6. Module 4 — Automation & Reminders

### `GET /api/automation/reminders?status=all|pending|completed|triggered|missed_recovered`
Lists persistent SQLite reminders.

### `POST /api/automation/reminders`
Creates a reminder from structured ISO inputs (`{ title, dueAt, recurrence }`) or natural language (`{ naturalText: "Remind me tomorrow at 5 PM to study physics" }`). Deduplicates active identical reminders automatically.

### `PATCH /api/automation/reminders/:id`
Updates status (`completed`, `cancelled`, `pending`) or snoozes (`{ snoozeMinutes: 15 }`).

### `DELETE /api/automation/reminders/:id`
Deletes a reminder.

### `GET /api/automation/workflows`
Lists the 5 cataloged automation workflows.

### `POST /api/automation/workflows/run`
Runs a workflow (`study_launch`, `organize_study_files`, `daily_research_summary`, `project_checklist`, `maintenance_checklist`), enforcing confirmation tokens when required.

### `GET /api/automation/logs`
Lists recent SQLite automation execution logs.

### `GET /api/automation/notifications?markDelivered=true`
Polls due or recovered reminder notifications for UI toast & voice announcements.

---

## 7. Python Local Desktop Companion API (`127.0.0.1:8765`)

All companion endpoints except `GET /health` require `Authorization: Bearer <JARVIS_COMPANION_TOKEN>`.

- `GET /health` — Service readiness & OCR availability (`tesseractAvailable`).
- `GET /pc/metrics` — `psutil` CPU, RAM, disk, and battery metrics.
- `POST /pc/open-app` / `POST /pc/close-app` / `POST /pc/switch-app` / `POST /pc/app-status` — Strict allowlisted app management (`shell=False`).
- `POST /pc/open-website` — Opens verified HTTPS URLs on allowlisted prefixes.
- `POST /pc/open-file` — Confined path validation before opening a file.
- `POST /pc/volume` — Host OS audio level / mute control.
- `POST /ocr` — Local `pytesseract` text extraction on base64 image frames.
- `GET /reminders` / `POST /reminders` — Local companion reminder persistence.
