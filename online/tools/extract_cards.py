"""Regenerate src/engine/cards.json and tile images from the tabletop PowerPoint files.
Usage: python3 tools/extract_cards.py   (run from the online/ folder; needs python-pptx and Pillow)"""
import io, json, re, sys
from collections import Counter
from pathlib import Path
from pptx import Presentation
from PIL import Image

HERE = Path(__file__).resolve().parent.parent
SRC = HERE.parent / "tabletop_1e"

def texts(path):
    out = []
    def walk(shapes):
        for s in shapes:
            if s.shape_type == 6:
                walk(s.shapes)
            elif s.has_text_frame and s.text_frame.text.strip():
                out.append(s.text_frame.text.strip())
    for sl in Presentation(str(path)).slides:
        walk(sl.shapes)
    return out

def slug(s):
    return re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_")

MATCH_TYPES = ["Derby Day", "Grudge Match", "Low Block", "Counter-Attack", "Possession", "Geigen-Press", "Dark Arts"]
ROMAN = {"I": 1, "II": 2, "III": 3, "IV": 4, "V": 5}
PRESTIGE_TIMING = ("After a Matchday", "During a Matchday", "During your Guild Management Phase", "Immediately after a Matchday Card is drawn")

master = texts(SRC / "CARDS - MASTER.pptx")
counts = Counter(re.sub(r"\s+", " ", t.split("\n")[0]).strip() for t in texts(SRC / "CARDS - PRINT.pptx"))
cards = {"stadiums": [], "players": [], "matchdays": [], "prestige": [], "investments": []}
seen = set()
section = None
for t in master:
    lines = [l.strip() for l in t.split("\n") if l.strip()]
    head = re.sub(r"\s+", " ", lines[0])
    if head in ("CRAFTING", "STADIUM", "PLAYER", "MATCHDAY", "PRESTIGE", "INVESTMENT"):
        section = head
        continue
    if head in seen or head == "Crafting Table":
        continue
    seen.add(head)
    n = counts.get(head, 1)
    if section == "STADIUM":
        res = re.search(r"Provides (\w+)", t).group(1).lower()
        cards["stadiums"].append({"id": slug(head), "name": head, "provides": res, "flavour": lines[1]})
    elif section == "PLAYER":
        m = re.match(r"(\d) Star: (.+)", head)
        inj = re.search(r"Injury (\d+) \((\d+)\)", t)
        matchups, rules = {}, []
        for l in lines[2:]:
            mm = re.match(r"([+-])(\d)D6 (.+)$", l)
            if mm and mm.group(3) in MATCH_TYPES:
                matchups[slug(mm.group(3))] = int(mm.group(2)) * (1 if mm.group(1) == "+" else -1)
            elif not l.startswith("Injury"):
                rules.append(l)
        cards["players"].append({"id": slug(m.group(2)), "name": m.group(2), "stars": int(m.group(1)),
            "injury": int(inj.group(1)), "critical": int(inj.group(2)), "matchups": matchups,
            "rules": rules, "flavour": lines[1], "count": n})
    elif section == "MATCHDAY":
        m = re.match(r"(.+), (I|II|III|IV|V) \((Home|Away)\)", head)
        body = lines[1]
        # the rule text is everything after the flavour paragraph's first rule sentence
        rule = ""
        for key in ("If you win", "If you lose", "When a Player rolls", "For each 1"):
            i = body.find(key)
            if i >= 0:
                rule = body[i:]
                break
        cards["matchdays"].append({"id": slug(head), "name": head, "type": slug(m.group(1)), "typeName": m.group(1),
            "tier": ROMAN[m.group(2)], "venue": m.group(3).lower(),
            "win": int(re.search(r"Win Rating: (\d+)", t).group(1)), "draw": int(re.search(r"Draw Rating: (\d+)", t).group(1)),
            "rule": rule, "flavour": body[: len(body) - len(rule)].strip(), "count": n})
    elif section == "PRESTIGE":
        timing = lines[1].rstrip(":").strip()
        assert timing in PRESTIGE_TIMING, timing
        cards["prestige"].append({"id": slug(head), "name": head, "timing": timing, "text": " ".join(lines[2:]), "count": n})
    elif section == "INVESTMENT":
        text = " ".join(l for l in lines[1:] if l != "One-time use.")
        cards["investments"].append({"id": slug(head), "name": re.sub(r"\s+", " ", head), "text": text,
            "oneTime": "One-time use." in lines, "count": n})

(HERE / "src/engine/cards.json").write_text(json.dumps(cards, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
print({k: (len(v), sum(c.get("count", 1) for c in v)) for k, v in cards.items()})

# tile art
names = {"cf6085": "metropolis", "99942e": "market", "c288ca": "village", "7b1262": "water"}
done = set()
for sl in Presentation(str(SRC / "MAP TILES.pptx")).slides:
    for s in sl.shapes:
        if s.shape_type == 13 and s.image.sha1[:6] in names and s.image.sha1 not in done:
            done.add(s.image.sha1)
            im = Image.open(io.BytesIO(s.image.blob)).convert("RGBA")
            box = im.getbbox()
            if box:
                im = im.crop(box)
            im.thumbnail((360, 420))
            im.save(HERE / "client/public/tiles" / f"{names[s.image.sha1[:6]]}.webp", quality=80)
            print(names[s.image.sha1[:6]], im.size)
