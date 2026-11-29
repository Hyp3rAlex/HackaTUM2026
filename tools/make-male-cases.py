#!/usr/bin/env python3
"""Derives three male patients from the chest-pain case (Klaus Becker): the same medical history
(facts, rules, topics unchanged), a different person and personality each, one per difficulty.
Run from the repository root: python3 tools/make-male-cases.py"""
import copy, json

SRC = "cases/chest-pain-01.json"
PEOPLE = [
    dict(suffix="b-marek", name="Marek Nowak", age=52, wife="Ewa", household="married to Ewa, two adult children", occupation="city bus driver, works out of the depot (as in the source case)",
         persona="worrier_marek", from_persona="anxious", label="The worrier", difficulty="easy",
         description="Open and worried, talks a lot and asks whether it is serious. Practise structuring the conversation and giving honest reassurance.",
         start=dict(trust=0.5, anxiety=0.75, openness=0.6),
         voice=dict(local="am_michael", realtime="echo", style="Man in his early fifties, a little fast and hesitant, trailing off, audibly worried, a slight Polish accent", speed=1.08)),
    dict(suffix="c-stefan", name="Stefan Brandt", age=58, wife="Karin", household="married to Karin, two adult children", occupation="city bus driver, works out of the depot (as in the source case)",
         persona="plain_stefan", from_persona=None, label="The matter-of-fact one", difficulty="medium",
         description="Calm and brief, answers what he is asked and nothing more. Practise open questions and following up instead of moving on.",
         start=dict(trust=0.4, anxiety=0.45, openness=0.42),
         voice=dict(local="am_fenrir", realtime="ash", style="Man in his late fifties, even, unhurried and plain-spoken, neither worried nor joking", speed=1.0)),
    dict(suffix="d-viktor", name="Viktor Hartmann", age=63, wife="Helga", household="married to Helga, two adult children", occupation="city bus driver, works out of the depot (as in the source case)",
         persona="downplayer_viktor", from_persona="downplayer", label="The downplayer", difficulty="hard",
         description="Dry humour, plays everything down and jokes instead of admitting fear. Practise building trust and asking about worries directly.",
         start=dict(trust=0.3, anxiety=0.3, openness=0.28),
         voice=dict(local="bm_george", realtime="onyx", style="Man in his early sixties, calm, slightly gruff and dry, short sentences, unhurried", speed=0.95)),
]

def rekey(node, person):
    """Persona-keyed wording: keep the default, and the source persona's lines under the new id."""
    if isinstance(node, list):
        return [rekey(x, person) for x in node]
    if not isinstance(node, dict):
        return node.replace("Sabine", person["wife"]) if isinstance(node, str) else node
    if "anxious" in node or "downplayer" in node:
        out = {}
        if "default" in node:
            out["default"] = rekey(node["default"], person)
        source = person["from_persona"]
        if source and source in node:
            out[person["persona"]] = rekey(node[source], person)
        elif "default" not in node:
            # no neutral wording authored: the calmer of the two fits a plain speaker
            out["default"] = rekey(node.get("downplayer", node.get("anxious")), person)
        for key, value in node.items():
            if key not in ("default", "anxious", "downplayer"):
                out[key] = rekey(value, person)
        return out
    return {key: rekey(value, person) for key, value in node.items()}

source = json.load(open(SRC))
for person in PEOPLE:
    case = copy.deepcopy(source)
    personas = case["interview"]["personas"]
    template = next(p for p in personas if p["id"] == (person["from_persona"] or "downplayer"))
    case["interview"]["personas"] = []
    case = rekey(case, person)
    persona = rekey(copy.deepcopy(template), person)
    persona.update(id=person["persona"], label=person["label"], description=person["description"], difficulty=person["difficulty"], start=person["start"], voice=person["voice"])
    if person["from_persona"] is None:
        # A plain speaker: no extra sensitivity to how he is treated, and a neutral first line.
        persona["multipliers"] = {}
        persona["openingLine"] = "Morning. I've had a tightness in my chest a few times now. Thought I'd better get it looked at."
    case["interview"]["personas"] = [persona]
    case["listed"] = True
    case["historyId"] = "chest-pain-01"
    clinical = case["clinical"]
    clinical["caseId"] = "chest-pain-01" + person["suffix"]
    clinical["displayTitle"] = f"{person['name']}, {person['age']} — first visit to the practice"
    clinical["patient"].update(name=person["name"], age=person["age"], occupation=person["occupation"], household=person["household"])
    ordered = {"listed": case["listed"], "historyId": case["historyId"], "clinical": clinical, "interview": case["interview"]}
    path = f"cases/chest-pain-01{person['suffix']}.json"
    json.dump(ordered, open(path, "w"), indent=2, ensure_ascii=False)
    open(path, "a").write("\n")
    print("wrote", path)
