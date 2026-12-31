"""Build app/data.js and app/img from data/questions.json (official) and data/dockiay.json.
Run: python tools/build.py"""
import json, shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA, APP = ROOT / "data", ROOT / "app"


def load(name):
    return json.loads((DATA / name).read_text(encoding="utf-8"))


out = []
for name, official in (("questions.json", True), ("dockiay.json", False)):
    for q in load(name):
        source = f"{q['source']} (DGT)" if official else q["source"]
        out.append({"id": q["id"], "official": official, "q": q["q"], "options": q["options"],
                    "answer": q["answer"], "img": q["img"], "credit": q.get("credit"),
                    "explanation": q.get("explanation"), "source": source})

assert len({q["id"] for q in out}) == len(out), "duplicate ids"
assert all(len(q["options"]) == 3 and 0 <= q["answer"] < 3 for q in out)
missing = [q["img"] for q in out if q["img"] and not (DATA / q["img"]).exists()]
assert not missing, f"missing images: {missing[:5]}"

(APP / "data.js").write_text("const QUESTIONS = " + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n",
                             encoding="utf-8")
shutil.rmtree(APP / "img", ignore_errors=True)
for q in out:
    if q["img"]:
        (APP / q["img"]).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(DATA / q["img"], APP / q["img"])

for label, official in (("official", True), ("unofficial", False)):
    qs = [q for q in out if q["official"] == official]
    longest = sum(len(q["options"][q["answer"]]) >= max(map(len, q["options"])) for q in qs) / len(qs)
    print(f"{label}: {len(qs)} questions, correct option is the longest in {longest:.0%}")
