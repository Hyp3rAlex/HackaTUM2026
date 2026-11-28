# Progress

Last updated: 2026-11-28, end of V0.1. Branch `alex`.

"Verified" below means it was run and observed, with the method stated. Everything is **mock mode**:
no OpenAI key was available, so nothing involving a live model or live voice has been tested.

## Quality gate (last run)

| Check | Result |
|-------|--------|
| `npm run typecheck` | Pass, all four workspaces |
| `npm test` | 106 tests pass (engine 76, API 11, web 19) |
| `npm run build` | Pass |
| `npm run e2e` | 4 Playwright tests pass against the real API and web app |
| `npm run validate:case` | Pass: 20 facts, 18 rules, 2 personas, review status `draft` |
| Independent code and security review | Done; findings fixed or listed below |
| Secret scan of files to be committed | Clean; avatar model, speech cache and build output are gitignored |

## Works — verified

| Feature | How it was verified |
|---------|---------------------|
| Case loading and validation | Unit tests incl. seven kinds of broken case |
| Two personas on one case, distinct wording and behaviour | Unit and e2e tests |
| Trust / anxiety / openness with recorded reasons | Unit tests; visible in the instructor view |
| Selective disclosure: vague first answer, trust-gated facts, deflections | Unit tests, adversarial scripts for both personas, e2e; a reviewer's 3,000-session fuzz found no violation |
| Hedge instead of invented negatives; future/unknown facts never disclosed | Unit and e2e tests |
| In-character reply to prompt-injection attempts | Unit tests |
| Facts counted only when heard; interruption, duplicate, stale and post-reset events | Unit and API tests |
| Typed consultation, transcript, reset, end, summary | e2e |
| Instructor view (state, timeline, fact status, turn log, latency) | e2e and screenshot |
| Local patient voice (Kokoro) | Real audio fetched from the running API |
| 3D avatar renders, idles, blinks | Headless Chromium, screenshots |
| Lip-sync follows the audio | Measured: mouth-shape value peaks 0.55–0.75 while speaking, 0 when silent |
| Interrupt stops speech and mouth at once, queued audio dropped | Measured in the avatar lab page |
| Facial emotion follows the patient's state | Mood changed to guarded after a dismissive remark (full stack) |
| Avatar failure falls back to voice-only; speech failure falls back to text | Unit tests; forced failures in the lab page |

Measured in the full-stack run (cached speech, headless): engine median 26 ms; submit-to-first-audio
median 150 ms, p90 176 ms, 3 samples. This is **not** a live-voice latency figure.

## Works in code, not verified by a person

- **Audibility.** Headless tests cannot hear. Nobody has yet listened for doubled audio or judged
  the voice. Single playback is by construction only.
- **Real GPU performance.** Only software rendering was available (5–7 fps). Unknown on a laptop GPU.
- **Microphone input** (browser Web Speech API). Tested against a stubbed recogniser only. Chrome
  sends audio to Google for recognition; this is a mock-mode convenience.
- **Barge-in with speakers.** The patient's own voice may trigger speech detection. Use a headset.
- **Lip-sync quality by eye.** Numbers move correctly; nobody has judged how it looks.

## Mocked or placeholder

| Item | State |
|------|-------|
| Patient replies | Deterministic authored lines. No language model. Wording repeats verbatim |
| Question understanding | Keyword cues. Unusual phrasings get a hedge ("Not that I know of.") |
| Avatar character | CC0 placeholder: a young woman, with a male voice, for a 58-year-old man |
| Case content | Draft, **not medically reviewed**; the interface says so |
| Instructor access | Open by default; optional shared key. Not access control |

## Not implemented

- **Live voice (OpenAI Realtime).** Design only. `POST …/realtime/offer` returns 501.
- **LLM interpreter and response generator.** Interfaces exist; no implementation.
- **Photoreal avatar.** Contract only (`providers/avatar/realistic.ts`). Needs a server-side voice
  transport first.
- **Synthea FHIR adapter.** Contract only.
- **Evaluation harness** with simulated students, and communication coaching in the summary.
- **Streaming channel** (SSE/WebSocket), deployment, authentication, persistence.

## Known issues

1. "How long have you been smoking?" also matches the onset topic and may answer "Since Tuesday."
   Cue collisions like this are the main weakness of the keyword interpreter.
2. "Do you have a family?" is read as a family-history question.
3. Empathy is detected from a phrase list; paraphrased empathy can be missed.
4. The anxious persona's general worry (opening line, some answers) voices fear before the specific
   trust-gated concern is unlocked. For the medical reviewer to judge.
5. Some vague first answers are untrue as stated ("Nothing special." about medication). This follows
   the sponsor's own example, but should be a deliberate choice by the medical reviewer.
6. Without `npm run tts:warm`, each new line takes several seconds to synthesize the first time
   (about real-time on CPU, slower under load).
7. `npm audit` reports high-severity advisories in `sharp` (image library pulled in by the speech
   package, no fix available). We never process images; it affects the optional local voice only.
8. The avatar libraries have one maintainer and no TypeScript types (we wrote local typings).
9. The production build copies the downloaded avatar models (about 40 MB) into `dist`.

## Decisions waiting on the team

- Request the OpenAI key; confirm which models and budget it allows.
- Confirm the submission deadline and format.
- Who builds the male avatar model (2–4 hours in Blender).
- When to open a pull request from `alex` into `main` (remote `main` has since gained `agent.py`).

## Research findings worth remembering

- OpenAI's Speech API (`tts-1`, `gpt-4o-mini-tts`) is deprecated and shuts down on 2027-01-06.
- Rewriting Realtime session instructions every turn defeats prompt caching and raises cost.
- Ready Player Me shut down in January 2026; avatars derived from it should not be used.
- Talking Avatar's photoreal service takes server-side PCM only, plays the voice itself and has no
  emotion control.
