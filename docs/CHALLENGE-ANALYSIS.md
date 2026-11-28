# Challenge Analysis — Avelios VIP (Virtual Interview Patient)

Status: Phase A deliverable. Sources: the official Avelios challenge deck (16 slides) and our
teammate's architecture proposal (15 pages). Both are private reference material and are **not**
in this repository; this document paraphrases them. Where the two disagree, the deck wins.

## 1. The problem the sponsor wants solved

Simulated-patient actors are the bottleneck in medical training: many students, few paid actors,
a handful of 20-minute slots. The sponsor's stated gap is *practice on demand, as often as you
want, at 11 pm, with no one watching*. The ask is a virtual patient a student can actually talk
to, built on three pillars:

1. A medical background story (symptoms, past illnesses, medication, a life story).
2. A distinct personality (anxious, chatty, or someone who downplays everything).
3. A conversation that flows like talking to a person, not filling in a form.

## 2. Requirements

### Must have (slide 11)

| ID | Requirement | Notes |
|----|-------------|-------|
| M1 | Believable medical background story | Our own case; no dataset is provided |
| M2 | English: the patient speaks and understands English | |
| M3 | Distinct personality **with emotion in the voice** | Emotion in voice is a *must*, not a nice-to-have |
| M4 | Flowing conversation that reveals facts only when asked | Selective disclosure |
| M5 | A working demo: a recording, or live at the table | Recording is explicitly acceptable |

### Nice to have

| ID | Requirement |
|----|-------------|
| N1 | Structured patient-history extraction from the talk |
| N2 | Feedback for the student after the talk |
| N3 | A tool for teachers to create new patients |
| N4 | An avatar or facial expressions |

### Explicitly not needed

Login and user management, a polished UI, coverage of every speciality, a business plan or
pitch slides.

**Consequence for us:** the avatar is a *nice-to-have* in the sponsor's eyes. It matters to our
team and to the "embodiment" way of winning, but it must never put M1–M5 at risk.

## 3. Judging criteria (slide 12)

| # | Criterion | Sponsor's wording | What it really tests |
|---|-----------|-------------------|----------------------|
| J1 | Naturalness | Fast responses, patient stays in character | Latency, turn-taking, lay language, no assistant-speak |
| J2 | Medical consistency | No invented or contradictory facts | Fixed facts, no hallucination, stable over 15 minutes |
| J3 | Personality | Two patients with the same disease feel different | Same case, two personas, audibly and behaviourally distinct |
| J4 | A demo that works | Someone talking to the patient, recorded or live | Reliability over ambition |

Headline on that slide: *"We judge on how real the conversation feels."*

## 4. The five hard problems the sponsor names (slide 9)

| # | Problem | Sponsor's framing |
|---|---------|-------------------|
| H1 | Latency | Every stage adds delay; a long pause breaks the illusion |
| H2 | Selective disclosure | Patient knows the whole case but reveals facts only when asked, in lay language |
| H3 | Consistency | No invented symptoms, no contradictions, even 15 minutes in |
| H4 | Turn-taking | Students interrupt, pause, think aloud, change topic mid-sentence |
| H5 | Evaluation | Show the patient behaves correctly, beyond one lucky demo run |

## 5. Sponsor advice (slide 10) and how we take it

| Advice | Our response |
|--------|--------------|
| Speak like a patient ("my chest feels tight", not "angina") | Lay phrasing is stored per fact; clinical wording never reaches the speech generator |
| Fix the patient's facts up front and never contradict them | Immutable validated case file; facts referenced by id everywhere |
| Measure latency end to end from the first prototype | Per-turn latency in the turn ledger from the first spike |
| Watch API costs: keys are capped, test cheaply, cache | No-key mock mode; text-only evaluation harness; no audio in automated tests |
| Plan for a loud room: headset mic, backup video, text fallback | Typed input shares the same engine; recorded backup run; push-to-talk option |
| Cut scope early | MUST/SHOULD/COULD list in `IMPLEMENTATION-PLAN.md` |

## 6. Ways to win (slide 7) — where we compete

| Direction | Sponsor's description | Our position |
|-----------|-----------------------|--------------|
| 01 Voice-first realism | Speech in and out, low latency, interruptions and pauses | Required baseline |
| 02 Patient engine | Consistent persona that reveals facts only when asked | **Primary differentiator** |
| 03 Feedback coach | What the student covered, missed, how they communicated | Minimal in V0.1, expand later |
| 04 Embodiment | Avatar, facial expressions, emotion in the voice | Secondary differentiator |
| 05 Case creator | Tool for teachers to build patients | Out of scope: a validated JSON file is our "creator" |

## 7. The sponsor's example patient

The deck illustrates a middle-aged man with exertional chest tightness: reluctant ("my wife made
me come"), dry humour, works at a depot. Three disclosure examples are given as *what the patient
says first* versus *what is really going on*:

| Student asks | Patient says first | Underlying fact |
|--------------|--------------------|-----------------|
| What brings you in today? | Just a bit tired lately | Chest tightness on stairs since Tuesday |
| Any medication? | Nothing special | Blood-pressure tablets, often forgotten |
| Do you smoke? | Now and then | 20 a day for 30 years |

Two observations that shape the design:

- The first answer is **vague, not false in spirit** — and the real fact comes out on follow-up.
  This is *staged* disclosure, a distinct mechanism from trust-gating.
- A second slide shows the same patient answering the smoking question fully on first ask. The
  sponsor's own examples therefore vary; the staging is a persona/trust behaviour, not a rule.

The deck states these are *examples to inspire*; teams design their own patients and cases.

## 8. Resources and logistics

- Mentors with medical background are on site all weekend.
- An OpenAI API key **with capped usage** is available on request via Discord (team name,
  members, one contact person). **We do not have this key yet** — see open questions.
- No dialogue dataset is provided.

## 9. The teammate's proposal — extracted

**Concept.** Browser app; student talks aloud to a photorealistic patient; mood visibly changes
with how the student behaves; facts revealed only when asked; structured history and feedback at
the end. Demo story: one chest-pain case, two personas (anxious vs. downplaying), an instructor
view that shows the patient never invents or contradicts.

**Architecture.** Browser holds the OpenAI Realtime WebRTC connection (speech-to-speech). The
backend never speaks: it mints an ephemeral token, renders the prompt from case + persona + state,
runs an observer model after each completed turn, updates emotion with fixed rules, and returns a
re-rendered prompt that the browser applies with `session.update` — effective from the *next*
answer. Patient audio is forwarded to an avatar provider.

**Case.** `chest-pain-01`, Klaus Becker, 58, city bus driver, married, two adult children.
Nineteen facts across presenting complaint, associated symptoms, past history, medication, social
history, family history and ideas/concerns/expectations. Disclosure rules: `volunteer`,
`on_question`, `needs_trust` (with `min_trust` and a `deflection` line). Two facts carry a vague
`first_answer` (medication, smoking). Trust-gated facts: medication adherence (0.5), father's
fatal heart attack (0.6), fear it is his heart (0.7), fear of losing his licence (0.7).
The proposal itself marks all medical details as a draft pending review by our medical student.

**Personas.**

| Persona | Description | Start trust / anxiety / openness |
|---------|-------------|----------------------------------|
| downplayer | Dry humour, minimises, short answers, jokes instead of admitting fear | 0.35 / 0.30 / 0.30 |
| anxious | Worried, talkative, asks if it is serious, jumps topics, needs reassurance | 0.50 / 0.75 / 0.60 |

**Emotion rules** (per observed student act, values clamped to 0–1):

| Student act | Trust | Anxiety | Openness |
|-------------|-------|---------|----------|
| empathy | +0.10 | −0.05 | +0.05 |
| reassurance | +0.05 | −0.10 | 0 |
| open_question | +0.03 | 0 | +0.05 |
| summarising | +0.05 | 0 | +0.03 |
| jargon | −0.05 | +0.05 | 0 |
| interruption | −0.05 | +0.03 | −0.05 |
| multiple_questions | −0.03 | +0.03 | 0 |
| dismissive | −0.15 | +0.10 | −0.10 |

Visible emotion: anxiety ≥ 0.7 → scared; trust < 0.35 → guarded; anxiety ≥ 0.45 → worried;
trust ≥ 0.65 and anxiety < 0.4 → relieved; otherwise neutral.

**Evaluation.** A text-mode AI "student" with several styles (kind, rushed, jargon-heavy, rude,
tricky) interviews the patient for 15–20 turns, 20–30 runs per persona; the observer labels turns;
targets are zero invented facts, zero contradictions, zero locked facts revealed, zero medical
terms from the patient, and clearly more facts revealed to a kind student than a rude one. Five
transcripts spot-checked by hand. Latency logged per turn (median and p90).

**Team split.** Voice and avatar · Patient engine/backend · Summary, evaluation, instructor view ·
Cases and medicine (medical student).

## 10. What we keep, and what we challenge

Kept: one case with two personas; fact ids as the shared key; the three disclosure categories;
deterministic emotion rules; coverage computed from a log rather than guessed by a model; the
text-mode evaluation harness; headset, backup video and text fallback; the four-track split.

Challenged (argued in `ARCHITECTURE.md` and `DECISIONS.md`):

1. **All facts in the prompt.** Selective disclosure then depends entirely on the model obeying
   instructions. The proposal itself lists over-sharing as a risk to test. Locked facts should
   never be sent to a free-form generator.
2. **State applies one turn late.** The observer runs after the patient has already answered, so
   an empathic question that should unlock a fact cannot affect the answer to that same question.
3. **The observer as gatekeeper.** It detects violations after they were spoken aloud. Detection
   is useful for evaluation; it is not prevention.
4. **"Anything not listed: answer no."** This manufactures false negative findings (for example,
   denying diabetes that the case never mentions), which is itself an invented medical fact.
5. **Trust farming.** Flat additive weights let a student repeat "I'm so sorry to hear that" until
   every fact unlocks.
6. **Browser as the source of truth.** Transcripts posted by the browser decide what counts as
   disclosed, including for responses the student interrupted and never heard.
7. **Photorealistic avatar as the default.** It is a nice-to-have for the sponsor and the single
   largest external dependency for a live demo.

## 11. Open questions for the sponsor and the team

| # | Question | Owner | Blocks |
|---|----------|-------|--------|
| Q1 | Has the OpenAI key been requested? Which models does it allow (Realtime, TTS, transcription) and what is the cap? | Contact person | Voice decision, Phase B |
| Q2 | Exact submission deadline and format (live table demo, recording, repo link)? | Contact person | Timeline |
| Q3 | What hardware will the demo run on? (Our dev laptop has 8 GB RAM and a 2 GB MX250.) | Team | Avatar choice |
| Q4 | Medical review of the draft case: are the facts, the negatives and the lay phrasings plausible? | Medical team member | Presenting the case as validated |
| Q5 | Does the sponsor weigh a live demo above a recording? | Ask a mentor | Demo strategy |
| Q6 | May we name the patient and the case after the sponsor's example, or should ours differ visibly? | Ask a mentor | Case content |
