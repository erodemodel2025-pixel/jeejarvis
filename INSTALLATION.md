# Installation Guide — JEE JARVIS

Created and developed by **SHARAN V | Class 11-A1**.

---

## 1. Prerequisites

- **Node.js `v22.x`** (uses built-in `node:sqlite` — no native `better-sqlite3` C++ build tools needed)
- **npm `v10+`**
- *(Optional, for host OS desktop automation & local Tesseract OCR)* **Python `3.10+`** and **Tesseract OCR**

Verify your runtime versions:

```bash
node -v   # Should be >= 22.0.0
npm -v
python3 --version
```

---

## 2. Core Web & Backend Setup

```bash
# Install JavaScript/TypeScript dependencies
npm install

# Copy environment template
cp .env.example .env
```

Edit `.env` and set your **free-tier** `GEMINI_API_KEY` (and optional `FISH_API_KEY`, `JARVIS_ALLOWED_DIRS`, etc. — see [CONFIGURATION.md](./CONFIGURATION.md)).

Start the development server (runs both Express API and Vite middleware on port `3000`):

```bash
npm run dev
```

Or build and run for production:

```bash
npm run build
npm start
```

Open `http://localhost:3000` in your browser.

---

## 3. Optional: Python Local Desktop Companion Setup

When JEE JARVIS runs inside a web server or cloud container, OS-level GUI actions (launching Chrome/VS Code on your personal computer, OS volume mixing, and `pytesseract` desktop OCR) can be handled by running the **Local Desktop Companion** on your own machine (`127.0.0.1:8765`):

```bash
# Create an isolated virtual environment (recommended)
python3 -m venv companion/.venv
source companion/.venv/bin/activate   # Windows: companion\.venv\Scripts\activate

# Install companion dependencies
pip install -r companion/requirements.txt
```

### Install Tesseract OCR Binary (Optional for Offline Local OCR)

- **Ubuntu / Debian:** `sudo apt-get install tesseract-ocr`
- **macOS (Homebrew):** `brew install tesseract`
- **Windows:** Install from UB Mannheim Tesseract builds and ensure `tesseract.exe` is in your system `PATH`.

### Start the Companion Service

```bash
export JARVIS_COMPANION_TOKEN="replace-with-strong-random-token"
python3 -m companion.jarvis_companion
```

Then set matching values in your `.env`:

```env
JARVIS_COMPANION_URL=http://127.0.0.1:8765
JARVIS_COMPANION_TOKEN=replace-with-strong-random-token
```

---

## 4. Running Automated Verification Suites

```bash
# TypeScript compile & build check
npm run build

# JEE JARVIS 3.0 core intelligence, JEE question bank & SQLite tests
npx tsx scripts/verify-upgrade.ts

# JEE JARVIS 2.0 modules (PC Control, Live Research, Vision/OCR, Automation) + SHARAN V creator checks
npx tsx scripts/verify-jarvis-2.ts

# Python Local Companion unit tests
python3 -m unittest discover -s companion/tests -v
```
