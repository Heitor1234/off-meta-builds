"""Match OP.GG lane metadata to the published sample before importing it."""
import json
import re
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
index = json.loads((root / "data/index.json").read_text())
lanes = ("top", "mid", "jungle", "adc", "support")
response = Path(sys.argv[1]).read_text()
if "class Positions: " + ",".join(lanes) not in response:
    raise ValueError("Unexpected lane order")
groups = response.split("Positions([")[-1].split("],[")
rates = {}
for lane, group in zip(lanes, groups, strict=True):
    for name, games, rate in re.findall(r'Top\("([^"]+)",(\d+),[\d.]+,([\d.]+)\)', group):
        rates[name, lane, int(games)] = float(rate)
rows = {}
estimates = {}
for champion in index["champions"]:
    key = champion["key"]
    page = json.loads((root / "data/champions" / (key + ".json")).read_text())
    for combo in page["combos"]:
        if not combo["route"]:
            continue
        lane = combo["position"]
        games = combo["route"]["play"]
        name = {"Bard": "Bard", "Nunu": "Nunu & Willump"}.get(key, champion["name"])
        rate = rates.get((name, lane, games))
        if rate is None:
            print("Sem correspondência", key, lane)
            continue
        rows[key + "/" + lane] = rate
        if rate and rate > estimates.get(key, (0, 0))[0]:
            estimates[key] = (rate, games / rate)
if len(rows) != index["coverage"]["combosWithData"]:
    raise ValueError("Amostras divergentes")
rarity = {key: round(sum(other > total for _, other in estimates.values()) / len(estimates), 4)
          for key, (_, total) in estimates.items()}
print(len(rows), len(rarity))
output = dict(source="OP.GG lol_list_lane_meta_champions · role_rate", patch=index["meta"]["patch"],
              collectedAt=index["meta"]["collectedAt"], rates=rows, championRarity=rarity)
(root / "route-rates.json").write_text(json.dumps(output, indent=2) + "\n")
