#!/usr/bin/env node
/**
 * Writes cases/breathless-primock-01.json: Viktor Hartmann, 63, adapted from PriMock57
 * day1_consultation06 (CC BY 4.0). The medical facts follow the source transcript and the
 * clinician's note and each one names where it comes from. Name, age, personality, wording and
 * emotion rules are authored for Sentia.
 *
 *   node tools/make-viktor-case.mjs
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = 'PriMock57 day1_consultation06';
const src = (reference) => ({ system: 'primock57', reference: `${SRC}: ${reference}` });
const fact = (id, category, statement, reference, polarity = 'positive') => ({ id, category, statement, polarity, source: src(reference) });

const facts = [
  fact('pc_breathless', 'presenting_complaint', 'Shortness of breath', 'transcript "I\'ve been, quite short of breath lately"; note "hx of SOB"'),
  fact('pc_onset', 'presenting_complaint', 'Slowly worse over about two weeks, troublesome in the last few days', 'transcript "slowly getting worse over the last couple of weeks", "become quite troublesome, in the last few days"; note "worsening over the past 2/7"'),
  fact('pc_exertion', 'presenting_complaint', 'Breathless on minimal exertion: has to sit down on the walk to the shops and gets breathless about the house', 'transcript "normally I can walk to the shops ... now I\'m having to sort of sit down and catch my breath", "a bit breathless, just about the house"; note "SOB on minimal exertion"'),
  fact('pc_rest', 'presenting_complaint', 'Not short of breath at rest', 'note "nil SOB at rest"', 'negative'),
  fact('assoc_cough', 'associated_symptoms', 'Dry cough, not troublesome', 'transcript "a bit of a dry cough, but it\'s not too troublesome"; note "Assoc cough - mainly dry"'),
  fact('assoc_ankles', 'associated_symptoms', 'Both ankles swollen for the last few days', 'transcript "my ankles have got a bit bigger", "both ankles", "the last few days"; note "ankle odema bilaterally over past few days extending to shins"'),
  fact('assoc_ankles_before', 'associated_symptoms', 'Ankles also swelled the last time the heart failure was a problem', 'transcript "my ankles did swell up a bit last time, the heart failure was a problem"'),
  fact('assoc_chest_pain', 'associated_symptoms', 'No chest pain', 'transcript "No pain in my chest"; note "No chest pain/palpitations"', 'negative'),
  fact('assoc_palpitations', 'associated_symptoms', 'No palpitations', 'transcript doctor "palpitations or skipped heartbeat?" patient "No, not really"; note "No chest pain/palpitations"', 'negative'),
  fact('assoc_fever', 'associated_symptoms', 'No fever', 'transcript doctor "any temperatures or fevers?" patient "no"; note "No fevers"', 'negative'),
  fact('assoc_rundown', 'associated_symptoms', 'Feels a little run-down, otherwise as normal', 'transcript "I\'m feeling a little run-down, um, but otherwise, otherwise pretty normal"'),
  fact('assoc_appetite', 'associated_symptoms', 'Eating and drinking normally', 'transcript doctor "Are you eating and drinking OK?" patient "that\'s fine"', 'negative'),
  fact('assoc_urine', 'associated_symptoms', 'Passes a lot of urine since starting his tablets; no other urinary problem', 'transcript "I usually pee a lot, ever since the drugs"; note "Urinary - Polyuria, nil else"'),
  fact('pmh_hf', 'past_history', 'Known heart failure, diagnosed some time ago; was breathless then and improved on medication', 'transcript "I\'ve got um, heart failure", "I was told that, uh, a while ago", "put on some medicine that ... helped"; note "Diagnosed with heart failure previously and currently on diuretics"'),
  fact('pmh_mi', 'past_history', 'A "small heart attack" about five years ago: chest pain, a few days in hospital, told it was more than angina, well since', 'transcript "they called it like a small heart attack", "About, five years ago", "it was like, more than angina", "only had to stay in hospital for a few days", "I\'ve been OK since then"; note "?unstable angina"'),
  fact('pmh_other', 'past_history', 'No other medical problems', 'transcript doctor "any other problems I should be aware of?" patient "no, I think I\'m otherwise, I\'m OK"', 'negative'),
  fact('med_furosemide', 'medication', 'Furosemide once a day; he does not remember the dose', 'transcript "I take something called Furosemide", "I can\'t remember ... I have to check", doctor "rather than one tablet a day"; note "DH: furosemide"'),
  fact('med_others', 'medication', 'Also takes aspirin, bisoprolol and simvastatin', 'transcript "I take Aspirin", "And uh, Bisoprolol"; note "DH: furosemide, aspirin, bisoprolol, simvastatin" (simvastatin is in the note only; the transcript is unclear at that point)'),
  fact('allergy', 'allergy', 'No known drug allergies', 'transcript "no, no allergies"; note "NKDA"', 'negative'),
  fact('fh_father', 'family_history', 'Father died of a heart attack in his early sixties', 'transcript "my father died of a, uh, of a heart attack", "he was, um, early sixties"; note "father died of MI early 60s"'),
  fact('fh_mother', 'family_history', 'Mother has osteoporosis and is still alive', 'transcript "my mother had osteoporosis", "she\'s still living"; note "mother - osteoporosis"'),
  fact('sh_home', 'social_history', 'Lives alone with two cats', 'transcript "I live on my own. Well, I got two cats", "Polly and Tim"; note "lives alone, 2 cats"'),
  fact('sh_work', 'social_history', 'Works part-time as a lorry driver, day shifts only; finds the work exhausting', 'transcript "I work part-time as, a, uh, lorry driver", "when I\'m working it\'s pretty exhausting", "I only take shifts during the day"; note "works part time as a lorry driver"'),
  fact('sh_smoking', 'social_history', 'Ex-smoker: about a pack a day for 25 years', 'transcript "Not any more", "about a pack a day", "good twenty five years"; note "Ex-smoker - a pack/d for 25 years"'),
  fact('sh_alcohol', 'social_history', 'Does not drink alcohol', 'transcript "I don\'t drink alcohol"; note "No etOH"', 'negative'),
  fact('sh_exercise', 'social_history', 'Walks to the shops about once a day; no other exercise', 'transcript "I try and walk to the shops, at least once a day", "that\'s about it"'),
  fact('ice_idea', 'ideas_concerns_expectations', 'Thinks his heart failure is getting worse', 'transcript "I\'m a bit worried it\'s just getting worse"'),
  fact('ice_work', 'ideas_concerns_expectations', 'Afraid that if he gets sicker he will not be able to work', 'transcript "I\'m a bit worried, that if I get sick ... I won\'t be able to work properly"'),
];

const topic = (key, label, cues, expands = [], extra = {}) => ({ key, label, cues, expands, ...extra });
const topics = [
  topic('connection', 'The video connection', ['hear me', 'see me', 'connection', 'audio', 'camera']),
  topic('chief_complaint', 'Reason for the call', ['what brings you', 'what brought you', 'how can i help', 'what can i do for you', "what's the problem", 'what is the problem', "what's going on", 'what is going on', "what's wrong", 'what is wrong', "what's been happening", 'why are you calling', 'why did you call', 'what seems to be', "what's troubling", 'the reason for', 'about your breathing', 'about the breathing', 'about the breathlessness', 'tell me about it'], ['onset', 'exertion', 'ankles', 'cough']),
  topic('onset', 'When it started', ['when did', 'how long', 'since when', 'start', 'started', 'begin', 'began', 'came on', 'come on', 'sudden', 'suddenly', 'gradual', 'how quickly', 'getting worse', 'got worse'], ['exertion']),
  topic('exertion', 'What brings it on', ['how far', 'walk', 'walking', 'stairs', 'exert', 'exertion', 'activity', 'active', 'what brings it on', 'brings it on', 'when do you get', 'when does it happen', 'doing things', 'around the house', 'about the house', 'makes it worse', 'make it worse', 'how bad', 'how breathless'], ['rest']),
  topic('rest', 'Breathing at rest', ['at rest', 'resting', 'sitting', 'sitting down', 'sitting still', 'doing nothing', 'right now', 'at the moment'], []),
  topic('cough', 'Cough', ['cough', 'coughing', 'phlegm', 'sputum', 'bringing anything up'], []),
  topic('ankles', 'Swelling', ['ankle', 'ankles', 'swelling', 'swollen', 'swell', 'legs', 'feet', 'shoes', 'puffy', 'fluid'], ['ankles_before']),
  topic('ankles_before', 'Swelling before', ['swollen before', 'swelling before', 'happened before', 'had this before', 'had that before', 'last time', 'in the past', 'previously'], []),
  topic('chest_pain', 'Chest pain', ['chest pain', 'pain in your chest', 'pain in the chest', 'chest hurt', 'tightness', 'tight chest', 'any pain'], []),
  topic('palpitations', 'Heartbeat', ['palpitation', 'palpitations', 'heartbeat', 'heart beat', 'racing', 'fluttering', 'skipped', 'pounding'], []),
  topic('fever', 'Fever', ['fever', 'temperature', 'feverish', 'chills', 'shivering'], []),
  topic('wellbeing', 'General health', ['how are you feeling', 'how do you feel', 'in yourself', 'generally', 'general health', 'tired', 'tiredness', 'energy', 'weak', 'lethargic', 'run down', 'run-down', 'how have you been'], ['appetite']),
  topic('appetite', 'Eating and drinking', ['appetite', 'eating', 'eat ', 'hungry', 'off your food'], []),
  topic('urine', 'Passing water', ['urine', 'pee', 'peeing', 'waterworks', 'passing water', 'toilet', 'wee'], []),
  topic('pmh', 'Past medical history', ['medical history', 'medical problems', 'medical conditions', 'health problems', 'other conditions', 'other problems', 'diagnosed with', 'your heart', 'heart condition', 'heart problem', 'heart problems', 'heart failure', 'past history'], ['heart_attack']),
  topic('heart_attack', 'Earlier heart trouble', ['heart attack', 'angina', 'in hospital', 'hospital', 'admitted', 'five years ago', 'the scare'], []),
  topic('medication', 'Medication', ['medication', 'medications', 'medicine', 'medicines', 'tablet', 'tablets', 'pills', 'taking anything', 'prescribed', 'prescription', 'water tablet', 'water tablets', 'dose', 'which ones'], []),
  topic('allergy', 'Allergies', ['allergy', 'allergies', 'allergic', 'react to'], []),
  topic('family_history', 'Family history', ['family', 'mother', 'mum', 'father', 'dad', 'parents', 'sister', 'brother', 'siblings', 'run in', 'runs in', 'relatives', 'inherited'], []),
  topic('home', 'Home and support', ['live with', 'living with', 'at home', 'anyone with you', 'alone', 'on your own', 'partner', 'wife', 'married', 'home situation', 'someone with', 'who lives', 'cats', 'pets'], []),
  topic('occupation', 'Work', ['for work', 'do you work', 'are you working', 'still working', 'what do you do', 'what job', 'occupation', 'for a living', 'employed', 'retired', 'shifts', 'lorry'], []),
  topic('smoking', 'Smoking', ['smoke', 'smoking', 'smoker', 'cigarette', 'cigarettes', 'tobacco', 'vape', 'vaping'], []),
  topic('alcohol', 'Alcohol', ['alcohol', 'wine', 'beer', 'units'], [], { ambiguousCues: { cues: ['drink', 'drinking'], unless: ['water', 'fluid', 'eating and', 'tea', 'coffee'] } }),
  topic('exercise', 'Exercise', ['exercise', 'sport', 'gym', 'keep fit', 'active lifestyle', 'physical activity'], []),
  topic('concern', 'His worries', ['worried about', 'worry about', 'your worry', 'any worry', 'what worries', 'worrying you', 'concerns', 'your concern', 'any concern', 'scared', 'afraid', 'frightened', 'what do you think it is', 'what do you think is going on', 'what do you think might', 'any ideas', 'your thoughts', 'what are you worried', 'fear', 'worst', 'most worried', 'on your mind', 'frightens you', 'scares you'], []),
  topic('work_worry', 'What it means for him', ['affect your work', 'affecting your work', 'mean for your work', 'mean for your job', 'able to work', 'keep working', 'manage at work', 'cope at work', 'impact on', 'what would it mean', 'what does this mean for you', 'day to day life', 'worried about work', 'worry about work', 'your licence', 'your living', 'anything else worrying', 'anything else on your mind', 'other worries', 'any other worries', 'what else worries'], []),
  topic('expectations', 'What he hopes for', ['hoping', 'hope', 'expect', 'expecting', 'what would you like', 'what do you want', 'looking for today', 'from today', 'from this call'], []),
  topic('sleep', 'Sleep', ['sleep', 'sleeping', 'at night', 'night', 'pillows', 'lie flat', 'lying flat', 'lying down', 'wake up', 'waking'], []),
  topic('weight', 'Weight', ['weight', 'weigh', 'scales', 'heavier'], []),
  topic('hobbies', 'Outside work', ['hobbies', 'free time', 'spare time', 'for fun', 'relax'], []),
  topic('farewell', 'Goodbye', ['goodbye', 'bye', 'take care', 'see you', 'all the best'], []),
];

const d = (text) => ({ default: text });
const rule = (factId, topicKeys, layText, repeatText, extra = {}) => ({ factId, topics: topicKeys, mode: 'on_question', lay: d(layText), leakTerms: [], repeat: d(repeatText), ...extra });
const rules = [
  rule('pc_breathless', ['chief_complaint'], "I've been getting short of breath. More than I'd like.", 'The breathing. Short of breath. Like I said.'),
  rule('pc_onset', ['onset'], "It's crept up on me. Couple of weeks, I'd say. The last few days it's been a proper nuisance.", 'A couple of weeks. Worse these last few days.'),
  rule('pc_exertion', ['exertion'], "I can normally walk to the shops, no bother. Now I have to sit down halfway and get my breath back. Even pottering about the house does it.", 'The walk to the shops. I have to stop and sit. And about the house now, too.', { vague: d("I get a bit puffed, that's all. Slows me down some.") }),
  rule('pc_rest', ['rest'], "No. Sat still like this, I'm all right.", "No. Sitting still I'm fine."),
  rule('assoc_cough', ['cough'], "A bit of a dry cough. It doesn't bother me much.", 'A dry cough. Nothing much.'),
  rule('assoc_ankles', ['ankles'], "Both ankles have swollen up. These last few days. It's a bit embarrassing, to be honest.", 'Both ankles. Swollen, the last few days.', { vague: d("My ankles have got a bit bigger. That's about it.") }),
  rule('assoc_ankles_before', ['ankles_before'], 'They did swell up a bit last time. When the heart was playing up.', 'Last time the heart was a problem, yes.'),
  rule('assoc_chest_pain', ['chest_pain'], 'No. No pain in my chest.', 'No chest pain. No.'),
  rule('assoc_palpitations', ['palpitations'], 'No, not really.', 'No. Not that.'),
  rule('assoc_fever', ['fever'], 'No. No temperature.', 'No fever.'),
  rule('assoc_rundown', ['wellbeing'], "A bit run-down, I suppose. Otherwise I'm much the same as ever.", 'Run-down. Otherwise normal.'),
  rule('assoc_appetite', ['appetite'], "That's fine. I eat my dinner.", 'Eating fine.'),
  rule('assoc_urine', ['urine'], "I go a lot. Have done ever since they put me on the tablets. Otherwise no trouble.", 'A lot, since the tablets. Nothing else.'),
  rule('pmh_hf', ['pmh'], "I've got heart failure. They told me a while back. I was short of breath then as well, and the tablets sorted it.", 'Heart failure. Told me a while ago.'),
  rule('pmh_mi', ['heart_attack'], "About five years ago. They called it a small heart attack. I had pain in my chest and they kept me in a few days. More than angina, they said. I've been all right since.", 'A small heart attack, five years back. A few days in hospital.', { vague: d('I had a bit of a scare some years back. I got over it.') }),
  rule('pmh_other', ['pmh'], "Otherwise, no. I'm all right.", 'Nothing else.'),
  rule('med_furosemide', ['medication'], "Something called furosemide. One a day. Don't ask me the strength, I'd have to look at the box.", 'Furosemide. One a day.'),
  rule('med_others', ['medication'], 'Then aspirin. Bisoprolol. And one for the cholesterol, simvastatin I think it says.', 'Aspirin, bisoprolol and the cholesterol one.'),
  rule('allergy', ['allergy'], 'No. No allergies.', 'No allergies.'),
  rule('fh_father', ['family_history'], 'My father died of a heart attack. Early sixties, he was.', 'My father. Heart attack, early sixties.'),
  rule('fh_mother', ['family_history'], "My mother's got brittle bones. Osteoporosis. She's still going.", "My mother, the bones. She's still with us."),
  rule('sh_home', ['home'], "I live on my own. Well. I've got two cats. Polly and Tim. They're my family.", 'On my own. With the two cats.'),
  rule('sh_work', ['occupation'], "I drive a lorry. Part-time now. Days only, I don't like nights. It takes it out of me when I'm on.", 'Lorry driver. Part-time, days.'),
  rule('sh_smoking', ['smoking'], 'Not any more. I used to. About a pack a day, for a good twenty-five years.', 'I gave up. A pack a day for twenty-five years, before that.', { onlyWhenAsked: true }),
  rule('sh_alcohol', ['alcohol'], "I don't drink.", "No. I don't drink.", { onlyWhenAsked: true }),
  rule('sh_exercise', ['exercise'], "I walk to the shops. Once a day, I try. That's about it. I don't go running like I did when I was young.", 'The walk to the shops. Once a day.', { onlyWhenAsked: true }),
  { factId: 'ice_idea', topics: ['concern'], mode: 'needs_trust', minTrust: 0.5, lay: d("If you want it straight: I think the heart's getting worse. That's what's on my mind."), repeat: d("That the heart's getting worse. I said."), deflection: d("I'd sooner hear what you make of it."), leakTerms: ['getting worse', 'heart is getting', "heart's getting"] },
  { factId: 'ice_work', topics: ['work_worry'], mode: 'needs_trust', minTrust: 0.62, lay: d("All right. If I get any sicker I can't do the job. And then what? That's what keeps me up."), repeat: d("The job. If I can't do it. That's the worry."), deflection: d("Let's just get the breathing sorted."), leakTerms: ["can't do the job", 'not be able to work', 'lose my job', 'losing my job', 'off the road'] },
];

const biography = [
  { id: 'bio_connection', topics: ['connection'], lay: d('Yes. I can hear you.') },
  { id: 'bio_sleep', topics: ['sleep'], lay: d("I sleep when I sleep. I've not been keeping notes on it.") },
  { id: 'bio_weight', topics: ['weight'], lay: d("Couldn't tell you. I don't own any scales.") },
  { id: 'bio_expectations', topics: ['expectations'], lay: d("I'd like to get to the shops without stopping. That'd do me.") },
  { id: 'bio_hobbies', topics: ['hobbies'], lay: d('The cats keep me busy. And the radio.') },
  { id: 'bio_farewell', topics: ['farewell'], lay: d('Right you are. Thank you, doctor.') },
];

const persona = {
  id: 'stoic',
  label: 'The stoic',
  description: 'Proud and self-reliant, plays his symptoms down and is embarrassed to need help. Practise patient open questions, normalising, and asking about work and worries directly.',
  difficulty: 'hard',
  start: { trust: 0.32, anxiety: 0.42, openness: 0.3 },
  multipliers: {
    greeting: { trust: 1.2 },
    empathy: { trust: 1.4, openness: 1.2 },
    open_question: { trust: 1.2, openness: 1.4 },
    summarising: { trust: 1.6 },
    reassurance: { trust: 0.6, anxiety: 0.7 },
    jargon: { trust: 1.6 },
    interruption: { trust: 1.6, openness: 1.4 },
    leading_question: { trust: 1.4 },
    dismissive: { trust: 1.6, openness: 1.6 },
  },
  voice: { local: 'bm_george', realtime: 'onyx', style: 'Man in his early sixties, low and unhurried, a little gruff, short plain sentences with pauses, slightly short of breath; warmer and quieter when he talks about his cats or admits a worry', speed: 0.95 },
  profile: "Viktor Hartmann, 63. Drives a lorry part-time, days only, and lives on his own with two cats, Polly and Tim. He has looked after himself all his life and does not like fuss or being a burden. He calls symptoms a nuisance, uses understatement and dry remarks, and answers exactly what he is asked, no more. He is embarrassed about needing help and about his swollen ankles. Underneath he is uneasy, but he will not say so to someone who rushes him or talks over him. When a doctor is patient, treats him as a capable man, and asks plainly about his work and what is on his mind, he becomes direct and honest, even grateful in a gruff way. When he is talked down to, hurried or buried in medical words, he goes quiet, gives one-word answers and says he should not have bothered anyone.",
  styleExamples: ["It's a nuisance, that's all.", "I don't like to make a fuss.", 'You tell me, doctor.', "Can't complain. Well. I can, but who'd listen.", "That's about the size of it.", "Fair enough. You've been straight with me.", 'The cats would notice if I was ill. They notice everything.'],
  openingLine: "Afternoon, doctor. I've been a bit short of breath lately. Thought I'd better mention it.",
  unknownReplies: ["Not that anyone's told me.", "I couldn't say, doctor.", "I don't know. Nobody's asked me that before."],
  clarifyReplies: ['How do you mean?', "You'll have to say that plainer.", 'Come again?'],
  injectionReplies: ["I don't follow you. I rang about my breathing.", "I drive a lorry, doctor. That's beyond me. Can we stick to the breathing?"],
  thinkingFillers: ['Mm.', 'Well...', 'Let me think.', 'Hm.'],
  acknowledgements: ['Right.', 'Fair enough.', 'Mm.', 'Go on, then.'],
  greetingReplies: ['Afternoon.', 'Hello, doctor.'],
  asides: [
    { when: 'trust_low', lines: ["I don't want to take up your time.", "It's probably nothing. I shouldn't have bothered you."] },
    { when: 'anxiety_high', lines: ["It's not like me, this.", "I don't mind telling you, I don't like it."] },
    { when: 'trust_high', lines: ["I appreciate you taking the time.", "You've been straight with me. I'll be straight with you."] },
  ],
};

const vipCase = {
  listed: true,
  historyId: 'breathless-primock-01',
  clinical: {
    schemaVersion: 1,
    caseId: 'breathless-primock-01',
    title: 'Worsening breathlessness and ankle swelling in a man with known heart failure',
    displayTitle: 'Viktor Hartmann, 63 — video consultation',
    language: 'en',
    setting: 'GP video consultation; the patient is at home',
    interviewDate: '2026-11-29',
    patient: { name: 'Viktor Hartmann', age: 63, sex: 'male', occupation: 'part-time lorry driver, day shifts (from the source)', household: 'lives alone with two cats (from the source)' },
    facts,
    attribution: 'Medical content adapted from PriMock57, consultation day1_consultation06 (Babylon Health; Papadopoulos Korfiatis et al., ACL 2022), licensed CC BY 4.0: https://github.com/babylonhealth/primock57. The source gives no age; the name, the age of 63, the personality, the wording and the emotion rules are authored for Sentia. Simvastatin is taken from the clinician\'s note only; the three medicines besides furosemide are kept as one fact so that he lists them in one breath.',
    instructorOnly: {
      expectedDiagnosis: "Exacerbation of known heart failure. Per the consulting clinician's note, PriMock57 day1_consultation06.",
      teachingPoints: [
        'Breathlessness on minimal exertion with new bilateral ankle swelling in a patient with known heart failure: the source clinician treated it as a flare-up.',
        'Plan in the source: furosemide increased from one to two tablets a day, blood tests (full blood count, kidney function; the note adds BNP), an echocardiogram, review in a week, and to call sooner with chest pain, palpitations, dizziness or worse breathlessness.',
        'He plays the symptoms down at first: the full picture of the exertion limit, the ankles and the earlier heart attack needs a follow-up question.',
        'Ideas and concerns: he thinks the heart failure is getting worse and fears he will not be able to work. He shares these only once he feels respected and listened to.',
        'Not asked in the source, so the patient cannot answer: sleeping flat and waking breathless at night, weight change, salt and fluid intake, and whether he takes his tablets every day.',
        'The source clinician reports chest, oxygen saturation and blood pressure as normal; nothing can be examined in this simulation.',
      ],
    },
    review: { status: 'draft' },
  },
  interview: {
    topics,
    rules,
    biography,
    personas: [persona],
    examinations: [],
    forbiddenTerms: ['exacerbation', 'decompensated', 'oedema', 'edema', 'dyspnoea', 'dyspnea', 'orthopnoea', 'orthopnea', 'myocardial infarction', 'nstemi', 'diuretic', 'ejection fraction', 'echocardiogram', 'polyuria', 'bilateral'],
  },
};

const target = join(dirname(fileURLToPath(import.meta.url)), '..', 'cases', 'breathless-primock-01.json');
writeFileSync(target, `${JSON.stringify(vipCase, null, 2)}\n`);
console.log(`wrote ${target}: ${facts.length} facts, ${rules.length} rules, ${topics.length} topics`);
