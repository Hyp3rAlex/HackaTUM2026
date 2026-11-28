# VIP — Virtual Interview Patient

HackaTUM 2026, Avelios Medical challenge. A simulated patient that medical students interview by
voice or text. The patient has a fixed medical history, a personality, and an emotional state that
reacts to how the student communicates — and only reveals what it is asked, when it trusts enough.

> Educational prototype. All patient data is synthetic. Not a medical device and not medical advice.
> The patient, voice and face are AI-generated.

**Status: V0.1, mock mode.** The patient engine is deterministic and needs no API key. Live voice
through OpenAI Realtime is designed but not implemented. See `PROGRESS.md` for what is verified.

## Quick start

Requirements: Node.js 22 or newer (developed on 24), npm, Chrome or Edge.

```bash
git clone https://github.com/Hyp3rAlex/HackaTUM2026.git
cd HackaTUM2026
npm install
npm run setup:assets   # downloads the 3D avatar model (about 37 MB, CC0) — once
npm run tts:warm       # optional, about 5–10 min: pre-renders the patient's voice so replies are instant
npm run dev            # API on http://127.0.0.1:3001, web on http://localhost:5173
```

Open <http://localhost:5173>, pick a persona, press **Start consultation**.

- Without `setup:assets` the app still works, voice-only.
- Without `tts:warm` the first time each line is spoken takes a few seconds to synthesize.
- The first voice request downloads the speech model (about 90 MB) into `node_modules`.
- Set `VIP_LOCAL_TTS=off` for a text-only patient.

## Commands

| Command | What it does |
|---------|--------------|
| `npm run dev` | API and web together |
| `npm test` | Unit and integration tests (no network, no API key) |
| `npm run typecheck` | Type-check every workspace |
| `npm run build` | Production build of the web app |
| `npm run e2e` | Playwright end-to-end tests (starts the servers itself) |
| `npm run validate:case` | Validate the case files |
| `npm run tts:warm` | Pre-render every patient line |

## Layout

```
apps/web                  React + Vite interface (consultation, instructor view, summary)
apps/web/src/providers    VoiceProvider and AvatarProvider implementations
apps/api                  Fastify API, session store, local speech
packages/shared           Zod schemas: case format and HTTP contract
packages/patient-engine   Interpreter, emotion, disclosure, validator, turn ledger (pure TypeScript)
cases                     Synthetic patient cases (JSON)
tests/e2e                 Playwright tests
docs                      Challenge analysis, architecture, contracts, team handoff
```

## Documentation

- `docs/ARCHITECTURE.md` — how it works and why
- `docs/API-CONTRACTS.md` — HTTP API, case file format, Synthea adapter contract
- `docs/TEAM-HANDOFF.md` — who owns what and what to build next
- `docs/CHALLENGE-ANALYSIS.md` — requirements and judging criteria
- `PROGRESS.md` — what works, what is mocked, what is missing

## Configuration and secrets

Copy `.env.example` to `.env` if you need to change anything. `.env` is gitignored. Never put a key
in a `VITE_*` variable, in source, in a test fixture or in a screenshot.

## Licences

Third-party components and assets are listed in `THIRD_PARTY_NOTICES.md`.
