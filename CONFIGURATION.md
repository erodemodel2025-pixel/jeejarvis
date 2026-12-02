# Configuration Guide — JEE JARVIS

Created and developed by **SHARAN V | Class 11-A1**.

All sensitive API keys and tokens remain strictly **server-side** in `.env` (never exposed in frontend `VITE_*` variables).

---

## Environment Variables (`.env`)

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Recommended | — | Free-tier Google AI Studio API key used by `IntelligenceRouter` (`gemini-4-hydrogen` & `gemini-3.1-flash-lite`), Gemini Search Grounding, and Vision/OCR fallback. |
| `GROQ_API_KEY` | Optional | — | Optional fallback inference provider key. |
| `CEREBRAS_API_KEY` | Optional | — | Optional fallback inference provider key. |
| `OPENAI_API_KEY` | Optional | — | Disabled unless user enables paid override; never selected automatically in free-only mode. |
| `ALLOW_PAID_MODEL_OVERRIDE` | Optional | `false` | Keeps free-only budget guard enforced when `false`. |
| `FISH_API_KEY` | Optional | — | Server-side Fish Audio TTS API key (falls back gracefully to Web Speech Synthesis). |
| `FISH_TTS_MODEL` | Optional | `s2-pro` | Fish Audio TTS model identifier. |
| `FISH_VOICE_ID` | Optional | Built-in JARVIS voice | Optional custom Fish Audio reference voice ID. |
| `DEV_ADMIN_TOKEN` | Optional | — | Protects `/api/dev/*` diagnostics and database backup endpoints in production. |
| `JARVIS_DB_PATH` | Optional | `./data/jarvis.db` | Custom path for the SQLite database file. |
| `JARVIS_ALLOWED_DIRS` | Optional | Workspace safe folders | Path-delimited (`:` on Linux/macOS, `;` on Windows) extra folders approved for PC file search & confined file deletion. |
| `JARVIS_COMPANION_URL` | Optional | — | Localhost URL for the Python Local Desktop Companion (must be `http://127.0.0.1:8765` or `http://localhost:...`). |
| `JARVIS_COMPANION_TOKEN` | Optional | — | Shared bearer token required to authenticate every request to `/companion/`. |
| `GOOGLE_CSE_API_KEY` | Optional | — | Optional Google Programmable Search JSON API key to enrich `DEEP_RESEARCH` and `COMPARISON` modes. |
| `GOOGLE_CSE_CX` | Optional | — | Google Custom Search Engine ID paired with `GOOGLE_CSE_API_KEY`. |

---

## AI Model Router Policy

Model IDs are centralized in `src/config/modelConfig.ts`:

- **Primary Free Model:** `gemini-4-hydrogen` (vision + search grounding capable)
- **Fallback Free Model:** `gemini-3.1-flash-lite` (vision + rapid rate-limit fallback)

Rate-limit (`429` / `RESOURCE_EXHAUSTED`) errors are detected automatically, recorded in SQLite usage metrics, and routed to the fallback free model or deterministic Knowledge Core without ever silently switching to a paid model.

---

## Creator Identity Configuration

Official project branding is synchronized across:
- `metadata.json` (`Developed by SHARAN V | 11-A1`)
- `index.html` (`author`, `<title>`, OpenGraph tags)
- `src/intelligence/creatorIdentity.ts` (`CREATOR_IDENTITY`)
- `src/intelligence/masterSystemPrompt.ts` (central AI instructions)
- `src/components/CompressedHubDrawer.tsx` (`About JEE JARVIS` panel)
- `src/App.tsx` (permanent footer: `Web Developed by SHARAN V | 11-A1`)
