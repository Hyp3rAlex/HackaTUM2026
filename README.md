# Sentia

**Where medicine meets human connection.** *Practise medicine. Understand people.*

HackaTUM 2026, Avelios Medical challenge (repository and package names still say "VIP — Virtual
Interview Patient"). Sentia is a clinical learning platform in which medical students interview a
simulated patient by voice or text. The patient has a fixed medical history, a personality, and an
emotional state that reacts to how the student communicates — and only reveals what it is asked,
when it trusts enough.

The demo case is Elena Ruiz, 32, with a first strong headache. She comes in two personalities on the
**same** medical history: *the worrier* (expressive, anxious) and *the minimizer* (reserved, plays
things down, shares her fear only once trust is built). Instructors can put two consultations side
by side at `#/instructor/compare`. The walkthrough is in `docs/DEMO-SCRIPT.md`.

> Educational prototype built by a student team. Not an Avelios product, not a medical device, not
> medical advice and not an accredited examination. All patient data is synthetic. The patient,
> voice and face are AI-generated.

**Status.** The patient engine is deterministic and needs no API key (MOCK MODE). With an OpenAI key
in `.env` the app runs in LIVE mode: a language model helps read the student's questions and word
the patient's replies, while the engine still decides every fact. In LIVE mode the voice is
OpenAI speech, streamed so the patient starts talking on the first piece of audio; in MOCK MODE it
is local speech synthesis. OpenAI Realtime (speech-to-speech) is designed but not implemented. See `PROGRESS.md` for what is
verified.

## Clinical Lens and Symptom Atlas

- **Camera views** on the avatar panel (patient, face, eyes, mouth, hands, more). They move the
  camera only: no request is sent and nothing is recorded as a finding.
- **Asked examinations.** "Can you show me where it hurts?" makes Elena raise her hand to the left
  side of her head, because her case says the pain is on the left; "can I look at your eyes?" moves
  the camera. The server decides this per case, the gesture starts with the audio of the sentence
  it belongs to, and it is cancelled on interrupt or reset. What a case does not support gets an
  honest "I can't show that on the camera", never an invented finding.
- **Symptoms tab.** A body map (front, back, head and neck) with a symptom menu. "Ask" sends an
  ordinary question to the patient; "Document" is the student's own note and earns no score.
  The diagram is an educational drawing, not a validated anatomical atlas.

## Quick start

Requirements: Node.js 22 or newer (developed on 24), npm, Chrome or Edge.

```bash
git clone https://github.com/Hyp3rAlex/HackaTUM2026.git
cd HackaTUM2026
npm install
npm run setup:assets   # downloads the 3D avatar model (about 37 MB, CC0) — once
# optional: copy the team's Elena model to apps/web/public/avatars/elena-v3.glb (picked up automatically;
# how it is built: tools/avatar/README.md; check it with `npm run validate:avatar`)
npm run tts:warm       # optional, about 5–10 min: pre-renders the patient's voice so replies are instant
npm run dev            # API on http://127.0.0.1:3001, web on http://localhost:5173
```

Open <http://localhost:5173>. The overview leads to **Practice**, **Exam mode**, **Clinical cases** and
**My progress**; the instructor workspace is a separate demo entry at `#/instructor/exams`.

To develop without spending API budget, keep the key in `.env` and start with the model switched off:

```bash
VIP_LLM=off npm run dev
```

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
| `npm run harness -- --case headache-primock-06` | 200 scripted interviews against the rules (deterministic; add `--live` only on purpose) |
| `npm run tts:warm` | Pre-render every patient line |

## Layout

```
apps/web                  React + Vite interface (workspace, consultation studio, feedback, instructor)
apps/web/src/ui           Shared UI primitives (shell, tabs, badges, brand mark)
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
- `docs/DESIGN-SYSTEM.md` — Sentia brand, tokens, glass material, components
- `docs/API-CONTRACTS.md` — HTTP API, case file format, Synthea adapter contract
- `docs/TEAM-HANDOFF.md` — who owns what and what to build next
- `docs/CHALLENGE-ANALYSIS.md` — requirements and judging criteria
- `PROGRESS.md` — what works, what is mocked, what is missing

## Configuration and secrets

Copy `.env.example` to `.env` if you need to change anything. `.env` is gitignored. Never put a key
in a `VITE_*` variable, in source, in a test fixture or in a screenshot.

## Licences

Third-party components and assets are listed in `THIRD_PARTY_NOTICES.md`.
