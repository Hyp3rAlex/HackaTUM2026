# Progress

Last updated: 2026-11-28 (night). Branch `petra`, based on `alex` V0.1.

"Verified" below means it was run and observed, with the method stated. Everything is **mock mode**:
no OpenAI key was available, so nothing involving a live model or live voice has been tested.

## Quality gate (last run)

| Check | Result |
|-------|--------|
| `npm run typecheck` | Pass, all four workspaces |
| `npm test` | 149 tests pass (2026-11-28 night, branch `petra`) |
| `npm run build` | Pass |
| `npm run e2e` | 5 Playwright tests pass against the real API and web app |
| `npm run validate:case` | Pass: 20 facts, 18 rules, 2 personas, review status `draft` |
| `npm run harness` | 200 mock interviews, 0 safety violations |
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

## Demo script (branch `petra`, 2026-11-28 night)

`docs/DEMO-SCRIPT.md`: a 3-minute demo with verified mock-mode lines for both personas (kind vs.
rude student, trust unlocking the father's history), the summary tips, exam mode and the harness
numbers, plus a backup plan. Also new: persona `greetingReplies`, so a greeting is answered in
character ("Hello. Don't mind me, I'm only here because I was told to.") instead of "Right.".

## Coaching tips in the practice summary (branch `petra`, 2026-11-28 night)

The practice summary now starts with "What to work on": up to four tips computed from the turn log
with fixed rules (`packages/patient-engine/src/coaching.ts`): rudeness, held-back topics, jargon,
too few open questions, vague answers not followed up, no empathy, interruptions, several questions
at once, no summary. Positive feedback when nothing needs fixing. Tips name topics, never the
missed facts. Also fixed: "That sounds worrying/concerning" no longer counts as asking about the
patient's fears (cue collision found by the new tests). Harness 0 violations.

## Mock conversation flow (branch `petra`, 2026-11-28 night)

- Small talk and closing: new topics `wellbeing` ("How are you?") and `farewell` ("Goodbye") with one
  line per persona (draft wording). At most one small-talk line per turn.
- Open questions the patient cannot place get a persona "How do you mean?" (`clarifyReplies`);
  closed ones still get the hedge ("Not that I know of").
- "Go on", "tell me a bit more", "carry on" count as open questions and inherit the topic. When a
  topic has nothing new left, an open question opens the next related detail (`expands` on topics:
  complaint → trigger → onset → relief …) instead of a repeat. Never a trust-gated fact.
- ICE phrasings ("your understanding", "how do you feel about …") now reach the concern topic.
- Tests: 5 new engine tests (142 total). Harness: still 0 violations in 200 interviews.
- Design note for the reviewer: open invitations now reveal on-question details (trigger, onset…)
  without the specific question. That rewards open questions, as in real history taking.

## Exam mode lite (branch `petra`, 2026-11-28 night)

No accounts: a demo of how instructors could use the patient for exams.

- Start screen: **Practice / Exam** switch. Exam asks for a name or candidate number (no login).
- Exam consultation: countdown in the top bar (`VIP_EXAM_MINUTES`, default 10), no mood card, no
  reset, no instructor link, "Submit exam" button; submits automatically at 0. The server enforces
  the deadline too (10 s grace), rejects reset (403) and hides the summary (403).
- The candidate gets a receipt (`ExamSubmittedScreen`), not the results.
- Instructor: `#/instructor/exams` (link "Exam results" on the start screen) lists every exam with
  status, questions, facts found, trust-gated facts, open/closed questions, empathy, jargon, final
  mood and a link to the full instructor view. Guarded by `INSTRUCTOR_KEY` when set.
- Verified: 3 engine tests, 2 API tests, 1 route test, 1 new Playwright test (5/5 e2e pass), and
  screenshots of all four screens at 1366×768.
- Finished exams are saved as JSON in `apps/api/.data/exams/` (gitignored; `VIP_DATA_DIR` to move it),
  so the results list and each exam's instructor view survive a server restart. Exams still running
  during a restart are lost. Not real access control: in production this would sit behind the
  university's SSO.

## Test harness (component 13, branch `petra`, 2026-11-28 night)

`npm run harness` interviews both personas with five scripted student styles (kind, rushed,
dismissive, jargon, tricky), 20 runs each with shuffled question order and varied phrasing, and
checks every reply. Report: `reports/harness-mock-*.md` (raw JSON is gitignored).

First mock run: 200 interviews, 2,280 turns, **0** locked disclosures, **0** leaks, **0** clinical
terms spoken, **0** unauthorized numbers, **0** invented negatives. Kind students find clearly more
(downplayer 8.0 facts and 2.05 of 4 trust-gated facts, vs 1.0 and 0 for dismissive students).
`npm run harness -- --live --runs 2` runs the same checks with the OpenAI helpers (call-capped).

Observation for the medical reviewer: the anxious persona starts at trust 0.5, which already
unlocks "misses the tablets" (minTrust 0.5), so even a leading question gets that answer.

## LLM patient — built, not yet run live (branch `petra`, 2026-11-28 night)

Code for live mode is in place and tested with fake model replies. **No real OpenAI call has been
made** (no key yet). Setting `OPENAI_API_KEY` in `.env` switches it on; see `.env.example`.

- `apps/api/src/llm/openai.ts`: Chat Completions with Structured Outputs (`json_schema`, strict),
  timeout, call budget (`VIP_LLM_MAX_CALLS`, default 400 per server run), errors never contain the key.
- `apps/api/src/llm/helpers.ts`: `LlmInterpreter` (reads the question with the last 6 turns, returns
  topic keys and communication acts) and `LlmPhraser` (rewords the approved reply in character).
- `packages/patient-engine/src/llm.ts` + `PatientSession.submitTurnAsync`: the engine still decides
  every fact. The interpreter's topics are limited to the case's topic list; it can add but never
  remove rudeness, jargon or injection flags. The phraser only receives the approved segments, and
  each reworded segment must pass the same validator (no forbidden terms, no leaked locked facts,
  no numbers that are not in the approved text); otherwise the pre-written wording is used. Any
  failure or timeout falls back to the deterministic path and is flagged in the turn log. Turns of
  one session run strictly one at a time.
- Tests: 8 engine tests and 7 API tests with fake helpers / fake `fetch`.

To do when the key arrives: confirm the model name (`OPENAI_TEXT_MODEL`, default `gpt-4.1-mini`)
is included, run a short live interview, measure the added latency (two calls per turn), and tune
the prompts. With live phrasing, Kokoro synthesizes new wording on demand, so the first audio of a
reply takes a few seconds longer than in mock mode with a warm cache.

## Conversation tuning (branch `petra`, 2026-11-28)

Verified by unit tests (116 pass), typecheck, build, `validate:case`, and scripted interviews against
the running API for both personas.

- Cue collisions fixed: "How long have you been smoking?" no longer answers "Since Tuesday";
  "Do you have a family?" now goes to home life; "health problems" of parents no longer adds the
  patient's own history. New cues for tired, "been going on", describe, stairs/climb.
- New topics `sleep` and `stress` with biography lines, so the anxious opening line ("I've hardly
  slept") is no longer contradicted by a hedge. Wording is draft, pending medical review.
- New optional `repeat` wording per rule: a fact asked again gets "Since Tuesday, like I said."
  instead of the identical sentence. Six facts have one so far.
- Downplayer's empathy multiplier on trust raised from 0.8 to 1.0.

Still open: with a realistic, not empathy-dense interview the downplayer reached trust 0.59 by the
second family question, just under the father's 0.6. Bare follow-ups like "tell me a bit more"
still only work when they also contain a topic cue.

## Glass UI redesign (branch `petra`, 2026-11-28)

Start screen and consultation room restyled after the team's "glass redesign" mockup: frosted cards
on a green/peach wash, Inter font, green accent, chat bubbles, floating control dock and mood card
on the avatar stage. Summary and instructor screens inherit the new colours but keep their layout.
The avatar model and avatar providers are unchanged. The mood card shows the label only (no trust
or anxiety bars), so rule 4 in `CLAUDE.md` still holds.

Verified: typecheck, 116 unit tests, build, all 4 Playwright e2e tests, and screenshots at
1366×768 and 1920×1080 (headless). Not yet checked by eye in Chrome on Windows or on a projector.
The Inter font loads from Google Fonts; offline it falls back to the system font.

## Known issues

1. Cue collisions remain the main weakness of the keyword interpreter (two fixed on `petra`, see above).
2. Bare follow-ups without a topic word only inherit the topic for a few fixed phrases.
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
