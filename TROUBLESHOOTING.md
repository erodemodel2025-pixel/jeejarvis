# Troubleshooting Guide — JEE JARVIS

Created and developed by **SHARAN V | Class 11-A1**.

---

## 1. "OS-level open/close requires the local Python desktop companion"

**Cause:** You asked JARVIS to open or close a native desktop app (e.g., Chrome or Calculator), and the Python Local Companion is either not running or not configured in `.env`.

**Fix:**
1. Run `python3 -m companion.jarvis_companion` on your desktop machine with `JARVIS_COMPANION_TOKEN` set.
2. Add `JARVIS_COMPANION_URL=http://127.0.0.1:8765` and the matching `JARVIS_COMPANION_TOKEN` to `.env`.
3. Restart `npm run dev` and check **Settings / System -> Host & Companion** or `GET /api/companion/status`.

---

## 2. "No OCR engine is currently active" when scanning an image

**Cause:** None of the three real OCR backends (`companion_tesseract`, host `tesseract` binary, or `GEMINI_API_KEY` free vision model) succeeded.

**Fix:**
- Either set a valid free-tier `GEMINI_API_KEY` in `.env`, **or** install the `tesseract` binary (`apt install tesseract-ocr` / `brew install tesseract`) so local OCR runs completely offline.

---

## 3. Gemini Rate Limit (`429`) or Fallback Model Activation

**Symptom:** Responses switch from `gemini-4-hydrogen` to `gemini-3.1-flash-lite` or offline Knowledge Core.

**Explanation:** This is intentional free-tier rate-limit protection (`ModelRouter` never silently upgrades to paid APIs). Wait briefly for the per-minute quota window to reset, or inspect **System -> Diagnostics** to view token/rate-limit counters.

---

## 4. Screen Capture Authorization Button Doesn't Open a Picker

**Cause:** `navigator.mediaDevices.getDisplayMedia()` requires a secure browser context (`http://localhost:3000` or `https://...`) and explicit browser permission, or may be restricted inside nested sandboxed iframes lacking `display-capture` permission.

**Fix:**
- Open the app directly at `http://localhost:3000` (or ensure the hosting iframe allows `display-capture`), or attach/paste screenshots directly via the Image Upload / `Ctrl+V` paste controls in the input bar.

---

## 5. Voice Recognition or Text-to-Speech Issues

- Ensure microphone permission is granted to `http://localhost:3000`.
- If `FISH_API_KEY` is omitted or offline, JARVIS automatically falls back to browser Web Speech Synthesis (`window.speechSynthesis`).

---

## 6. SQLite Database Lock or Reset

If tests or manual edits leave unexpected rows in `data/jarvis.db`:
- Stop the server (`Ctrl+C`), remove `data/jarvis.db*`, and restart `npm run dev` — all 5 schema migrations recreate cleanly on startup, and missed reminders/schedules reinitialize automatically.
- Alternatively set `JARVIS_DB_PATH=/tmp/custom-jarvis.db` for an isolated session.
