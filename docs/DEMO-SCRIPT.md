# Demo script — Sentia (about 4 minutes)

**The point to land:** the same medical history, two different patients — and how the student talks
decides what they are told.

One case, Elena Ruiz, 32, a first strong headache with visual disturbance, on a video call from
home. Two personalities on the same 25 clinical facts: **The worrier** and **The minimizer**.

The replies quoted below are the deterministic ones (mock mode). They were produced by running
exactly these questions, and the same sequence is pinned by automated tests
(`packages/patient-engine/src/personas.test.ts`). In live mode the wording varies; the facts and
the order in which she opens up do not.

## Before you start

```bash
npm install
npm run setup:assets          # placeholder avatar (once)
# put the team's model at apps/web/public/avatars/elena-v2.glb — it is picked up automatically
npm run dev                   # live: language model + OpenAI voice (needs OPENAI_API_KEY in .env)
```

Open <http://localhost:5173> in Chrome. Use a headset. Do one throwaway consultation first so the
voice and the avatar are warm.

**Backup mode** (no network needed): `VIP_LLM=off npm run dev`, after `npm run tts:warm` once.
Everything below works the same, with the scripted wording and the local voice.

## 0:00 — The problem (20 s)

Students get a handful of slots with a simulated-patient actor. Sentia is a patient they can
practise on at any time — one who reacts to how she is treated.

## 0:20 — A: the worrier, with a kind student (70 s)

Overview → **Start practice** → Elena → **The worrier** → Start consultation.

| Say | She answers (mock wording) | Point out |
|-----|----------------------------|-----------|
| "Hello Elena, I'm Sam, one of the medical students. What brought you here today?" | "Um, so, I have a really, really strong headache. I don't know what is happening, and I'm quite concerned." | Open and expressive from the first line |
| "Can you tell me more about when this started?" | "It started this morning. Maybe four hours ago? And it came kind of suddenly." | Lay language, facts only when asked |
| "That sounds really difficult. I understand why you might be concerned." | "Well, I'm a little bit hypochondriac. So I feel this could be some kind of brain tumour or something. Or maybe a stroke. You hear so many stories." | **Empathy earned trust: she shares her fear on the third turn** |
| "Thank you for telling me. Take your time. Have you noticed anything with your vision?" | "My vision is quite blurred. It's really weird, like some zigzag lines. A little bit better now, but still there." | Safety-relevant symptoms are never held back |

End consultation. Glance at the feedback: coverage, coaching tips, PDF/CSV download.

## 1:30 — B: the minimizer, same questions (70 s)

**Practise again** → pick **The minimizer** → the same four lines, word for word, then one more.
The wording matters: the thanks and "take your time" are part of what earns her trust.

| Say | She answers (mock wording) | Point out |
|-----|----------------------------|-----------|
| Same opening question | "It's just a headache, really. I probably shouldn't have called." | Plays it down; the real answer needs a follow-up |
| Same onset question | "This morning. About four hours ago. It came on suddenly." | **Identical facts**, a third of the words |
| Same empathic remark | "I'd rather not make a fuss about it." | She dodges — without saying anything untrue. Trust is not there yet |
| Same vision question, including "Thank you for telling me. Take your time." | "It's a bit blurred. There were some zigzag lines. A little better now, but still there." | The red-flag symptom is still answered plainly |
| "I can imagine that is frightening. What worries you most about these symptoms?" | "Okay. Honestly? I keep thinking it could be a brain tumour. Or a stroke. I didn't want to say it out loud." | **Same fear, two turns later, after more kindness** |

If she still deflects on the last question (in live mode the model reads your tone turn by turn, so the
trust she has built can differ a little), add one more kind remark and ask again. That she makes you
earn it is the point, so say so rather than hide it.

End consultation.

## 2:40 — C: the instructor sees why (50 s)

Sidebar → Instructor workspace → **Compare personalities**. The two consultations sit side by side:
different starting states, different trust curves, the same clinical facts, and the turn in which
each of them shared her fear.

Optional, 15 s: open a third consultation and be dismissive ("It's only a headache. Stop wasting my
time."). Trust collapses and the fear is never shared. In the instructor's session view the fact is
marked *locked*, with the trust it would have needed.

## 3:30 — Why you can trust it (30 s)

- The model never receives a fact she is not ready to share, and every reply is checked before it
  is spoken — including the first sentence that is sent to the voice early.
- Something the case does not cover gets "I'm not sure", never an invented "no".
- 200 scripted interviews with Elena, both personalities, five student styles: zero rule
  violations (`npm run harness -- --case headache-primock-06`, deterministic mode).
- First sound about 1.5 s after the question in our measurements; the mouth follows the audio.

## If something goes wrong

| Problem | Do this |
|---------|---------|
| No network or the model is slow | Restart with `VIP_LLM=off npm run dev` (scripted wording, local voice) |
| Voice fails mid-demo | The reply appears as text automatically; keep talking, or switch "Voice" off |
| Avatar does not load | The consultation continues voice-only; reload once between consultations |
| Microphone misbehaves in a loud room | Type the questions; everything else is identical |
| Everything fails | Play the backup recording |

Record the backup video the evening before, with exactly this script, both personalities.
