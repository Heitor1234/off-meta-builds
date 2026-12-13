#!/usr/bin/env python3
"""
Gera a fotografia documentada do banco de notas do OFF-Meta Builds.

Entradas (na mesma pasta, por padrão):
  ratings-export-2026-12-12.json  exportação integral (votos + eventos + snapshots)
  catalogo.json                   catálogo Data Dragon (itens/runas/feitiços)
  rename-map.json                 mapa build_id -> nome atual (apelidos únicos)
  arquivo/2026-12-12-201-notas/ratings-current.csv  fotografia anterior (comparação, opcional)

Saídas:
  ratings-current.csv, ratings-events.csv, ratings-modelo.csv
  off-meta-builds-notas-2026-12-12.xlsx (9 abas)
  README.md, ALGORITMO.md, MANIFEST.sha256
  github-package/dados-notas/  (pacote texto para a branch de dados; sem .xlsx binário)

Uso:  python3 gerar_dataset.py [--pasta DIR] [--sem-pacote]
Requer: openpyxl (pip install openpyxl) apenas para a planilha.
"""
import argparse, csv, hashlib, json, math, os, shutil, statistics, sys
from collections import Counter, defaultdict
from datetime import datetime, timezone

# ---------------------------------------------------------------- utilidades
def jdump(v):
    return json.dumps(v, ensure_ascii=False) if v not in (None, "", [], {}) else ""

def ids(v):
    return "|".join(str(x) for x in (v or []))

def mean(xs):
    xs = [x for x in xs if x is not None]
    return sum(xs) / len(xs) if xs else None

def median(xs):
    xs = sorted(x for x in xs if x is not None)
    return statistics.median(xs) if xs else None

def fmt(x, nd=2):
    return "—" if x is None else f"{x:.{nd}f}".replace(".", ",")

def pearson(xs, ys):
    pairs = [(x, y) for x, y in zip(xs, ys) if x is not None and y is not None]
    if len(pairs) < 3:
        return None, len(pairs)
    mx, my = mean([p[0] for p in pairs]), mean([p[1] for p in pairs])
    num = sum((x - mx) * (y - my) for x, y in pairs)
    den = math.sqrt(sum((x - mx) ** 2 for x, _ in pairs) * sum((y - my) ** 2 for _, y in pairs))
    return (num / den if den else None), len(pairs)

def ranks(xs):
    order = sorted(range(len(xs)), key=lambda i: xs[i])
    r = [0.0] * len(xs); i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and xs[order[j + 1]] == xs[order[i]]:
            j += 1
        for k in range(i, j + 1):
            r[order[k]] = (i + j) / 2 + 1
        i = j + 1
    return r

def spearman(xs, ys):
    pairs = [(x, y) for x, y in zip(xs, ys) if x is not None and y is not None]
    if len(pairs) < 3:
        return None, len(pairs)
    return pearson(ranks([p[0] for p in pairs]), ranks([p[1] for p in pairs]))[0], len(pairs)

def parse_ts(s):
    try:
        return datetime.fromisoformat((s or "").replace("Z", "+00:00"))
    except Exception:
        return None

# ---------------------------------------------------------------- carga
def load(pasta):
    exp = json.load(open(os.path.join(pasta, "ratings-export-2026-12-12.json"), encoding="utf-8"))
    cat = json.load(open(os.path.join(pasta, "catalogo.json"), encoding="utf-8"))
    rename = {}
    rp = os.path.join(pasta, "rename-map.json")
    if os.path.exists(rp):
        rename = json.load(open(rp, encoding="utf-8"))
    anterior = []
    ap = os.path.join(pasta, "arquivo/2026-12-12-201-notas/ratings-current.csv")
    if os.path.exists(ap):
        anterior = list(csv.DictReader(open(ap, encoding="utf-8")))
    return exp, cat, rename, anterior

# ---------------------------------------------------------------- achatamento
def flatten(exp, cat, rename):
    items = {int(k): v for k, v in cat["items"].items()}
    runes = {int(k): v for k, v in cat["runes"].items()}
    spells = {int(k): v for k, v in cat["spells"].items()}
    trees = {int(k): v for k, v in cat["trees"].items()}
    iname = lambda i: (items.get(i) or {}).get("name", str(i))
    rname = lambda i: (runes.get(i) or {}).get("name", str(i)) if i else ""
    sname = lambda i: (spells.get(i) or {}).get("name", str(i))
    tname = lambda i: (trees.get(i) or {}).get("name", str(i)) if i else ""

    first_rated = {}
    for e in exp["events"]:
        t = e.get("createdAt")
        if t and (e["buildId"] not in first_rated or t < first_rated[e["buildId"]]):
            first_rated[e["buildId"]] = t

    current = []
    for r in exp["ratings"]:
        b = r.get("build") or {}
        s = r.get("snapshot") or {}
        rn = b.get("runes") or {}
        trio = b.get("requiredTrio") or s.get("requiredTrio") or {}
        vr = b.get("visualReading") or {}
        nome_snapshot = s.get("name") or r.get("buildName") or b.get("name") or ""
        nome_atual = rename.get(r["buildId"], nome_snapshot)
        keystone_id = (rn.get("primaryIds") or [None])[0] if rn else s.get("keystoneId")
        if not keystone_id and b.get("keystoneOnly"):
            keystone_id = (b["keystoneOnly"] or {}).get("keystoneId")
        current.append({
            "build_id": r["buildId"], "canonical_key": r.get("canonicalKey"),
            "nome_atual": nome_atual, "nome_no_snapshot": nome_snapshot,
            "build_name": nome_atual,
            "stars": r.get("stars"), "half_stars": r.get("halfStars"),
            "rating_scale": s.get("ratingScale", "offmeta-interesse-0-5"),
            "champion_key": r.get("championKey") or s.get("championKey"),
            "champion_name": s.get("championName") or b.get("championKey"),
            "champion_tags": ids(s.get("championTags")),
            "position": r.get("position") or s.get("position"),
            "category": r.get("category") or s.get("category"),
            "layer": r.get("layer") or s.get("layer"),
            "concept": b.get("concept") or s.get("concept"),
            "concept_label": b.get("conceptLabel") or s.get("conceptLabel"),
            "source_label": b.get("sourceLabel") or s.get("sourceLabel"),
            "source_url": b.get("sourceUrl") or s.get("sourceUrl") or "",
            "source_date": b.get("dateText") or "",
            "patch": s.get("patch") or exp.get("patch"),
            "effectiveness": b.get("effectiveness") or s.get("effectiveness"),
            "low_chance": b.get("lowChance", s.get("lowChance")),
            "win_rate": b.get("winRate", s.get("winRate")),
            "play_sample": b.get("play", s.get("play")),
            "pick_rate": b.get("pickRate", s.get("pickRate")),
            "core_item_ids": ids(b.get("coreIds") or s.get("coreIds")),
            "core_item_names": " + ".join(iname(i) for i in (b.get("coreIds") or s.get("coreIds") or [])),
            "full_item_ids": ids(b.get("fullIds") or s.get("fullIds")),
            "full_item_names": " + ".join(iname(i) for i in (b.get("fullIds") or s.get("fullIds") or [])),
            "boots_id": b.get("bootsId", s.get("bootsId")),
            "boots_name": iname(b["bootsId"]) if b.get("bootsId") else "",
            "starter_item_ids": ids(b.get("starters")),
            "situational_item_ids": ids(b.get("situationalIds")),
            "keystone_id": keystone_id, "keystone_name": rname(keystone_id),
            "primary_rune_ids": ids(rn.get("primaryIds")),
            "primary_rune_names": " + ".join(rname(i) for i in (rn.get("primaryIds") or [])),
            "secondary_rune_ids": ids(rn.get("secondaryIds")),
            "secondary_rune_names": " + ".join(rname(i) for i in (rn.get("secondaryIds") or [])),
            "stat_mod_ids": ids(rn.get("statModIds")),
            "primary_tree_id": rn.get("primaryTreeId") or s.get("primaryTreeId"),
            "primary_tree_name": tname(rn.get("primaryTreeId") or s.get("primaryTreeId")),
            "secondary_tree_id": rn.get("secondaryTreeId") or s.get("secondaryTreeId"),
            "secondary_tree_name": tname(rn.get("secondaryTreeId") or s.get("secondaryTreeId")),
            "rune_page_win_rate": rn.get("winRate"), "rune_page_play": rn.get("play"),
            "spell_ids": ids(b.get("spells") or s.get("spells")),
            "spell_names": " + ".join(sname(i) for i in (b.get("spells") or s.get("spells") or [])),
            "spell_alt": jdump(b.get("spellAlt")), "skill_order": ">".join(b.get("skillOrder") or []),
            "boots_alt": jdump(b.get("bootsAlt")),
            "required_items": trio.get("items"), "required_runes": trio.get("runes"),
            "required_purchase_order": trio.get("purchaseOrder"),
            "required_complete": trio.get("complete"),
            "evidence": b.get("evidence") or "",
            "low_chance_reason": b.get("lowChanceReason") or "",
            "stats_text": b.get("statsText") or "",
            "unconfirmed": jdump(b.get("unconfirmed")),
            "proposal": b.get("proposal") or "", "how_to_play": b.get("howToPlay") or "",
            "strengths": " · ".join(b.get("strengths") or []),
            "weaknesses": " · ".join(b.get("weaknesses") or []),
            "synergy": b.get("synergy") or "", "best_when": b.get("bestWhen") or "",
            "avoid_text": b.get("avoidText") or "", "avoid_ids": ids(b.get("avoidIds")),
            "visual_reading": jdump(vr), "keystone_only": jdump(b.get("keystoneOnly")),
            "tags": ids(r.get("tags")), "outcome": r.get("outcome"),
            "origin": r.get("origin"), "revision": r.get("revision"),
            "fingerprint": r.get("buildFingerprint"),
            "resolved_in_library": r.get("resolved"), "stale_version": r.get("staleVersion"),
            "rated_at": r.get("updatedAt"), "first_rated_at": first_rated.get(r["buildId"]),
        })

    events = []
    for e in sorted(exp["events"], key=lambda x: x.get("createdAt") or ""):
        s = e.get("snapshot") or {}
        nome_snapshot = s.get("name") or ""
        events.append({
            "event_id": e.get("eventId"), "build_id": e.get("buildId"),
            "canonical_key": e.get("canonicalKey"), "type": e.get("type"),
            "stars": e.get("stars"), "half_stars": e.get("halfStars"),
            "nome_atual": rename.get(e.get("buildId"), nome_snapshot),
            "nome_no_snapshot": nome_snapshot,
            "champion_key": s.get("championKey"), "champion_name": s.get("championName"),
            "position": s.get("position"), "category": s.get("category"),
            "layer": s.get("layer"), "concept": s.get("concept"),
            "concept_label": s.get("conceptLabel"),
            "source_label": s.get("sourceLabel"), "source_url": s.get("sourceUrl") or "",
            "patch": s.get("patch"), "win_rate": s.get("winRate"),
            "play_sample": s.get("play"), "pick_rate": s.get("pickRate"),
            "effectiveness": s.get("effectiveness"), "low_chance": s.get("lowChance"),
            "keystone_id": s.get("keystoneId"), "keystone_name": rname(s.get("keystoneId")),
            "core_item_ids": ids(s.get("coreIds")), "full_item_ids": ids(s.get("fullIds")),
            "tags": ids(e.get("tags")), "outcome": e.get("outcome"),
            "origin": e.get("origin"), "revision": e.get("revision"),
            "fingerprint": e.get("buildFingerprint"),
            "client_created_at": e.get("clientCreatedAt"), "created_at": e.get("createdAt"),
        })
    return current, events, items

# ---------------------------------------------------------------- modelo
def item_flags(item_ids, items):
    f = Counter()
    for i in item_ids:
        it = items.get(i) or {}
        st, tg = it.get("stats") or {}, set(it.get("tags") or [])
        f["ap"] += 1 if st.get("FlatMagicDamageMod") or "SpellDamage" in tg else 0
        f["ad"] += 1 if st.get("FlatPhysicalDamageMod") else 0
        f["crit"] += 1 if st.get("FlatCritChanceMod") or "CriticalStrike" in tg else 0
        f["attack_speed"] += 1 if st.get("PercentAttackSpeedMod") or "AttackSpeed" in tg else 0
        f["tank"] += 1 if (st.get("FlatHPPoolMod") or st.get("FlatArmorMod") or st.get("FlatSpellBlockMod")) else 0
        f["mana"] += 1 if st.get("FlatMPPoolMod") or "Mana" in tg else 0
        f["haste"] += 1 if "AbilityHaste" in tg or "CooldownReduction" in tg else 0
        f["onhit"] += 1 if "OnHit" in tg else 0
        f["lifesteal"] += 1 if st.get("PercentLifeStealMod") or "LifeSteal" in tg else 0
        f["gold"] += it.get("gold") or 0
    return f

def build_modelo(current, items):
    rows = sorted(current, key=lambda r: (r["first_rated_at"] or "", r["rated_at"] or ""))
    stars = [r["stars"] for r in rows]
    global_mean = mean(stars)
    # médias leave-one-out por grupo (sem vazar o próprio voto)
    def loo(keyfn):
        tot, cnt = defaultdict(float), defaultdict(int)
        for r in rows:
            k = keyfn(r); tot[k] += r["stars"]; cnt[k] += 1
        out = []
        for r in rows:
            k = keyfn(r); n = cnt[k] - 1
            out.append(((tot[k] - r["stars"]) / n if n > 0 else global_mean, n))
        return out
    loo_champ = loo(lambda r: r["champion_key"])
    loo_concept = loo(lambda r: r["concept"])
    loo_key = loo(lambda r: r["keystone_name"] or "sem-keystone")
    loo_layer = loo(lambda r: r["layer"])
    loo_pos = loo(lambda r: r["position"])
    # médias expansivas anteriores no tempo (só votos passados)
    def expanding(keyfn):
        tot, cnt, out = defaultdict(float), defaultdict(int), []
        for r in rows:
            k = keyfn(r)
            out.append((tot[k] / cnt[k] if cnt[k] else None, cnt[k]))
            tot[k] += r["stars"]; cnt[k] += 1
        return out
    exp_concept = expanding(lambda r: r["concept"])
    exp_champ = expanding(lambda r: r["champion_key"])
    t0 = parse_ts(rows[0]["first_rated_at"]) if rows else None
    eff_ord = {"alta": 3, "media": 2, "baixa": 1, "muito-baixa": 0}
    comp_ord = {"complete": 2, "partial": 1, "pending": 0}
    modelo = []
    for i, r in enumerate(rows):
        core = [int(x) for x in r["core_item_ids"].split("|") if x]
        full = [int(x) for x in r["full_item_ids"].split("|") if x]
        fc, ff = item_flags(core, items), item_flags(full, items)
        play, wr, pr = r["play_sample"], r["win_rate"], r["pick_rate"]
        # win rate com encolhimento bayesiano: prior 0,5 com peso k=20 partidas
        wr_shrink = ((wr * play + 0.5 * 20) / (play + 20)) if (wr is not None and play) else None
        # limite inferior de Wilson (95%) da win rate
        wilson = None
        if wr is not None and play:
            z = 1.96; den = 1 + z * z / play
            wilson = (wr + z * z / (2 * play) - z * math.sqrt(wr * (1 - wr) / play + z * z / (4 * play * play))) / den
        t = parse_ts(r["first_rated_at"])
        modelo.append({
            "build_id": r["build_id"], "nome_atual": r["nome_atual"],
            "nome_no_snapshot": r["nome_no_snapshot"],
            "estrelas_alvo": r["stars"],
            "alvo_binario_4mais": 1 if r["stars"] >= 4 else 0,
            "alvo_binario_5": 1 if r["stars"] == 5 else 0,
            "campeao": r["champion_name"], "champion_key": r["champion_key"],
            "rota": r["position"], "categoria": r["category"], "fonte_camada": r["layer"],
            "conceito": r["concept"], "conceito_label": r["concept_label"],
            "keystone": r["keystone_name"] or "sem-keystone-confirmada",
            "arvore_primaria": r["primary_tree_name"], "arvore_secundaria": r["secondary_tree_name"],
            "selo_efetividade": r["effectiveness"],
            "selo_ordem": eff_ord.get(r["effectiveness"]),
            "chance_baixa": 1 if r["low_chance"] else 0,
            "eh_meta": 1 if r["category"] == "meta" else 0,
            "eh_criador": 1 if r["layer"] in ("vinylol", "mylon") else 0,
            "tem_link_fonte": 1 if r["source_url"] else 0,
            "win_rate": wr, "amostra_partidas": play, "pick_rate": pr,
            "tem_estatistica": 1 if wr is not None else 0,
            "log10_amostra": round(math.log10(play), 4) if play else None,
            "win_rate_encolhida_k20": round(wr_shrink, 4) if wr_shrink is not None else None,
            "win_rate_wilson_inferior": round(wilson, 4) if wilson is not None else None,
            "raridade_menos_log10_pick": round(-math.log10(pr), 4) if pr else None,
            "n_itens_nucleo": len(core), "n_itens_completa": len(full),
            "n_ap_nucleo": fc["ap"], "n_ad_nucleo": fc["ad"], "n_crit_nucleo": fc["crit"],
            "n_vel_ataque_nucleo": fc["attack_speed"], "n_tanque_nucleo": fc["tank"],
            "n_mana_nucleo": fc["mana"], "n_aceleracao_nucleo": fc["haste"],
            "n_onhit_nucleo": fc["onhit"], "n_roubo_vida_nucleo": fc["lifesteal"],
            "n_ap_completa": ff["ap"], "n_ad_completa": ff["ad"],
            "ouro_nucleo": fc["gold"], "ouro_completa": ff["gold"],
            "fracao_ap_completa": round(ff["ap"] / len(full), 4) if full else None,
            "completude_itens": comp_ord.get(r["required_items"]),
            "completude_runas": comp_ord.get(r["required_runes"]),
            "completude_ordem_compra": comp_ord.get(r["required_purchase_order"]),
            "trio_completo": 1 if r["required_complete"] else 0,
            "ordem_temporal_nota": i + 1,
            "horas_desde_primeira_nota": round((t - t0).total_seconds() / 3600, 3) if (t and t0) else None,
            "media_loo_campeao": round(loo_champ[i][0], 4), "n_loo_campeao": loo_champ[i][1],
            "media_loo_conceito": round(loo_concept[i][0], 4), "n_loo_conceito": loo_concept[i][1],
            "media_loo_keystone": round(loo_key[i][0], 4), "n_loo_keystone": loo_key[i][1],
            "media_loo_fonte": round(loo_layer[i][0], 4), "n_loo_fonte": loo_layer[i][1],
            "media_loo_rota": round(loo_pos[i][0], 4), "n_loo_rota": loo_pos[i][1],
            "media_passada_conceito": round(exp_concept[i][0], 4) if exp_concept[i][0] is not None else None,
            "n_passado_conceito": exp_concept[i][1],
            "media_passada_campeao": round(exp_champ[i][0], 4) if exp_champ[i][0] is not None else None,
            "n_passado_campeao": exp_champ[i][1],
            "nome_mudou_na_renomeacao": 1 if r["nome_atual"] != r["nome_no_snapshot"] else 0,
            "revisao_voto": r["revision"],
            "primeira_nota_em": r["first_rated_at"], "ultima_nota_em": r["rated_at"],
        })
        for tag in ("Tank", "Fighter", "Mage", "Assassin", "Marksman", "Support"):
            modelo[-1][f"classe_{tag.lower()}"] = 1 if tag in (r["champion_tags"] or "").split("|") else 0
        for pos in ("top", "jungle", "mid", "adc", "support"):
            modelo[-1][f"rota_{pos}"] = 1 if r["position"] == pos else 0
        for lay in ("statistical", "keystone", "meta", "meta-variant", "curadoria", "vinylol", "mylon"):
            modelo[-1][f"fonte_{lay.replace('-', '_')}"] = 1 if r["layer"] == lay else 0
    return modelo

MODELO_DOC = [
    ("estrelas_alvo", "Alvo principal: nota 0–5 (off-meta e interessante)."),
    ("alvo_binario_4mais / alvo_binario_5", "Alvos binários derivados para classificação/ranking (≥4 = gostou; 5 = amou)."),
    ("log10_amostra", "log10(partidas da amostra): comprime amostras de 1 a milhares; vazio sem estatística."),
    ("win_rate_encolhida_k20", "Win rate com encolhimento bayesiano: (vitórias + 0,5×20)/(partidas+20). Amostra minúscula puxa para 50%."),
    ("win_rate_wilson_inferior", "Limite inferior do intervalo de Wilson 95% da win rate: estimativa pessimista honesta."),
    ("raridade_menos_log10_pick", "−log10(pick_rate): quanto maior, mais rara a build na rota. Proxy de bizarrice estatística."),
    ("n_ap/ad/crit/vel_ataque/tanque/mana/aceleracao/onhit/roubo_vida_nucleo", "Contagem de itens do núcleo por perfil, via stats/tags oficiais do catálogo (catalogo.json)."),
    ("fracao_ap_completa", "Fração de itens AP na build completa: mede o quanto a build virou AP de verdade."),
    ("ouro_nucleo / ouro_completa", "Custo em ouro dos itens (catálogo): proxy de quão cara/exótica é a montagem."),
    ("completude_* / trio_completo", "Itens/runas/ordem de compra: complete=2, partial=1, pending=0."),
    ("ordem_temporal_nota / horas_desde_primeira_nota", "Posição cronológica do voto: permite split temporal honesto (treinar no passado, testar no futuro)."),
    ("media_loo_* / n_loo_*", "Média de estrelas do grupo (campeão/conceito/keystone/fonte/rota) EXCLUINDO o próprio voto (leave-one-out): afinidade sem vazamento. Grupo com n=0 usa a média global."),
    ("media_passada_* / n_passado_*", "Média expansiva só com votos ANTERIORES no tempo: simula o que o algoritmo saberia naquele momento."),
    ("classe_* / rota_* / fonte_*", "Flags one-hot de classe oficial do campeão, rota e camada de fonte."),
    ("nome_mudou_na_renomeacao", "1 se o apelido atual (único) difere do nome no snapshot do voto."),
]

# ---------------------------------------------------------------- estatísticas
def group_stats(rows, key, label_key=None):
    g = defaultdict(list)
    for r in rows:
        g[r.get(label_key or key) or "—"].append(r["stars"])
    return sorted(((k, len(v), mean(v)) for k, v in g.items()), key=lambda x: -x[1])

def compute_stats(current, events, modelo, anterior):
    st = {}
    st["total"] = len(current); st["eventos"] = len(events)
    st["media"] = mean([r["stars"] for r in current])
    st["dist"] = Counter(r["stars"] for r in current)
    st["campeoes"] = len({r["champion_key"] for r in current})
    st["por_camada"] = group_stats(current, "layer")
    st["por_rota"] = group_stats(current, "position")
    st["por_conceito"] = group_stats(current, "concept_label")
    st["por_selo"] = group_stats(current, "effectiveness")
    st["por_fonte"] = group_stats(current, "source_label")
    st["por_categoria"] = group_stats(current, "category")
    st["por_keystone"] = group_stats(current, "keystone_name")
    champ = Counter(r["champion_name"] for r in current)
    st["top_campeoes"] = champ.most_common(15)
    wr = [r["win_rate"] for r in current if r["win_rate"] is not None]
    play = [r["play_sample"] for r in current if r["play_sample"] is not None]
    pr = [r["pick_rate"] for r in current if r["pick_rate"] is not None]
    st["cobertura"] = {"win_rate": (len(wr), mean(wr), median(wr)),
                       "play": (len(play), mean(play), median(play), max(play) if play else None),
                       "pick_rate": (len(pr), mean(pr), median(pr))}
    st["com_link"] = sum(1 for r in current if r["source_url"])
    st["nome_mudou"] = sum(1 for r in current if r["nome_atual"] != r["nome_no_snapshot"])
    # correlações com estrelas (modelo)
    y = [m["estrelas_alvo"] for m in modelo]
    corr_vars = ["win_rate", "win_rate_encolhida_k20", "win_rate_wilson_inferior",
                 "log10_amostra", "raridade_menos_log10_pick", "pick_rate",
                 "n_ap_nucleo", "n_ad_nucleo", "n_crit_nucleo", "n_vel_ataque_nucleo",
                 "n_tanque_nucleo", "fracao_ap_completa", "ouro_completa",
                 "chance_baixa", "eh_criador", "eh_meta", "selo_ordem",
                 "media_loo_conceito", "media_loo_campeao", "media_loo_keystone",
                 "media_loo_fonte", "ordem_temporal_nota"]
    st["correlacoes"] = []
    for v in corr_vars:
        xs = [m.get(v) for m in modelo]
        p, n = pearson(xs, y); s, _ = spearman(xs, y)
        st["correlacoes"].append((v, n, p, s))
    st["correlacoes"].sort(key=lambda x: -(abs(x[3]) if x[3] is not None else 0))
    # comparação com fotografia anterior
    if anterior:
        old_ids = {r["build_id"] for r in anterior}
        novas = [r for r in current if r["build_id"] not in old_ids]
        st["anterior"] = {"total": len(anterior),
                          "media": mean([float(r["stars"]) for r in anterior]),
                          "novas": len(novas), "media_novas": mean([r["stars"] for r in novas]),
                          "dist_novas": Counter(r["stars"] for r in novas),
                          "por_camada_novas": group_stats(novas, "layer"),
                          "por_conceito_novas": group_stats(novas, "concept_label")}
    return st

def stats_md_table(title, rows):
    out = [f"### {title}", "", "| Valor | Builds avaliadas | Média de estrelas |", "|---|---:|---:|"]
    out += [f"| {k} | {n} | {fmt(m)} |" for k, n, m in rows]
    return "\n".join(out) + "\n"

ALGORITMO_TEXTO = """# Algoritmo de recomendação estilo feed (hipótese a validar)

Objetivo do Heitor: descobrir uma equação que indique as melhores builds/campeões
para os objetivos dele, simulando um feed de rede social (TikTok/Instagram):
o sistema mostra builds, ele reage com estrelas (0–5 = off-meta e interessante),
e o feed aprende o gosto dele — com bizarrice/raridade mandando e vitória como
tempero mínimo. Tudo abaixo é **hipótese de desenho**, exceto os números medidos
das notas, que estão na aba Estatísticas / seção de correlações.

## Função de score proposta (por build candidata, na sessão)

```
score = 0,38 · afinidade        (gosto aprendido das estrelas)
      + 0,22 · bizarrice        (raridade/off-meta)
      + 0,12 · novidade         (ainda não vista / fonte nova)
      + 0,10 · diversidade      (difere do que já apareceu na sessão)
      + 0,08 · exploração       (incerteza: UCB sobre grupos pouco avaliados)
      + 0,05 · completude       (itens + runas prontos para usar)
      + 0,05 · vitória          (win rate encolhida — tempero, nunca prato principal)
      − fadiga                  (campeão/conceito repetido na sessão, decai com o tempo)
      − penalidade_meta         (categoria meta / pick rate alto)
```

Cada termo normalizado para 0–1 (percentil dentro do conjunto candidato).

## Como calcular cada termo a partir das variáveis da planilha

| Termo | Variáveis (aba Modelo) | Cálculo sugerido |
|---|---|---|
| Afinidade | media_loo_conceito, media_loo_campeao, media_loo_keystone, media_loo_fonte, n_ap_nucleo, fracao_ap_completa, classe_* | Média ponderada das médias LOO (peso por log(n_loo+1)), reescalada (média−0)/5; depois, regressão/GBM sobre as flags quando houver notas negativas suficientes. |
| Bizarrice | raridade_menos_log10_pick, chance_baixa, eh_meta, categoria, rota fora do lugar (rota_* × classe_*) | Percentil de −log10(pick_rate); build de criador/curadoria sem pick_rate recebe bizarrice pela fonte + conceito incomum para a classe do campeão. |
| Novidade | ordem_temporal_nota, fonte, data da build | 1 se nunca exibida/avaliada; bônus para fonte/campeão nunca avaliado, decaindo após exibições sem nota. |
| Diversidade | conceito, campeão, keystone dos já exibidos | Re-ranking MMR: penaliza similaridade (mesmo campeão/conceito/keystone) com o topo já montado do feed. |
| Exploração | n_loo_* (contagens) | UCB: bônus ∝ sqrt(log(total_notas+1)/(n_grupo+1)) — mostra o que o modelo ainda não conhece, como o TikTok testa vídeos novos. |
| Completude | trio_completo, completude_itens/runas | Build pronta para usar (itens+runas) ganha; pendente não some, só desce. |
| Vitória | win_rate_encolhida_k20, win_rate_wilson_inferior | Só a versão encolhida/Wilson; peso pequeno por decisão do Heitor. |
| Fadiga | histórico da sessão | Cada exibição do mesmo campeão/conceito soma penalidade com decaimento exponencial (meia-vida ~20 itens do feed). |

## Loop de aprendizado (o "feed")

1. **Candidatos**: biblioteca inteira (4.163 builds), filtrando já avaliadas com nota
   definitiva quando o objetivo é descobrir build nova.
2. **Ranking**: score acima + MMR para diversidade no topo.
3. **Exploração**: ε≈15% das posições reservadas a builds de alta incerteza
   (conceito/campeão/fonte pouco avaliados) — sem isso o feed vira bolha.
4. **Feedback**: estrelas (sinal forte), favoritar, abrir detalhe, tempo de leitura,
   pular rápido (sinal fraco negativo), jogou + vitória/derrota (outcome, hoje vazio).
5. **Atualização**: médias LOO/expansivas recalculadas a cada nota; pesos dos termos
   reajustados por validação temporal, nunca no achismo.

## Validação honesta

- **Split temporal**: treinar nas notas mais antigas, testar nas 20% mais recentes
  (ordem_temporal_nota). Nunca split aleatório: vazaria o futuro e inflaria o resultado.
- **Métricas de ranking**: NDCG@10/@20 e Precision@10 (fração de notas ≥4 no topo),
  Spearman entre score e estrelas no teste; MAE só como referência.
- **Baselines obrigatórios**: média global, média LOO de conceito sozinha, e o
  Gabinete da Meta atual. A equação nova só vale se bater os três no teste temporal.
- **Ablação**: remover um termo por vez (principalmente vitória) e medir o efeito —
  é assim que se descobre o peso real de cada ingrediente.

## Vieses atuais (fato medido, não hipótese)

- Quase não há notas negativas: sem 0/1 suficientes, o modelo aprende o que o Heitor
  ama, mas mal o que ele rejeita. Rodada de notas em builds meta/sem graça é o
  experimento mais valioso agora.
- Seleção enviesada: ele avaliou primeiro o que já interessava (criadores e conceitos
  AP dominam). Médias por grupo descrevem o gosto dentro do avaliado, não a biblioteca.
- Estatística pública só existe para parte das builds (OP.GG); criador/curadoria não
  têm win/pick rate — ausência é informação de fonte, não zero.
- Amostras minúsculas (mediana de poucos jogos) tornam win rate cru enganoso:
  sempre encolher (k=20) ou usar Wilson.
- Uma única sessão de ranking concentra o tempo: ordem_temporal pode confundir
  "gosto" com "o que ele estava vendo naquela hora" (fadiga/âncora).
"""

# ---------------------------------------------------------------- planilha
EXTRACAO = {
    "vinylol": "Instagram @vinylol1: slides/legenda e leitura visual dos ícones; link do post/reel quando localizado.",
    "mylon": "YouTube @mylonzete: página de runas no início do vídeo, card final, compras e fala/transcrição; link do vídeo quando localizado.",
    "statistical": "OP.GG patch 16.24: núcleo/página detectados em rota rara, sem corte de amostra.",
    "keystone": "OP.GG patch 16.24: variação por runa principal.",
    "meta": "OP.GG patch 16.24: build META consolidada da rota.",
    "meta-variant": "OP.GG patch 16.24: variante da build META.",
    "curadoria": "Pesquisa na internet (especialistas/one-tricks e curadoria por rota), com fonte quando localizada.",
}

def write_xlsx(path, exp, current, events, modelo, st):
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment
    from openpyxl.utils import get_column_letter
    wb = Workbook()
    head_fill = PatternFill("solid", fgColor="1F3864")
    head_font = Font(bold=True, color="FFFFFF")
    title_font = Font(bold=True, size=14)
    wrap = Alignment(wrap_text=True, vertical="top")

    def table(ws, headers, rows, widths=None, pct_cols=(), link_cols=()):
        ws.append(headers)
        for c in ws[1]:
            c.fill, c.font = head_fill, head_font
        for row in rows:
            ws.append(row)
        ws.freeze_panes = "A2"
        ws.auto_filter.ref = ws.dimensions
        for i, w in enumerate(widths or [18] * len(headers), 1):
            ws.column_dimensions[get_column_letter(i)].width = w
        for col in pct_cols:
            for cell in ws[get_column_letter(col)][1:]:
                if isinstance(cell.value, (int, float)):
                    cell.number_format = "0.0%"
        for col in link_cols:
            for cell in ws[get_column_letter(col)][1:]:
                if cell.value and str(cell.value).startswith("http"):
                    cell.hyperlink = cell.value
                    cell.font = Font(color="0563C1", underline="single")
        return ws

    def text_sheet(ws, titulo, pares, w1=28, w2=130):
        ws["A1"] = titulo; ws["A1"].font = title_font
        r = 2
        for k, v in pares:
            ws.cell(row=r, column=1, value=k).font = Font(bold=True)
            c = ws.cell(row=r, column=2, value=v); c.alignment = wrap
            ws.row_dimensions[r].height = max(15, min(90, 15 * (1 + len(str(v)) // 110)))
            r += 1
        ws.column_dimensions["A"].width = w1
        ws.column_dimensions["B"].width = w2
        return ws

    dist_txt = ", ".join(f"{s}★={st['dist'].get(s,0)}" for s in range(6))
    # Capa
    ws = wb.active; ws.title = "Capa"
    text_sheet(ws, "OFF-Meta Builds — banco rotulado de notas do Heitor", [
        ("Fotografia de", f"{exp.get('exportedAt')} (UTC) · patch {exp.get('patch')}"),
        ("Builds avaliadas", st["total"]),
        ("Eventos no histórico", st["eventos"]),
        ("Média / distribuição", f"{fmt(st['media'])} estrelas · {dist_txt}"),
        ("Escala", "0 a 5 estrelas = quão off-meta e interessante a build é. 5 = off-meta e interessante; 0 = totalmente meta ou zero interessante. 0 é nota válida, diferente de sem nota e de remover."),
        ("Utopia do projeto", "A build mais bizarra possível, com boneco que ninguém joga, do jeito mais estranho possível, com 100% de win rate (impossível — é a direção). Vitória é a métrica menos importante."),
        ("Objetivo desta fotografia", "Tratar os dados e descobrir uma equação para indicar as melhores builds/campeões para o Heitor, simulando um algoritmo de feed de rede social (TikTok/Instagram): afinidade aprendida das estrelas + bizarrice/raridade + novidade/diversidade, vitória como tempero mínimo. Ver abas Modelo e Algoritmo."),
        ("Banco autoritativo", "Espaço Muse off-meta-builds. Espelho no site off-meta-builds.vercel.app (Blob privado), sincronizado por event_id nas varreduras das 14h/23h30 e sob demanda."),
        ("Nomes das builds", "A biblioteca foi renomeada com apelidos únicos por build. Colunas nome_atual (novo) e nome_no_snapshot (nome no momento da nota) mantêm a rastreabilidade."),
        ("Como usar", "Notas atuais = todas as variáveis. Modelo = dataset pronto para modelagem (alvo + derivadas sem vazamento). Algoritmo = desenho da equação/feed e validação. Fontes e links = origem de cada build. Estatísticas, Dicionário e Observações completam."),
        ("Aviso de leitura", "Distribuição enviesada para notas altas: o Heitor rankeou primeiro o que interessa (quase não há 0/1). Médias descrevem o gosto dentro do avaliado, não a biblioteca inteira. Win rate de amostra minúscula é enganosamente preciso — usar encolhimento."),
        ("Arquivos irmãos", "ratings-export-2026-12-12.json (integral), ratings-current.csv, ratings-events.csv, ratings-modelo.csv, catalogo.json, rename-map.json, gerar_dataset.py, README.md, ALGORITMO.md, MANIFEST.sha256."),
        ("Abas", "Capa · Notas atuais · Modelo · Algoritmo · Fontes e links · Eventos · Estatísticas · Dicionário · Observações"),
    ])

    # Notas atuais
    cols = [
        ("Estrelas (0–5)", "stars"), ("Build (nome atual)", "nome_atual"),
        ("Nome no snapshot da nota", "nome_no_snapshot"), ("Campeão", "champion_name"),
        ("Rota", "position"), ("Categoria", "category"), ("Fonte (camada)", "layer"),
        ("Conceito", "concept_label"), ("Rótulo da fonte", "source_label"),
        ("Link da fonte (vídeo/post)", "source_url"), ("Data na fonte", "source_date"),
        ("Win rate (fração)", "win_rate"), ("Amostra (partidas)", "play_sample"),
        ("Pick rate (fração)", "pick_rate"), ("Selo de efetividade", "effectiveness"),
        ("Chance baixa?", "low_chance"),
        ("Itens do núcleo (nomes)", "core_item_names"), ("Itens do núcleo (ids)", "core_item_ids"),
        ("Build completa (nomes)", "full_item_names"), ("Build completa (ids)", "full_item_ids"),
        ("Botas", "boots_name"), ("Botas (id)", "boots_id"),
        ("Itens iniciais (ids)", "starter_item_ids"), ("Situacionais (ids)", "situational_item_ids"),
        ("Keystone", "keystone_name"), ("Keystone (id)", "keystone_id"),
        ("Runas primárias (nomes)", "primary_rune_names"), ("Runas primárias (ids)", "primary_rune_ids"),
        ("Runas secundárias (nomes)", "secondary_rune_names"), ("Runas secundárias (ids)", "secondary_rune_ids"),
        ("Fragmentos (ids)", "stat_mod_ids"), ("Árvore primária", "primary_tree_name"),
        ("Árvore secundária", "secondary_tree_name"),
        ("Win rate da página de runas", "rune_page_win_rate"),
        ("Amostra da página de runas", "rune_page_play"),
        ("Feitiços", "spell_names"), ("Feitiços (ids)", "spell_ids"),
        ("Feitiços alternativos", "spell_alt"), ("Ordem de habilidades", "skill_order"),
        ("Botas alternativas (id/winrate/amostra)", "boots_alt"),
        ("Itens completos?", "required_items"), ("Runas completas?", "required_runes"),
        ("Ordem de compra", "required_purchase_order"), ("Trio completo?", "required_complete"),
        ("Evidência", "evidence"), ("Motivo do selo de chance baixa", "low_chance_reason"),
        ("Estatística em texto", "stats_text"), ("Não confirmado", "unconfirmed"),
        ("Proposta/conceito da build", "proposal"), ("Como jogar", "how_to_play"),
        ("Pontos fortes", "strengths"), ("Pontos fracos", "weaknesses"),
        ("Sinergia", "synergy"), ("Melhor quando", "best_when"),
        ("Evitar (texto)", "avoid_text"), ("Evitar (ids)", "avoid_ids"),
        ("Leitura visual (JSON)", "visual_reading"), ("Keystone somente (JSON)", "keystone_only"),
        ("build_id", "build_id"), ("canonical_key", "canonical_key"),
        ("Classes do campeão", "champion_tags"), ("concept (código)", "concept"),
        ("Patch", "patch"), ("Tags do voto", "tags"), ("Resultado", "outcome"),
        ("Origem do voto", "origin"), ("Revisão", "revision"), ("Fingerprint", "fingerprint"),
        ("Existe na biblioteca?", "resolved_in_library"), ("Versão antiga?", "stale_version"),
        ("Primeira nota em", "first_rated_at"), ("Última nota em", "rated_at"),
        ("Escala", "rating_scale"),
    ]
    ws = wb.create_sheet("Notas atuais")
    table(ws, [h for h, _ in cols],
          [[r.get(k) for _, k in cols] for r in current],
          widths=[11, 34, 30, 15, 10, 11, 13, 30, 34, 36, 14, 13, 13, 13, 14, 11, 44, 20, 52, 24,
                  18, 10, 18, 20, 22, 11, 40, 20, 32, 18, 16, 16, 16, 14, 14, 24, 12, 18, 14, 30,
                  13, 13, 15, 12, 36, 40, 36, 30, 60, 60, 44, 44, 50, 44, 44, 14, 50, 30, 42, 36,
                  18, 12, 10, 11, 14, 18, 12, 12, 22, 22, 22],
          pct_cols=(12, 14, 34), link_cols=(10,))

    # Modelo
    ws = wb.create_sheet("Modelo")
    mcols = list(modelo[0].keys()) if modelo else []
    table(ws, mcols, [[m.get(c) for c in mcols] for m in modelo],
          widths=[max(12, min(34, len(c) + 2)) for c in mcols])

    # Algoritmo
    ws = wb.create_sheet("Algoritmo")
    pares = []
    for linha in ALGORITMO_TEXTO.splitlines():
        if linha.startswith("# "):
            continue
        if linha.startswith("## "):
            pares.append((linha[3:], ""))
        elif linha.strip():
            pares.append(("", linha))
    text_sheet(ws, "Algoritmo de recomendação estilo feed — desenho e validação", pares, w1=34, w2=140)
    r = ws.max_row + 2
    ws.cell(row=r, column=1, value="Correlações medidas com estrelas (fato, não hipótese)").font = Font(bold=True)
    r += 1
    for h, c in zip(["Variável", "n", "Pearson", "Spearman"], range(1, 5)):
        cell = ws.cell(row=r, column=c, value=h); cell.fill, cell.font = head_fill, head_font
    for v, n, p, s in st["correlacoes"]:
        r += 1
        ws.cell(row=r, column=1, value=v); ws.cell(row=r, column=2, value=n)
        ws.cell(row=r, column=3, value=round(p, 3) if p is not None else None)
        ws.cell(row=r, column=4, value=round(s, 3) if s is not None else None)

    # Fontes e links
    ws = wb.create_sheet("Fontes e links")
    frows = []
    for r in current:
        vr = {}
        try:
            vr = json.loads(r["visual_reading"]) if r["visual_reading"] else {}
        except Exception:
            vr = {}
        ext = (vr.get("extraction") or {}) if isinstance(vr, dict) else {}
        frows.append([r["stars"], r["nome_atual"], r["nome_no_snapshot"], r["champion_name"],
                      r["position"], r["layer"], r["source_label"], r["source_url"],
                      r["source_date"], EXTRACAO.get(r["layer"], ""), r["evidence"],
                      r["unconfirmed"], ext.get("status") or "",
                      jdump(vr.get("confirmed")) if isinstance(vr, dict) else "",
                      jdump(vr.get("probable")) if isinstance(vr, dict) else "",
                      r["stats_text"], r["build_id"]])
    table(ws, ["Estrelas", "Build (nome atual)", "Nome no snapshot", "Campeão", "Rota",
               "Fonte (camada)", "Rótulo da fonte", "Link (vídeo/post/página)", "Data na fonte",
               "De onde veio / como foi extraído", "Evidência", "Não confirmado",
               "Leitura visual: status", "Leitura visual: confirmado",
               "Leitura visual: provável", "Estatística em texto", "build_id"],
          frows, widths=[10, 34, 30, 15, 10, 13, 36, 40, 14, 52, 36, 30, 16, 36, 36, 40, 42],
          link_cols=(8,))

    # Eventos
    ws = wb.create_sheet("Eventos")
    ecols = [("event_id", "event_id"), ("Tipo", "type"), ("Estrelas", "stars"),
             ("Build (nome atual)", "nome_atual"), ("Nome no snapshot", "nome_no_snapshot"),
             ("Campeão", "champion_name"), ("Rota", "position"), ("Categoria", "category"),
             ("Fonte (camada)", "layer"), ("Conceito", "concept_label"),
             ("Rótulo da fonte", "source_label"), ("Link da fonte", "source_url"),
             ("Win rate", "win_rate"), ("Amostra", "play_sample"), ("Pick rate", "pick_rate"),
             ("Selo", "effectiveness"), ("Chance baixa?", "low_chance"),
             ("Keystone", "keystone_name"), ("Itens do núcleo (ids)", "core_item_ids"),
             ("Build completa (ids)", "full_item_ids"), ("Tags", "tags"),
             ("Resultado", "outcome"), ("Origem", "origin"), ("Revisão", "revision"),
             ("Fingerprint", "fingerprint"), ("build_id", "build_id"),
             ("canonical_key", "canonical_key"), ("Criado no cliente", "client_created_at"),
             ("Registrado em", "created_at")]
    table(ws, [h for h, _ in ecols], [[e.get(k) for _, k in ecols] for e in events],
          widths=[38, 10, 10, 34, 30, 15, 10, 11, 13, 30, 36, 36, 11, 11, 11, 13, 11, 22, 20, 24,
                  14, 14, 10, 10, 22, 42, 36, 22, 22],
          pct_cols=(13, 15), link_cols=(12,))

    # Estatísticas
    ws = wb.create_sheet("Estatísticas")
    ws.column_dimensions["A"].width = 52
    for col, w in zip("BCD", (18, 20, 20)):
        ws.column_dimensions[col].width = w
    r = 1
    ws.cell(row=r, column=1, value="Estatísticas do banco de notas").font = title_font; r += 2
    resumo = [("Builds avaliadas", st["total"]), ("Eventos", st["eventos"]),
              ("Média de estrelas", round(st["media"], 3)), ("Distribuição", dist_txt),
              ("Campeões distintos", st["campeoes"]),
              ("Com link direto da fonte", st["com_link"]),
              ("Nome mudou na renomeação", st["nome_mudou"])]
    if "anterior" in st:
        a = st["anterior"]
        resumo += [("Fotografia anterior (builds)", a["total"]),
                   ("Média anterior", round(a["media"], 3)),
                   ("Builds novas desde a anterior", a["novas"]),
                   ("Média das novas", round(a["media_novas"], 3) if a["media_novas"] else None),
                   ("Distribuição das novas", ", ".join(f"{s}★={a['dist_novas'].get(s,0)}" for s in range(6)))]
    for k, v in resumo:
        ws.cell(row=r, column=1, value=k).font = Font(bold=True)
        ws.cell(row=r, column=2, value=v); r += 1
    r += 1
    for titulo, rows in [("Por fonte (camada)", st["por_camada"]), ("Por rota", st["por_rota"]),
                         ("Por conceito", st["por_conceito"]), ("Por categoria", st["por_categoria"]),
                         ("Por selo de efetividade", st["por_selo"]), ("Por keystone", st["por_keystone"]),
                         ("Por rótulo de fonte", st["por_fonte"])]:
        ws.cell(row=r, column=1, value=titulo).font = Font(bold=True, size=12); r += 1
        for h, c in zip(["Valor", "Builds", "Média"], range(1, 4)):
            cell = ws.cell(row=r, column=c, value=h); cell.fill, cell.font = head_fill, head_font
        r += 1
        for k, n, m in rows:
            ws.cell(row=r, column=1, value=k); ws.cell(row=r, column=2, value=n)
            ws.cell(row=r, column=3, value=round(m, 3)); r += 1
        r += 1
    ws.cell(row=r, column=1, value="Campeões mais avaliados").font = Font(bold=True, size=12); r += 1
    for nome, n in st["top_campeoes"]:
        ws.cell(row=r, column=1, value=nome); ws.cell(row=r, column=2, value=n); r += 1
    r += 1
    ws.cell(row=r, column=1, value="Cobertura estatística (vazio = sem dado da fonte, nunca zero)").font = Font(bold=True, size=12); r += 1
    for k, v in st["cobertura"].items():
        ws.cell(row=r, column=1, value=k)
        ws.cell(row=r, column=2, value=v[0])
        ws.cell(row=r, column=3, value=round(v[1], 4) if v[1] is not None else None)
        ws.cell(row=r, column=4, value=round(v[2], 4) if v[2] is not None else None)
        r += 1
    r += 1
    ws.cell(row=r, column=1, value="Correlações com estrelas (aba Modelo)").font = Font(bold=True, size=12); r += 1
    for h, c in zip(["Variável", "n", "Pearson", "Spearman"], range(1, 5)):
        cell = ws.cell(row=r, column=c, value=h); cell.fill, cell.font = head_fill, head_font
    r += 1
    for v, n, p, s in st["correlacoes"]:
        ws.cell(row=r, column=1, value=v); ws.cell(row=r, column=2, value=n)
        ws.cell(row=r, column=3, value=round(p, 3) if p is not None else None)
        ws.cell(row=r, column=4, value=round(s, 3) if s is not None else None); r += 1

    # Dicionário
    ws = wb.create_sheet("Dicionário")
    dic = [
        ("stars / estrelas_alvo", "Notas atuais, Modelo, CSVs", "inteiro 0–5", "Quão off-meta e interessante a build é (5 = off-meta e interessante; 0 = totalmente meta ou zero interessante)."),
        ("nome_atual / nome_no_snapshot", "todas", "texto", "Apelido único atual da biblioteca / nome no momento da nota (snapshot). Rastreabilidade da renomeação."),
        ("build_id / canonical_key", "todas", "texto", "Id estável da aparição campeão+rota+camada / chave sem sufixo de rota (criador/curadoria)."),
        ("layer (fonte/camada)", "todas", "statistical/keystone/meta/meta-variant/curadoria/vinylol/mylon", "Origem da build; ver aba Fontes e links e README."),
        ("concept / concept_label", "todas", "código + rótulo", "Conceito de gameplay (ex.: ap-onhit, ap-queimadura, critico)."),
        ("win_rate / pick_rate", "Notas atuais, Modelo", "fração 0–1 (exibida em %)", "Taxas da fonte (OP.GG) quando existem; vazio = sem dado, nunca inventado."),
        ("play_sample", "Notas atuais, Modelo", "inteiro", "Partidas da amostra estatística; mediana minúscula — encolher win rate."),
        ("effectiveness / low_chance", "Notas atuais, Modelo", "alta/media/baixa/muito-baixa + bool", "Selo de efetividade e aviso de chance baixa com motivo."),
        ("core/full_item_ids + nomes", "Notas atuais", "ids Data Dragon + nomes", "Núcleo e build completa; nomes via catalogo.json."),
        ("keystone / runas / árvores", "Notas atuais", "nomes + ids", "Página de runas completa quando a fonte mostra; keystone obrigatória."),
        ("required_* (completude)", "Notas atuais, Modelo", "complete/partial/pending", "Itens/runas/ordem de compra. Itens+runas = pronta para usar; ordem é bônus."),
        ("evidence / unconfirmed / visual_reading", "Notas atuais, Fontes e links", "texto/JSON", "Nível de evidência e o que ficou provável/não confirmado — nada inventado."),
        ("fingerprint / revision / stale_version", "Notas atuais, Eventos", "hash/inteiro/bool", "Versão da build avaliada; detecta voto em versão anterior."),
        ("event_id / type", "Eventos", "UUID; set/remove", "Histórico append-only idempotente; remove = tombstone (≠ nota 0)."),
        ("outcome / tags", "Notas atuais, Eventos", "texto", "Resultado ao jogar e tags do voto (opcionais; hoje quase tudo vazio/não informar)."),
    ] + [(v, "Modelo (derivada)", "numérico/flag", d) for v, d in MODELO_DOC]
    table(ws, ["Variável", "Onde aparece", "Tipo / valores", "Significado e origem"], dic,
          widths=[44, 26, 34, 110])
    for row in ws.iter_rows(min_row=2):
        for c in row:
            c.alignment = wrap

    # Observações
    ws = wb.create_sheet("Observações")
    ant = st.get("anterior", {})
    text_sheet(ws, "Observações e comentários", [
        ("Objetivo do banco", "Banco rotulado pelas estrelas do Heitor para achar o padrão que se repete e construir a equação/algoritmo próprio estilo feed. META é fácil (dados tipo OP.GG); o difícil é classificar o que não é meta."),
        ("Utopia", "Build completamente bizarra, que ninguém joga, com boneco que ninguém joga, do jeito mais estranho possível, com 100% de win rate. Impossível e sabido: é a direção. Vitória é a métrica menos importante."),
        ("Retrato desta fotografia", f"{st['total']} builds avaliadas, {st['eventos']} eventos, média {fmt(st['media'])}, distribuição {dist_txt}, {st['campeoes']} campeões distintos, {st['com_link']} com link direto da fonte."),
        ("O que mudou desde as 201", f"Fotografia anterior: {ant.get('total','—')} builds, média {fmt(ant.get('media'))}. Novas builds avaliadas: {ant.get('novas','—')} (média {fmt(ant.get('media_novas'))}). A rodada nova ampliou muito as camadas statistical/keystone e as rotas ADC/suporte/jungle, mantendo a média alta — sinal de que ele continua rankeando primeiro o que interessa."),
        ("Gosto que já aparece", "Conceitos AP em boneco que não devia ser AP (ataques básicos, queimadura, explosão, aceleração) e on-hit de velocidade de ataque concentram notas altas; lutador/conceito de vídeo com leitura parcial fica embaixo e letalidade no meio. Ver médias por conceito e correlações na aba Estatísticas — sempre com o viés de seleção em mente."),
        ("Viés de seleção (crítico)", "Quase não há 0/1 e quase não há META avaliada. Sem exemplos negativos, o algoritmo aprende o que ele ama, mas mal o que rejeita. Próxima rodada mais valiosa: rankear builds meta e sem graça dando 0/1 sem dó."),
        ("Fontes e links", f"Link direto em {st['com_link']} de {st['total']} builds (vídeo do Mylon, post/reel do @vinylol1 ou página da curadoria). Link vazio = não localizado na catalogação, não ausência de fonte. Método de extração por camada na aba Fontes e links."),
        ("Nomes únicos", f"{st['nome_mudou']} das builds avaliadas mudaram de nome na renomeação para apelidos únicos. nome_atual é o nome de hoje; nome_no_snapshot é o que o Heitor viu ao votar. O id não mudou: notas e favoritos intactos."),
        ("Estatísticas: cuidado", "Win/pick rate são frações 0–1 exibidas em %. Só parte das builds tem estatística pública; criador/curadoria normalmente não têm. Amostra mediana minúscula: win rate cru engana. Na aba Modelo, usar win_rate_encolhida_k20 ou Wilson."),
        ("Completude", "Itens + página de runas (keystone obrigatória) = pronta para usar; ordem de compra é bônus ('Ordem de compra não identificada' quando não detectada). Nota alta em build pendente continua válida como rótulo de interesse."),
        ("Snapshot do voto", "Cada nota guarda a fotografia da build no momento da avaliação e um fingerprint. Se a build mudar em patch futuro, sabe-se exatamente o que foi avaliado."),
        ("Sincronização", "Muse é o banco autoritativo; o site é espelho com escrita protegida pelo código pessoal. Sincronização por event_id nas varreduras das 14h/23h30 e sob demanda. Eventos de validação (teste-sol-validacao) nunca entram."),
        ("Como regenerar", "python3 gerar_dataset.py (na pasta do dataset) regenera CSVs, planilha, README, ALGORITMO.md, MANIFEST e o pacote github-package/ a partir do JSON integral + catalogo.json + rename-map.json."),
        ("Próximos passos sugeridos", "1) Rodada de notas negativas (meta/sem graça = 0/1). 2) Validar a equação da aba Algoritmo com split temporal contra baselines. 3) Nova fotografia a cada rodada grande, comparando distribuição/médias/correlações."),
    ])
    wb.save(path)

# ---------------------------------------------------------------- documentos
def write_readme(path, exp, st):
    dist = ", ".join(f"{s}★ = {st['dist'].get(s,0)}" for s in range(6))
    cov = st["cobertura"]; ant = st.get("anterior", {})
    corr = "\n".join(
        f"| {v} | {n} | {fmt(p,3)} | {fmt(s,3)} |" for v, n, p, s in st["correlacoes"][:12])
    txt = f"""# OFF-Meta Builds — banco rotulado de notas do Heitor

Fotografia documentada do banco de avaliações usado para construir o algoritmo
próprio de builds off-meta. Gerado a partir da ação `exportratings` do espaço
Muse `off-meta-builds` (banco autoritativo), exportação de {exp.get('exportedAt')} (UTC),
patch {exp.get('patch')}.

**Objetivo:** tratar estes dados e descobrir uma equação para indicar as melhores
builds/campeões para o Heitor, simulando um algoritmo de feed de rede social
(TikTok/Instagram) — afinidade aprendida das estrelas + bizarrice/raridade +
novidade/diversidade, com vitória como tempero mínimo. Desenho completo em
[`ALGORITMO.md`](ALGORITMO.md) e na aba **Algoritmo** da planilha; dataset pronto
para modelagem na aba **Modelo** e em `ratings-modelo.csv`.

## Arquivos

| Arquivo | Conteúdo |
|---|---|
| `ratings-export-2026-12-12.json` | Exportação integral sem perda: votos atuais (build resolvida + snapshot do voto) e histórico de eventos. Fonte para restaurar/treinar. |
| `ratings-current.csv` | 1 linha por build avaliada, todas as variáveis achatadas (inclui nome_atual e nome_no_snapshot). |
| `ratings-events.csv` | 1 linha por evento (dar/mudar/remover nota). |
| `ratings-modelo.csv` | Dataset de modelagem: alvo = estrelas + variáveis limpas e derivadas sem vazamento (ver Dicionário). |
| `off-meta-builds-notas-2026-12-12.xlsx` | Planilha com 9 abas: Capa, Notas atuais, Modelo, Algoritmo, Fontes e links, Eventos, Estatísticas, Dicionário, Observações. |
| `catalogo.json` | Catálogo Data Dragon (itens/runas/feitiços/árvores) para traduzir ids em nomes e perfis. |
| `rename-map.json` | Mapa build_id → nome atual (apelidos únicos da biblioteca). |
| `gerar_dataset.py` | Script que regenera CSVs, planilha, README, ALGORITMO.md, MANIFEST e o pacote GitHub. |
| `ALGORITMO.md` | Equação/feed propostos, cálculo de cada termo, validação e vieses. |
| `MANIFEST.sha256` | Hashes e contagens de integridade. |
| `arquivo/` | Fotografias anteriores preservadas (ex.: 201 notas). |
| `github-package/dados-notas/` | Espelho do que vai para a branch de dados no GitHub (só texto UTF-8; o .xlsx binário não vai — CSVs carregam os dados e o script regenera a planilha). |

## Semântica da nota (definida pelo Heitor em 12/12/2026)

- Escala inteira de **0 a 5 estrelas** = quão **off-meta e interessante** a build é.
- **5** = off-meta e interessante. **0** = totalmente meta ou zero interessante.
- 0 é nota válida, diferente de sem nota e de remover (tombstone).
- Não mede diversão ao jogar nem força/vitória. Utopia declarada: a build mais
  bizarra possível, com boneco que ninguém joga, do jeito mais estranho possível,
  com 100% de win rate (impossível — é a direção; vitória é o menos importante).
- `rating_scale` = `offmeta-interesse-0-5` carimba o significado de cada voto.

## Fontes das builds (camada `layer`)

| Camada | O que é | Fonte primária |
|---|---|---|
| `meta` / `meta-variant` | META consolidada e variantes | OP.GG patch 16.24, ranqueadas globais |
| `statistical` | Build completa em rota/núcleo raro, selo de chance baixa | OP.GG, sem corte de amostra |
| `keystone` | Variação por runa principal | OP.GG |
| `curadoria` | Especialistas/one-tricks e curadoria por rota | Pesquisa na internet, com fonte quando localizada |
| `vinylol` | Builds nomeadas do @vinylol1 | Instagram (slides/legenda/leitura visual); link quando localizado |
| `mylon` | Builds exóticas do Mylon | YouTube @mylonzete (runas, card final, compras, transcrição); link quando localizado |

Regras da biblioteca: toda build mostra todos os itens e a página de runas
(keystone obrigatória); ordem de compra é bônus; nada é inventado —
provável/não confirmado fica marcado. Nomes: apelido único por build
(`nome_atual`); `nome_no_snapshot` preserva o nome visto ao votar.

## Estatísticas desta fotografia

- Builds avaliadas: **{st['total']}** · Eventos: **{st['eventos']}** · Média: **{fmt(st['media'])}** · Distribuição: {dist}
- Campeões distintos: {st['campeoes']} · Com link direto da fonte: {st['com_link']} · Nome mudou na renomeação: {st['nome_mudou']}
- Fotografia anterior: {ant.get('total','—')} builds (média {fmt(ant.get('media'))}); novas desde então: {ant.get('novas','—')} (média {fmt(ant.get('media_novas'))}).
- Cobertura estatística: win_rate em {cov['win_rate'][0]}/{st['total']} (média {fmt(cov['win_rate'][1],3)}, mediana {fmt(cov['win_rate'][2],3)}); amostra em {cov['play'][0]} (média {fmt(cov['play'][1],1)}, mediana {fmt(cov['play'][2],1)}, máx. {cov['play'][3]}); pick_rate em {cov['pick_rate'][0]} (média {fmt(cov['pick_rate'][1],3)}, mediana {fmt(cov['pick_rate'][2],3)}). Vazio = sem dado da fonte, nunca zero.

{stats_md_table("Por fonte (camada)", st["por_camada"])}
{stats_md_table("Por rota", st["por_rota"])}
{stats_md_table("Por conceito", st["por_conceito"])}
{stats_md_table("Por selo de efetividade", st["por_selo"])}

### Correlações com estrelas (aba Modelo; fato medido, com viés de seleção)

| Variável | n | Pearson | Spearman |
|---|---:|---:|---:|
{corr}

Leitura: correlação não é causa e a amostra é enviesada para o que o Heitor já
gosta. Médias LOO (conceito/campeão/fonte) tendem a correlacionar porque resumem
o gosto passado — é exatamente o termo de afinidade da equação, a validar com
split temporal (ver ALGORITMO.md), nunca com split aleatório.

## Variáveis derivadas do Modelo (resumo)

""" + "\n".join(f"- `{v}` — {d}" for v, d in MODELO_DOC) + f"""

Dicionário completo de todas as variáveis: aba **Dicionário** da planilha.

## Proveniência, sincronização e regeneração

- Banco autoritativo: espaço Muse `off-meta-builds`. Espelho no site
  https://off-meta-builds.vercel.app (Blob privado, escrita com código pessoal),
  sincronizado por `event_id` nas varreduras das 14h/23h30 e sob demanda.
- Eventos de validação (`teste-sol-validacao`) nunca entram neste banco.
- Restaurar/treinar: JSON integral ou CSVs; reimportar deduplicando por `event_id`.
- Regenerar tudo: `python3 gerar_dataset.py` nesta pasta (requer `openpyxl` para a planilha).
- Cuidados: distribuição enviesada para notas altas e quase sem negativos;
  médias descrevem o gosto dentro do avaliado, não a biblioteca inteira;
  win rate de amostra minúscula exige encolhimento.
"""
    open(path, "w", encoding="utf-8").write(txt)

def write_package(pasta, exp, st):
    pkg = os.path.join(pasta, "github-package", "dados-notas")
    if os.path.isdir(os.path.join(pasta, "github-package")):
        shutil.rmtree(os.path.join(pasta, "github-package"))
    os.makedirs(pkg)
    arquivos = ["ratings-export-2026-12-12.json", "ratings-current.csv", "ratings-events.csv",
                "ratings-modelo.csv", "catalogo.json", "rename-map.json",
                "gerar_dataset.py", "ALGORITMO.md"]
    for f in arquivos:
        shutil.copy2(os.path.join(pasta, f), os.path.join(pkg, f))
    dist = ", ".join(f"{s}★={st['dist'].get(s,0)}" for s in range(6))
    readme = f"""# 📊 OFF-Meta Builds — dados do banco de notas (branch de dados)

> **O que é isto:** fotografia completa e documentada das avaliações do Heitor
> ({st['total']} builds avaliadas, {st['eventos']} eventos, média {fmt(st['media'])} estrelas;
> distribuição {dist}; patch {exp.get('patch')}, exportado em {exp.get('exportedAt')} UTC).
> Objetivo: tratar os dados e descobrir uma **equação que indique as melhores
> builds/campeões** para ele, simulando um **algoritmo de feed de rede social
> (TikTok/Instagram)** — afinidade aprendida das estrelas + bizarrice/raridade +
> novidade/diversidade, vitória como tempero mínimo.

## ⭐ Escala das estrelas (leia antes de modelar)

**0–5 = quão off-meta e interessante a build é.** 5 = off-meta e interessante;
0 = totalmente meta ou zero interessante. Não é diversão nem força. Utopia: a
build mais bizarra possível, com boneco que ninguém joga, do jeito mais estranho
possível, com 100% de win rate (impossível — é a direção).

## 📁 Arquivos

| Arquivo | Conteúdo |
|---|---|
| `ratings-modelo.csv` | **Comece aqui para a equação**: 1 linha/build, alvo `estrelas_alvo`, variáveis limpas e derivadas sem vazamento (médias leave-one-out, win rate encolhida, raridade, flags). |
| `ratings-current.csv` | Todas as variáveis achatadas por build avaliada (itens/runas/feitiços com ids e nomes, fonte/link, completude, snapshot). |
| `ratings-events.csv` | Histórico completo de votos (dar/mudar/remover), append-only por `event_id`. |
| `ratings-export-2026-12-12.json` | Exportação integral sem perda (build resolvida + snapshot de cada voto). |
| `ALGORITMO.md` | Desenho da equação/feed: termos, pesos hipotéticos, como calcular cada um, validação temporal e vieses. |
| `catalogo.json` | Itens/runas/feitiços do Data Dragon (ids → nomes, stats, tags). |
| `rename-map.json` | build_id → nome atual (apelidos únicos); `nome_no_snapshot` nos CSVs guarda o nome ao votar. |
| `gerar_dataset.py` | Regenera CSVs, planilha .xlsx (9 abas), README e manifesto a partir do JSON. |

## 📗 E a planilha Excel?

O `.xlsx` é binário e **não vai para o GitHub** (o conector só aceita texto
UTF-8). Os CSVs acima carregam os mesmos dados; para regenerar a planilha
completa (Capa, Notas atuais, Modelo, Algoritmo, Fontes e links, Eventos,
Estatísticas, Dicionário, Observações):

```bash
pip install openpyxl
python3 gerar_dataset.py
```

## ⚠️ Vieses (importante para a equação)

- Quase não há notas 0/1: o Heitor rankeou primeiro o que interessa. O modelo
  aprende bem o que ele ama, mal o que rejeita — rodada de notas negativas em
  builds meta/sem graça é o próximo experimento.
- Win/pick rate só existem para parte das builds (OP.GG); criador/curadoria não
  têm estatística pública. Vazio = sem dado, nunca zero. Amostra mediana
  minúscula: usar `win_rate_encolhida_k20`/Wilson, nunca o cru.
- Validar com **split temporal** (`ordem_temporal_nota`), métricas de ranking
  (NDCG@10, Precision@10) e baselines — detalhes em `ALGORITMO.md`.

## 🔄 Proveniência

Banco autoritativo no espaço Muse `off-meta-builds`; espelho no site
off-meta-builds.vercel.app sincronizado por `event_id`. Esta pasta é uma
fotografia datada para análise/versionamento — não é o banco vivo.
"""
    open(os.path.join(pkg, "README.md"), "w", encoding="utf-8").write(readme)
    return pkg

def write_manifest(pasta, exp, st):
    linhas = []
    for f in sorted(os.listdir(pasta)):
        p = os.path.join(pasta, f)
        if os.path.isfile(p) and f != "MANIFEST.sha256":
            h = hashlib.sha256(open(p, "rb").read()).hexdigest()
            linhas.append(f"{h}  {f}  ({os.path.getsize(p)} bytes)")
    linhas.append(f"# ratings={st['total']} events={st['eventos']} exported_at={exp.get('exportedAt')} patch={exp.get('patch')}")
    open(os.path.join(pasta, "MANIFEST.sha256"), "w", encoding="utf-8").write("\n".join(linhas) + "\n")

def write_csv(path, rows):
    if not rows:
        return
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
        w.writeheader(); w.writerows(rows)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pasta", default=os.path.dirname(os.path.abspath(__file__)))
    ap.add_argument("--sem-pacote", action="store_true")
    args = ap.parse_args()
    pasta = args.pasta
    exp, cat, rename, anterior = load(pasta)
    current, events, items = flatten(exp, cat, rename)
    modelo = build_modelo(current, items)
    st = compute_stats(current, events, modelo, anterior)
    assert len(current) == exp["total"], (len(current), exp["total"])
    assert len(events) == exp["eventsTotal"], (len(events), exp["eventsTotal"])
    write_csv(os.path.join(pasta, "ratings-current.csv"), current)
    write_csv(os.path.join(pasta, "ratings-events.csv"), events)
    write_csv(os.path.join(pasta, "ratings-modelo.csv"), modelo)
    open(os.path.join(pasta, "ALGORITMO.md"), "w", encoding="utf-8").write(ALGORITMO_TEXTO)
    write_xlsx(os.path.join(pasta, "off-meta-builds-notas-2026-12-12.xlsx"),
               exp, current, events, modelo, st)
    write_readme(os.path.join(pasta, "README.md"), exp, st)
    if not args.sem_pacote:
        pkg = write_package(pasta, exp, st)
        print("pacote:", pkg)
    write_manifest(pasta, exp, st)
    print(f"OK ratings={st['total']} events={st['eventos']} media={st['media']:.3f} "
          f"dist={dict(sorted(st['dist'].items()))} campeoes={st['campeoes']}")
    for v, n, p, s in st["correlacoes"]:
        print(f"corr {v}: n={n} pearson={p if p is None else round(p,3)} spearman={s if s is None else round(s,3)}")

if __name__ == "__main__":
    main()
