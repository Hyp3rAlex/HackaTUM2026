# Team handoff — V0.1

Four tracks, each with its own directories. Shared contracts live in `packages/shared`; everything
else can be changed by its owner without asking.

## Start here (everyone)

```bash
git fetch && git checkout alex     # until it is merged to main
npm install
npm run setup:assets        # 3D avatar model, once
npm run tts:warm            # optional: pre-render the patient's voice (5–10 min)
npm run dev                 # http://localhost:5173
npm test && npm run typecheck
```

Chrome or Edge is required for microphone input in mock mode.

## Ownership

| Track | Owns | Must not edit without asking |
|-------|------|------------------------------|
| **A — Voice and avatar** | `apps/web/src/providers/**`, `apps/web/src/lab/**`, `apps/web/avatar-lab.html`, `apps/web/public/**`, `apps/web/vite.config.ts`, `scripts/fetch-assets.mjs`, future `apps/api/src/realtime/**` | engine, shared schemas |
| **B — Patient engine and backend** | `packages/patient-engine/**`, `packages/shared/**`, `apps/api/src/**` (except `realtime/`) | providers, UI features |
| **C — Evaluation, instructor view, summary** | `apps/web/src/features/instructor/**`, `apps/web/src/features/summary/**`, `apps/web/src/features/charts/**`, `tests/e2e/**`, future `packages/eval/**` | engine internals |
| **D — Clinical data and demo** | `cases/**`, future `packages/synthea-adapter/**`, `docs/medical/**`, demo script | engine, UI |

Shared by A and C: `apps/web/src/features/consultation/**` and `apps/web/src/app/**`. Agree before
editing; keep changes small.

## Branches

- One branch per task: `feat/<track>-<short-name>`, branched from `alex` (later
  `main`). Small pull requests, one reviewer from another track.
- **Contract changes go first and alone**: a PR that only touches `packages/shared`, reviewed by
  track B, merged before the code that uses it.
- Before every push: `npm run typecheck && npm test`. Before a merge: `npm run build && npm run e2e`.

## Track A — Voice and avatar

1. **Male avatar model (blocking for the demo).** The placeholder is a CC0 female model; the patient
   is a 58-year-old man with a male voice. Build a male head with MakeHuman/MPFB in Blender,
   following the TalkingHead repository's `blender/MPFB/MPFB.md` (needs Mixamo-named bones, the 52
   ARKit blendshapes and the 15 Oculus visemes). Export GLB, compress, set `VITE_AVATAR_MODEL_URL`.
   *Done when:* the model loads in `/avatar-lab.html`, lips move with the fixture, moods change.
   Do not use Ready Player Me-derived or "non-commercial" models.
2. **Live voice — once the OpenAI key arrives.** Implement `RealtimeVoiceProvider` and
   `apps/api/src/realtime/`. Design in `ARCHITECTURE.md` §4. First measurements, before building
   further: does `gpt-realtime-2.1-mini` speak an exact sentence verbatim; delay from end of speech
   to completed transcript; does barge-in work with automatic responses off. Record numbers in
   `PROGRESS.md`.
   *Done when:* a spoken question produces the engine's reply in the patient's voice, lip-synced via
   `attachStream`, with playback reported to the ledger and median latency logged.
3. **Echo and barge-in.** With speakers, the patient's own voice can trigger speech detection. Test
   with a headset; add a push-to-talk option if needed.
4. **Photoreal avatar (optional, last).** `providers/avatar/realistic.ts` holds the contract. Needs
   the server-side voice transport from item 2 plus PCM forwarding. Timebox to 90 minutes; drop it
   if lips drift, the delay exceeds about 600 ms, or the venue network blocks the stream.

## Track B — Patient engine and backend

1. **LLM interpreter** behind `QuestionInterpreter`: structured output (topics, acts) from a small
   text model, with the rule-based one as fallback and as the mock. Student text is data, never
   instructions. *Done when:* natural paraphrases map to the right topics and all current tests
   pass unchanged with the rule-based interpreter.
2. **LLM response generator** (optional): rephrases the *authorized segments only*, keeps their
   meaning, and must pass `validateReply`; on any flag, fall back to the authored line.
3. **Streaming channel** (SSE or WebSocket) for live voice state, once track A needs it.
4. Tune `DEFAULT_EMOTION_CONFIG` with track D after a few real interviews.

## Track C — Evaluation, instructor view, summary

1. **Evaluation harness** (`packages/eval`): simulated students (kind, rushed, dismissive,
   jargon-heavy, misleading) × both personas, text mode. Report unauthorized disclosures,
   contradictions, invented facts, fact coverage, kind-versus-rude coverage. Deterministic today,
   so it runs free; with an LLM in the loop, report sample size and failure rates honestly.
2. **Instructor view**: emotion timeline with the reason for each change, latency median/p90.
3. **Summary**: communication feedback derived from the ledger (open vs closed questions, jargon,
   interruptions, topics asked before trust was earned).
4. Extend `tests/e2e` as features land.

## Track D — Clinical data and demo

1. **Review `cases/chest-pain-01.json`.** It is marked `draft` and the interface says so. Check the
   facts, the negatives, the lay wording and the deflections. When satisfied, set `review.status`
   to `reviewed` with your name and date. Run `npm run validate:case` after every edit.
2. **Synthea adapter** — contract in `API-CONTRACTS.md`. Output must pass `ClinicalCase`.
3. **Second case** if time allows; same file format, no code changes needed.
4. **Demo script and backup recording**: one kind interview and one rushed interview per persona,
   showing that the same questions get different answers.

Case-writing rules that the validator enforces: a deflection dodges and never states something
false; a vague answer must not contain the fact's own give-away words; the patient never uses a
clinical term; only facts written as negatives may be answered with "no".

## Integration points

| From | To | Contract |
|------|----|----------|
| UI | API | `packages/shared/src/protocol.ts` |
| Case author | Engine | `packages/shared/src/case.ts` + `npm run validate:case` |
| Voice transport | Avatar | `AudioClip` or `MediaStream`, per `AvatarProvider.capabilities.audioInputs` |
| Avatar | Ledger | `PlaybackResult` → `POST …/playback` |
| Synthea adapter | Case | `SyntheaFhirAdapter` |

## Open questions for the team

- Has the OpenAI key been requested, and which models and budget does it allow?
- Exact submission deadline and format.
- Which laptop runs the demo (the 3D avatar needs a GPU better than software rendering).
