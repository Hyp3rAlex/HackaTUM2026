# Demo script — 3 minutes

Every patient line below was produced by the current engine in **mock mode** (2026-11-28, branch
`petra`), so the demo works without an API key or network. In live mode the facts are the same but
the wording varies.

Setup: `npm run dev`, Chrome at <http://localhost:5173>, headset on, a second tab with the instructor
view ready. Type the student lines (or speak them if the room is quiet).

## 0:00 — The problem (15 s)

> "Medical students practise history taking on paid actors: few slots, nervous students. VIP is a
> patient you can interview at 11 pm as often as you like. It only tells you what you ask for, and
> how much it tells you depends on how you treat it."

## 0:15 — The downplayer, a kind student (75 s)

Start screen → **The downplayer** → Practice → Start consultation.

| Student | Patient | Point to make |
|---|---|---|
| *(opening)* | Morning, doctor. Sorry to take up your time. | |
| Good morning, I'm Sam, one of the medical students. Thanks for coming in. | Hello. Don't mind me, I'm only here because I was told to. | Personality from the first line |
| What brings you in today? | Honestly, it's probably nothing. Just a bit tired lately. My wife made me come. | **Vague first answer** |
| Tell me a bit more. | Well. A tight feeling in my chest, like a band. Nothing dramatic. | Truth only when you dig |
| Go on. | Mostly on the stairs at the depot. | Open questions bring out more |
| Do you smoke? | Now and then. | Downplaying |
| How many a day? | Twenty a day, for thirty years. I'm very good at it. | Dry humour, facts on request |
| That sounds like a lot to deal with. Is there any heart trouble in the family? | I'd rather not get into the family stuff. | **Not trusted enough yet** |
| I understand, take your time. How are things at home? | Can't complain. Well, I could, but nobody listens. | Empathy builds trust |
| Thank you for telling me. Has anyone in your family had heart problems? | My dad died of his heart. He was sixty-one. | **Unlocked by trust** |

Switch to the instructor tab: trust rising turn by turn, the father's fact moving from *locked* to
*disclosed*, every emotion change with its reason.

## 1:30 — Same question, other personality (20 s)

Back → **The worrier** → Start.

| Student | Patient |
|---|---|
| What brings you in today? | It's my chest. It goes tight, like a band squeezing, and I can't stop thinking about it. Do you think it's serious? |
| Do you smoke? | Twenty a day. For thirty years. I know, I know. Is that what's done this? |

> "Same disease, same facts, a different person."

## 1:50 — A rude student gets less (25 s)

Back → **The downplayer** → Start.

| Student | Patient |
|---|---|
| What's wrong? | Honestly, it's probably nothing. Just a bit tired lately. My wife made me come. |
| Hurry up. Any family history? | I'd rather not get into the family stuff. *(mood: guarded)* |
| Whatever. Are you worried? | It's my wife who does the worrying. |

End consultation → the summary: facts found vs. missed topics, the emotion chart, and the coaching
tips "Stay patient and respectful", "Build trust, then come back", "Ask more open questions",
"Follow up on vague answers".

## 2:15 — Exams (20 s)

Start screen → Mode **Exam** → candidate "A-1042" → Start exam: countdown, no mood display, no
reset. Submit → the candidate only gets a receipt. Instructor: **Exam results** shows the row with
facts found, trust-gated facts, open/closed questions, empathy and jargon.

## 2:35 — Why you can trust it (25 s)

Show `reports/harness-mock-*.md`:

> "We interviewed the patient 200 times with kind, rushed, rude, jargon-heavy and tricky students,
> including prompt injection. Zero facts revealed while locked, zero invented numbers, zero medical
> terms, zero invented negatives. Kind students find eight facts, rude ones one."

> "With the OpenAI key the same engine keeps deciding every fact; the model only understands the
> question and words the reply, and every reply is checked before it is spoken."

## Backup plan

- **Voice fails:** switch off *Voice replies*; the typed chat is the same patient.
- **Avatar fails:** the app falls back to voice plus the mood display automatically.
- **Server down:** play the recorded backup video (record it once the final version is frozen).
- **Live mode misbehaves:** restart the API with `VIP_LLM=off` for the deterministic patient.
