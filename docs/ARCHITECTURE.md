# Architecture — VIP (Virtual Interview Patient)

Scope: what V0.1 is, why it is shaped this way, and where live voice and the photoreal avatar plug
in. Requirements and judging criteria are in `CHALLENGE-ANALYSIS.md`; endpoint and schema detail is
in `API-CONTRACTS.md`.

## 1. The one idea

**The server decides what the patient may say before anything is spoken.** Medical facts are never
handed to a free-form generator on trust. A locked fact (trust too low) or an unreached fact (vague
answer still pending) is simply not available to whatever produces the words. Prompt instructions
are used for tone, never as the guarantee.

Three concerns are kept apart so each can be replaced on its own:

| Concern | Lives in | Replaceable by |
|---------|----------|----------------|
| Patient intelligence | `packages/patient-engine` (pure TypeScript, no I/O) | an LLM-backed interpreter/generator behind the same interfaces |
| Audio transport | `VoiceProvider` (browser) and, later, a server Realtime adapter | local speech → OpenAI Realtime |
| Rendering and playback | `AvatarProvider` (browser) | 3D head → audio-only → photoreal vendor |

```mermaid
flowchart LR
  subgraph Browser["apps/web — React + Vite"]
    UI[Consultation / Instructor / Summary]
    VP[VoiceProvider<br/>mic in]
    AP[AvatarProvider<br/>render + the only audio output]
  end
  subgraph Server["apps/api — Fastify"]
    R[HTTP routes + Zod validation]
    S[Session store<br/>in memory]
    T[Local speech<br/>Kokoro, worker thread]
  end
  subgraph Engine["packages/patient-engine"]
    I[Interpreter] --> E[Emotion] --> D[Disclosure] --> V[Validator] --> L[Turn ledger]
  end
  C[(cases/*.json)]
  VP -- utterance text --> UI
  UI -- POST /turns --> R --> S --> Engine
  C --> Engine
  R -- reply segments --> UI
  UI -- GET segment audio --> T
  UI -- audio clip --> AP
  AP -- playback result --> UI -- POST /playback --> R
```

## 2. One turn

1. The student types or speaks. The browser sends the text with a client-generated event id.
2. **Interpret** (deterministic): topics asked, communication acts, injection attempts.
3. **Emotion** moves *now*, before the reply — so empathy in a question counts for that answer.
4. **Disclosure** plans the reply from server state: fact, vague first answer, deflection, explicit
   negative, hedge, or in-character refusal.
5. **Validate** each segment (forbidden clinical terms, leak terms of protected facts, numbers not
   in the authorized wording, length). A failing segment is replaced by a hedge and flagged.
6. The reply is returned as ordered **segments**. Each is synthesized and played separately.
7. The browser reports how many segments were heard to the end. **Only then** are their facts
   recorded as communicated. An interrupted segment discloses nothing.

Typed-only delivery skips step 7: text on screen counts as communicated immediately.

## 3. Patient engine

| Component | Responsibility | Notes |
|-----------|----------------|-------|
| `parseCase` (CaseRepository) | Zod validation plus cross-checks; deep-freezes the case | Rejects e.g. a deflection containing its own fact, patient wording with a clinical term, a rule for a fact the patient cannot know |
| `RuleBasedInterpreter` | Topic cues and act lexicons; inherits topic for bare follow-ups ("How many?") | Behind `QuestionInterpreter`; a model-backed version must treat student text as data |
| `applyEmotion` | Trust / anxiety / openness in 0..1, weights per act, persona multipliers | Only the strongest rapport act in a turn counts; benefit decays with repetition; a repeated sentence earns nothing; rapport that asks nothing earns half; per-turn trust cap; every change has a recorded reason |
| `planReply` (DisclosureEngine) | Requested → eligible → planned segments | `volunteer` / `on_question` / `needs_trust`; staged vague→full answers; one answer per turn when openness is low, two otherwise |
| `validateReply` | Last check before speech | Same checks will gate model-written replies |
| `PatientSession` (TurnLedger) | State, idempotency, playback commit, reset epochs, views | Synchronous mutation, so requests cannot interleave inside a turn |

**Facts have four distinct states**, never collapsed: defined in the case → requested by the
student → eligible (trust allows it) → actually communicated (heard). The instructor view and the
summary read only the last one.

**Unknowns are not negatives.** A plain "no" is possible only for negatives written into the case
(`polarity: negative`). Anything else gets a hedge ("Not that I know of."), which records nothing.

**Clinical truth is separate from how it is played.** A case file has a `clinical` half (facts,
dates, what the patient knows) and an `interview` half (topics, lay wording, disclosure rules,
personas). Facts dated after the interview, or unknown to the patient, can never be disclosed and
cannot even be given a disclosure rule.

**Emotion numbers are simulation heuristics**, not validated psychological measures. Weights live
in `DEFAULT_EMOTION_CONFIG` and are meant to be tuned by the medical team member.

### Guarantees and their limits

| Guarantee | How | Status |
|-----------|-----|--------|
| Locked facts are never spoken | Not present in the planned reply; leak-term check | Enforced and tested (adversarial scripts × both personas) |
| No invented negatives | Hedge for anything outside the case | Enforced and tested |
| No contradictions on repeat | Same stored wording per fact and persona | Enforced and tested |
| Disclosure only when heard | Playback commit per segment | Enforced and tested |
| Topic understanding of free speech | Keyword cues | **Heuristic.** Unusual phrasings fall through to a hedge. This is the main thing an LLM interpreter will improve |
| Natural variation in wording | Authored lines only | **Limited in V0.1.** Replies repeat verbatim |

With an LLM generator the first four stay structural (the model never receives locked material and
its output is validated before speech). We do not claim hard clinical consistency from prompt
instructions alone.

## 4. Voice

`VoiceProvider` covers microphone input and, for live voice, the patient audio stream.

| Provider | Status | Input | Patient audio |
|----------|--------|-------|---------------|
| `LocalVoiceProvider` | Implemented | Browser Web Speech API (Chrome/Edge) | Clips from the local Kokoro voice, per segment |
| Typed input | Implemented | Text box | Same clips |
| Realtime (`gpt-realtime-2.1-mini`) | **Not implemented — needs the sponsor key** | WebRTC mic | WebRTC `MediaStream` |

Planned live design (from research, unverified until the key arrives): the browser's SDP offer goes
to our server, which creates the call at OpenAI with the real key (no key or ephemeral secret in
the browser) and attaches to the same call over a server-side WebSocket. Automatic responses are
switched off. On each completed input transcript the server runs the engine and asks Realtime to
speak the authorized text. Session instructions carry persona and style only — never facts.

Live risks to measure first: how faithfully the model speaks an exact sentence; delay between end
of speech and the completed transcript; whether barge-in still works with automatic responses off.

## 5. Avatar

`AvatarProvider` is the **single owner of audible playback**. Nothing else may connect patient
audio to an output; that is what prevents doubled audio.

| Provider | Status | Audio input | Lip-sync | Facial emotion |
|----------|--------|-------------|----------|----------------|
| `LocalAvatarProvider` (TalkingHead + HeadAudio) | Implemented | `clip`, `mediastream` | From the audio itself | Mapped moods |
| `AudioOnlyAvatarProvider` | Implemented (fallback) | `clip`, `mediastream` | None | None — UI indicator only |
| `RealisticAvatarProvider` (Talking Avatar) | Contract only | `server-pcm` | Vendor | None |

Capability detection, not assumption: the UI asks `capabilities.emotions` and falls back to the
on-screen emotion indicator when a provider cannot show an emotion.

**Why the photoreal switch is more than an avatar setting.** The Talking Avatar service takes PCM
pushed from a server and plays the voice inside its own video stream. A browser-held WebRTC call
cannot feed it. Selecting it therefore also selects a server-side voice transport. The interface
makes this explicit through `audioInputs`: the consultation code reads the capability and never
needs to change, but a server-side Realtime transport has to exist before the flag can be used.

The placeholder 3D character is a CC0 model that does not match the case patient (a 58-year-old
man). A matching, licence-clean male model has to be built; see `TEAM-HANDOFF.md`.

## 6. Security and privacy

| Risk | Handling |
|------|----------|
| API key exposure | Keys are read only by the server from `.env` (gitignored). Planned live flow keeps even ephemeral secrets out of the browser |
| Hidden case data reaching the student | Student views are separate types with no fact ids, clinical wording or numbers; tested by serialising them. The summary is refused until the consultation has ended |
| Prompt injection | Student text never becomes instructions. Deterministic detection gives an in-character reply; there is nothing to extract because locked facts are not in the reply path |
| Cost abuse | No paid API in V0.1. Speech is synthesized only for text the engine produced for that session; body limit 16 KB, utterance 600 chars, turn cap, session cap with idle expiry |
| Instructor data | Separate endpoint, optional shared key. **Demo mode, not access control** |
| Patient data | Synthetic only. Sponsor documents and review notes stay out of the repository |
| Third-party assets | Licences recorded in `THIRD_PARTY_NOTICES.md`; the avatar model is downloaded, not committed |
| Browser constraints | Audio starts from the "Start consultation" click; microphone needs `localhost` or HTTPS |

The API binds to `127.0.0.1` by default. Nothing is deployed.

## 7. Decisions

| # | Decision | Why |
|---|----------|-----|
| D1 | Server-authoritative disclosure instead of all facts in the prompt | Selective disclosure and consistency are judging criteria; a prompt is not a guarantee |
| D2 | Emotion updates before the reply | Otherwise the empathic question that should unlock a fact gets deflected |
| D3 | Deterministic engine first, LLM later behind interfaces | Works with no key, fully testable, and is the fallback when a model misbehaves |
| D4 | Reply as segments with per-segment playback commit | The only honest way to know what the student heard |
| D5 | Node + Fastify, TypeScript throughout, npm workspaces | One language and shared Zod schemas across web, API and engine |
| D6 | Request/response HTTP only in V0.1 (no WebSocket/SSE) | The engine is synchronous; a streaming channel arrives with live voice |
| D7 | Kokoro for the mock voice, in a worker thread with a disk cache | Free, local, real speech for lip-sync; synthesis is about real-time on a laptop CPU, so lines are pre-rendered |
| D8 | TalkingHead + HeadAudio as the baseline avatar | Free, local, lip-syncs from any audio including a WebRTC stream, has moods |
| D9 | Photoreal avatar stays a contract | Paid, server-PCM only, no emotion control, young service |
| D10 | Avoid lying deflections | "I take them, yes" would contradict the later truth; deflections dodge instead |
