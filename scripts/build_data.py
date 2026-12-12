#!/usr/bin/env python3
"""Gera data.json da v1 web do OFF-Meta Builds a partir dos dados locais.

Fontes (nada é inventado):
- Data Dragon 16.24.1 pt-BR: champion.json, item.json, runes.json, summoner.json
- OP.GG (arquivos locais opgg/{id}_{posicao}.json, patch 16.24): build META
  mais jogada por rota com cobertura em coverage.json (260 rotas).
- low_pick_alternatives.json: 30 builds OFF-META de baixa utilização.

Uso:
  python3 scripts/build_data.py [--data-dir CAMINHO] [--out CAMINHO]
Padrões: --data-dir ~/workspace/off-meta-builds/data
         --out      data.json na raiz do site (pasta acima de scripts/)
"""
import argparse
import json
import os

ROUTES = ["top", "jungle", "mid", "adc", "support"]
ROUTE_LABEL = {"top": "TOP", "jungle": "JUNGLE", "mid": "MID",
               "adc": "ADC", "support": "SUPORTE"}
DD = "https://ddragon.leagueoflegends.com/cdn/16.24.1/img"
STAT_MODS = {
    5008: "Força adaptativa",
    5005: "Velocidade de ataque",
    5007: "Aceleração de habilidade",
    5010: "Velocidade de movimento",
    5001: "Vida escalável",
    5011: "Vida",
}


def load(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-dir",
                    default=os.path.expanduser("~/workspace/off-meta-builds/data"))
    ap.add_argument("--out", default=os.path.join(here, "..", "data.json"))
    args = ap.parse_args()
    data_dir = os.path.expanduser(args.data_dir)

    champions = load(os.path.join(data_dir, "champion.json"))["data"]
    items = load(os.path.join(data_dir, "item.json"))["data"]
    runes_dd = load(os.path.join(data_dir, "runes.json"))
    summoner = load(os.path.join(data_dir, "summoner.json"))["data"]
    coverage = load(os.path.join(data_dir, "coverage.json"))
    low_pick = load(os.path.join(data_dir, "low_pick_alternatives.json"))

    # ---- mapas de nomes/ícones (Data Dragon) ----
    item_name = {int(i): v["name"] for i, v in items.items()}
    name_to_item = {}
    for i, v in items.items():
        name_to_item.setdefault(v["name"], int(i))

    spell_by_key = {}
    for v in summoner.values():
        key = int(v["key"])
        # ignora variantes de modos especiais (ids altos) se já houver o padrão
        if key not in spell_by_key or len(v["id"]) < len(spell_by_key[key]["id"]):
            spell_by_key[key] = v

    rune_by_id, tree_by_id = {}, {}
    for tree in runes_dd:
        tree_by_id[tree["id"]] = tree["name"]
        for slot in tree["slots"]:
            for rune in slot["runes"]:
                rune_by_id[rune["id"]] = rune
    rune_by_name = {r["name"]: r for r in rune_by_id.values()}

    def item_ref(item_id):
        # ícone derivado no front-end a partir do id (data.json compacto)
        return {"id": item_id, "name": item_name.get(item_id, f"Item {item_id}")}

    def spell_ref(spell_id):
        v = spell_by_key.get(spell_id)
        if not v:
            return {"id": spell_id, "name": f"Feitiço {spell_id}", "img": ""}
        return {"id": spell_id, "name": v["name"], "img": v["image"]["full"]}

    def rune_ref(rune_id):
        r = rune_by_id.get(rune_id)
        if not r:
            return {"id": rune_id, "name": f"Runa {rune_id}", "icon": ""}
        return {"id": rune_id, "name": r["name"], "icon": r["icon"]}

    def rune_page_from_ids(page):
        return {
            "primary_tree": tree_by_id.get(page["primary_page_id"], ""),
            "secondary_tree": tree_by_id.get(page["secondary_page_id"], ""),
            "primary": [rune_ref(i) for i in page["primary_rune_ids"]],
            "secondary": [rune_ref(i) for i in page["secondary_rune_ids"]],
            "fragments": [STAT_MODS.get(i, f"Fragmento {i}")
                          for i in page.get("stat_mod_ids", [])],
            "play": page.get("play"), "win": page.get("win"),
            "pick_rate": page.get("pick_rate"),
        }

    def rune_page_from_names(runas):
        def ref(name):
            r = rune_by_name.get(name)
            if not r:
                return {"id": None, "name": name, "icon": ""}
            return rune_ref(r["id"])
        return {
            "primary_tree": runas.get("arvore_primaria", ""),
            "secondary_tree": runas.get("arvore_secundaria", ""),
            "primary": [ref(n) for n in runas.get("primarias", [])],
            "secondary": [ref(n) for n in runas.get("secundarias", [])],
            "fragments": runas.get("fragmentos", []),
            "play": runas.get("play"), "win": runas.get("win"),
            "pick_rate": runas.get("pick_rate"),
        }

    # ---- build META (OP.GG) ----
    def meta_build(champ_id, route):
        path = os.path.join(data_dir, "opgg", f"{champ_id}_{route}.json")
        if not os.path.exists(path):
            return None
        raw = load(path)
        d = raw["data"]
        if not d.get("core_items") or not d.get("runes"):
            return None
        core = d["core_items"][0]
        boots = d["boots"][0] if d.get("boots") else None
        starter = d["starter_items"][0] if d.get("starter_items") else None
        spells = d["summoner_spells"][0] if d.get("summoner_spells") else None
        # build completa: core mais jogado + botas + fechamento mais jogado,
        # sem repetir, até 6 itens (regra da biblioteca)
        full_ids = list(core["ids"])
        if boots:
            for bid in boots["ids"]:
                if bid not in full_ids and len(full_ids) < 6:
                    full_ids.append(bid)
        for last in d.get("last_items", []):
            if len(full_ids) >= 6:
                break
            for lid in last["ids"]:
                if lid not in full_ids and len(full_ids) < 6:
                    full_ids.append(lid)
        pos_stats = None
        for pos in d["summary"].get("positions", []):
            if pos["name"].lower() == route:
                st = pos["stats"]
                pos_stats = {"play": st.get("play"), "win_rate": st.get("win_rate"),
                             "pick_rate": st.get("pick_rate"),
                             "tier_data": {"tier": (st.get("tier_data") or {}).get("tier")}}
                break
        skills = None
        if d.get("skill_masteries"):
            skills = d["skill_masteries"][0]["ids"]
        return {
            "category": "META",
            "name": "META — build mais jogada (OP.GG)",
            "source": "OP.GG (API pública), patch 16.24",
            "route_stats": pos_stats,
            "starter": [item_ref(i) for i in starter["ids"]] if starter else [],
            "spells": [spell_ref(i) for i in spells["ids"]] if spells else [],
            "spells_stats": ({"play": spells["play"], "win": spells["win"],
                              "pick_rate": spells["pick_rate"]} if spells else None),
            "items": [item_ref(i) for i in full_ids],
            "core": {"items": [item_ref(i) for i in core["ids"]],
                     "play": core["play"], "win": core["win"],
                     "pick_rate": core["pick_rate"]},
            "boots": [item_ref(i) for i in boots["ids"]] if boots else [],
            # ordem detectada = sequência do core mais jogado no OP.GG
            "purchase_order": [item_ref(i) for i in core["ids"]],
            "order_note": "Ordem do core conforme o OP.GG; botas e fechamento "
                          "são os mais jogados da rota.",
            "runes": rune_page_from_ids(d["runes"][0]),
            "skills": skills,
        }

    # ---- builds OFF-META de baixa utilização ----
    def off_build(b):
        full = [item_ref(name_to_item[n]) for n in b.get("build_completa", [])
                if n in name_to_item]
        order = [item_ref(name_to_item[n]) for n in b.get("ordem_compra_core", [])
                 if n in name_to_item]
        return {
            "category": "OFF-META",
            "name": b["nome_build"],
            "concept": b.get("conceito", ""),
            "effectiveness": b.get("efetividade_esperada", "baixa"),
            "warning": b.get("aviso_visual", ""),
            "reason": b.get("motivo_classificacao", ""),
            "source": b.get("fonte", "OP.GG (arquivos locais), patch 16.24"),
            "method_note": b.get("nota_metodo", ""),
            "core": {"items": [item_ref(i) for i in b["core"]["ids"]],
                     "play": b["core"]["play"], "win": b["core"]["win"],
                     "pick_rate": b["core"]["pick_rate"]},
            "items": full,
            "starter": [item_ref(i) for i in b["itens_iniciais"]["ids"]]
                       if b.get("itens_iniciais") else [],
            "boots": [item_ref(i) for i in b["botas"]["ids"]]
                     if b.get("botas") else [],
            "spells": [spell_ref(i) for i in b["feiticos"]["ids"]]
                      if b.get("feiticos") else [],
            "purchase_order": order,
            "order_note": "Ordem do core detectada nos dados do OP.GG."
                          if order else None,
            "runes": rune_page_from_names(b["runas"]) if b.get("runas") else None,
            "skills": (b.get("habilidades") or {}).get("ordem"),
        }

    off_by_champ_route = {}
    for b in low_pick["builds"]:
        off_by_champ_route.setdefault((b["champion_key"], b["rota"]), []).append(off_build(b))

    out_champs = []
    meta_routes = 0
    for key in sorted(champions, key=lambda k: champions[k]["name"]):
        c = champions[key]
        champ_id = int(c["key"])
        covered = coverage.get(key, {}).get("positions", [])
        routes = {}
        for route in ROUTES:
            meta = meta_build(champ_id, route) if route in covered else None
            if meta:
                meta_routes += 1
            routes[route] = {
                "label": ROUTE_LABEL[route],
                "meta": meta,
                "off": off_by_champ_route.get((key, route), []),
            }
        out_champs.append({
            "key": key, "id": champ_id, "name": c["name"], "title": c["title"],
            "tags": c.get("tags", []),
            "routes": routes,
        })

    payload = {
        "meta": {
            "patch": "16.24.1",
            "patch_label": "16.24",
            "source": "OP.GG (estatísticas) + Data Dragon 16.24.1 pt-BR (nomes e ícones)",
            "champions": len(out_champs),
            "meta_routes": meta_routes,
            "off_builds": len(low_pick["builds"]),
            "note": "Versão web v1: build META mais jogada por rota com cobertura "
                    "e builds OFF-META de baixa utilização. A biblioteca completa "
                    "(4.159 builds, curadoria e criadores) vive no espaço da Muse.",
        },
        "creators": [
            {"name": "@vinylol1", "platform": "Instagram",
             "url": "https://www.instagram.com/vinylol1/",
             "status": "em breve nesta versão web"},
            {"name": "Mylon", "platform": "YouTube",
             "url": "https://www.youtube.com/channel/UC46L3Cku3SplGDbIAliRssA",
             "status": "em breve nesta versão web"},
        ],
        "champions": out_champs,
    }

    out_path = os.path.abspath(args.out)
    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, separators=(",", ":"))
    print(f"data.json gerado: {out_path}")
    print(f"campeões={len(out_champs)} rotas META={meta_routes} "
          f"builds OFF-META={len(low_pick['builds'])} "
          f"tamanho={os.path.getsize(out_path)} bytes")


if __name__ == "__main__":
    main()
