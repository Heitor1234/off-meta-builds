import { params, weights } from "./weights.js";
import {describe,rank} from './engine.js'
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
  const brazil = build.gamesByRegion?.BR1;
  const matches = count => count == null ? "Sem dados" : num(count);
  const sample = build.play == null ? "" : `${num(build.play)} ${build.play === 1 ? "partida" : "partidas"} · `;
  const concentration = share == null ? "concentração por jogador desconhecida" : `${pct(share, 0)} da amostra com o jogador mais frequente`;
  const size = games == null ? "Volume desconhecido" : games < params.minimum ? "Amostra pequena" : "Volume inicial suficiente";
  return `<div class="rank-stats">
    <dl>
      <div><dt>Win rate</dt><dd>${pct(build.winRate)}</dd></div>
      <div><dt>Partidas no mundo</dt><dd>${matches(worldwide)}</dd></div>
      <div><dt>Partidas no Brasil</dt><dd>${matches(brazil)}</dd></div>
    </dl>
    <small>${sample}${scope}${globalSample ? "" : " · região da amostra não informada"}</small>
    <p class="order-note">${size} · ${players == null ? "jogadores distintos desconhecidos" : num(players) + " jogadores distintos"} · ${concentration}${penalty ? " · Ajuste no ranking −" + pct(penalty) : ""}</p>
  </div>`;
}

function buildHtml(build, opts = {}) {
  const isOff = build.category === "offmeta";
  const trio = build.requiredTrio || {};
  const row=opts.row??describe(build,champCache.get(build.championKey)?.combos.find(c=>c.position===build.position)?.builds.filter(b=>b.category==="meta")??[],INDEX); const pending=!row.ready;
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
    ${opts.place ? `<div class="place">${opts.place}º lugar${opts.objective ? " · " + pct(row.rankingScore) + " após ajuste da amostra" : ""}</div>` : ""}
    <div class="build-head">
      ${opts.showChampion ? `<a class="build-champ" href="#/campeao/${esc(build.championKey)}/${esc(build.position || "")}"><img src="${champIcon(build.championKey)}" alt="${esc(champName(build.championKey))}"><span>${esc(champName(build.championKey))}</span></a>` : ""}
      <span class="badge ${isOff ? "off" : "meta"}">${isOff ? "OFF-META" : "META"}</span>
      <span class="badge layer">${esc(LAYER_LABEL[build.layer] || build.layer)}</span>
      <span class="badge ${build.lowChance ? "low" : "eff"}">${esc(EFF_LABEL[build.effectiveness] || build.effectiveness)}</span>
      ${pending ? `<span class="badge pending">PENDENTE · ITENS + RUNAS</span>` : `<span class="badge ready">DISPONÍVEL · ITENS + RUNAS</span>`}
      <h3>${esc(build.name)}</h3>
      <button class="fav-btn${fav ? " active" : ""}" data-fav="${esc(build.id)}" data-champion="${esc(build.championKey)}" data-source="${esc(opts.source || "champion")}" title="Favoritar">${fav ? "★" : "☆"}</button>
    </div>
    <p class="concept"><b>${esc(build.conceptLabel || "")}</b>${build.position ? ` · ${esc(ROUTE_LABEL[build.position] || build.position)}` : ""}${build.dateText ? ` · ${esc(build.dateText)}` : ""}</p>
    ${opts.place ? rankingStats(build, row.sample) : ""}
    <div class="strip">${(build.coreIds||[]).map(id=>itemHtml(id)).join("")}</div>
    <p>${esc(build.championKey==="Nautilus"&&build.position==="support"&&isOff?(build.layer==="keystone"?"A âncora prende um alvo e o Glacial desacelera quem tenta salvá-lo.":"Entre de âncora, proteja o aliado com o Medalhão e aguente a resposta com Espinhos e Rookern."):build.strengths?.[0]||build.proposal||"Mecânica em investigação")}</p>
    <p><b>Pico teórico</b> · ${esc(row.peak)}</p><p><b>Risco</b> · ${esc(build.weaknesses?.[0]||build.lowChanceReason||"Desconhecido")}</p>
    <div data-champ="${esc(build.championKey)}" data-rating="${esc(row.build_version_id)}">${ratingHtml(row.build_version_id)}</div>
    <details><summary>Como jogar e por que apareceu</summary>
    <p>${esc(row.reason||row.region)} · Confiança ${esc(row.confidence)}</p>
    ${row.signals.L != null ? `<p>${pct(1-row.signals.L,0)} das partidas de ${esc(champName(build.championKey))} foram nesta rota (OP.GG).</p>` : ""}
    <p>Base ${pct(row.base)} · ${Object.entries(row.signals).map(([k,v])=>({R:"Raridade da build",B:"Diferença da META",L:"Raridade da rota para o campeão",C:"Raridade geral do campeão",E:"Efetividade",P:"Pico intenso e diferente da META"})[k]+" "+(v==null?"desconhecida":pct(v))+" (+"+pct(row.contributions[k])+")").join(" · ")}</p>
    <p>Wilson 95% · ${row.interval?.map(x=>pct(x)).join(" a ")||"desconhecido"} · ${row.sample.players == null ? "Jogadores únicos desconhecidos" : num(row.sample.players) + " jogadores distintos"}</p>
    <p>Iniciais · ${build.starters?.length?"ver itens":"desconhecidos"} · Habilidades · ${build.skillOrder?.join(" › ")||"desconhecidas"} · Alternativas · ${build.situationalIds?.length?"ver itens":"desconhecidas"} · Evitar · ${esc(build.avoidText||"desconhecido")}</p>
    <p>Fases e confrontos · ${esc(build.bestWhen||"Desconhecidos")} · Sequência por fase desconhecida</p>
    ${build.proposal ? `<p class="concept">${esc(build.proposal)}</p>` : ""}
    ${build.lowChance && build.lowChanceReason ? `<p class="warning">⚠ Chance baixa de efetividade — ${esc(build.lowChanceReason)}. Não é impossível: a gameplay do jogador define se funciona.</p>` : ""}
    ${build.evidence ? `<p class="concept"><b>Evidência:</b> ${esc(build.evidence)}</p>` : ""}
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
    <p class="source">Fonte: ${build.sourceUrl ? `<a class="ext" href="${esc(build.sourceUrl)}" target="_blank" rel="noopener">${esc(build.sourceLabel || build.sourceUrl)}</a>` : esc(build.sourceLabel || "—")} · Patch ${esc(INDEX.meta.patch)}</p>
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
    <section class="cover"><h1>Quem deixou<br>isso passar?</h1><a href="#/campeao/Nautilus/support">Testar Nautilus suporte ↗</a></section>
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
    <select aria-label="Evidência" id="evidence"><option value="">Toda evidência</option><option value="ready">Itens e runas completos</option><option value="lab">Pendentes</option></select>
    <select aria-label="Patch"><option>Patch ${esc(INDEX.meta.patch)}</option></select></div>
    <div class="compare"><section><h2 class="section-title meta">META</h2>${metaBuilds.map(b=>buildHtml(b,{row:describe(b,metaBuilds,INDEX)})).join('')||'Sem referência'}</section>
    <section><h2 class="section-title off">OFF-META</h2><div id="choices"></div></section></div>`;
  const drawChoices=()=>{
    const style=document.querySelector('#style').value
    const evidence=document.querySelector('#evidence').value
    const rows=offBuilds.map(b=>describe(b,metaBuilds,INDEX)).filter(r=>(!style||style===r.style)&&(!evidence||r.ready===(evidence==='ready')))
    const chosen=rank(rows,Object.values(profile).filter(v=>v.x),{limit:rows.length})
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
    else if (["ranking","notas","amei","descobrir","laboratorio"].includes(parts[0])) await discover(parts[0]);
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
    await sync(); window.addEventListener("online", sync); window.addEventListener("focus",sync);
    window.addEventListener("hashchange", route);
    await route();
  } catch (err) {
    app.innerHTML = `<p class="empty-msg">Erro ao carregar a biblioteca: ${esc(err.message)}</p>`;
  }
})();

const local=document.querySelector('meta[name="profile-api"]')!==null
let profile=JSON.parse(localStorage.getItem('off.profile')||'{}')
const queue=JSON.parse(localStorage.getItem('off.queue')||'[]')
let syncing=false
function ratingHtml(id){
 const value=profile[id]?.half_stars||0
 const tags=profile[id]?.tags||[]
 return `<div>Quanto você se divertiu jogando?</div><details class="feedback"><summary>Tags e resultado opcionais</summary>${["explosão","imortalidade","mobilidade","controle","surpresa","demorada","frustrante"].map(tag=>`<label><input type="checkbox" value="${tag}" ${tags.includes(tag)?"checked":""}>${tag}</label>`).join(" ")}<select aria-label="Resultado"><option value="">Resultado</option><option value="1" ${profile[id]?.victory===true?"selected":""}>Vitória</option><option value="0" ${profile[id]?.victory===false?"selected":""}>Derrota</option></select><p>Escolha as estrelas para salvar.</p></details><div class="stars">${Array.from({length:10},(_,i)=>`<button aria-label="${(i+1)/2} estrelas" aria-pressed="${i+1===value}" class="${i<value?'lit':''}" data-half="${i+1}"><span>★</span></button>`).join('')}<b>${value?value/2:'—'}</b>${value?'<button data-half="0">Remover</button>':''}</div>`
}
function refresh(){
 localStorage.setItem('off.profile',JSON.stringify(profile))
 localStorage.setItem('off.queue',JSON.stringify(queue))
 document.querySelectorAll('[data-rating]').forEach(el=>{
 if(!el.querySelector('.feedback[open]'))el.innerHTML=ratingHtml(el.dataset.rating)
 })
 document.querySelector('#sync').textContent=queue.length?queue.length+' pendente(s)':local?'Perfil local':'Neste navegador'
}
async function api(name,args){
 const response=await fetch('/private/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(5000)})
 if(!response.ok)throw Error(await response.text())
 return response.json()
}
async function sync(){
 if(syncing||!local){refresh();return}
 syncing=true
 try{
 while(queue.length){
 const {name,args}=queue[0]
 await api(name,args)
 queue.shift()
 refresh()
 }
 const {ratings}=await api('list_ratings',{})
 if(!queue.length)profile=Object.fromEntries(ratings.map(v=>[v.build_version_id,v]))
 refresh()
 }catch(error){
 refresh()
 const status=document.querySelector('#sync')
 if(error.message.includes('Conflito')){
 const resolve=document.createElement('button')
 resolve.textContent='Conflito · usar nota do servidor'
 resolve.onclick=()=>{const id=queue[0].args.build_version_id;for(let i=queue.length-1;i>=0;i--)if(queue[i].args.build_version_id===id)queue.splice(i,1);refresh();void sync()}
 status.append(resolve)
 }else status.textContent+=' · Sem conexão'
 }finally{syncing=false}
}
app.addEventListener('click',event=>{
 const button=event.target.closest('[data-half]')
 if(!button)return
 const id=button.closest('[data-rating]').dataset.rating
 const champion=button.closest('[data-rating]').dataset.champ
 const page=champCache.get(champion)
 const combo=page?.combos.find(c=>c.builds.some(b=>b.id+"@"+INDEX.meta.patch===id))
 const ratingBuild=combo?.builds.find(b=>b.id+"@"+INDEX.meta.patch===id)
 const snapshot=ratingBuild?describe(ratingBuild,combo.builds.filter(b=>b.category==='meta'),INDEX):{}
 const half_stars=Number(button.dataset.half)
 const expected_revision=profile[id]?.revision??0
 const args={build_version_id:id,expected_revision,event_id:crypto.randomUUID()}
 if(half_stars){
 const panel=button.closest('[data-rating]')
 args.half_stars=half_stars
 args.tags=Array.from(panel.querySelectorAll('input:checked'),input=>input.value)
 const victory=panel.querySelector('select').value
 if(victory)args.victory=victory==='1'
 }
 profile[id]={...profile[id],...snapshot,...args,champion,build_version_id:id,half_stars,revision:expected_revision+1}
 button.closest("[data-rating]").querySelector(".feedback").open=false
 queue.push({name:half_stars?'set_rating':'remove_rating',args})
 refresh()
 void sync()
})
async function discover(mode){
 app.innerHTML='<p class="loading">Consultando a biblioteca…</p>'
 const votes=Object.values(profile).filter(v=>v.half_stars)
 const objective=mode==='ranking'
 const options={seed:'1',limit:10,loved:mode==='amei',objective}
 const notes=mode==='notas'
 const lab=mode==='laboratorio'
 let results=[]
 if(notes)results=votes.sort((a,b)=>b.half_stars-a.half_stars)
 else if(options.loved&&!votes.some(v=>v.half_stars>=8))results=[]
 else if(local&&!lab)results=(await api('recommend_builds',options)).results
 else{
 const rows=[]
 for(let i=0;i<INDEX.champions.length;i+=6){
 const pages=await Promise.all(INDEX.champions.slice(i,i+6).map(c=>loadChampion(c.key)))
 for(const page of pages)for(const c of page.combos){
 const meta=c.builds.filter(b=>b.category==='meta')
 for(const b of c.builds)if(b.category==='offmeta')rows.push(describe(b,meta,INDEX))
 }
 }
 results=lab?rows.filter(r=>!r.ready||r.confidence==='exploratória'):rank(rows,rows.flatMap(r=>profile[r.build_version_id]?[{...r,...profile[r.build_version_id]}]:[]),options)
 }
 if(!location.hash.includes(mode))return
 app.innerHTML=`<a class="back" href="#/">← Campeões</a><h1>${({ranking:'Top 10 OFF-META',notas:'Minhas notas',amei:'Parecidas com as que amei',descobrir:'Me surpreenda',laboratorio:'Laboratório'})[mode]}</h1>${objective ? `<p>Comparamos itens centrais, mecânica e runa principal com a META do mesmo campeão na mesma rota. O pico pontua pela intensidade e pela diferença em relação à META. Amostras pequenas ou concentradas perdem pontos.</p><p class="stats-line">Diferença da META ${pct(weights.B)} · Raridade da build ${pct(weights.R,0)} · Rota incomum para o campeão ${pct(weights.L)} · Raridade geral do campeão ${pct(weights.C,0)} · Pico intenso e diferente da META ${pct(weights.P,0)} · Efetividade ${pct(weights.E,0)}</p>` : ""}<div id="results"></div><button id="more">Ver mais</button>`
 const list=document.querySelector('#results'),more=document.querySelector('#more')
 if(!results.length)list.textContent=options.loved?'Avalie uma build com 4 ou mais estrelas.':'Nenhuma nota ainda.'
 async function next(){
 more.disabled=true
 const offset=list.querySelectorAll(".build").length
 const batch=results.splice(0,6)
 const cards=await Promise.all(batch.map(async (row,i)=>{
 const id=row.id||row.build_version_id.slice(0,row.build_version_id.lastIndexOf('@'))
 const key=row.champion||row.championKey
 if(!key)return ''
 const page=await loadChampion(key)
 const b=[...page.combos.flatMap(c=>c.builds),...page.creatorBuilds].find(b=>b.id===id)
 return b?buildHtml(b,{showChampion:true,objective,place:lab?null:offset+i+1,row:row.sample?row:undefined}):''
 }))
 const group=document.createElement('div')
 group.innerHTML=cards.join('')
 list.append(group)
 bindFavButtons(group)
 more.hidden=!results.length
 more.disabled=false
 }
 more.onclick=next
 await next()
}
