# JEE JARVIS — Voice-Controlled Personal AI Assistant & Learning Companion

**JEE JARVIS** is a modular, voice-first, full-stack personal AI assistant combining conversational reasoning, JEE academic mentoring, safe computer control, multi-source live research verification, user-authorized computer vision & OCR, and persistent SQLite task automation.

## Creator & Developer Credits

- **Project:** JEE JARVIS
- **Creator:** SHARAN V
- **Class:** 11-A1
- **Role:** Original Project Creator and Developer

> **Third-Party Attribution:** SHARAN V designed, developed, and integrated the JEE JARVIS web interface, holographic UI, modular backend, and tool orchestration. Underlying AI foundation models, inference APIs, speech engines, and open-source frameworks (such as Google Gemini, Groq, Cerebras, Fish Audio, React, Vite, Express, Node.js, Python, and Tesseract) remain the intellectual property of their respective third-party providers.

---

## Core Capabilities

1. **Holographic Voice & Conversational Core (JEE JARVIS 3.0)**
   - Preserved 3D cursor-reactive holographic spherical AI orb interface with minimal HUD.
   - Multi-turn conversation memory, rolling session summaries, searchable SQLite user facts, and English / Tamil (`தமிழ்`) / Tanglish fluency.
   - Free-tier Gemini model router (`gemini-4-hydrogen`, `gemini-3.1-flash-lite`) with automatic rate-limit detection, token budgeting, and zero silent upgrade to paid services.
   - Real-time SSE streaming responses + Fish Audio / Web Speech API TTS with microphone interruption handling.
   - JEE Academic Companion: Real PYQ & Curated Question Bank, Mock Exams, Mistake DNA tracking, Spaced Revision Queue, Physics/Chemistry Formula Sheet, Pomodoro Focus Timer, and Deterministic STEM Calculators.

2. **Module 1 — PC Control Engine (`src/pcControl/pcControlEngine.ts` + `/companion/`)**
   - Strict application allowlist (Chrome, Firefox, Edge, VS Code, Notepad, Calculator, File Explorer, Terminal) & verified educational websites.
   - Path-confined local workspace search across `PDF`, `TXT`, `DOCX`, `XLSX`, `PPTX`, `CSV`, `PNG`, `JPG`, `JPEG`, and source code (`ts`, `tsx`, `js`, `py`, `md`, `json`).
   - Interactive **Approve / Cancel** confirmation token gate before sensitive actions.
   - Complete SQLite audit trail (`pc_action_audit_logs`).
   - Optional **Local Python Desktop Companion** (`/companion/jarvis_companion.py`) for native host OS app launch/close, volume control, and desktop OCR.

3. **Module 2 — Live Research & Verification Engine (`src/managers/researchManager.ts`)**
   - Five specialized modes: `QUICK_SEARCH`, `DEEP_RESEARCH`, `FACT_CHECK`, `LATEST_UPDATES`, `COMPARISON`.
   - Multi-domain retrieval (Live Knowledge Engine + optional Google Custom Search + Gemini Search Grounding) with claim-consensus analysis and explicit date/year conflict detection.
   - Anti-blind-agreement challenge checker and clickable source verification pills.

4. **Module 3 — Computer Vision & OCR Engine (`src/managers/visionManager.ts`, `src/vision/ocrEngine.ts`)**
   - Explicit user-authorized screen capture (`navigator.mediaDevices.getDisplayMedia`) with immediate stream track cleanup — **zero silent background capture**.
   - Image upload, clipboard paste, and base64 MIME/size validation (8 MB limit).
   - Automatic `ocr` / `vision` / `both` classification and multi-tier OCR hierarchy (`companion_tesseract` -> `local_tesseract` -> free `gemini-4-hydrogen` / `gemini-3.1-flash-lite` Vision OCR).

5. **Module 4 — Automation & Persistent Scheduler (`src/automation/automationEngine.ts`)**
   - Natural-language reminder & recurrence parser (`"tomorrow at 5 PM"`, `"every Monday at 9 AM"`, `"in 30 minutes"`).
   - Persistent SQLite scheduler (`15s` polling loop) with SHA-256 deduplication, overdue missed-task recovery on server restart, and live notification polling queue.
   - Five predefined safe automation workflows with confirmation gates & execution logs.

---

## Unified Architecture

```
                        +-----------------------------+
                        |   Holographic Web HUD       |
                        |  (React 19 + Speech + UI)   |
                        +--------------+--------------+
                                       |
                                       v
+-------------------------------------------------------------------------+
|                    Express Backend (server.ts :3000)                    |
|                                                                         |
|   USER INPUT -> CREATOR / INTENT CLASSIFIER -> PERMISSION CHECK         |
|                          |                                              |
|                          v                                              |
|                 CENTRAL TOOL ROUTER (centralToolRouter.ts)              |
|        +-------------+-------------+-------------+-------------+        |
|        |             |             |             |             |        |
|        v             v             v             v             v        |
|   PC Control   Live Research   Vision/OCR   Automation   JEE / Chat     |
|   Engine       Manager         Manager      Engine       Managers       |
|        |             |             |             |             |        |
|        +-------------+------+------+-------------+-------------+        |
|                             |                                           |
|                             v                                           |
|              RESULT VALIDATION + SQLITE PERSISTENCE                     |
|                             |                                           |
|                             v                                           |
|               STREAMING / VOICE / CONFIRMATION RESPONSE                 |
+------------------------------------+------------------------------------+
                                     | (Optional Bearer Token over 127.0.0.1:8765)
                                     v
                        +-----------------------------+
                        |  Python Desktop Companion   |
                        |  (OS Apps, Volume, OCR)     |
                        +-----------------------------+
```

---

## Quick Start

```bash
# 1. Install Node dependencies
npm install

# 2. Configure environment variables
cp .env.example .env
# Add GEMINI_API_KEY (free tier) in .env

# 3. Start JEE JARVIS on http://localhost:3000
npm run dev
```

For full installation (including the optional Python Local Desktop Companion), environment configuration, security details, API schemas, and troubleshooting, see:

- [INSTALLATION.md](./INSTALLATION.md)
- [CONFIGURATION.md](./CONFIGURATION.md)
- [API_DOCUMENTATION.md](./API_DOCUMENTATION.md)
- [SECURITY.md](./SECURITY.md)
- [TROUBLESHOOTING.md](./TROUBLESHOOTING.md)
