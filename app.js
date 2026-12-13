import { params, weights, weightConfigs, WEIGHT_LABEL } from "./weights.js";
import { describe, rank } from "./engine.js";
import { experiment, MODEL_LABEL } from "./experiment.js";
import {
  snapshotFromBuild, canonicalKey, isAvailable, keystoneIdOf, hasItems,
} from "./ratings-core.js";
"use strict";
/* OFF-Meta Builds — site público completo (SPA estática, sem build step).
   Dados gerados por scripts/build_data.py a partir da exportação integral da
   biblioteca do espaço Muse (ações gethome + getchampion dos 173 campeões).
   Regra: itens + página de runas obrigatórios; ordem de compra é bônus —
   quando não detectada, mostra "Ordem de compra não identificada".
   Provável nunca é exibido como confirmado; nada é inventado. */

const ROUTES = ["top", "jungle", "mid", "adc", "support"];
const ROUTE_LABEL = { top: "TOP", jungle: "JUNGLE", mid: "MID", adc: "ADC", support: "SUPORTE" };
const TROLL_MSG =
  "Não precisa trollar tanto assim também, dê uma olhada nas outras opções de campeões kkkkk";
let DD;
const DD_RUNE = "https://ddragon.leagueoflegends.com/cdn/img";
const LAYER_LABEL = {
  meta: "Estatísticas OP.GG",
  "meta-variant": "Estatísticas OP.GG",
  statistical: "Estatísticas OP.GG",
  keystone: "Estatísticas OP.GG",
  curadoria: "Curadoria",
  vinylol: "@vinylol1",
  mylon: "Mylon",
};
const EFF_LABEL = {
  alta: "Efetividade ALTA",
  media: "Efetividade MÉDIA",
  baixa: "⚠ Efetividade BAIXA",
  "muito-baixa": "⚠ Efetividade MUITO BAIXA",
};
const TRIO_LABEL = { complete: "completo", partial: "parcial", pending: "pendente" };
const CONF_LABEL = {
  confirmed: "confirmado",
  probable: "provável",
  unconfirmed: "não confirmado",
  partial: "parcial",
  pending: "pendente",
  complete: "completo",
};

let INDEX = null;
let CREATORS = null;
const buildRegistry = new Map(); // build_id -> build (snapshot da avaliação)
const champCache = new Map();
const app = document.getElementById("app");

/* ---------- utilidades ---------- */
function esc(s) {
  return String(s ?? "").replace(/[&<>\"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function norm(s) {
  return String(s || "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]/g, "");
}
function pct(rate, digits = 1) {
  if (rate == null || Number.isNaN(rate)) return "—";
  return (rate * 100).toFixed(digits).replace(".", ",") + "%";
}
function num(n) {
  return n == null ? "—" : Number(n).toLocaleString("pt-BR");
}
async function fetchJson(path) {
  const res = await fetch(path,{signal:AbortSignal.timeout(15000)});
  if (!res.ok) throw new Error(`Falha ao carregar ${path} (${res.status})`);
  return res.json();
}
function champByKey(key) {
  return INDEX.champions.find((c) => c.key === key) || null;
}
function champName(key) {
  const c = champByKey(key);
  return c ? c.name : key;
}
function champIcon(key) { return `${DD}/champion/${key}.png`; }

/* ---------- favoritos (localStorage) ---------- */
const FAV_KEY = "off-meta-builds:favoritos";
function loadFavs() {
  try { return JSON.parse(localStorage.getItem(FAV_KEY)) || []; }
  catch(error) { console.warn(error.message); return []; }
}
function saveFavs(favs) { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); }
function isFav(id) { return loadFavs().some((f) => f.id === id); }
function toggleFav(entry) {
  const favs = loadFavs();
  const i = favs.findIndex((f) => f.id === entry.id);
  if (i >= 0) favs.splice(i, 1); else favs.push(entry);
  saveFavs(favs);
  return i < 0;
}

/* ---------- catálogo: itens, runas, feitiços ---------- */
function itemName(id) {
  const it = INDEX.catalog.items[String(id)];
  return it ? it.name : `Item ${id} (não catalogado no patch)`;
}
function itemHtml(id, extra = "") {
  const it = INDEX.catalog.items[String(id)];
  const name = itemName(id);
  const title = it
    ? `${name}${it.gold ? ` · ${num(it.gold)} de ouro` : ""}${it.plaintext ? ` — ${it.plaintext}` : ""}`
    : `${name} — citado na fonte, ausente do catálogo do patch; adaptação necessária`;
  return `<div class="item${extra}"><img src="${DD}/item/${id}.png" alt="${esc(name)}" loading="lazy" title="${esc(title)}" onerror="this.style.visibility='hidden'"><div class="iname">${esc(name)}</div></div>`;
}
function itemsHtml(ids) {
  if (!ids || !ids.length) return `<p class="order-missing">Itens não identificados na fonte</p>`;
  return `<div class="items">${ids.map((id) => itemHtml(id)).join("")}</div>`;
}
function runeName(id) {
  const r = INDEX.catalog.runes[String(id)];
  return r ? r.name : `Runa ${id}`;
}
function runeHtml(id, isKeystone = false, suffix = "") {
  const r = INDEX.catalog.runes[String(id)];
  const name = runeName(id) + suffix;
  const icon = r && r.icon
    ? `<img src="${DD_RUNE}/${esc(r.icon)}" alt="" loading="lazy" title="${esc(r.shortDesc || name)}">`
    : "";
  return `<div class="rune${isKeystone ? " keystone" : ""}">${icon}<span>${esc(name)}</span></div>`;
}
function treeName(id) {
  const t = INDEX.catalog.trees[String(id)];
  return t ? t.name : `Árvore ${id}`;
}
function spellHtml(id) {
  const s = INDEX.catalog.spells[String(id)];
  if (!s) return `<div class="item"><div class="iname">Feitiço ${id}</div></div>`;
  const icon = s.icon ? `${DD}/spell/${s.icon}` : "";
  return `<div class="item">${icon ? `<img src="${esc(icon)}" alt="${esc(s.name)}" loading="lazy" title="${esc(s.desc || s.name)}">` : ""}<div class="iname">${esc(s.name)}</div></div>`;
}

/* ---------- blocos da build ---------- */
function orderHtml(build) {
  const vr = build.visualReading;
  const visualOrder = vr && vr.purchaseOrderItemIds && vr.purchaseOrderItemIds.length
    ? vr.purchaseOrderItemIds : null;
  if (visualOrder) {
    const conf = vr.extraction && vr.extraction.purchaseOrder
      ? ` (leitura visual: ${CONF_LABEL[vr.extraction.purchaseOrder] || vr.extraction.purchaseOrder})` : "";
    return `<div class="order">${visualOrder.map((id) => itemHtml(id)).join('<span class="arrow">→</span>')}</div>
      <p class="order-note">Ordem observada na fonte${esc(conf)}.</p>`;
  }
  if (build.requiredTrio && build.requiredTrio.purchaseOrder === "complete" &&
      build.fullIds && build.fullIds.length) {
    return `<div class="order">${build.fullIds.map((id) => itemHtml(id)).join('<span class="arrow">→</span>')}</div>`;
  }
  return `<p class="order-missing">Ordem de compra não identificada</p>`;
}

function runesHtml(build) {
  const vr = build.visualReading;
  if (build.runes) {
    const r = build.runes;
    const primary = (r.primaryIds || []).filter((id) => id)
      .map((id, i) => runeHtml(id, i === 0)).join("");
    const secondary = (r.secondaryIds || []).filter((id) => id)
      .map((id) => runeHtml(id)).join("");
    const frags = (r.statModIds || []).filter((id) => id)
      .map((id) => INDEX.catalog.statMods[String(id)] || `Fragmento ${id}`);
    const stats = r.play
      ? `<p class="order-note">Página jogada em ${num(r.play)} partidas · ${pct(r.winRate)} de vitórias.</p>` : "";
    return `<div class="runes">
        <div class="rune-col"><div class="tree">${esc(treeName(r.primaryTreeId))}</div>${primary || '<p class="order-missing">Runas principais pendentes</p>'}</div>
        <div class="rune-col"><div class="tree">${esc(r.secondaryTreeId ? treeName(r.secondaryTreeId) : "Secundária pendente")}</div>${secondary || '<p class="order-missing">Secundária não identificada</p>'}</div>
      </div>
      ${frags.length ? `<p class="fragments">Fragmentos: ${frags.map(esc).join(" · ")}</p>` : ""}
      ${stats}`;
  }
  const parts = [];
  if (build.keystoneOnly && build.keystoneOnly.keystoneId) {
    parts.push(`<div class="runes"><div class="rune-col"><div class="tree">Runa principal confirmada</div>${runeHtml(build.keystoneOnly.keystoneId, true)}</div>
      ${build.keystoneOnly.secondaryTreeId ? `<div class="rune-col"><div class="tree">Árvore secundária</div><div class="rune"><span>${esc(treeName(build.keystoneOnly.secondaryTreeId))}</span></div></div>` : ""}</div>`);
  } else if (vr && vr.keystoneRuneId) {
    const conf = vr.extraction && vr.extraction.keystoneRune
      ? ` (${CONF_LABEL[vr.extraction.keystoneRune] || vr.extraction.keystoneRune})` : "";
    parts.push(`<div class="runes"><div class="rune-col"><div class="tree">Runa principal${esc(conf)}</div>${runeHtml(vr.keystoneRuneId, true)}</div></div>`);
  }
  if (vr && vr.confirmedRuneIds && vr.confirmedRuneIds.length) {
    parts.push(`<p class="order-note">Runas confirmadas na leitura: ${vr.confirmedRuneIds.map((id) => esc(runeName(id))).join(" · ")}</p>`);
  }
  if (vr && vr.probableRuneIds && vr.probableRuneIds.length) {
    parts.push(`<p class="order-note">Runas prováveis (não confirmadas): ${vr.probableRuneIds.map((id) => esc(runeName(id))).join(" · ")}</p>`);
  }
  parts.push(`<p class="order-missing">Página de runas pendente — menores, secundária e/ou fragmentos ainda não confirmados na fonte.</p>`);
  return parts.join("");
}

function visualReadingHtml(build) {
  const vr = build.visualReading;
  if (!vr) return "";
  const rows = [];
  if (vr.gameplayConcept) rows.push(`<p><b>Conceito de gameplay (leitura do vídeo):</b> ${esc(vr.gameplayConcept)}</p>`);
  if (vr.confirmed && vr.confirmed.length)
    rows.push(`<p><b>Confirmado:</b></p><ul>${vr.confirmed.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`);
  if (vr.probable && vr.probable.length)
    rows.push(`<p><b>Provável (não confirmado):</b></p><ul>${vr.probable.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`);
  const itemList = (label, ids) => {
    if (ids && ids.length)
      rows.push(`<p><b>${label}:</b> ${ids.map((id) => esc(itemName(id))).join(" · ")}</p>`);
  };
  itemList("Itens observados", vr.observedItemIds);
  itemList("Itens planejados (não fechados)", vr.plannedItemIds);
  itemList("Itens prováveis", vr.probableItemIds);
  if (vr.probableItemAlternatives && vr.probableItemAlternatives.length)
    rows.push(`<p><b>Alternativas prováveis:</b> ${vr.probableItemAlternatives.map((x) => esc(Array.isArray(x) ? x.map(itemName).join(" ou ") : x)).join(" · ")}</p>`);
  if (vr.extraction) {
    const e = vr.extraction;
    const fmt = (v) => (v ? (CONF_LABEL[v] || v) : "—");
    rows.push(`<p class="order-note">Extração — itens: ${esc(fmt(e.items))} · ordem: ${esc(fmt(e.purchaseOrder))} · runa principal: ${esc(fmt(e.keystoneRune))} · conceito: ${esc(fmt(e.gameplayConcept))} · status: ${esc(fmt(e.status))}.</p>`);
  }
  if (vr.fieldConfidence) {
    const labels = { boots: "botas", items: "itens", runes: "runas", skillOrder: "habilidades", spells: "feitiços", starters: "iniciais" };
    const fc = Object.entries(vr.fieldConfidence)
      .filter(([, v]) => v)
      .map(([k, v]) => `${labels[k] || k}: ${CONF_LABEL[v] || v}`);
    if (fc.length) rows.push(`<p class="order-note">Confiança por campo — ${fc.map(esc).join(" · ")}.</p>`);
  }
  if (!rows.length) return "";
  return `<div class="visual-reading"><h4>Leitura visual da fonte</h4>${rows.join("")}</div>`;
}

function rankingStats(build, { games, players, share, penalty }) {
  const scope = build.layer === "keystone" ? "página de runas" : "núcleo de itens";
  const globalSample = build.sourceLabel?.includes("ranqueadas globais");
  const worldwide = build.gamesByRegion?.world ?? (globalSample ? build.play : null);
  const brazil = build.gamesByRegion?.BR1 ?? null;
  const cells = [];
  if (build.winRate != null) {
    const digits = build.play != null && build.play < 100 ? 0 : 1;
    cells.push(`<div><dt>Win rate</dt><dd>${pct(build.winRate, digits)}</dd></div>`);
  }
  if (worldwide != null) cells.push(`<div><dt>Partidas no mundo</dt><dd>${num(worldwide)}</dd></div>`);
  if (brazil != null) cells.push(`<div><dt>Partidas no Brasil</dt><dd>${num(brazil)}</dd></div>`);
  const sample = build.play == null
    ? "Sem estatística pública para esta build"
    : `${num(build.play)} ${build.play === 1 ? "partida" : "partidas"} · ${scope}${globalSample ? "" : " · região da amostra não informada"}`;
  const concentration = share == null ? "concentração por jogador desconhecida" : `${pct(share, 0)} da amostra com o jogador mais frequente`;
  const size = games == null ? "Volume desconhecido" : games < params.minimum ? "Amostra pequena" : "Volume inicial suficiente";
  return `<div class="rank-stats">
    ${cells.length ? `<dl>${cells.join("")}</dl>` : ""}
    <small>${esc(sample)}</small>
    <p class="order-note">${size} · ${players == null ? "jogadores distintos desconhecidos" : num(players) + " jogadores distintos"} · ${concentration}${penalty ? " · Ajuste no ranking −" + pct(penalty, 0) : ""}</p>
  </div>`;
}

function buildHtml(build, opts = {}) {
  const isOff = build.category === "offmeta";
  const trio = build.requiredTrio || {};
  buildRegistry.set(build.id, build);
  const row=opts.row??describe(build,champCache.get(build.championKey)?.combos.find(c=>c.position===build.position)?.builds.filter(b=>b.category==="meta")??[],INDEX);
  const available=isAvailable(build);
  const missingLabel=!hasItems(build)&&keystoneIdOf(build)==null?"PENDENTE · SEM ITENS E SEM RUNA PRINCIPAL":!hasItems(build)?"PENDENTE · SEM ITENS":"PENDENTE · SEM RUNA PRINCIPAL";
  const myStars=profile[build.id]?.stars ?? null; // interesse; 0 é nota válida
  const myFun=funProfile[build.id]?.half_stars ?? null; // diversão pós-jogo 1–10
  const fav = isFav(build.id);
  const stats = [];
  if (build.play != null)
    stats.push(`Amostra: <b>${num(build.play)} partidas</b> · <b>${pct(build.winRate)} de vitórias</b>${build.pickRate != null ? ` · ${pct(build.pickRate)} de escolha` : ""}`);
  if (build.statsText) stats.push(esc(build.statsText));
  if (build.skillOrder && build.skillOrder.length)
    stats.push(`Habilidades: <span class="skills">${build.skillOrder.map(esc).join(" › ")}</span>`);
  const bootsAlt = (build.bootsAlt || []).length
    ? `<p class="order-note">Botas alternativas: ${build.bootsAlt.map((b) => `${esc(itemName(b.id))} (${num(b.play)} partidas, ${pct(b.winRate)})`).join(" · ")}</p>` : "";
  const spellAlt = (build.spellAlt || []).length
    ? `<p class="order-note">Feitiços alternativos: ${build.spellAlt.map((pair) => pair.map((id) => esc((INDEX.catalog.spells[String(id)] || {}).name || id)).join(" + ")).join(" · ")}</p>` : "";
  return `<article class="build${isOff ? " off" : ""}" id="build-${esc(build.id)}">
    ${opts.place ? `<div class="place">${opts.place}º lugar${opts.objective ? " · score " + pct(row.rankingScore,0) + (row.partial ? " (parcial)" : "") + " após ajuste da amostra" : ""}${myStars != null ? ` · <span class="rated-mark">interesse ${myStars}★</span>` : ""}${opts.reason ? ` · ${esc(opts.reason)}` : ""}</div>` : ""}
    <div class="build-head">
      ${opts.showChampion ? `<a class="build-champ" href="#/campeao/${esc(build.championKey)}/${esc(build.position || "")}"><img src="${champIcon(build.championKey)}" alt="${esc(champName(build.championKey))}"><span>${esc(champName(build.championKey))}</span></a>` : ""}
      <span class="badge ${isOff ? "off" : "meta"}">${isOff ? "OFF-META" : "META"}</span>
      <span class="badge layer">${esc(LAYER_LABEL[build.layer] || build.layer)}</span>
      <span class="badge ${build.lowChance ? "low" : "eff"}">${esc(EFF_LABEL[build.effectiveness] || build.effectiveness)}</span>
      ${available ? `<span class="badge ready">DISPONÍVEL · ITENS + RUNA PRINCIPAL</span>` : `<span class="badge pending">${missingLabel}</span>`}
      ${myStars != null ? `<span class="badge rated">Interesse: ${myStars}★</span>` : ""}
      ${myFun != null ? `<span class="badge rated fun">Diversão: ${String(myFun/2).replace(".",",")}★</span>` : ""}
      <h3>${esc(build.name)}</h3>
      <button class="fav-btn${fav ? " active" : ""}" data-fav="${esc(build.id)}" data-champion="${esc(build.championKey)}" data-source="${esc(opts.source || "champion")}" title="Favoritar">${fav ? "★" : "☆"}</button>
    </div>
    <p class="concept"><b>${esc(build.conceptLabel || "")}</b>${build.position ? ` · ${esc(ROUTE_LABEL[build.position] || build.position)}` : ""}${build.dateText ? ` · ${esc(build.dateText)}` : ""}</p>
    ${opts.place ? rankingStats(build, row.sample) : ""}
    <div class="strip">${(build.coreIds||[]).map(id=>itemHtml(id)).join("")}</div>
    <p>${esc(build.strengths?.[0]||build.proposal||"Mecânica em investigação")}</p>
    <p><b>Pico teórico (hipótese, não medido)</b> · ${esc(row.peak)}</p><p><b>Risco</b> · ${esc(build.weaknesses?.[0]||build.lowChanceReason||"Desconhecido")}</p>
    <div data-champ="${esc(build.championKey)}" data-rating="${esc(build.id)}">${ratingHtml(build.id)}</div>
    <div class="build-grid">
      <div class="block">
        <h4>Itens completos</h4>
        ${itemsHtml(build.fullIds && build.fullIds.length ? build.fullIds : build.coreIds)}
        ${build.coreIds && build.coreIds.length ? `<h4 class="sub">Núcleo</h4>${itemsHtml(build.coreIds)}` : ""}
        ${build.bootsId ? `<h4 class="sub">Botas</h4>${itemsHtml([build.bootsId])}${bootsAlt}` : `<h4 class="sub">Botas</h4><p class="order-missing">Botas não confirmadas</p>${bootsAlt}`}
        ${build.starters && build.starters.length ? `<h4 class="sub">Itens iniciais</h4>${itemsHtml(build.starters)}` : ""}
        <h4 class="sub">Ordem de compra</h4>
        ${orderHtml(build)}
        ${build.situationalIds && build.situationalIds.length ? `<h4 class="sub">Situacionais</h4>${itemsHtml(build.situationalIds)}` : ""}
        ${build.avoidIds && build.avoidIds.length ? `<h4 class="sub">Evitar</h4>${itemsHtml(build.avoidIds)}` : ""}
        ${build.avoidText ? `<p class="order-note">${esc(build.avoidText)}</p>` : ""}
        <h4 class="sub">Feitiços de invocador</h4>
        ${build.spells && build.spells.length ? `<div class="spells">${build.spells.map(spellHtml).join("")}</div>${spellAlt}` : `<p class="order-missing">Feitiços não confirmados</p>`}
      </div>
      <div class="block">
        <h4>Página de runas</h4>
        ${runesHtml(build)}
        <h4 class="sub">Checklist obrigatório</h4>
        <p class="order-note">Itens: <b>${esc(TRIO_LABEL[trio.items] || trio.items || "—")}</b> · Runas: <b>${esc(TRIO_LABEL[trio.runes] || trio.runes || "—")}</b> · Ordem: <b>${esc(TRIO_LABEL[trio.purchaseOrder] || trio.purchaseOrder || "—")}</b>${trio.missing && trio.missing.length ? `<br>Falta: ${trio.missing.map(esc).join(" · ")}` : ""}</p>
      </div>
    </div>
    <p class="source">Fonte: ${build.sourceUrl ? `<a class="ext" href="${esc(build.sourceUrl)}" target="_blank" rel="noopener">${esc(build.sourceLabel || build.sourceUrl)}</a>` : esc(build.sourceLabel || "—")} · Patch ${esc(INDEX.meta.patch)}</p>
      <details><summary>Como jogar e por que apareceu</summary>
    <p>${esc(row.reason||row.region)} · Confiança ${esc(row.confidence)}</p>
    ${row.signals.L != null ? `<p>${pct(1-row.signals.L,0)} das partidas de ${esc(champName(build.championKey))} foram nesta rota (OP.GG).</p>` : ""}
    <p>Score do Gabinete ${pct(row.base,0)}${row.partial ? ` (parcial: ${pct(row.knownWeight,0)} dos sinais conhecidos; o resto não foi inventado)` : ""} · ${Object.entries(row.signals).map(([k,v])=>({R:"Raridade da build",B:"Diferença da META",L:"Raridade da rota para o campeão",C:"Raridade geral do campeão",E:"Efetividade",P:"Pico intenso e diferente da META (hipótese)"})[k]+" "+(v==null?"desconhecida":pct(v,0))).join(" · ")}</p>
    <p>Wilson 95% · ${row.interval?.map(x=>pct(x,0)).join(" a ")||"desconhecido"} · ${row.sample.players == null ? "Jogadores únicos desconhecidos" : num(row.sample.players) + " jogadores distintos"}</p>
    <p>Iniciais · ${build.starters?.length?"ver itens":"desconhecidos"} · Habilidades · ${build.skillOrder?.join(" › ")||"desconhecidas"} · Alternativas · ${build.situationalIds?.length?"ver itens":"desconhecidas"} · Evitar · ${esc(build.avoidText||"desconhecido")}</p>
    <p>Fases e confrontos · ${esc(build.bestWhen||"Desconhecidos")} · Sequência por fase desconhecida</p>
    ${build.proposal ? `<p class="concept">${esc(build.proposal)}</p>` : ""}
    ${build.lowChance && build.lowChanceReason ? `<p class="warning">⚠ Chance baixa de efetividade — ${esc(build.lowChanceReason)}. Não é impossível: a gameplay do jogador define se funciona.</p>` : ""}
    ${build.evidence ? `<p class="concept"><b>Evidência:</b> ${esc(build.evidence)}</p>` : ""}
    ${build.howToPlay ? `<p class="concept"><b>Como jogar:</b> ${esc(build.howToPlay)}</p>` : ""}
    ${build.bestWhen ? `<p class="concept"><b>Quando funciona:</b> ${esc(build.bestWhen)}</p>` : ""}
    ${build.synergy ? `<p class="concept"><b>Sinergia:</b> ${esc(build.synergy)}</p>` : ""}
    ${(build.strengths && build.strengths.length) || (build.weaknesses && build.weaknesses.length) ? `<div class="pros-cons">
      ${build.strengths && build.strengths.length ? `<div><h4>Pontos fortes</h4><ul>${build.strengths.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
      ${build.weaknesses && build.weaknesses.length ? `<div><h4>Pontos fracos</h4><ul>${build.weaknesses.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
    </div>` : ""}
    ${build.unconfirmed && build.unconfirmed.length ? `<p class="warning">Não confirmado: ${build.unconfirmed.map(esc).join(" · ")}</p>` : ""}
    ${visualReadingHtml(build)}
    ${stats.length ? `<div class="stats">${stats.join("<br>")}</div>` : ""}
</details></article>`;
}

function bindFavButtons(root = document) {
  root.querySelectorAll("[data-fav]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const active = toggleFav({
        id: btn.dataset.fav,
        championKey: btn.dataset.champion,
        source: btn.dataset.source,
      });
      btn.classList.toggle("active", active);
      btn.textContent = active ? "★" : "☆";
    });
  });
}

/* ---------- home ---------- */
function auditHtml() {
  const cov = INDEX.coverage;
  const rows = cov.trioAudit.map((r) => `<tr>
    <td>${esc(r.label)}</td><td>${num(r.total)}</td>
    <td>${num(r.total - r.trioIncomplete)}</td>
    <td>${num(r.trioIncomplete)}</td>
    <td>${num(r.withoutItems)}</td>
    <td>${num(r.withoutKeystone)}</td>
    <td>${num(r.withoutFullRunePage)}</td>
    <td>${num(r.purchaseOrderIncomplete)}</td>
  </tr>`).join("");
  const available = cov.trioAudit.reduce((s, r) => s + (r.total - r.trioIncomplete), 0);
  const pending = cov.trioAudit.reduce((s, r) => s + r.trioIncomplete, 0);
  const noOrder = cov.trioAudit.reduce((s, r) => s + r.purchaseOrderIncomplete, 0);
  return `<section class="audit">
    <h2 class="section-title">Auditoria da biblioteca — itens + runas</h2>
    <p class="stats-line"><b>${num(cov.totalBuilds)} builds</b> · <b>${num(available)} disponíveis</b> por itens + página de runas ·
    <b>${num(pending)} pendentes/incompletas</b> · <b>${num(noOrder)} sem ordem de compra identificada</b> (a ordem é bônus e não bloqueia o uso).</p>
    <div class="table-wrap"><table>
      <thead><tr><th>Fonte</th><th>Total</th><th>Disponíveis</th><th>Pendentes</th><th>Sem itens</th><th>Sem runa principal</th><th>Sem página completa</th><th>Sem ordem</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <p class="concept">${esc(INDEX.meta.refreshMessage)}</p>
    <p class="concept"><b>@vinylol1:</b> ${num(cov.vinylolPostsScanned)} publicações varridas · ${num(cov.vinylolNamedBuilds)} builds nomeadas catalogadas · ${num(cov.vinylolBuilds)} na lista exclusiva (${esc(cov.vinylolPeriod)}). ${esc(cov.vinylolNote)}</p>
    <p class="concept"><b>Mylon:</b> ${num(cov.mylonVideosCataloged)} vídeos catalogados · ${num(cov.mylonBuilds)} builds (${esc(cov.mylonPeriod)}) · ${num(cov.mylonVisualReadBuilds)} com leitura visual · ${num(cov.mylonCompleteExtractionBuilds)} completas · ${num(cov.mylonPendingExtractionBuilds)} pendentes/parciais. ${esc(cov.mylonNote)}</p>
    ${cov.mylonPending && cov.mylonPending.length ? `<p class="concept"><b>Vídeos do Mylon pendentes de identificação:</b> ${cov.mylonPending.map((p) => `${esc(p.title)} — ${esc(p.reason)}`).join(" · ")}</p>` : ""}
    ${cov.discarded && cov.discarded.length ? `<p class="concept"><b>Revisões de descarte:</b> ${cov.discarded.map((p) => `${esc(p.title)} — ${esc(p.reason)}`).join(" · ")}</p>` : ""}
  </section>`;
}

function renderHome() {
  window.scrollTo(0,0);
  const cov = INDEX.coverage;
  app.innerHTML = `
    <section class="cover"><h1>Quem deixou<br>isso passar?</h1>
      <p class="cover-sub">Biblioteca OFF-Meta: builds fora da curva de todos os campeões, com itens, runas e selos de efetividade.</p>
      <p class="cover-links"><a href="#/ranking">Gabinete da Meta ↗</a> <a href="#/voce">Pra você ↗</a>
      <a href="#/notas"><span data-rated-count>${ratedCount()} interesses · ${funCount()} diversões pós-jogo</span> ↗</a></p></section>
    <div class="search-row">
      <div class="search-box"><input id="search" type="search" placeholder="Buscar campeão…" autocomplete="off"></div>
      <a class="creator-btn" href="#/criador/vinylol">@vinylol1</a>
      <a class="creator-btn" href="#/criador/mylon">Mylon</a>
      <a class="creator-btn fav-link" href="#/favoritos">★ Favoritos (${loadFavs().length})</a>
    </div>
    <details><summary>Patch ${esc(INDEX.meta.patch)} · ${num(cov.totalBuilds)} builds · Ver cobertura</summary><p class="stats-line"><b>${num(cov.champions)} campeões</b> · <b>${num(cov.totalBuilds)} builds</b> ·
      ${num(cov.combosWithBuilds)} combinações campeão+rota com builds (${num(cov.combosWithData)} com dados consolidados + ${num(cov.rareRouteCombos)} rotas raras) ·
      ${num(cov.metaBuilds)} builds META · ${num(cov.offStatisticalCombos)} rotas com OFF-META estatística ·
      ${num(cov.lowChanceBuilds)} com selo de baixa chance · ${num(cov.curatedBuilds)} de curadoria ·
      patch ${esc(INDEX.meta.patch)} · coletado em ${esc(INDEX.meta.collectedAt)}</p></details>
    <div id="grid" class="grid"></div>
    <div id="grid-empty"></div>
    ${INDEX.featured ? `<h2 class="section-title off">Build em destaque</h2>${buildHtml(INDEX.featured, { showChampion: true })}` : ""}
    ${auditHtml()}`;
  const grid = document.getElementById("grid");
  const empty = document.getElementById("grid-empty");
  const input = document.getElementById("search");
  input.setAttribute("aria-label","Buscar campeão");
  function draw() {
    const q = norm(input.value);
    const list = INDEX.champions.filter((c) =>
      !q || norm(c.name).includes(q) || norm(c.key).includes(q));
    grid.innerHTML = list.map((c) => `<a class="champ-card" href="#/campeao/${esc(c.key)}">
      <img src="${champIcon(c.key)}" alt="${esc(c.name)}" loading="lazy">
      <div class="name">${esc(c.name)}</div>
      <div class="routes">${c.positions.map((p) => ROUTE_LABEL[p]).join(" · ")}</div>
      <div class="routes">${num(c.buildCount)} builds</div>
    </a>`).join("");
    empty.innerHTML = list.length ? "" :
      `<div class="empty-msg">Nenhum campeão encontrado para “${esc(input.value)}”.</div>`;
  }
  input.addEventListener("input", draw);
  draw();
  bindFavButtons(app);
}

/* ---------- página do campeão ---------- */
async function loadChampion(key) {
  if (!champCache.has(key)) champCache.set(key, await fetchJson(`data/champions/${key}.json`));
  return champCache.get(key);
}

function routeStatsHtml(route) {
  if (!route) return `<p class="no-data">Sem dados estatísticos consolidados nesta rota neste patch — as builds abaixo são as detectadas/curadas para ela, com os selos de efetividade correspondentes.</p>`;
  const counters = (route.counters || []).map((c) => {
    const champ = INDEX.champions.find((x) => x.numericId === c.championId);
    return `${champ ? champ.name : `Campeão ${c.championId}`}: ${pct(c.play ? c.win / c.play : null)} em ${num(c.play)} partidas`;
  });
  const roles = (route.roles || []).map((r) =>
    `${esc(r.name)} ${pct(r.roleRate)} (${pct(r.winRate)} em ${num(r.play)})`);
  return `<div class="stats route-stats">
    Rota: <b>${pct(route.winRate)} de vitórias</b> em <b>${num(route.play)} partidas</b> ·
    escolha ${pct(route.pickRate)} · banimento ${pct(route.banRate)} · KDA ${Number(route.kda).toFixed(2).replace(".", ",")} · Tier ${esc(route.tier)}
    ${roles.length ? `<br>Papéis: ${roles.join(" · ")}` : ""}
    ${counters.length ? `<br>Confrontos registrados: ${counters.map(esc).join(" · ")}` : ""}
  </div>`;
}

async function renderChampion(key, routeParam) {
  const champ = champByKey(key);
  if (!champ) { app.innerHTML = `<p class="empty-msg">Campeão não encontrado.</p>`; return; }
  app.innerHTML = `<p class="loading">Carregando ${esc(champ.name)}…</p>`;
  const data = await loadChampion(key);
  const combosByRoute = new Map(data.combos.map((c) => [c.position, c]));
  const route = ROUTES.includes(routeParam) ? routeParam
    : (champ.positions[0] || "top");
  const combo = combosByRoute.get(route);
  const builds = combo ? combo.builds : [];
  const metaBuilds = builds.filter((b) => b.category === "meta");
  const offBuilds = builds.filter((b) => b.category === "offmeta");
  const info = champ.info || {};
  app.innerHTML = `
    <a class="back" href="#/">← Todos os campeões</a>
    <div class="champ-head">
      <img src="${champIcon(key)}" alt="${esc(champ.name)}">
      <div>
        <h1>${esc(champ.name)}</h1>
        <p class="title">${esc(champ.title || "")}</p>
        <p class="concept">${esc(champ.blurb || "")}</p>
        <p class="stats-line">${(champ.tags || []).map(esc).join(" · ")} ·
          Ataque ${esc(info.attack ?? "—")} · Defesa ${esc(info.defense ?? "—")} ·
          Magia ${esc(info.magic ?? "—")} · Dificuldade ${esc(info.difficulty ?? "—")} ·
          <b>${num(champ.buildCount)} builds</b> na biblioteca</p>
        <p class="stats-line">Rotas com dados: ${champ.positions.map((p) => ROUTE_LABEL[p]).join(" · ") || "—"}${champ.rarePositions && champ.rarePositions.length ? ` · Rotas raras: ${champ.rarePositions.map((p) => ROUTE_LABEL[p]).join(" · ")}` : ""}</p>
      </div>
    </div>
    <nav class="route-tabs">${ROUTES.map((r) => {
      const c = combosByRoute.get(r);
      const n = c ? c.builds.length : 0;
      return `<a class="route-tab${r === route ? " active" : ""}" href="#/campeao/${esc(key)}/${r}">${ROUTE_LABEL[r]}${n ? ` (${n})` : ` <span class="dot">sem dados</span>`}</a>`;
    }).join("")}</nav>
    ${routeStatsHtml(combo ? combo.route : null)}
    <div class="filters"><select aria-label="Estilo" id="style"><option value="">Todos os estilos</option>${[...new Set(offBuilds.map(b=>b.concept))].map(c=>`<option>${esc(c)}</option>`).join('')}</select>
    <select aria-label="Evidência" id="evidence"><option value="">Toda evidência</option><option value="ready">Disponíveis (itens + runa principal)</option><option value="lab">Pendentes</option></select>
    <select aria-label="Patch"><option>Patch ${esc(INDEX.meta.patch)}</option></select></div>
    <div class="compare"><section><h2 class="section-title meta">META</h2>${metaBuilds.map(b=>buildHtml(b,{row:describe(b,metaBuilds,INDEX)})).join('')||'Sem referência'}</section>
    <section><h2 class="section-title off">OFF-META</h2><div id="choices"></div></section></div>
    ${(data.creatorBuilds||[]).length ? `<section class="creator-noroute"><h2 class="section-title off">Builds de criador sem rota confirmada</h2>
      <p class="concept">Builds do @vinylol1/Mylon para ${esc(champ.name)} cuja rota a fonte não confirmou. Itens e runas seguem a mesma regra: sem itens ou sem runa principal, ficam marcadas pendentes.</p>
      ${data.creatorBuilds.map(b=>buildHtml(b,{showChampion:true})).join('')}</section>` : ""}`;
  const drawChoices=()=>{
    const style=document.querySelector('#style').value
    const evidence=document.querySelector('#evidence').value
    const rows=offBuilds.map(b=>describe(b,metaBuilds,INDEX)).filter(r=>(!style||style===r.style)&&(!evidence||r.available===(evidence==='ready')))
    const chosen=rank(rows,votesForRows(rows),{limit:rows.length,excludeRated:false})
    const all=[...chosen,...rows.filter(r=>!chosen.some(c=>c.id===r.id))]
    const choices=document.querySelector('#choices')
    choices.innerHTML=all.map((row,i)=>buildHtml(offBuilds.find(b=>b.id===row.id),{row,place:i<chosen.length?i+1:null})).join('')||'Sem opções neste filtro.'
    bindFavButtons(choices)
  }
  document.querySelector('.filters').onchange=drawChoices
  bindFavButtons(app);
  drawChoices()
  window.scrollTo(0, 0);
}

/* ---------- listas exclusivas dos criadores ---------- */
async function loadCreators() {
  if (!CREATORS) CREATORS = await fetchJson("data/creators.json");
  return CREATORS;
}

async function renderCreator(which) {
  const creators = await loadCreators();
  const cov = INDEX.coverage;
  const isVinylol = which === "vinylol";
  const builds = isVinylol ? creators.vinylolBuilds : creators.mylonBuilds;
  const title = isVinylol ? "@vinylol1" : "Mylon";
  const hero = isVinylol
    ? `<p>${num(cov.vinylolPostsScanned)} publicações varridas · ${num(cov.vinylolNamedBuilds)} builds nomeadas catalogadas · ${num(builds.length)} builds nesta lista exclusiva (${esc(cov.vinylolPeriod)}).</p>
       <p>${esc(cov.vinylolNote)}</p>
       <p><a class="ext" href="https://www.instagram.com/vinylol1" target="_blank" rel="noopener">Instagram @vinylol1</a></p>`
    : `<p>${num(cov.mylonVideosCataloged)} vídeos catalogados · ${num(builds.length)} builds nesta lista exclusiva (${esc(cov.mylonPeriod)}) · ${num(cov.mylonVisualReadBuilds)} com leitura visual · ${num(cov.mylonCompleteExtractionBuilds)} completas · ${num(cov.mylonPendingExtractionBuilds)} pendentes/parciais por itens/runas.</p>
       <p>${esc(cov.mylonNote)}</p>
       ${cov.mylonPending && cov.mylonPending.length ? `<p><b>Pendentes de identificação:</b> ${cov.mylonPending.map((p) => `${esc(p.title)} — ${esc(p.reason)}`).join(" · ")}</p>` : ""}
       <p><a class="ext" href="https://www.youtube.com/@mylonzete" target="_blank" rel="noopener">YouTube do Mylon (@mylonzete)</a></p>`;
  app.innerHTML = `
    <a class="back" href="#/">← Todos os campeões</a>
    <section class="creator-hero">
      <h1>${isVinylol ? "DO @VINYLOL1" : "DO MYLON"} · BUILDS EXÓTICAS</h1>
      ${hero}
    </section>
    <div class="search-row">
      <div class="search-box"><input id="creator-search" type="search" placeholder="Buscar campeão nas builds do ${esc(title)}…" autocomplete="off"></div>
      <a class="creator-btn" href="#/criador/${isVinylol ? "mylon" : "vinylol"}">${isVinylol ? "Mylon" : "@vinylol1"}</a>
    </div>
    <p class="stats-line" id="creator-count"></p>
    <div id="creator-list"></div>`;
  const input = document.getElementById("creator-search");
  const list = document.getElementById("creator-list");
  const count = document.getElementById("creator-count");
  function draw() {
    const q = norm(input.value);
    const filtered = builds.filter((b) =>
      !q || norm(champName(b.championKey)).includes(q) ||
      norm(b.championKey).includes(q) || norm(b.name).includes(q));
    count.innerHTML = `<b>${num(filtered.length)}</b> de ${num(builds.length)} builds`;
    if (!filtered.length) {
      list.innerHTML = `<div class="empty-msg"><p>${esc(TROLL_MSG)}</p>
        <button class="creator-btn" id="creator-clear">VER AS OUTRAS OPÇÕES</button></div>`;
      document.getElementById("creator-clear").addEventListener("click", () => {
        input.value = "";
        draw();
        input.focus();
      });
      return;
    }
    list.innerHTML = filtered.map((b) =>
      buildHtml(b, { showChampion: true, source: which })).join("");
    bindFavButtons(list);
  }
  input.addEventListener("input", draw);
  draw();
  window.scrollTo(0, 0);
}

/* ---------- favoritos ---------- */
async function renderFavorites() {
  const favs = loadFavs();
  app.innerHTML = `<a class="back" href="#/">← Todos os campeões</a>
    <h1 class="section-title">★ Favoritos (${favs.length})</h1>
    <p class="concept">Favoritos ficam salvos neste navegador (localStorage).</p>
    <div id="fav-list"><p class="loading">Carregando favoritos…</p></div>`;
  const list = document.getElementById("fav-list");
  if (!favs.length) {
    list.innerHTML = `<p class="no-data">Nenhuma build favoritada ainda. Toque na estrela ☆ de qualquer build para favoritar.</p>`;
    return;
  }
  const creators = await loadCreators();
  const resolved = [];
  for (const fav of favs) {
    let build = null;
    if (fav.source === "vinylol") build = creators.vinylolBuilds.find((b) => b.id === fav.id);
    else if (fav.source === "mylon") build = creators.mylonBuilds.find((b) => b.id === fav.id);
    if (!build && fav.championKey) {
      try {
        const data = await loadChampion(fav.championKey);
        build = [...data.combos.flatMap((c) => c.builds), ...data.creatorBuilds]
          .find((b) => b.id === fav.id);
      } catch(error){console.warn(error.message)}
    }
    if (build) resolved.push({ build, source: fav.source });
  }
  list.innerHTML = resolved.length
    ? resolved.map(({ build, source }) => buildHtml(build, { showChampion: true, source })).join("")
    : `<p class="no-data">Os favoritos salvos não foram encontrados na biblioteca atual.</p>`;
  bindFavButtons(list);
  list.querySelectorAll("[data-fav]").forEach((btn) =>
    btn.addEventListener("click", () => setTimeout(renderFavorites, 0)));
}

/* ---------- roteador ---------- */
async function route() {
  const hash = location.hash.replace(/^#\/?/, "");
  const parts = hash.split("/").filter(Boolean);
  try {
    if (!parts.length) renderHome();
    else if (parts[0] === "campeao" && parts[1]) await renderChampion(parts[1], parts[2]);
    else if (parts[0] === "criador" && (parts[1] === "vinylol" || parts[1] === "mylon"))
      await renderCreator(parts[1]);
    else if (["ranking","notas","amei","descobrir","laboratorio","voce"].includes(parts[0])) await discover(parts[0]);
    else if (parts[0] === "favoritos") await renderFavorites();
    else renderHome();
  } catch (err) {
    app.innerHTML = `<p class="empty-msg">Erro ao carregar: ${esc(err.message)}</p>`;
  }
}

(async function init() {
  try {
    INDEX = await fetchJson("data/index.json");
    DD = `https://ddragon.leagueoflegends.com/cdn/${INDEX.meta.patch}/img`;
    const updated = document.getElementById("updated");
    updated.dateTime = INDEX.meta.collectedAt;
    updated.textContent = INDEX.meta.collectedAt.split("-").reverse().join("/");
    const footer = document.getElementById("footer-meta");
    if (footer) {
      footer.textContent =
        `Biblioteca completa: ${num(INDEX.coverage.totalBuilds)} builds · ${num(INDEX.coverage.champions)} campeões · ` +
        `patch ${INDEX.meta.patch} · dados coletados em ${INDEX.meta.collectedAt}. ` +
        `Estatísticas OP.GG; curadoria e criadores @vinylol1 e Mylon com atribuição em cada build.`;
    }
    refreshRatingsUi(); void syncRatings(); window.addEventListener("online", syncRatings); window.addEventListener("focus", syncRatings);
    window.addEventListener("hashchange", route);
    await route();
  } catch (err) {
    app.innerHTML = `<p class="empty-msg">Erro ao carregar a biblioteca: ${esc(err.message)}</p>`;
  }
})();

/* ---------- avaliações: interesse 0–5 + diversão pós-jogo ----------
   Interesse OFF-META (antes de jogar): inteiro 0–5, é a nota histórica.
   Diversão pós-jogo (depois de jogar): nota separada 0,5–5 em meios
   pontos (half_stars 1–10), kind "fun", revisão/tombstone próprios.
   Muse é o banco autoritativo; no site, os votos vão para o Blob privado
   do servidor (/api) protegidos por código pessoal, com outbox offline
   em localStorage: event_id UUID fixo por intenção, flush em lote com
   retry — fechar a aba não perde voto e retry não duplica. Na origem
   local (server.js) o fluxo SQLite existente continua. */
const local = document.querySelector('meta[name="profile-api"]') !== null;
const PROFILE_KEY = "off.ratings.profile.v2";
const FUN_PROFILE_KEY = "off.ratings.fun-profile.v1";
const OUTBOX_KEY = "off.ratings.outbox.v2";
const META_KEY = "off.ratings.meta.v2";
let profile = {};   // interesse: build_id -> {stars, tags, win, outcome, ...}
let funProfile = {}; // diversão pós-jogo: build_id -> {half_stars, stars, ...}
let outbox = [];    // eventos pendentes de envio
let ratingsMeta = { cursor: null, authenticated: null, locked: false, localRevisions: {}, pendingBatch: null };
try { profile = JSON.parse(localStorage.getItem(PROFILE_KEY) || "{}"); } catch { profile = {}; }
try { funProfile = JSON.parse(localStorage.getItem(FUN_PROFILE_KEY) || "{}"); } catch { funProfile = {}; }
try { outbox = JSON.parse(localStorage.getItem(OUTBOX_KEY) || "[]"); } catch { outbox = []; }
try { ratingsMeta = { ...ratingsMeta, ...JSON.parse(localStorage.getItem(META_KEY) || "{}") }; } catch { /* mantém padrão */ }
let syncing = false;
let syncError = "";

function ratedCount() {
  return Object.values(profile).filter((v) => v.stars != null).length; // 0 conta
}
function funCount() {
  return Object.values(funProfile).filter((v) => v.half_stars != null).length;
}
function persistRatings() {
  localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  localStorage.setItem(FUN_PROFILE_KEY, JSON.stringify(funProfile));
  localStorage.setItem(OUTBOX_KEY, JSON.stringify(outbox));
  localStorage.setItem(META_KEY, JSON.stringify(ratingsMeta));
}
function syncStatusText() {
  if (outbox.length) return `${outbox.length} voto(s) pendente(s) de sincronização`;
  if (syncError) return syncError;
  if (local) return "Perfil local sincronizado";
  if (ratingsMeta.locked) return "Avaliações indisponíveis neste ambiente";
  if (ratingsMeta.authenticated) return "Notas sincronizadas com o servidor";
  return "Toque numa estrela para desbloquear suas notas";
}
function refreshRatingsUi() {
  persistRatings();
  document.querySelectorAll("[data-rating]").forEach((el) => {
    if (!el.querySelector(".feedback[open]")) el.innerHTML = ratingHtml(el.dataset.rating);
  });
  document.querySelectorAll("[data-rated-count]").forEach((el) => {
    el.textContent = `${ratedCount()} interesses · ${funCount()} diversões pós-jogo`;
  });
  const status = document.querySelector("#sync");
  if (status) status.textContent = syncStatusText();
}
const UI_TAGS = ["divertida", "forte", "meme", "explosão", "imortalidade", "mobilidade", "controle", "surpresa", "demorada", "frustrante", "quero-testar", "ja-joguei"];
function ratingHtml(id) {
  const current = profile[id] || {};
  const value = current.stars ?? null; // interesse; null = sem nota, 0 válido
  const hasRating = value !== null;
  const fun = funProfile[id] || {};
  const funHalf = fun.half_stars ?? null; // diversão 1–10 (0,5–5,0)
  const tags = fun.tags || current.tags || [];
  const outcomeSource = fun.half_stars != null ? fun : current;
  const pending = outbox.some((e) => e.build_id === id && (e.kind ?? "interest") === "interest");
  const pendingFun = outbox.some((e) => e.build_id === id && e.kind === "fun");
  const funLabel = funHalf === null ? "—" : String(funHalf / 2).replace(".", ",");
  return `<div class="rating-q">Interesse OFF-META — quão off-meta e interessante é essa build?${pending ? ' <span class="pending-mark">· pendente de sincronização</span>' : ""}</div>
  <div class="stars interest-stars" role="group" aria-label="Interesse OFF-META de 0 a 5 estrelas">
    <button type="button" aria-label="Interesse 0 de 5: totalmente META ou nada interessante" aria-pressed="${value === 0}" class="zero-rating${value === 0 ? " lit" : ""}" data-stars="0">0</button>
    ${Array.from({ length: 5 }, (_, i) => `<button type="button" aria-label="Interesse ${i + 1} de 5 estrelas" aria-pressed="${i + 1 === value}" class="${value !== null && i < value ? "lit" : ""}" data-stars="${i + 1}">★</button>`).join("")}
    <b>${value ?? "—"}</b>
    ${hasRating ? '<button type="button" class="remove-rating" data-remove-rating="1">Remover interesse</button>' : ""}
  </div>
  <div class="rating-anchors"><span>0 = totalmente META / nada interessante</span><span>5 = muito off-meta e interessante</span></div>
  <div class="rating-q fun-q">Diversão pós-jogo — depois de jogar, quanto você se divertiu?${pendingFun ? ' <span class="pending-mark">· pendente de sincronização</span>' : ""}</div>
  <div class="stars fun-stars" role="group" aria-label="Diversão pós-jogo de 0,5 a 5 estrelas em meios pontos">
    ${Array.from({ length: 10 }, (_, i) => i + 1).map((half) => `<button type="button" aria-label="Diversão ${String(half / 2).replace(".", ",")} de 5 estrelas" aria-pressed="${half === funHalf}" class="half-star${funHalf !== null && half <= funHalf ? " lit" : ""}" data-fun-half="${half}">★</button>`).join("")}
    <b>${funLabel}</b>
    ${funHalf !== null ? '<button type="button" class="remove-rating" data-remove-fun="1">Remover diversão</button>' : ""}
  </div>
  <div class="rating-anchors"><span>0,5 = nada divertida</span><span>5 = diversão máxima · meios pontos</span></div>
  <details class="feedback"><summary>Tags e resultado opcionais (vão com a diversão)</summary>
    ${UI_TAGS.map((tag) => `<label><input type="checkbox" value="${esc(tag)}" ${tags.includes(tag) ? "checked" : ""}>${esc(tag)}</label>`).join(" ")}
    <select aria-label="Resultado">
      <option value="" ${outcomeSource.win == null && outcomeSource.outcome !== "nao-joguei" ? "selected" : ""}>Resultado</option>
      <option value="1" ${outcomeSource.win === true ? "selected" : ""}>Vitória</option>
      <option value="0" ${outcomeSource.win === false ? "selected" : ""}>Derrota</option>
      <option value="nao-joguei" ${outcomeSource.outcome === "nao-joguei" ? "selected" : ""}>Não joguei ainda</option>
    </select>
    <p>${funHalf !== null ? "Tags e resultado salvam na hora, junto da diversão." : "Escolha a diversão de 0,5 a 5 para salvar; tags e resultado vão junto."}</p>
  </details>`;
}

function buildForRating(id) {
  if (buildRegistry.has(id)) return buildRegistry.get(id);
  for (const page of champCache.values()) {
    const found = [...page.combos.flatMap((c) => c.builds), ...(page.creatorBuilds || [])]
      .find((b) => b.id === id);
    if (found) return found;
  }
  if (CREATORS) {
    return [...CREATORS.vinylolBuilds, ...CREATORS.mylonBuilds].find((b) => b.id === id) || null;
  }
  return null;
}

function makeRatingEvent(build, { kind = "interest", stars, halfStars, tags, win, outcome }) {
  const champ = champByKey(build.championKey);
  const { snapshot, fingerprint } = snapshotFromBuild(build, {
    patch: INDEX.meta.patch,
    championName: champ?.name ?? null,
    championTags: champ?.tags ?? null,
  });
  const isFun = kind === "fun";
  const half = isFun ? (halfStars ?? null) : stars === null ? null : stars * 2;
  return {
    event_id: crypto.randomUUID(),
    build_id: build.id,
    canonical_key: canonicalKey(build.id, build.layer),
    champion_key: build.championKey,
    position: build.position ?? null,
    category: build.category,
    layer: build.layer,
    build_name: build.name,
    kind,
    type: half === null ? "remove" : "set",
    stars: half === null ? null : isFun ? half / 2 : stars,
    half_stars: half,
    tags,
    win,
    outcome,
    origin: local ? "local" : "vercel",
    client_ts: new Date().toISOString(),
    snapshot,
    fingerprint,
    patch: INDEX.meta.patch,
  };
}

function applyRatingLocally(event) {
  const target = event.kind === "fun" ? funProfile : profile;
  if (event.stars !== null) {
    target[event.build_id] = {
      build_id: event.build_id, kind: event.kind, stars: event.stars,
      half_stars: event.half_stars,
      tags: event.tags, win: event.win, outcome: event.outcome,
      champion_key: event.champion_key, position: event.position,
      layer: event.layer, category: event.category, build_name: event.build_name,
      snapshot: event.snapshot, fingerprint: event.fingerprint,
      client_ts: event.client_ts, origin: event.origin,
    };
  } else {
    delete target[event.build_id]; // tombstone só do próprio kind
  }
  outbox.push(event);
  refreshRatingsUi();
  if (local) void syncRatings();
  else scheduleFlush();
}

// Flush em lote p/ caber na cota Hobby do Blob (operações avançadas):
// envia ao acumular 20 votos, após 20s de inatividade, ou ao sair da página.
let flushTimer = null;
function scheduleFlush() {
  if (outbox.length >= 20) { void syncRatings(); return; }
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => void syncRatings(), 20000);
}
window.addEventListener("pagehide", () => { if (outbox.length && !local) void syncRatings({ keepalive: true }); });
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden" && outbox.length && !local) void syncRatings({ keepalive: true });
});

async function localApi(name, args) {
  const response = await fetch("/private/" + name, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw Error(await response.text());
  return response.json();
}

async function syncLocal() {
  while (outbox.length) {
    const event = outbox[0];
    const kind = event.kind === "fun" ? "fun" : "interest";
    const buildVersionId = `${event.build_id}@${event.patch || INDEX.meta.patch}`;
    const revisionKey = kind + ":" + event.build_id;
    const expected = ratingsMeta.localRevisions[revisionKey] ?? 0;
    const args = {
      build_version_id: buildVersionId,
      event_id: event.event_id,
      expected_revision: expected,
      tags: event.tags,
      outcome: event.outcome,
      snapshot: event.snapshot,
      fingerprint: event.fingerprint,
      client_ts: event.client_ts,
    };
    if (kind === "fun") args.half_stars = event.half_stars;
    else args.stars = event.stars;
    if (event.win != null) args.victory = event.win;
    const tool = kind === "fun"
      ? event.half_stars !== null ? "set_rating" : "remove_rating"
      : event.stars !== null ? "set_interest" : "remove_interest";
    const result = await localApi(tool, args);
    ratingsMeta.localRevisions[revisionKey] = result.revision;
    outbox.shift();
    persistRatings();
  }
  const [{ ratings: interests }, { ratings: funs }] = await Promise.all([
    localApi("list_interests", {}),
    localApi("list_ratings", {}),
  ]);
  if (!outbox.length) {
    profile = {};
    funProfile = {};
    for (const r of interests) {
      ratingsMeta.localRevisions["interest:" + (r.build_id || r.id)] = r.revision;
      if (r.stars == null) continue; // tombstone; 0 é nota válida
      profile[r.build_id || r.id] = r;
    }
    for (const r of funs) {
      ratingsMeta.localRevisions["fun:" + (r.build_id || r.id)] = r.revision;
      if (r.half_stars == null) continue;
      funProfile[r.build_id || r.id] = r;
    }
  }
}

async function syncRemote({ keepalive = false } = {}) {
  if (ratingsMeta.locked) return;
  if (outbox.length) {
    const events = outbox.slice(0, 100);
    const eventIds = events.map((e) => e.event_id);
    // batch_id persistido: retry do mesmo lote cai no mesmo blob (idempotente).
    if (!ratingsMeta.pendingBatch ||
        JSON.stringify(ratingsMeta.pendingBatch.eventIds) !== JSON.stringify(eventIds)) {
      ratingsMeta.pendingBatch = { id: crypto.randomUUID(), eventIds };
      persistRatings();
    }
    const response = await fetch("/api/ratings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ batch_id: ratingsMeta.pendingBatch.id, events }),
      keepalive,
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 401) { ratingsMeta.authenticated = false; return; }
    if (response.status === 503) { ratingsMeta.locked = true; return; }
    if (!response.ok) throw Error(`Sincronização falhou (${response.status})`);
    const result = await response.json();
    const done = new Set([
      ...result.accepted.map((a) => a.event_id),
      ...result.duplicates.map((d) => d.event_id),
      ...result.rejected.map((r) => r.event_id).filter(Boolean),
    ]);
    if (result.rejected.length) {
      syncError = `${result.rejected.length} voto(s) rejeitado(s) pelo servidor`;
    }
    outbox = outbox.filter((e) => !done.has(e.event_id));
    ratingsMeta.pendingBatch = null;
    ratingsMeta.cursor = result.cursor ?? ratingsMeta.cursor;
    ratingsMeta.authenticated = true;
    persistRatings();
    if (outbox.length) return syncRemote({ keepalive });
    return; // sem GET extra após flush: economiza operações do Blob
  }
  const response = await fetch("/api/ratings", { signal: AbortSignal.timeout(15000) });
  if (response.status === 401) { ratingsMeta.authenticated = false; return; }
  if (response.status === 503) { ratingsMeta.locked = true; return; }
  if (!response.ok) throw Error(`Leitura das notas falhou (${response.status})`);
  const data = await response.json();
  ratingsMeta.authenticated = true;
  ratingsMeta.cursor = data.cursor ?? ratingsMeta.cursor;
  if (!outbox.length) {
    // Servidor é a cópia sincronizada; votos locais pendentes nunca são
    // sobrescritos por esta leitura.
    profile = data.ratings || {};
    funProfile = data.fun || {};
  }
}

async function syncRatings(options = {}) {
  if (syncing) return;
  syncing = true;
  clearTimeout(flushTimer);
  try {
    if (local) await syncLocal();
    else await syncRemote(options);
    if (!outbox.length && !syncError) syncError = "";
  } catch (error) {
    syncError = outbox.length ? "Sem conexão · votos guardados neste aparelho" : "";
    console.warn(error.message);
  } finally {
    syncing = false;
    refreshRatingsUi();
  }
}

/* Código pessoal: digitado uma vez por aparelho, vira cookie HttpOnly. */
function askCode() {
  return new Promise((resolve) => {
    let dialog = document.getElementById("code-dialog");
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.id = "code-dialog";
      dialog.innerHTML = `<form method="dialog" class="code-form">
        <h2>Suas notas</h2>
        <p>Digite seu código pessoal para salvar as avaliações no servidor. É uma vez por aparelho; os votos já dados ficam guardados aqui até sincronizar.</p>
        <label>Código <input type="password" name="code" autocomplete="current-password" required></label>
        <p class="code-error" role="alert"></p>
        <div class="code-actions"><button value="cancel" formnovalidate>Agora não</button>
        <button value="ok" class="primary">Desbloquear</button></div></form>`;
      document.body.append(dialog);
    }
    const form = dialog.querySelector("form");
    const errorBox = dialog.querySelector(".code-error");
    errorBox.textContent = "";
    form.onsubmit = async (event) => {
      event.preventDefault();
      const code = new FormData(form).get("code");
      try {
        const response = await fetch("/api/auth", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code }),
          signal: AbortSignal.timeout(15000),
        });
        if (response.status === 503) {
          ratingsMeta.locked = true;
          errorBox.textContent = "Avaliações indisponíveis neste ambiente (sem banco configurado).";
          refreshRatingsUi();
          return;
        }
        if (response.status === 429) {
          errorBox.textContent = "Muitas tentativas. Aguarde 15 minutos.";
          return;
        }
        if (!response.ok) {
          errorBox.textContent = "Código incorreto.";
          return;
        }
        ratingsMeta.authenticated = true;
        dialog.close();
        await syncRatings();
        resolve(true);
      } catch {
        errorBox.textContent = "Sem conexão. Tente de novo.";
      }
    };
    dialog.onclose = () => resolve(false);
    dialog.showModal();
    dialog.querySelector("input").focus();
  });
}

async function ensureAuthForRating() {
  if (local || ratingsMeta.authenticated) return;
  if (ratingsMeta.locked) {
    syncError = "Avaliações indisponíveis neste ambiente";
    refreshRatingsUi();
    return;
  }
  await askCode();
}

function readFeedback(panel) {
  const tags = Array.from(panel.querySelectorAll(".feedback input:checked"), (i) => i.value);
  const raw = panel.querySelector(".feedback select")?.value ?? "";
  const win = raw === "1" ? true : raw === "0" ? false : null;
  const outcome = raw === "nao-joguei" ? "nao-joguei"
    : win === true ? "vitoria" : win === false ? "derrota" : "nao-informar";
  return { tags, win, outcome };
}

app.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-stars],[data-remove-rating],[data-fun-half],[data-remove-fun]");
  if (!button) return;
  const panel = button.closest("[data-rating]");
  const build = buildForRating(panel.dataset.rating);
  if (!build) return;
  const feedback = readFeedback(panel);
  if (button.dataset.funHalf || button.dataset.removeFun) {
    const halfStars = button.dataset.removeFun ? null : Number(button.dataset.funHalf);
    applyRatingLocally(makeRatingEvent(build, { kind: "fun", halfStars, ...feedback }));
  } else {
    const stars = button.dataset.removeRating ? null : Number(button.dataset.stars);
    applyRatingLocally(makeRatingEvent(build, { kind: "interest", stars, ...feedback }));
  }
  await ensureAuthForRating();
});

// Tags/vitória salvam de verdade junto da diversão, sem re-clicar.
app.addEventListener("change", async (event) => {
  const panel = event.target.closest?.("[data-rating]");
  if (!panel || !event.target.closest(".feedback")) return;
  const current = funProfile[panel.dataset.rating];
  if (current?.half_stars == null) return; // sem diversão ainda: vai junto ao avaliar
  const build = buildForRating(panel.dataset.rating);
  if (!build) return;
  applyRatingLocally(makeRatingEvent(build, {
    kind: "fun", halfStars: current.half_stars, ...readFeedback(panel),
  }));
  await ensureAuthForRating();
});

function votesForRows(rows) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  return Object.values(profile)
    .filter((v) => v.stars != null)
    .map((v) => {
      const row = byId.get(v.build_id);
      return row ? { ...row, stars: v.stars, half_stars: v.stars * 2 } : null;
    })
    .filter(Boolean);
}

async function allOffmetaRows(weightsName = "current") {
  const rows = [];
  const buildsById = new Map();
  for (let i = 0; i < INDEX.champions.length; i += 6) {
    const pages = await Promise.all(INDEX.champions.slice(i, i + 6).map((c) => loadChampion(c.key)));
    for (const page of pages) {
      for (const combo of page.combos) {
        const meta = combo.builds.filter((b) => b.category === "meta");
        for (const b of combo.builds) {
          buildsById.set(b.id, b);
          if (b.category === "offmeta") rows.push(describe(b, meta, INDEX, { weights: weightsName }));
        }
      }
      for (const b of page.creatorBuilds || []) buildsById.set(b.id, b);
    }
  }
  return { rows, buildsById };
}

async function discover(mode) {
  app.innerHTML = '<p class="loading">Consultando a biblioteca…</p>';
  const votes = Object.values(profile).filter((v) => v.stars != null); // interesse, inclui 0
  const funVotes = Object.values(funProfile).filter((v) => v.half_stars != null);
  const objective = mode === "ranking";
  const notes = mode === "notas";
  const lab = mode === "laboratorio";
  let results = [];
  let buildsById = new Map();
  const model = ["voce", "descobrir"].includes(mode)
    ? sessionStorage.getItem("off-meta-model") || "current"
    : "current";
  // Pesos do Gabinete: padrão atual; piloto é experimental opt-in (sessão).
  const weightsName = objective
    ? (sessionStorage.getItem("off-meta-weights") === "pilot" ? "pilot" : "current")
    : "current";
  const activeWeights = weightConfigs[weightsName];
  if (notes) {
    const byId = new Map();
    for (const v of votes) byId.set(v.build_id, { ...v });
    for (const v of funVotes) {
      const row = byId.get(v.build_id) || { build_id: v.build_id, build_name: v.build_name, champion_key: v.champion_key, snapshot: v.snapshot, stars: null };
      row.fun_half_stars = v.half_stars;
      byId.set(v.build_id, row);
    }
    results = [...byId.values()].sort((a, b) =>
      (b.stars ?? -1) - (a.stars ?? -1) ||
      (b.fun_half_stars ?? -1) - (a.fun_half_stars ?? -1) ||
      String(b.client_ts || "").localeCompare(String(a.client_ts || "")));
  } else {
    const all = await allOffmetaRows(weightsName);
    buildsById = all.buildsById;
    const rowVotes = votesForRows(all.rows);
    if (mode === "amei" && !votes.some((v) => v.stars >= 4)) results = [];
    else if (lab) results = all.rows.filter((r) => !r.available || r.confidence === "exploratória");
    else if (model !== "current") {
      // Experimental opt-in: exclui famílias já avaliadas (interesse) e
      // inclui incompletas rotuladas; o padrão não muda.
      const history = rowVotes.map((r) => ({ ...r, interest: r.stars }));
      results = experiment(all.rows, history, { model, limit: 60 });
    } else {
      results = rank(all.rows, rowVotes, {
        seed: "1",
        limit: 60,
        objective,
        loved: mode === "amei",
        strange: mode === "descobrir",
        excludeRated: mode === "voce" || mode === "amei",
      });
    }
  }
  if (!location.hash.includes(mode)) return;
  const titles = {
    ranking: "Gabinete da Meta",
    notas: "Minhas notas",
    amei: "Parecidas com as que amei",
    descobrir: "Me surpreenda",
    laboratorio: "Laboratório",
    voce: "Pra você",
  };
  const intro = objective
    ? `<p>Ranking nosso das builds OFF-Meta mais fora da curva — score do Gabinete, não estatística do jogo. Comparamos itens centrais, mecânica e runa principal com a META do mesmo campeão na mesma rota. Builds de curadoria, @vinylol1 e Mylon entram com itens + runa principal; sem estatística, o score é parcial e rotulado, nunca inventado. Amostras pequenas ou concentradas perdem pontos.</p>
       <p class="stats-line">Diferença da META ${pct(activeWeights.B)} · Raridade da build ${pct(activeWeights.R)} · Rota incomum para o campeão ${pct(activeWeights.L)} · Pico intenso e diferente da META (hipótese) ${pct(activeWeights.P)} · Raridade geral do campeão ${pct(activeWeights.C)} · Efetividade ${pct(activeWeights.E)}</p>`
    : mode === "voce"
      ? `<p>${votes.length
          ? `Ranking pessoal a partir das suas <b>${votes.length}</b> avaliações (0 = totalmente META/nada interessante, 5 = muito off-meta e interessante). Builds já avaliadas ficam fora da lista de novidades (aparecem marcadas nas outras telas). ${votes.length < 10 ? "Ainda aprendendo o padrão: rankeie mais builds para o algoritmo ficar pessoal de verdade." : ""}`
          : "Rankeie builds de 0 a 5 (off-meta/interessante) e eu monto seu ranking pessoal. Enquanto isso, o Gabinete da Meta mostra as mais fora da curva."}</p>`
      : notes
        ? `<p><b data-rated-count>${ratedCount()} interesses · ${funCount()} diversões pós-jogo</b> · ${esc(syncStatusText())}</p>
           ${votes.length ? `<p class="stats-line">Média ${(votes.reduce((s, v) => s + v.stars, 0) / votes.length).toFixed(1)}★ · distribuição ${[0, 1, 2, 3, 4, 5].map((n) => `${n}★: ${votes.filter((v) => v.stars === n).length}`).join(" · ")}</p>` : ""}
           <p class="notes-actions"><button id="export-ratings" type="button">Exportar minhas notas (JSON)</button>
           ${!local && ratingsMeta.authenticated ? '<button id="logout-ratings" type="button">Bloquear neste aparelho</button>' : ""}
           ${!local && !ratingsMeta.authenticated && !ratingsMeta.locked ? '<button id="unlock-ratings" type="button">Desbloquear com código</button>' : ""}</p>`
        : "";
  const weightsSelector = objective
    ? `<p class="model-selector"><label>Pesos do Gabinete <select id="weights-select" aria-label="Pesos do Gabinete">
        ${Object.entries(WEIGHT_LABEL).map(([value, label]) => `<option value="${value}" ${value === weightsName ? "selected" : ""}>${esc(label)}</option>`).join("")}
       </select></label>${weightsName !== "current" ? ' <span class="pending-mark">experimental — comparação opt-in, não é o padrão; na comparação offline os rankings foram quase idênticos (Spearman 0,994) e a validação temporal empatou</span>' : ""}</p>`
    : "";
  const modelSelector = ["voce", "descobrir"].includes(mode)
    ? `<p class="model-selector"><label>Modelo <select id="model-select" aria-label="Modelo de recomendação">
        ${Object.entries(MODEL_LABEL).map(([value, label]) => `<option value="${value}" ${value === model ? "selected" : ""}>${esc(label)}</option>`).join("")}
       </select></label>${model !== "current" ? ' <span class="pending-mark">experimental — comparação opt-in, não é o padrão; incompletas vêm rotuladas</span>' : ""}</p>`
    : "";
  app.innerHTML = `<a class="back" href="#/">← Campeões</a><h1>${titles[mode]}</h1>${intro}${weightsSelector}${modelSelector}<div id="results"></div><button id="more">Ver mais</button>`;
  document.getElementById("weights-select")?.addEventListener("change", (event) => {
    sessionStorage.setItem("off-meta-weights", event.target.value);
    route();
  });
  document.getElementById("model-select")?.addEventListener("change", (event) => {
    sessionStorage.setItem("off-meta-model", event.target.value);
    route();
  });
  document.getElementById("export-ratings")?.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), ratings: profile, fun: funProfile, pendingEvents: outbox }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "off-meta-minhas-notas.json";
    a.click();
    URL.revokeObjectURL(a.href);
  });
  document.getElementById("logout-ratings")?.addEventListener("click", async () => {
    await fetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "logout" }) }).catch(() => {});
    ratingsMeta.authenticated = false;
    refreshRatingsUi();
    route();
  });
  document.getElementById("unlock-ratings")?.addEventListener("click", async () => {
    await askCode();
    route();
  });
  const list = document.querySelector("#results"), more = document.querySelector("#more");
  if (!results.length) {
    list.innerHTML = `<p class="no-data">${mode === "amei"
      ? "Avalie uma build com 4 ou mais estrelas para ver parecidas."
      : notes
        ? "Nenhuma nota ainda. Dê interesse de 0 a 5 e, depois de jogar, a diversão de 0,5 a 5."
        : "Nada por aqui ainda."}</p>`;
    more.hidden = true;
    return;
  }
  async function next() {
    more.disabled = true;
    const offset = list.querySelectorAll(".build").length;
    const batch = results.splice(0, 6);
    const cards = [];
    for (const [i, row] of batch.entries()) {
      const id = row.id || row.build_id;
      let build = buildsById.get(id) || buildForRating(id);
      if (!build) {
        const key = row.champion_key || row.snapshot?.championKey || row.champion;
        if (key) {
          const page = await loadChampion(key).catch(() => null);
          if (page) {
            build = [...page.combos.flatMap((c) => c.builds), ...(page.creatorBuilds || [])]
              .find((b) => b.id === id);
          }
        }
      }
      if (!build && row.snapshot) {
        cards.push(`<article class="build"><h3>${esc(row.build_name || id)}</h3>
          <p class="concept">${row.stars != null ? `Interesse: ${row.stars}★` : "Sem interesse"}${row.fun_half_stars != null ? ` · Diversão: ${String(row.fun_half_stars / 2).replace(".", ",")}★` : ""} · build fora da biblioteca atual (notas preservadas no histórico).</p></article>`);
        continue;
      }
      if (!build) continue;
      cards.push(buildHtml(build, {
        showChampion: true,
        objective,
        place: lab || notes ? null : offset + i + 1,
        reason: row.experimental ? row.reason : null,
        row: row.sample ? row : undefined,
      }));
    }
    const group = document.createElement("div");
    group.innerHTML = cards.join("");
    list.append(group);
    bindFavButtons(group);
    more.hidden = !results.length;
    more.disabled = false;
  }
  more.onclick = next;
  await next();
}
