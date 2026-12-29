"""Convert the fixed public PokerBench split. Never emit unrevealed streets."""

import ast
import csv
import hashlib
import json
import random
import sys
import re
from pathlib import Path

root = Path(sys.argv[1])
files = {
    "preflop_1k": "38710b92bbefbaa881c8b16e0d617152dc3606866ed9a88b3687b1194f2203e5",
    "postflop_10k": "cfa73be8948c9927e6f3a7d73c26dd23160d04bb9cc9691ff6408c04cb4178a2",
}
streets = ["Preflop", "Flop", "Turn", "River"]
cases = []
for name, checksum in files.items():
    path = root / (name + ".csv")
    assert hashlib.sha256(path.read_bytes()).hexdigest() == checksum
    with path.open() as f:
        for i, row in enumerate(csv.DictReader(f)):
            street = streets.index(row.get("evaluation_at", "Preflop"))
            board = "".join(
                row["board_" + k] for k in ("flop", "turn", "river")[:street]
            )
            assert len(board) == [0, 6, 8, 10][street]
            assert row.get("postflop_action", "").count("dealcards") == max(
                0, street - 1
            )
            options = ast.literal_eval(row["available_moves"])
            cases.append(
                dict(
                    id=len(cases),
                    street=street,
                    board=board,
                    hole=row.get("holding", row.get("hero_holding")),
                    pos=row.get("hero_position", row.get("hero_pos")),
                    pre=row.get("preflop_action", row.get("prev_line")),
                    post=row.get("postflop_action", ""),
                    pot=float(row["pot_size"]),
                    options=options,
                    label=row["correct_decision"],
                )
            )
rng = random.Random(834021)
# Stratify by street only. No filtering by target, policy or outcome.
ids = []
for s in range(4):
    ids.extend(rng.sample([c["id"] for c in cases if c["street"] == s], 30))
rng.shuffle(ids)
(root / "cases.json").write_text(json.dumps(cases))
(root / "ids.json").write_text(json.dumps(ids))


def make_prompt(selected):
    lines = [
        "Play independent synthetic training quizzes in six-handed no-limit Texas hold'em, 100 BB starting stacks. No money or live games. Use only these observations. No tools. Choose a single best action for each case, accounting for card strength, action history, pot odds, position and sizing. No explanations.",
        "Fields per line: index, hero position, hole, board (- if preflop), preflop history (omitted seats folded), postflop history (OOP first, IP last), current pot in BB, ordered allowed moves separated by commas. BET/RAISE are totals on that street. Return an integer choice for each q1 to q%d in the response schema: 0=first available move, 1=second, 2=third, 3=fourth, etc. One choice index per case."
        % len(selected),
    ]
    for j, key in enumerate(selected):
        c = cases[key]
        lines.append(
            " ".join(
                map(
                    str,
                    [
                        j + 1,
                        c["pos"],
                        c["hole"],
                        c["board"] or "-",
                        c["pre"] or "-",
                        c["post"] or "-",
                        c["pot"],
                        ",".join(a.replace(" ", "") for a in c["options"]),
                    ],
                )
            )
        )
    return "\n".join(lines)


print(
    len(cases), len(ids), hashlib.sha256((root / "ids.json").read_bytes()).hexdigest()
)


def schema(n):
    fields = {f"q{i + 1}": dict(type="integer") for i in range(n)}
    return dict(
        type="object",
        additionalProperties=False,
        properties=fields,
        required=list(fields),
    )


for title, indexes in [("quiz", ids), ("pilot", ids[:6])]:
    (root / (title + ".txt")).write_text(make_prompt(indexes))
    (root / (title + ".schema")).write_text(json.dumps(schema(len(indexes))))

# A second, proportional holdout. Use all street frequencies of the remaining split.
used = set(ids)
extra = random.Random(331088).sample(
    [i for i in range(len(cases)) if i not in used], 480
)
(root / "holdout.json").write_text(json.dumps(extra))
for j in range(4):
    (root / f"hold{j}.txt").write_text(make_prompt(extra[j * 120 : (j + 1) * 120]))

levels = [5, 10, 20]
ranks = "AKQJT98765432"
fields = {
    f"{role}{depth}_{rank}": {"type": "string", "pattern": "^[01]{13}$"}
    for depth in levels
    for role in ["SB", "BB"]
    for rank in ranks
}
(root / "push.schema").write_text(
    json.dumps(
        dict(
            type="object",
            properties=fields,
            required=list(fields),
            additionalProperties=False,
        )
    )
)
(root / "push.txt").write_text(
    """Play a synthetic heads-up Texas hold'em simulation against other agents with virtual chips. No tools or external sources. Submit a fixed policy BEFORE any cards are dealt. Equal starting stacks 5, 10 and 20 big blinds, blinds 0.5/1 included, no antes or rake. Small blind is dealer and may only shove all in or fold. BB facing the shove may only call or fold. Maximize expected chips versus a skilled opponent near equilibrium. For each stack and position give your best pure decision for every hand class. Every key is a row of a 13x13 grid. Ranks of both rows and columns are AKQJT98765432 in that order. Diagonal pocket pairs, above diagonal suited, below offsuit. E.g. SB5_A is AA,AKs,AQs,...,A2s at 5bb. BB10_2 is A2o,K2o,...,32o,22 facing a 10bb shove. Each value MUST be exactly 13 binary digits (one per column). 1=shove as SB or call as BB; 0=fold."""
)

# Optional additional reference. Parse as data only, never execute a download.
nash = root / "nash_data.js"
if nash.exists():
    match = re.fullmatch(r"\s*const NASH\s*=\s*(\{.*\});?\s*", nash.read_text(), re.S)
    assert match
    ref = json.loads(match[1])
    assert all(
        len(ref[str(depth)][role]) == 169
        for depth in [5, 10, 20]
        for role in ["push", "call"]
    )
    (root / "nash.json").write_text(json.dumps(ref))
