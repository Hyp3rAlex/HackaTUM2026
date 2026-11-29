# API and data contracts

The source of truth is code: `packages/shared/src/case.ts` and `packages/shared/src/protocol.ts`
(Zod schemas, with inferred TypeScript types). This document explains them. **Change the schema
first, in its own pull request**, then the code that uses it.

## HTTP API (`apps/api`, default `http://127.0.0.1:3001`)

All bodies are JSON. Errors are `{ "error": { "code", "message" } }` with a 4xx/5xx status.
The Vite dev server proxies `/api` to the API, so the browser needs no CORS setup.

| Method | Path | Body → Response | Notes |
|--------|------|-----------------|-------|
| GET | `/api/health` | → `HealthView` | `mode` is `mock` in V0.1; `capabilities.localTts`, `capabilities.realtimeVoice` |
| GET | `/api/cases` | → `{ cases: CaseSummaryView[] }` | Student-safe |
| POST | `/api/sessions` | `CreateSessionRequest` → `SessionView` (201) | `turns[0]` is the patient's opening line |
| GET | `/api/sessions/:id` | → `SessionView` | |
| POST | `/api/sessions/:id/turns` | `SubmitTurnRequest` → `TurnView` | Idempotent on `clientEventId` |
| POST | `/api/sessions/:id/turns/:turnId/playback` | `PlaybackReport` → `PlaybackAck` | Commits what was heard |
| GET | `/api/sessions/:id/turns/:turnId/audio/:index` | → `audio/wav` | One reply segment; 503 if local speech is unavailable |
| POST | `/api/sessions/:id/reset` | → `SessionView` | Same id, fresh state, new epoch |
| POST | `/api/sessions/:id/end` | → `SummaryView` | Further turns return 409 `session_ended` |
| GET | `/api/sessions/:id/summary` | → `SummaryView` | 409 `session_not_ended` until the consultation has ended |
| GET | `/api/instructor/sessions/:id` | → `InstructorView` | Header `x-instructor-key` if `INSTRUCTOR_KEY` is set |
| POST | `/api/sessions/:id/realtime/offer` | → 501 | Reserved for live voice |

Error codes: `invalid_request` (400), `unknown_persona` (400), `utterance_too_long` (400),
`unauthorized` (401), `session_not_found` / `case_not_found` / `segment_not_found` / `not_found`
(404), `session_ended` / `session_not_ended` / `turn_limit` / `event_conflict` (409; the last means a `clientEventId` was reused with different text), `not_implemented` (501), `speech_unavailable` /
`speech_failed` (503), `internal_error` (500).

### Run history (server-side, file store)

Finished practice and exam runs are written to `VIP_DATA_DIR/runs/<learnerId>/<sessionId>.json`
(default `apps/api/.data`, gitignored), so they survive reloads and server restarts. There is no
database service: `apps/api/src/runArchive.ts` is the only code that touches storage, and replacing
it with a database means reimplementing its four methods.

| Method | Path | Body → Response | Notes |
|--------|------|-----------------|-------|
| POST | `/api/sessions` | `learnerId` (optional) in the body | Without it the run is not kept |
| POST | `/api/sessions/:id/end` | `{ notes?: StickyNote[] }` → summary or receipt | Notes are stored with the run (max 50) |
| GET | `/api/history` | header `x-learner-id` → `RunList` | This learner's runs, newest first |
| DELETE | `/api/history` | header `x-learner-id` → `{ removed }` | Removes practice runs; exam records are kept |
| GET | `/api/instructor/runs` | → `InstructorRunList` | All learners; `x-instructor-key` if configured |

- **Learner id**: a random id the browser makes up and keeps in `localStorage`
  (`sentia.learner-id`). It groups runs on a shared demo server. It is not an account and not a
  secret: anyone who knows an id can read that history. Clearing site data creates a new id.
- **Practice run** (`PracticeRun`): the `SummaryView` the student was shown, their sticky notes, and
  the transcript limited to what was heard.
- **Exam run** (`ExamRun`): the receipt and the notes only. Results, coverage and transcript are
  never returned to the learner; the instructor sees coverage in `InstructorRunItem`.
- The browser keeps a fallback copy (`sentia.practice-history.v1`, `sentia.exam-history.v1`) without
  transcripts, used only when the server cannot be reached.

### Turn lifecycle

```
POST /turns  (delivery: "text")   → status "complete"; facts count as communicated at once
POST /turns  (delivery: "audio")  → status "pending_playback"
   GET  .../audio/0, /audio/1 …   → play each segment in order
   POST .../playback { status: "ended" | "interrupted", heardSegments, firstAudioMs? }
        → "complete" (all heard) | "interrupted" (some heard) | "cancelled" (none heard)
```

Rules the client must follow:

- If the student speaks over the patient: stop playback, POST the playback report for that turn as
  `interrupted` with the number of segments heard to the end, then submit the new turn with
  `interruptedPatient: true`.
- A playback report for a finished turn, an unknown turn or a turn from before a reset is ignored
  (`accepted: false`, with `reason`). That is normal, not an error.
- If no report arrives before the next turn, the server assumes the reply was heard and flags the
  turn `playback_unconfirmed` — unless the next turn says the patient was interrupted, in which case
  nothing counts as heard.

### What the student interface may see

During a consultation, `SessionView`, `TurnView` and `CaseSummaryView` contain no fact ids, no
clinical wording, no trust/anxiety/openness numbers (the label only: `neutral`, `guarded`,
`worried`, `scared`, `relieved`) and nothing from `instructorOnly`. The case title shown to
students is `displayTitle` (default: name and age), because the clinical title names the problem.

`TurnView.visuals` (Clinical Lens) lists what the avatar shows with a reply: `ClinicalVisualEvent`
= `{ turnId, segmentIndex, trigger: 'segment-start' | 'segment-end', camera?, gesture?, offsetMs?,
durationMs?, returnToPreviousView }`. `camera` and `gesture` are ids from closed lists
(`CameraTarget`, `ClinicalGesture` in `packages/shared/src/visual.ts`); there are no coordinates,
bone names or fact ids. Only segments that passed validation carry one, and a gesture that expresses
a fact (a hand on one side of the head) is sent only when that fact has been heard or is told in
that same segment. The browser fires an event on the avatar's real `speaking_started` /
`speaking_ended` for that segment. Choosing a camera view by hand sends no request at all.

`SummaryView` is feedback and exists only after the consultation has ended. It does include the
emotion timeline as numbers, and lists missed items by topic label only — never the answer.
Everything else is on `InstructorView`.

## Case file (`cases/*.json`, schema `VipCase`)

```jsonc
{
  "clinical": {            // the medical truth; no personality, emotion or disclosure in here
    "schemaVersion": 1, "caseId": "chest-pain-01", "language": "en",
    "title": "…",                      // clinical title, instructor-only
    "displayTitle": "…",               // optional neutral title for students
    "setting": "…", "interviewDate": "2026-11-29",
    "patient": { "name", "age", "sex", "occupation", "household" },
    "facts": [{
      "id": "sh_smoking", "category": "social_history",
      "statement": "20 cigarettes a day for 30 years",   // clinical wording, instructor-only
      "polarity": "positive",            // "negative" = explicit pertinent negative
      "availability": "before_interview",// "after_interview" = future, never disclosable
      "knownToPatient": true,            // false = in the record, patient unaware
      "recordedDate": "…", "codes": [{ "system", "code", "display" }],
      "source": { "system": "manual" | "synthea", "reference": "…" }
    }],
    "instructorOnly": { "expectedDiagnosis": "…", "teachingPoints": ["…"] },
    "review": { "status": "draft" | "reviewed", "reviewedBy": "…", "reviewedAt": "…" }
  },
  "interview": {           // how the truth is played
    "forbiddenTerms": ["angina", "…"],   // the patient never says these
    "topics": [{ "key": "smoking", "label": "Smoking", "cues": ["smok", "cigarette"] }],
    "rules": [{
      "factId": "sh_smoking", "topics": ["smoking"],
      "mode": "on_question",             // "volunteer" | "on_question" | "needs_trust"
      "minTrust": 0.6,                   // needs_trust only
      "lay":   { "default": "…", "downplayer": "…", "anxious": "…" },  // the full answer
      "vague": { "downplayer": "Now and then." },   // optional evasive first answer, per persona
      "deflection": { "default": "…" },  // needs_trust only; must dodge, never state a falsehood
      "leakTerms": ["twenty", "thirty"]  // words that would give the fact away
    }],
    "biography": [{ "id", "topics", "lay" }],      // non-medical, always shareable
    "personas": [{ "id", "label", "description", "start": { "trust", "anxiety", "openness" },
                   "multipliers": { "empathy": { "trust": 0.8 } },
                   "voice": { "local", "realtime", "style", "speed" },
                   "openingLine", "unknownReplies", "injectionReplies", "acknowledgements", "asides" }]
  }
}
```

Cross-checks run by `npm run validate:case` (and at API start, which refuses to boot on failure):

- every disclosable fact has exactly one rule; non-disclosable facts have none;
- every rule has wording for every persona (directly or via `default`);
- `needs_trust` rules have `minTrust` and a deflection for every persona;
- a deflection or vague answer must not contain any of its own `leakTerms`;
- nothing the patient can say contains a `forbiddenTerms` entry;
- topic keys, persona ids and fact ids resolve; cues are lower-case.

`interview.examinations` (optional) lists what the patient can show when asked ("show me where it
hurts", "a closer look at your eyes"): `{ intent, factId?, gesture?, camera?, holdMs, lay }`. It
belongs to the case, so every persona shows the same thing; only `lay` (the words said while
showing) may differ. A gesture that shows a location needs the `factId` of that location and is
planned only when the fact is disclosed, or told in the same answer; a locked fact gets its
deflection and no gesture. A request the case does not list gets an in-character "I can't show you
that on the camera", never a finding. Intents are recognised by rules in mock mode
(`packages/patient-engine/src/examination.ts`); in live mode the one per-turn model call also
returns an allowlisted `examination` label, and the reply stays the engine's scripted one.

Cue matching is a prefix match at a word start: `allerg` matches "allergies", `smok` matches
"smoke" and "smoking". Keep cues specific; a cue shared by two topics makes both fire.

## Synthea FHIR adapter (to be implemented by the clinical-data owner)

Types: `SyntheaFhirAdapter`, `SyntheaAdapterOptions`, `SyntheaAdapterResult` in
`packages/shared/src/case.ts`. Suggested home: `packages/synthea-adapter/` (new package, no
changes to the engine).

```ts
type SyntheaFhirAdapter = (bundle: unknown, options: {
  interviewDate: string;           // ISO date of the simulated consultation
  caseId: string;
  patientKnows?: (resourceType: string, code?: string) => boolean;
}) => { clinical: ClinicalCase; warnings: { resource: string; reason: string }[] };
```

| Input | A Synthea-generated FHIR R4 `Bundle` (parsed JSON) for one patient |
|-------|---|
| Output | A `clinical` object that passes the `ClinicalCase` schema, with `review.status: "draft"` |

Mapping expectations:

| FHIR resource | Fact category | Notes |
|---------------|---------------|-------|
| `Patient` | — | `patient.name/age/sex`; age computed at `interviewDate` |
| `Condition` | `past_history` or `presenting_complaint` | `codes` from `code.coding`; `recordedDate` from onset |
| `MedicationRequest` / `MedicationStatement` | `medication` | Active at `interviewDate` only |
| `AllergyIntolerance` | `allergy` | No allergies → one `polarity: "negative"` fact |
| `Observation` (smoking status, alcohol) | `social_history` | |
| `Observation` (labs, vitals) | `past_history` | `knownToPatient: false` unless `patientKnows` says otherwise |
| `FamilyMemberHistory` | `family_history` | Often absent in Synthea output |

Rules for the adapter:

1. Anything dated after `interviewDate` gets `availability: "after_interview"`.
2. Set `source: { system: "synthea", reference: "<ResourceType>/<id>" }` on every fact.
3. Fact ids are stable, lower-case, `snake_case`, and unique within the case.
4. Do not generate symptoms, concerns or lay wording: the presenting complaint's narrative, the
   `ideas_concerns_expectations` facts and the whole `interview` half are written by a person.
5. Report everything skipped in `warnings`; never drop a resource silently.

The output is combined with a hand-written `interview` half and checked with
`npm run validate:case path/to/case.json`.

## Provider interfaces (`apps/web/src/providers/types.ts`)

`AvatarProvider`: `init`, `speak(clip)`, `attachStream(stream)`, `interrupt`, `setActivity`,
`setEmotion`, `reset`, `dispose`, `on(listener)`, plus `capabilities`
(`audioInputs`, `ownsPlayback`, `lipSync`, `emotions`, `playbackProgress`, `visual`,
`cameraTargets`, `clinicalGestures`). Clinical Lens: `setCameraTarget(target, { durationMs })`,
`playClinicalGesture(gesture, { durationMs })`, `stopClinicalGesture()`; each returns `false` (or
does nothing) on a provider that lists nothing in `cameraTargets` / `clinicalGestures`.

`VoiceProvider`: `start`, `stop`, `setMuted`, `on(listener)`, `state`, plus `capabilities`
(`microphone`, `output`, `turnDetection`). Events: `state`, `partial`, `utterance`,
`speech_started`, `output_stream`, `error`.

Selection: `VITE_AVATAR_PROVIDER` = `local` (default) | `audio-only` | `realistic`.
