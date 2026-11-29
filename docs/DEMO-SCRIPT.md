# Demo script — Sentia (3 minutes)

**The story:** two women, the same medical history. We ask both the same question. One answers, the
other does not — until the student shows that they listened.

**Two people:** the **speaker** talks to the jury, the **student** talks to the patient and clicks.
The speaker talks only *between* the patient's answers. The clicks happen *while* she speaks, so
nothing stands still.

Replies are the mock-mode ones, produced by running exactly these questions. Live wording varies;
the facts do not.

## Before you go on stage

1. `npm run dev` (live), <http://localhost:5173> in Chrome, sound tested, badge says **Live**.
2. Talk briefly to Elena and to Daniela once, so voices and faces are warm.
3. Go back to **Practice**, with the patient cards on screen. Backup recording in another window.

## 0:00 — Opening (15 s)

> **Speaker:** "In medicine, the right question is not enough. You also have to ask it in a way that
> makes people want to answer. But students rarely get to practise that. So we built Sentia."

## 0:15 — Meet the patients (10 s)

> **Speaker:** "These are our patients. Elena, Lucia and Daniela have exactly the same illness — but
> they are three very different people. Let's meet Elena first."

*Student: Elena → Start consultation.*

## 0:25 — Elena, easy (25 s)

| Student says | Elena answers |
|---|---|
| "Hello Elena, I'm Sam, one of the medical students. What brought you here today?" | "Um, so, I have a really, really strong headache. I don't know what is happening, and I'm quite concerned." |
| **"I can imagine that is frightening. What worries you most?"** | "Well, I'm a little bit hypochondriac. So I feel this could be some kind of brain tumour or something. Or maybe a stroke. You hear so many stories." |

> **Speaker:** "One kind sentence, and she tells us her biggest fear. Now Daniela: same illness, same question."

*Student: End consultation → Practice → Daniela → Start consultation.*

## 0:50 — Daniela, hard (80 s)

| Student says | Daniela answers | Student does while she speaks |
|---|---|---|
| "Hello Daniela, I'm Sam, one of the medical students. What brought you here today?" | "A really bad headache. And I'd like to know what's going on." | — |
| **"I can imagine that is frightening. What worries you most?"** | "I just want to know what it is. That's all." | — |

> **Speaker:** "Same question, no answer. She doesn't trust us yet. So let's slow down and listen."

| Student says | Daniela answers | Student does while she speaks |
|---|---|---|
| "I understand. I want to help you find out. Can you show me where it hurts?" | *(hand to the left side of her head)* "The left side. Only the left side. Why, does that mean something?" | Nothing: **let the jury see the gesture.** Then **Symptoms** → Head & neck → Left side → Aching → **Document** |
| "Thank you for telling me. Take your time. Have you noticed anything with your vision?" | "My vision is blurred. There are these zigzag lines. It's a little better now, but it's still there. That's the part that really bothers me." | **Notes** → double-click the board → type "blurred, zigzag" |

> **Speaker** *(while the student clicks)*: "She shows us where it hurts, and Sam marks it on the body
> map and takes notes, just like in a real consultation."

| Student says | Daniela answers | Student does while she speaks |
|---|---|---|
| "So, to sum up: the pain is on the left side of your head and your vision is blurred. Is that right?" | "Blurred, with zigzag lines. A bit better now, but still there." | Back to **Transcript** |
| **"I can imagine that is frightening. What worries you most?"** | "Fine. Honestly? I keep thinking it's a brain tumour. Or a stroke. Everything I read online points to something bad." | Nothing: let it land |

> **Speaker:** "There it is. The same fear as Elena. But this time, Sam had to earn it."

If she still dodges, ask once more after "You're right to want answers, and I'm taking this
seriously." If that fails too: "She still makes us work for it. That's why she is marked hard."

*Student: End consultation.*

## 2:10 — After the consultation (30 s)

*Student scrolls slowly, pointing with the mouse at each thing the speaker names.*

| On screen | Speaker says |
|---|---|
| The number tiles | "Now the part you never get in real life: honest feedback. What you found, and how you asked." |
| "Her worries", marked **Shared once trusted** | "Here is the fear, with a badge: she only told us because we earned her trust." |
| "Still open" topics | "It shows what we forgot to ask, but not the answers, so you can try again." |
| **Emotional development** on the right | "This is her trust over the conversation. You can see when it turned." |
| **Your notes** and **Symptoms you documented** | "And Sam's notes and the marked symptom are here too, all downloadable." |

## 2:40 — Why you can trust it (12 s)

> **Speaker:** "The AI never decides the medicine. Cases come from published consultations, rules
> decide what may be told, and every reply is checked before it is spoken."

## 2:52 — Close (8 s)

> **Speaker:** "Six patients, any time, and as many tries as you need. Sentia: practise medicine,
> understand people."

## Running late? Cut in this order

1. The note about the vision (saves about 5 s); mark only the symptom.
2. In the feedback: show only the badge, the trust curve and the documented symptom (about 10 s).
3. Elena's first question: start with "Hello Elena. I can imagine this is frightening. What worries
   you most?" — **untested, rehearse it first** (about 10 s).

Never cut Daniela's first refusal or the summary question: the first is the demo, the second earns her trust.

## Questions the jury may ask

| Question | Answer |
|---|---|
| Where do the cases come from? | PriMock57, published mock GP consultations (CC BY 4.0). Every fact names its source; added answers are marked "authored". They still need medical review. |
| Can the AI invent a symptom? | It only gets facts the engine released. Replies are checked for locked facts, forbidden terms and invented numbers; if a check fails, the prewritten line is used. Subtle changes of wording are why medical review is still needed. |
| Did you test it? | 100 scripted interviews each with Elena, Lucia, Daniela, Ben and Viktor, without the language model: no rule violations. Plus 451 unit tests and 37 browser tests. |
| What if there is no internet? | Mock mode: the same engine, prewritten replies, local voice. |
| What does the student get? | Facts found, topics still open, communication, coaching tips, the mood over time, their notes and documented symptoms, as a page, PDF or CSV. |
| Is the exam fair? | It is a mock exam. Candidates may get different personalities; the instructor sees which one. |
| What does the teacher see? | An instructor view (button at the top right of the consultation): trust turn by turn, which facts were told, which were locked and why. Plus exam results. |
| What comes next? | Medical review, comparing personalities across patients, a random patient in exams, and a generator that puts new people on a checked medical case. |

## If something goes wrong

| Problem | Do this |
|---------|---------|
| Voice or microphone fails | Type the questions; replies appear as text |
| Reply takes too long | The speaker explains the trust rules meanwhile |
| Network is down | Restart with `VIP_LLM=off npm run dev` before the pitch; during it, play the recording |
| Avatar does not load | Keep going voice-only |
