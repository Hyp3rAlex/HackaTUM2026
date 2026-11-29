# Progress

Last updated: 2026-11-29 early morning (Elena v3, Clinical Lens, Symptom Atlas). Branch `alex`, fast-forwarded to `petra` (which already contained
`max`), plus the Sentia redesign. Earlier sections below are Petra's and still describe the engine,
exam mode, coaching, LLM helpers and harness.

"Verified" means it was run and ## Lip-sync timing (2026-11-29, morning)

OpenAI's speech endpoint returns audio only, no word or mouth-shape timing, so the timing has to
come from the audio. The avatar holds each piece of audio before it plays, which is now used twice:
the viseme detector hears it 100 ms early (before: 90), and a loudness track computed from the same
samples drives the jaw and closes the mouth in pauses on the audio clock
(`apps/web/src/providers/avatar/mouthEnvelope.ts`). The detector's hold and ramp are shorter
(70 / 50 ms instead of 120 / 100).

Measured with `tools/avatar/measure-lipsync.mjs` (the mouth control signal sampled 100 times a
second against the clip's loudness, two fixture clips, headless Chromium):

| | Before | After |
|---|---|---|
| First mouth opening relative to the first sound | 30 and 79 ms late | 30 and 32 ms early (about one frame) |
| Mouth movement relative to loudness overall | 5 to 20 ms early | 25 to 30 ms early |
| Jaw against loudness (correlation) | no jaw movement from audio | 0.91 and 0.94 |
| Largest mouth shape | 0.65 to 0.75 | 0.86 |

After watching it, the first version looked exaggerated (the jaw pumped with every syllable and
the shapes snapped). Now the jaw opens per phrase and closes in pauses (at most 0.06), shapes are
blended over 90 ms and held 100 ms, at 0.8 strength; the mouth still opens about 10 ms before the
sound and the largest shape is 0.6.

Not verified: how it looks on a real screen at 30 frames a second, the OpenAI voice (the fixtures
are the local voice), and a live WebRTC voice stream, which cannot be analysed ahead and is unchanged.
Not done: phoneme-exact lip-sync. That needs timing from the speech engine; for the local Kokoro
voice it exists (HeadTTS by the TalkingHead author returns visemes with timestamps), for the OpenAI
voice it does not.

## Daniela and Lucia: cases merged, a model each (2026-11-29, morning)

| Area | State | How it was verified |
|------|-------|---------------------|
| Petra's `petra-on-alex` merged | Two new cases (Daniela Weber "the challenger", Lucia Ferri "the rambler"), lifestyle-fact fix, her hand-to-temple lab gesture | Four conflicts resolved by keeping both sides; 415 unit tests, including her 3 new test files |
| Case content | Both carry Elena's 25 facts word for word; one personality each | Compared fact ids, statements and polarity by script; `npm run validate:case`; harness 100 interviews per case, 0 violations (`reports/harness-headache-primock-06b-daniela-*`, `-06c-lucia-*`) |
| Examinations for both | "Show me where it hurts" and "look at your eyes", same finding as Elena, own words | Case validation; not played in the room |
| `daniela.glb`, `lucia.glb` (2.2 and 2.1 MB) | Variants of Elena v3 with another face, hair, eyes, skin tone and top | `npm run validate:avatar` (76 bones, 67 morph targets each); screenshots viewed: face, upper body, open mouth, blink with smile |
| A model per case | `MODEL_FOR_CASE`; falls back to the default model if a file is missing | Unit tests for mapping and fallback. Not looked at inside the consultation room |
| Gates | typecheck 0, 415 unit tests, build 0, validate:case 0, validate:avatar 0, 37 e2e | Run on the merged tree, mock mode |

Limits: the three patients share one body and one garment mesh (Daniela's bob is the same hair
mesh cut at the jaw; her and Lucia's faces were reshaped a second time to differ more and read
as women's faces, checked by screenshot); the new voices (OpenAI nova and coral, Kokoro af_kore and bf_emma) were
not listened to; live mode was not run for the new cases.

## Elena v3, Clinical Lens, Symptom Atlas (2026-11-29, early morning)

All checks below ran in mock mode (`VIP_LLM=off`). Browser checks of the 3D avatar used headless
Chromium with software rendering: they show what a frame looks like, not how smoothly it moves.

| Area | State | How it was verified |
|------|-------|---------------------|
| Elena v3 model (`elena-v3.glb`, 2.1 MB; reference 21.6 MB) | Built from the team's Blender file; original file untouched | `npm run validate:avatar`: 76 bones, 15 visemes, 52 expression shapes, 55,472 triangles, 8 draw calls. Screenshots viewed: face, eyes, mouth closed and open, twelve face shapes, five emotions. Lip-sync on a speech clip moved the mouth (viseme peak 0.55) |
| Materials and lighting | Skin tone and roughness map, brown eyes, darker brows and hair, charcoal top, rounder hair, softer key light | Before/after screenshots in the avatar lab |
| Camera views | 12 views, follow the bones, no remount | Agent viewed all 12; I viewed face, eyes, mouth. e2e: buttons send no API request |
| "Show me where it hurts" | Hand to the left side of the head, started by the audio of that sentence | Room screenshot viewed; engine and scheduler unit tests; e2e in `tests/e2e/lens.spec.ts` |
| Symptom Atlas tab | Body map, head detail, symptom menu, ask / document / examine | Unit tests; lab screenshots viewed (head view, menu); e2e in `tests/e2e/symptoms.spec.ts`; room screenshot viewed at 1280x720 |
| Gates | typecheck 0, 364 unit tests, build 0, validate:case 0, validate:avatar 0, 37 e2e | Run on the combined tree |

Not verified: a real GPU and real frame rate; camera and gesture motion as motion; live mode with
the examination field (stub and schema tests only, no paid call); nod and head shake; hands in
close-up; the Symptoms tab on a touch device. Known limits of the model: no skin normal map (the
photo texture's row noise turned into streaks), straight hair cards with a hard hairline, face
geometry unchanged. The licences of the MakeHuman community assets in the model have not been
re-checked (`tools/avatar/README.md`).

observed, with the method stated.

## Release candidate (2026-11-28 night to 2026-11-29)

| Area | State | How it was verified |
|------|-------|---------------------|
| Elena has two personalities on one history (`elena` "The worrier", `minimizer` "The minimizer") | Done | 12 engine tests (`personas.test.ts`): same 25 facts, matching numbers and key terms, different start states, 2x2 of personality by student style. Live spot check, text only, 8 model calls: worrier shared her fear on turn 3, minimizer deflected; no validator flags |
| Harness for Elena's case | Done | `npm run harness -- --case headache-primock-06`: 200 mock interviews, 2 personalities x 5 styles, 0 violations. Chest-pain case: 200, 0 violations |
| Streaming cannot release unchecked content | Done | 4 API tests (`streamingSafety.test.ts`); independent review with a 5.4M-prefix fuzz of the sentence splitter found no way through |
| Review fixes | Done | Empty audio is a failure and is not cached; stream retry counts against the budget; "Okay?" is a question. Tests added |
| Instructor comparison `#/instructor/compare` | Done | Unit tests for pairing; e2e test with two stored runs, paired panels aligned within 1 px |
| Dashboard on one three-track grid, renamed sections, sidebar 224 px, calmer backdrop | Done | `tests/e2e/layout.spec.ts`, 20 bounding-box tests at 1440x900, 1920x1080, 1024x768, 390x844; screenshots looked at |
| Personality cards; exam shows "Scenario A/B" only | Done | Layout tests; screenshots. The label is still in the session API response |
| Team avatar picked up from `public/avatars/elena-v2.glb` or `elena.glb` | Code done | Unit tests only. The model file was not on this machine: Elena's face, emotions and lip-sync with it are NOT verified |

Gates on the final tree, mock mode: typecheck 0, 317 unit tests, build 0, case validation 0, 33 end-to-end tests.

Not verified: audio and lip-sync judged by a person; a real GPU; the instructor overview and exam
result rows with data; live voice in this round (only text was run live). Known and left: the mood
of an early first sentence is keyed by session and text, which can cost one extra speech call.

## Petra's conversation and voice merged; latency and lip-sync work (2026-11-28, night)

`alex` now contains Petra's latest branch (one model call per turn, natural composed replies,
off-script answers, OpenAI voice with the patient's mood, thinking sounds, sentence-by-sentence
speech) merged with the Sentia frontend, run history, notes and export. Four small conflicts, both
sides kept.

### What changed on top of the merge

| Change | Effect |
|--------|--------|
| The model's reply is streamed, and its first sentence goes to the voice while the rest is still being written | Speech synthesis starts earlier; no extra API call |
| The voice is streamed to the browser as raw PCM and played as it arrives | The patient starts speaking on the first piece of audio instead of after the whole sentence was downloaded |
| The model writes the reply before the labels (after naming the facts it uses) | The first sentence is available sooner |
| A reply is spoken in the mood the patient was in when the student spoke | The head start always matches the audio that is later requested; the new mood colours the next reply |
| A bare acknowledgement ("okay", "I see", "thanks") is answered without the model | One model call saved per such turn; reply is instant and its audio is cached |
| Lip-sync analysis runs 90 ms ahead of the audible sound | Mouth shapes arrive with the sound instead of after it |
| `VIP_TTS` defaults to `auto` (OpenAI voice in live mode, local otherwise) | Was `local`; set `VIP_TTS=local` for a venue with a poor connection |
| `VIP_SPEECH_HEADSTART=off` | Switches the head start off (the earlier behaviour) |
| End-to-end tests use their own Vite cache | They run while `npm run dev` is up |

### Measured (live, `gpt-4.1-mini` + `gpt-4o-mini-tts`, five turns per configuration, from this machine)

Time from sending the question to the first audio being available to the browser, median:

| Configuration | First sound | Model reply |
|---------------|-------------|-------------|
| Whole clip downloaded first (before) | about 2.4–2.6 s | about 1.4 s |
| Streamed voice | 2.0 s | 1.45 s |
| Streamed voice + head start | 1.7 s | 1.6 s |
| Streamed voice + head start + reply first (now) | **1.5 s** | 1.3 s |

In three of the last five turns the audio was already waiting when the reply arrived. What remains
is almost entirely the model's own reply time. Small sample, one network; the venue will differ.
`gpt-4.1-nano` was tried as a faster model: it is deprecated on this key (HTTP 404), and the turns
fell back to the scripted replies as designed.

Lip-sync, measured on the fixture clip in a headless browser (mouth opening relative to the first
audible sound): before +101 ms (mouth late) and closing +136 ms late; now about -41 ms before one
frame of rendering, i.e. on the sound or a touch ahead.

### API calls per student turn (live)

- One model call. None for a bare acknowledgement, a repeated request or an exam past its deadline.
- One speech call per spoken sentence, each made once: the head start and the browser's request
  share the same call, and repeated lines come from the disk cache.
- Possible waste, both rare: a first sentence whose reply is then rejected by the validator, and
  later sentences of a reply the student interrupts (the browser asks for sentence N+1 while N plays).
- All paid calls made for this work were capped per server run: about 35 model calls and about 45
  speech calls in total across the measurements.

### Verified

- Mock mode: typecheck, 291 unit tests, build, 12 end-to-end tests, both cases validate, harness
  200 interviews with 0 violations.
- Streamed playback in a browser (lab page): correct duration, clean interruption, lips moving,
  mouth closed at rest; also with slow, uneven delivery.
- Live, in a real (headless) browser: model reply, streamed audio requested, playback confirmed to
  the ledger, no console errors.

### Not verified

- **By ear and eye.** Nobody has listened to the streamed voice or watched the lips. The numbers
  say the timing is right; whether it feels smooth needs a person with a headset.
- Stutter on a slow network: streamed pieces are played as they come, so a connection slower than
  real time would produce gaps. Not seen here.
- OpenAI Realtime (speech-to-speech) is still not implemented. This is a text model plus a
  streamed speech model.

## Notes, run history, export and more glass (2026-11-28, late)

| Feature | What it is | Status |
|---------|------------|--------|
| Sticky notes | Max's notes board, brought over from his branch: a Transcript / Notes switch in the consultation, free-form notes you can move, resize and colour (max 50). Shown on the feedback screen next to what the patient said. Reply and first-audio latency on patient messages also come from his branch | Verified by end-to-end test |
| Run history on the server | Finished practice and exam runs are stored as files under `VIP_DATA_DIR/runs`, per anonymous browser id. They survive reloads, a wiped browser cache and a server restart. Practice: summary, notes, heard transcript. Exam: receipt and notes only | API tests incl. restart; end-to-end test wipes the browser copy and reloads |
| Instructor run history | `#/instructor/history`: every finished run across learners, with search and a practice/exam filter | Verified by end-to-end test |
| Download feedback | PDF and CSV generated in the browser, no upload and no extra dependency. The PDF is written by hand (A4, Helvetica, vector emotion chart, footer on every page) | Unit tests parse the PDF back; an end-to-end test downloads both files; one PDF was opened in Chromium and parsed with pypdf |
| Liquid glass | Four material tiers (regular, thick, clear, tint), specular rims and sheen, a static ambient backdrop, glass on navigation, tabs, chips, buttons, cards and the consultation dock. The studio has 4–6 blurred elements; cards use an opaque-ish fill without blur | Screenshots inspected at 1440 and 390; reduced-transparency and forced-colours emulated; lowest measured text contrast 4.55:1 |

Quality gate for this round (mock mode, `VIP_LLM=off`): typecheck pass, 240 unit tests pass, build
pass, 12 end-to-end tests pass, both cases validate. The end-to-end tests now use their own Vite
cache, so they also run while `npm run dev` is up.

Not verified: glass performance next to the avatar on a real GPU; the PDF in Acrobat or Preview
(only Chromium and pypdf); how the notes board feels with touch input.

Decisions worth knowing:

- **File store, not a database.** It needs no extra service on demo day and keeps one small module
  (`runArchive.ts`) to swap for a database later.
- **No accounts.** History is grouped by a random id kept in the browser. It separates learners on a
  shared server; it does not protect anything. A different browser or cleared site data means a new,
  empty history.
- **Transcripts are now stored** with practice runs on the server (not in the browser's fallback
  copy). This reverses the earlier "never store the transcript" rule, because the feedback screen
  and the export show it. Everything stored is synthetic patient data plus the student's own words.
- **Exam results still never reach the student.** The history shows that an exam happened, not how
  it went.

## Sentia redesign (2026-11-28)

The product is now called **Sentia** in everything a user sees. Repository, packages, environment
variables and API endpoints keep their names.

### What changed

| Area | Change |
|------|--------|
| Brand | Original symbol and wordmark, favicon, page title and metadata, Devpost cover (`docs/brand/sentia-cover.svg`, 1500 × 1000) |
| Design system | New token block in `apps/web/src/styles/app.css` (blue palette, spacing, type, radii, glass, motion); self-hosted Inter; `docs/DESIGN-SYSTEM.md` |
| Glass | Only on navigation, the consultation dock, status pills over the avatar and dialogs. Content is on solid surfaces. Opaque fallback without `backdrop-filter` and under reduced transparency |
| App shell | Sidebar on desktop, top bar plus bottom tab bar below 900 px; separate instructor workspace shell |
| Routes | `#/` overview, `#/cases`, `#/practice`, `#/exam`, `#/progress`, `#/progress/<id>` (stored summary), `#/instructor/exams`, `#/instructor/<sessionId>` (unchanged) |
| Overview | Welcome, one Start action, practice/exam entry cards with the real exam duration, cases from the API, recent consultations, statistics and next step from stored history; honest empty states |
| Clinical cases | Cards generated from the API only; no clinical title, no invented specialties |
| Setup | Step-by-step preparation; exam variant is a briefing with candidate id, real duration and rules |
| Consultation studio | Full-viewport split (patient about 60 %, conversation about 40 %), calm backdrop, floating glass dock (microphone, interrupt, voice, reset, end), activity and mood pills, exam clock with a gentle low-time state, transcript that only auto-scrolls while you are at the end, full-screen toggle |
| Feedback | Outcome with coverage ring, coaching tips, next objective, coverage by category, learning opportunities (answers stay hidden), behaviour bars, emotion chart |
| Instructor | Tabs: Overview (annotated emotion timeline, key moments), Clinical facts (grouped, search, status filter, why withheld), Conversation analysis (cause and effect per turn), Diagnostics (latency, sources, flags, raw ledger) |
| Exams | Briefing, submission receipt, results list with search, status filter and totals from real data |
| Practice history | Summaries stored in this browser only (`localStorage`, max 30), clearable; exams, candidate ids and transcripts are never stored |

New code: `apps/web/src/ui/` (AppShell, BrandMark, Icon, Tabs, Accordion, Dialog, StatusBadge,
MetricCard, ProgressBar/Ring, EmptyState, Skeleton), `app/useCatalog.ts`,
`features/dashboard`, `features/progress`, `features/session/CaseLibraryScreen.tsx`,
`features/instructor/*Tab.tsx` and `events.ts`, style files `ui.css`, `consultation.css`,
`student.css`, `analytics.css`.

Functional changes outside the interface:

- `GET /api/health` now includes `exam.durationSec`, so the briefing can state the real duration.
- OpenAI error text is stripped of anything key-shaped before it can be logged.
- A finished practice consultation redirects to its stored summary; the exam receipt is left on any
  navigation (found by a new end-to-end test).

### Quality gate (last run, mock mode, `VIP_LLM=off`)

| Check | Result |
|-------|--------|
| `npm run typecheck` | Pass, all workspaces |
| `npm test` | 199 tests pass |
| `npm run build` | Pass |
| `npm run e2e` | 11 Playwright tests pass (5 existing, 6 new: navigation, practice history, exams not stored, instructor filters, no instructor data in student responses, phone layout) |
| `npm run validate:case` | Pass, both cases |
| `npm run harness` | 200 mock interviews, 0 violations |
| Independent review (ECC React reviewer and accessibility architect) | See "Review" below |

### Review

- **React reviewer (ECC):** no critical or high findings; the avatar stage is never remounted, the
  start gesture stays synchronous, exams never reach the history. Fixed: exam receipt returned to
  the wrong screen, setup choices lost after a failed start, exam timer did not retry a failed
  auto-submit, unreadable deadline guarded. Not fixed: instructor accordions close when switching
  tabs; the exam clock trusts the client clock; the catalog is not refreshed during a long visit.
- **Accessibility architect (ECC), WCAG 2.2 AA:** fixed the skip link (it broke hash routing), focus
  rings hidden by other shadows or clipping (now real outlines, which also work in forced colours),
  low-contrast hint text and input borders, dialog on glass, page titles and focus on navigation,
  over-announcing status pill, chart keyboard readout, scroll padding under the fixed bars, and
  several labels. Not fixed: buttons that become disabled while focused drop focus; chart marker
  tooltips cannot be dismissed with Escape; a few minor items from the audit.

### OpenAI integration (verified separately, deliberately bounded)

- The backend loads `OPENAI_API_KEY` from the root `.env` and reports `mode: live`
  (`gpt-4.1-mini`, interpreter + phraser).
- Live smoke test: three student turns across two server runs with call caps of 6 and 2 — at most
  six model calls in total. The interpreter mapped a paraphrased opening question to the right topic
  and the phraser reworded the authorized answer; about 2.4–2.7 s per turn. One interpreter call
  failed once with a network error and the turn fell back to the rule-based path as designed.
- The key was never printed. `.env` is mode 600 and gitignored.
- **This is LLM-assisted conversation, not OpenAI Realtime voice.** The voice is still local speech
  synthesis; Realtime remains unimplemented.
- All other development, tests, screenshots and the harness ran with `VIP_LLM=off`.

### Verified in a browser (headless Chromium, software rendering)

Overview, case library, practice and exam setup, consultation (text turns, interruption by a new
question, reset, end), feedback, progress, clearing history, instructor tabs with live updates,
fact search and filter, diagnostics, exam countdown, exam submission, exam results, bottom
navigation on a phone. Screens were captured at 1440 × 900, 1366 × 768 and 390 × 844 and inspected;
no console errors; no horizontal overflow. Local screenshots are in `design-review/` (gitignored).

### Needs a person

- **Audio**: nobody has listened. Voice quality, doubled audio and echo are unchecked.
- **Microphone recognition** (browser Web Speech API) and barge-in with speakers.
- **Real GPU performance** of the avatar next to the glass effects (only software rendering here).
- **Screen reader pass** (NVDA or VoiceOver) and Windows High Contrast.
- **1920 × 1080** and tablet widths were covered by automated overflow checks only.
- **Full screen** toggle was not exercised (headless).
- The avatar is still the female CC0 placeholder with a male voice for "Klaus".

### Known limitations

- The instructor workspace is a demo: open by default, optional shared key. `VITE_INSTRUCTOR_KEY` is
  shipped to the browser and is not a secret.
- Practice history is per browser. Clearing site data removes it.
- Emotion values are simulation variables, not validated measurements. Feedback numbers are practice
  indicators, not grades.
- In live mode each student turn costs up to two model calls; `VIP_LLM_MAX_CALLS` caps a server run.

### Next priorities

1. Listen to a full consultation with a headset; fix anything audible.
2. Male avatar model for Klaus.
3. Record the backup demo video (kind and rushed interview, both personas).
4. OpenAI Realtime voice, if the budget and time allow; otherwise demo with local voice plus LLM
   assistance.

## Earlier status (branch `petra`)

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
