"""Recompute paired metrics from local experimental outputs, without any API calls."""

import json
import math
import random
import statistics
import sys
from pathlib import Path

root = Path(sys.argv[1])


def read(name):
    return json.loads((root / name).read_text())


def lines(name):
    return (
        [json.loads(row) for row in (root / name).read_text().splitlines()]
        if (root / name).exists()
        else []
    )


cases = read("cases.json")
quiz = read("ids.json")
confirm = read("holdout.json")
assert len(set(quiz + confirm)) == 600
actual = [x["label"] for x in cases]
names = ["rock", "tag", "lag", "station", "maniac", "expert"]
human = {k: read(k + ".local")["guesses"] for k in names}
human["checkFold"] = [
    next(a for a in c["options"] if a.lower() in ("check", "fold")) for c in cases
]


def correct(answers, ids):
    return [int(a == actual[k]) for k, a in zip(ids, answers, strict=True)]


def digits(ids, choices):
    return [
        cases[i]["options"][k]
        if type(k) is int and 0 <= k < len(cases[i]["options"])
        else None
        for i, k in zip(ids, choices, strict=True)
    ]


def summarize(ids, answers):
    scores = correct(answers, ids)
    return dict(
        correct=sum(scores),
        invalid=answers.count(None),
        stage=[
            sum(x for x, i in zip(scores, ids) if cases[i]["street"] == s)
            for s in range(4)
        ],
    )


def delta(xs, ys):
    n = len(xs)
    more = sum(a > b for a, b in zip(xs, ys))
    less = sum(a < b for a, b in zip(xs, ys))
    discord = more + less
    p = (
        min(
            1.0,
            2
            * sum(math.comb(discord, j) for j in range(min(more, less) + 1))
            / 2**discord,
        )
        if discord
        else 1.0
    )
    return dict(
        diff_pp=round(100 * (more - less) / n, 2),
        more=more,
        less=less,
        exact_p=round(p, 4),
    )


models = {}
for m in ["gpt-6.2-sol", "gpt-6.3-astra"]:
    y = read(m + "-quiz.json")
    models["codex/" + m] = digits(quiz, [y["q" + str(i + 1)] for i in range(len(quiz))])
for m in ["gpt-6.2-sol", "claude-sonnet-5-6"]:
    models["api/" + m] = digits(quiz, read(m + "-quiz.api")["choices"])
hold = digits(confirm, [j for x in lines("holdout.api") for j in x["choices"]])


def subset(k, ids):
    return [human[k][i] for i in ids]


full = {k: summarize(list(range(len(cases))), v) for k, v in human.items()}
for k in names:
    full[k]["family"] = read(k + ".local")["full"]["total"][3]
    full[k]["strictFamily"] = sum(
        ("raise" if t.lower() not in ("fold", "call", "check") else t.lower()) == a
        for a, t in zip(read(k + ".local")["raw"], actual)
    )
test = {
    k: summarize(quiz, a)
    for k, a in {**{k: subset(k, quiz) for k in human}, **models}.items()
}
extra = {
    k: summarize(confirm, a)
    for k, a in {**{k: subset(k, confirm) for k in human}, "api/sol": hold}.items()
}
diffs = {
    k: delta(correct(hold, confirm), correct(subset(k, confirm), confirm))
    for k in names
}
# Keep the five policies separate and also evaluate an equal-weight mixture.
mixed = [
    statistics.mean([int(human[k][i] == actual[i]) for k in names[:5]]) for i in confirm
]
changes = [a - b for a, b in zip(correct(hold, confirm), mixed)]


def interval(v, unit=100):
    rng = random.Random(1122)
    draws = sorted(sum(rng.choices(v, k=len(v))) * unit / len(v) for _ in range(10000))
    return [round(x, 3) for x in (statistics.mean(v) * unit, draws[249], draws[9749])]


for k in names:
    full[k]["forced_family_changes"] = sum(
        ("raise" if t.lower() not in ("fold", "call", "check") else t.lower()) != a
        for a, t in zip(read(k + ".local")["raw"], human[k])
    )
print(
    "quiz",
    json.dumps(
        dict(
            full=full,
            test=test,
            extra=extra,
            diffs=diffs,
            mixture_gap=interval(changes),
        )
    ),
)
if not (root / "extra/match.json").exists():
    sys.exit(0)
groups = []
usage = []
for folder, n in [("", 24), ("extra/", 72)]:
    data = read(folder + "match.json")
    if len(data["results"]) != n * 4:
        sys.exit(0)
    usage.extend(data["usage"])
    for j in range(n):
        block = [r for r in data["results"] if r["deal"] == j]
        assert len(block) == 4 and len(set(r["rotation"] for r in block)) == 4
        if not any(r.get("invalid") for r in block):
            groups.append(block)
games = sum(groups, [])
players = {}
for i, name in enumerate(data["names"]):
    returns = [statistics.mean(r["net"][i] for r in b) for b in groups]
    moves = [m for r in games for m in r["moves"] if m["actor"] == i]
    vpip = sum(
        any(
            m["actor"] == i
            and m["street"] == "preflop"
            and m["action"] in ("raise", "call")
            for m in r["moves"]
        )
        for r in games
    )
    pfr = sum(
        any(
            m["actor"] == i and m["street"] == "preflop" and m["action"] == "raise"
            for m in r["moves"]
        )
        for r in games
    )
    players[name] = dict(
        net=round(sum(returns) * 4, 2),
        bb100=interval(returns),
        vpip=vpip,
        pfr=pfr,
        actions=len(moves),
    )
    if i < 2:
        batches = [r for r in usage if r["model"] == name]
        duration = sorted(r["ms"] for r in batches)
        players[name].update(
            batches=len(batches),
            median_ms=statistics.median(duration),
            p95_ms=duration[math.ceil(0.95 * len(duration)) - 1],
            answers=sum(len(r["choices"]) for r in batches),
        )
t = [sum(sum(r["net"][:2]) for r in b) / 8 for b in groups]
big = max(range(len(t)), key=lambda i: abs(t[i]))
print(
    "play",
    json.dumps(
        dict(
            boards=len(groups),
            hands=len(games),
            players=players,
            per_model_bb100=interval(t),
            without_biggest=interval(t[:big] + t[big + 1 :]),
            positive_blocks=sum(v > 0 for v in t),
            ties=sum(v == 0 for v in t),
            cost=sum(r["input"] * 2 + r["output"] * 10 for r in usage) / 1e6,
        )
    ),
)
