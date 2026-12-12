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
const DD = "https://ddragon.leagueoflegends.com/cdn/16.24.1/img";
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
  const res = await fetch(path);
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
  catch { return []; }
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

function buildHtml(build, opts = {}) {
  const isOff = build.category === "offmeta";
  const trio = build.requiredTrio || {};
  const pending = trio.items !== "complete" || trio.runes !== "complete";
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
    <div class="build-head">
      ${opts.showChampion ? `<a class="build-champ" href="#/campeao/${esc(build.championKey)}/${esc(build.position || "top")}"><img src="${champIcon(build.championKey)}" alt="${esc(champName(build.championKey))}"><span>${esc(champName(build.championKey))}</span></a>` : ""}
      <span class="badge ${isOff ? "off" : "meta"}">${isOff ? "OFF-META" : "META"}</span>
      <span class="badge layer">${esc(LAYER_LABEL[build.layer] || build.layer)}</span>
      <span class="badge ${build.lowChance ? "low" : "eff"}">${esc(EFF_LABEL[build.effectiveness] || build.effectiveness)}</span>
      ${pending ? `<span class="badge pending">PENDENTE · ITENS + RUNAS</span>` : `<span class="badge ready">DISPONÍVEL · ITENS + RUNAS</span>`}
      <h3>${esc(build.name)}</h3>
      <button class="fav-btn${fav ? " active" : ""}" data-fav="${esc(build.id)}" data-champion="${esc(build.championKey)}" data-source="${esc(opts.source || "champion")}" title="Favoritar">${fav ? "★" : "☆"}</button>
    </div>
    <p class="concept"><b>${esc(build.conceptLabel || "")}</b>${build.position ? ` · ${esc(ROUTE_LABEL[build.position] || build.position)}` : ""}${build.dateText ? ` · ${esc(build.dateText)}` : ""}</p>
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
  </article>`;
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
  const cov = INDEX.coverage;
  app.innerHTML = `
    <div class="search-row">
      <div class="search-box"><input id="search" type="search" placeholder="Buscar campeão…" autocomplete="off"></div>
      <a class="creator-btn" href="#/criador/vinylol">@vinylol1</a>
      <a class="creator-btn" href="#/criador/mylon">Mylon</a>
      <a class="creator-btn fav-link" href="#/favoritos">★ Favoritos (${loadFavs().length})</a>
    </div>
    <p class="stats-line"><b>${num(cov.champions)} campeões</b> · <b>${num(cov.totalBuilds)} builds</b> ·
      ${num(cov.combosWithBuilds)} combinações campeão+rota com builds (${num(cov.combosWithData)} com dados consolidados + ${num(cov.rareRouteCombos)} rotas raras) ·
      ${num(cov.metaBuilds)} builds META · ${num(cov.offStatisticalCombos)} rotas com OFF-META estatística ·
      ${num(cov.lowChanceBuilds)} com selo de baixa chance · ${num(cov.curatedBuilds)} de curadoria ·
      patch ${esc(INDEX.meta.patch)} · coletado em ${esc(INDEX.meta.collectedAt)}</p>
    <div id="grid" class="grid"></div>
    <div id="grid-empty"></div>
    ${INDEX.featured ? `<h2 class="section-title off">Build em destaque</h2>${buildHtml(INDEX.featured, { showChampion: true })}` : ""}
    ${auditHtml()}`;
  const grid = document.getElementById("grid");
  const empty = document.getElementById("grid-empty");
  const input = document.getElementById("search");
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
    <h2 class="section-title meta">BUILDS META — ${ROUTE_LABEL[route]} (${metaBuilds.length})</h2>
    ${metaBuilds.length ? metaBuilds.map((b) => buildHtml(b)).join("") : `<p class="no-data">Sem build META nesta rota.</p>`}
    <h2 class="section-title off">BUILDS OFF-META — ${ROUTE_LABEL[route]} (${offBuilds.length})</h2>
    ${offBuilds.length ? offBuilds.map((b) => buildHtml(b)).join("") : `<p class="no-data">Sem build OFF-META viável detectada nesta rota por enquanto.</p>`}
    ${data.creatorBuilds && data.creatorBuilds.length ? `
      <h2 class="section-title off">BUILDS DE CRIADOR SEM ROTA CONFIRMADA (${data.creatorBuilds.length})</h2>
      <p class="concept">Builds do criador catalogadas para ${esc(champ.name)} cuja rota não foi confirmada na fonte — exibidas separadas para não inventar rota.</p>
      ${data.creatorBuilds.map((b) => buildHtml(b)).join("")}` : ""}`;
  bindFavButtons(app);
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
      } catch { /* campeão removido da biblioteca */ }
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
    else if (parts[0] === "favoritos") await renderFavorites();
    else renderHome();
  } catch (err) {
    app.innerHTML = `<p class="empty-msg">Erro ao carregar: ${esc(err.message)}</p>`;
  }
}

(async function init() {
  try {
    INDEX = await fetchJson("data/index.json");
    const footer = document.getElementById("footer-meta");
    if (footer) {
      footer.textContent =
        `Biblioteca completa: ${num(INDEX.coverage.totalBuilds)} builds · ${num(INDEX.coverage.champions)} campeões · ` +
        `patch ${INDEX.meta.patch} · dados coletados em ${INDEX.meta.collectedAt}. ` +
        `Estatísticas OP.GG; curadoria e criadores @vinylol1 e Mylon com atribuição em cada build.`;
    }
    window.addEventListener("hashchange", route);
    await route();
  } catch (err) {
    app.innerHTML = `<p class="empty-msg">Erro ao carregar a biblioteca: ${esc(err.message)}</p>`;
  }
})();
