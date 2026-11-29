# Sentia

Try me out:
Sentia live demo (Chrome or Edge, with sound): https://compilation-quarters-receipt-accept.trycloudflare.com. Choose a patient under Practice and talk by voice or text. Please don't enter real patient data.

demo-video:
https://youtu.be/tPa-mRCjoxE

**Where medicine meets human connection.** *Practise medicine. Understand people.*

Sentia is a learning platform on which medical students practise taking a history. They talk, by
voice or text, to a simulated patient with a 3D face, a medical history, a personality and feelings.
**What the patient tells you depends on what you ask and how you ask it.**

Built at HackaTUM 2026 for the Avelios Medical challenge "VIP — Virtual Interview Patient" (package
names still say `vip`).

> Educational prototype built by a student team. Not an Avelios product, not a medical device, not
> medical advice and not an accredited examination. All patient data is synthetic. The patients,
> voices and faces are AI-generated. All cases are drafts pending medical review.

## The patients

Six people, four medical cases:

| Medical case | Patient | Personality | Difficulty |
|---|---|---|---|
| Sudden headache | Elena Ruiz, 32 | The worrier: expressive and anxious | Easy |
| | Lucia Ferri, 32 | The rambler: friendly, drifts off topic | Medium |
| | Daniela Weber, 32 | The challenger: irritated and sceptical | Hard |
| Weeks of tiredness | Ben Hartmann, 29 | The fixer: organised, wants a plan | Easy |
| Diarrhoea and abdominal pain | Paulo Mendes, 48 | The embarrassed one: proud, polite, ashamed | Medium |
| Worsening breathlessness | Viktor Hartmann, 63 | The stoic: plays his symptoms down | Hard |

Elena, Lucia and Daniela have **exactly the same medical history**. They are three different people:
they talk differently, different things earn or cost their trust, and they share their fear at
different moments. So a student can feel what communication changes when the medicine stays the same.

The cases are adapted from [PriMock57](https://github.com/babylonhealth/primock57) (CC BY 4.0). Each
medical fact names its source; answers the source does not cover are marked "authored". Names,
backstories and personalities are written by us. Details: `THIRD_PARTY_NOTICES.md`.

## What a student can do

- **Practice.** Choose a patient by case and difficulty, talk by voice or text, see the patient's mood,
  interrupt, reset and try again.
- **Exam mode.** Ten minutes by default, no mood display, no reset, no coaching. The candidate gets a
  receipt, the result goes to the instructor.
- **Camera views.** Look at the patient, face, eyes, mouth or hands. "Can you show me where it hurts?"
  makes Elena raise her hand to the left side of her head, because her case says so. What a case does
  not support gets an honest "I can't show that on the camera".
- **Body language.** Lip-sync, facial expressions that follow the mood, a nod with a plain "yes" and
  a head shake with a "no" that the case supports.
- **Notes and symptoms.** Sticky notes, and a body map on which symptoms can be asked about or
  documented. Documented symptoms are the student's own entries and earn no score.
- **Learning feedback.** Key facts found, topics still open (never the answers), communication and
  jargon, coaching tips, how trust, anxiety and openness developed, the student's notes, documented
  symptoms and the transcript. Download as PDF or CSV.
- **My progress.** Past consultations, kept on the server per browser, without an account.

Instructors get exam results, the run history and a live view of what the patient knows, has told
and still holds back, and why.

## How it works

```
question ──> interpreter ──> patient engine ──> wording ──> checks ──> voice + face
             (what is       (which facts may    (LLM or     (nothing    (streamed,
              asked, how)    be told, emotion)   scripted)   leaked)     lip-synced)
```

- **The case file is the only medical truth.** Facts live in `cases/*.json`, each with its source.
- **A deterministic engine decides.** It tracks trust, anxiety and openness, and decides which facts
  may be told. Some facts need trust first. Safety-relevant symptoms are always answered plainly.
- **The language model only words the reply.** It gets no fact that is still locked. Every reply is
  checked for leaks, forbidden terms, invented numbers and length; if a check fails, the prewritten
  answer is spoken instead.
- **Unknown stays unknown.** A question the case does not cover gets "I'm not sure", not an invented "no".

Two modes:

| | Mock | Live |
|---|---|---|
| Needs an API key | no | yes (`OPENAI_API_KEY`, server only) |
| Wording | prewritten | language model, one call per turn |
| Voice | local (Kokoro) | OpenAI speech, streamed; local voice as fallback |
| Who decides the facts | the engine | the engine |

More: `docs/ARCHITECTURE.md`. What is verified and what is not: `PROGRESS.md`.

## Quick start

Requirements: Node.js 22 or newer, npm, Chrome or Edge.

```bash
git clone https://github.com/Hyp3rAlex/HackaTUM2026.git
cd HackaTUM2026
npm install
npm run dev            # web on http://localhost:5173, API on http://127.0.0.1:3001
```

Open <http://localhost:5173>. Without a key it runs in mock mode. The 3D models of all six patients
are in the repository.

**Live mode:** copy `.env.example` to `.env`, set `OPENAI_API_KEY` and start again. To keep the key
but spend nothing: `VIP_LLM=off npm run dev`.

Optional:

- `npm run tts:warm` pre-renders the local voice (5–10 min), so mock replies are spoken at once.
- `npm run setup:assets` downloads a fallback 3D model (about 37 MB, CC0).
- `VIP_LOCAL_TTS=off` gives a text-only patient.
- The first local voice request downloads the speech model (about 90 MB).

## Commands

| Command | What it does |
|---------|--------------|
| `npm run dev` | API and web together |
| `npm test` | Unit and integration tests (no network, no API key) |
| `npm run e2e` | Playwright end-to-end tests (starts the servers itself, mock mode) |
| `npm run typecheck` | Type-check every workspace |
| `npm run build` | Production build of the web app |
| `npm run validate:case` | Validate the case files |
| `npm run validate:avatar` | Check the 3D models |
| `npm run harness -- --case headache-primock-06` | Scripted interviews against the safety rules (deterministic; `--live` makes paid calls) |

At this version 451 unit tests and 37 end-to-end tests pass.

## Layout

```
apps/web                  React + Vite interface (workspace, consultation, feedback, instructor)
apps/api                  Fastify API, session store, language model, speech
packages/shared           Zod schemas: case format and HTTP contract
packages/patient-engine   Interpreter, emotion, disclosure, checks (pure TypeScript)
cases                     Synthetic patient cases (JSON)
tests/e2e                 Playwright tests
tools/avatar              How the 3D patients are built
docs                      Architecture, contracts, design system, demo script
```

## Known limits

- The cases still need medical review.
- "Compare personalities" in the instructor workspace compares personalities inside one case file, so
  it does not yet pair Elena, Lucia and Daniela.
- The instructor's exam analysis does not show the candidate's notes and documented symptoms yet.
- The instructor workspace is a demo entry, protected at most by one shared key. There are no accounts.
- OpenAI Realtime (speech-to-speech) is designed but not implemented.

## Documentation

- `docs/DEMO-SCRIPT.md` — the three-minute pitch, step by step
- `docs/ARCHITECTURE.md` — how it works and why
- `docs/API-CONTRACTS.md` — HTTP API and case file format
- `docs/DESIGN-SYSTEM.md` — brand, tokens, components
- `docs/CHALLENGE-ANALYSIS.md` — requirements and judging criteria
- `docs/TEAM-HANDOFF.md` — who owns what
- `PROGRESS.md` — what works, what is mocked, what is missing

## Secrets and licences

`.env` is gitignored. Never put a key in a `VITE_*` variable, in source, in a test or in a screenshot.
Third-party components and assets are listed in `THIRD_PARTY_NOTICES.md`.
