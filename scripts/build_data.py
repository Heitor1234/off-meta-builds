#!/usr/bin/env python3
"""Gera os dados do site público OFF-Meta Builds a partir da exportação
completa da biblioteca do espaço Muse (artefato off-meta-builds).

Fonte de verdade (nada é inventado):
- export/gethome_raw.json: saída da ação `gethome` (campeões, cobertura,
  catálogo de itens/runas/feitiços, destaque, builds @vinylol1 e Mylon).
- export/champions/<Key>.json: saída da ação `getchampion` para cada um dos
  173 campeões (builds por rota META/OFF-META + builds de criador sem rota).
- data/runes.json e data/summoner.json (Data Dragon 16.24.1 pt-BR): apenas
  para derivar os ícones de runas/árvores/feitiços, que o catálogo da
  biblioteca não traz.

Saída (site estático, sem build step):
- data/index.json: meta, cobertura/auditoria, catálogo com ícones, lista de
  campeões com contagens e build em destaque.
- data/creators.json: listas exclusivas @vinylol1 e Mylon (builds completas).
- data/champions/<Key>.json: página completa de cada campeão.
- data.json: cópia do índice (compatibilidade com a v1).

A única compactação é remover `visualReading` quando o status é "none"
(estrutura vazia padrão); todo o resto é preservado campo a campo.
O script confere as contagens contra a cobertura da biblioteca e falha
se algo não bater (total de builds, auditoria por fonte, criadores).

Uso:
  python3 scripts/build_data.py [--export-dir CAMINHO] [--data-dir CAMINHO]
Padrões relativos à raiz do projeto off-meta-builds.
"""
import argparse
import collections
import json
import os
import sys

LAYER_SOURCE = {
    "meta": "estatisticas",
    "meta-variant": "estatisticas",
    "statistical": "estatisticas",
    "keystone": "estatisticas",
    "curadoria": "curadoria",
    "vinylol": "vinylol",
    "mylon": "mylon",
}


def load(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def dump(obj, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(obj, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write("\n")
    return os.path.getsize(path)


def clean_build(build):
    build = dict(build)
    vr = build.get("visualReading") or {}
    if vr.get("status") in (None, "none"):
        build.pop("visualReading", None)
    return build


def clean_champion(data):
    return {
        "champion": data["champion"],
        "combos": [
            {
                "championKey": combo["championKey"],
                "position": combo["position"],
                "route": combo["route"],
                "builds": [clean_build(b) for b in combo["builds"]],
            }
            for combo in data["combos"]
        ],
        "creatorBuilds": [clean_build(b) for b in data["creatorBuilds"]],
    }


def catalog_with_icons(catalog, data_dir):
    runes_dd = load(os.path.join(data_dir, "runes.json"))
    rune_icon = {}
    tree_icon = {}
    for tree in runes_dd:
        tree_icon[str(tree["id"])] = tree["icon"]
        for slot in tree["slots"]:
            for rune in slot["runes"]:
                rune_icon[str(rune["id"])] = rune["icon"]
    summoner = load(os.path.join(data_dir, "summoner.json"))["data"]
    spell_icon = {}
    for spell in summoner.values():
        spell_icon[str(spell["key"])] = spell["image"]["full"]

    out = {
        "items": catalog["items"],
        "runes": {
            rid: {**rune, "icon": rune_icon.get(rid)}
            for rid, rune in catalog["runes"].items()
        },
        "trees": {
            tid: {**tree, "icon": tree_icon.get(tid)}
            for tid, tree in catalog["trees"].items()
        },
        "spells": {
            sid: {**spell, "icon": spell_icon.get(sid)}
            for sid, spell in catalog["spells"].items()
        },
        "statMods": catalog["statMods"],
    }
    missing = [rid for rid, r in out["runes"].items() if not r["icon"]]
    missing += [sid for sid, s in out["spells"].items() if not s["icon"]]
    if missing:
        print(f"AVISO: sem ícone no Data Dragon local: {missing}", file=sys.stderr)
    return out


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    site_dir = os.path.dirname(here)
    project_dir = os.path.dirname(site_dir)
    ap = argparse.ArgumentParser()
    ap.add_argument("--export-dir", default=os.path.join(project_dir, "export"))
    ap.add_argument("--data-dir", default=os.path.join(project_dir, "data"))
    ap.add_argument("--out-dir", default=site_dir)
    args = ap.parse_args()

    home = load(os.path.join(args.export_dir, "gethome_raw.json"))["data"]
    coverage = home["coverage"]
    champions = home["champions"]

    total_builds = 0
    by_source = collections.Counter()
    champ_index = []
    written = []
    for champ in champions:
        key = champ["key"]
        path = os.path.join(args.export_dir, "champions", f"{key}.json")
        if not os.path.exists(path):
            print(f"ERRO: exportação ausente para {key}: {path}", file=sys.stderr)
            sys.exit(1)
        data = load(path)["data"]
        if data["champion"]["key"] != key:
            print(f"ERRO: key divergente em {path}", file=sys.stderr)
            sys.exit(1)
        cleaned = clean_champion(data)
        builds = [b for c in cleaned["combos"] for b in c["builds"]]
        builds += cleaned["creatorBuilds"]
        total_builds += len(builds)
        for b in builds:
            by_source[LAYER_SOURCE[b["layer"]]] += 1
        champ_index.append({
            **champ,
            "buildCount": len(builds),
            "comboCount": len(cleaned["combos"]),
            "creatorBuildCount": len(cleaned["creatorBuilds"]),
        })
        out_path = os.path.join(args.out_dir, "data", "champions", f"{key}.json")
        written.append((out_path, dump(cleaned, out_path)))

    creators = {
        "vinylolBuilds": [clean_build(b) for b in home["vinylolBuilds"]],
        "mylonBuilds": [clean_build(b) for b in home["mylonBuilds"]],
    }
    creators_path = os.path.join(args.out_dir, "data", "creators.json")
    written.append((creators_path, dump(creators, creators_path)))

    index = {
        "meta": home["meta"],
        "coverage": coverage,
        "catalog": catalog_with_icons(home["catalog"], args.data_dir),
        "champions": champ_index,
        "featured": clean_build(home["featured"]) if home["featured"] else None,
        "favoriteIds": home.get("favoriteIds", []),
        "counts": {
            "champions": len(champions),
            "totalBuilds": total_builds,
            "bySource": dict(by_source),
            "vinylolList": len(creators["vinylolBuilds"]),
            "mylonList": len(creators["mylonBuilds"]),
        },
    }
    index_path = os.path.join(args.out_dir, "data", "index.json")
    written.append((index_path, dump(index, index_path)))
    written.append((os.path.join(args.out_dir, "data.json"),
                    dump(index, os.path.join(args.out_dir, "data.json"))))

    errors = []
    if total_builds != coverage["totalBuilds"]:
        errors.append(f"totalBuilds {total_builds} != cobertura {coverage['totalBuilds']}")
    for row in coverage["trioAudit"]:
        if by_source[row["source"]] != row["total"]:
            errors.append(
                f"fonte {row['source']}: {by_source[row['source']]} != auditoria {row['total']}")
    if len(creators["vinylolBuilds"]) != coverage["vinylolBuilds"]:
        errors.append("lista @vinylol1 diverge da cobertura")
    if len(creators["mylonBuilds"]) != coverage["mylonBuilds"]:
        errors.append("lista Mylon diverge da cobertura")
    if errors:
        for err in errors:
            print(f"ERRO DE CONFERÊNCIA: {err}", file=sys.stderr)
        sys.exit(1)

    total_bytes = sum(size for _, size in written)
    print(f"OK: {len(champions)} campeões, {total_builds} builds "
          f"({dict(by_source)}), listas @vinylol1={len(creators['vinylolBuilds'])} "
          f"Mylon={len(creators['mylonBuilds'])}")
    print(f"Arquivos gerados: {len(written)} ({total_bytes} bytes)")


if __name__ == "__main__":
    main()
