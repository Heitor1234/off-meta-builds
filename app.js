"use strict";
/* OFF-Meta Builds — v1 web pública (SPA estática, sem build step).
   Dados: data.json gerado por scripts/build_data.py a partir de OP.GG +
   Data Dragon. Nada é inventado: rota sem dados aparece como "sem dados". */

const ROUTES = ["top", "jungle", "mid", "adc", "support"];
const TROLL_MSG =
  "Não precisa trollar tanto assim também, dê uma olhada nas outras opções de campeões kkkkk";
let DB = null;

const app = document.getElementById("app");

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function norm(s) {
  return String(s || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]/g, "");
}
function pct(rate, digits = 1) {
  if (rate == null) return "—";
  return (rate * 100).toFixed(digits).replace(".", ",") + "%";
}
function num(n) {
  return n == null ? "—" : Number(n).toLocaleString("pt-BR");
}
function winRate(play, win) {
  if (!play) return "—";
  return pct(win / play);
}

const DD = "https://ddragon.leagueoflegends.com/cdn/16.24.1/img";
function itemHtml(it) {
  const icon = it.img ? `${DD}/spell/${it.img}` : `${DD}/item/${it.id}.png`;
  return `<div class="item"><img src="${esc(icon)}" alt="${esc(it.name)}" loading="lazy" title="${esc(it.name)}"><div class="iname">${esc(it.name)}</div></div>`;
}
function champIcon(c) { return `${DD}/champion/${c.key}.png`; }
function itemsHtml(items) {
  return `<div class="items">${items.map(itemHtml).join("")}</div>`;
}
function runeCol(tree, runes, isPrimary) {
  const rows = runes.map((r, i) => `
    <div class="rune${isPrimary && i === 0 ? " keystone" : ""}">
      ${r.icon ? `<img src="https://ddragon.leagueoflegends.com/cdn/img/${esc(r.icon)}" alt="" loading="lazy">` : ""}
      <span>${esc(r.name)}</span>
    </div>`).join("");
  return `<div class="rune-col"><div class="tree">${esc(tree)}</div>${rows}</div>`;
}
function runesHtml(runes) {
  if (!runes) return `<p class="order-missing">Página de runas pendente</p>`;
  return `<div class="runes">
      ${runeCol(runes.primary_tree, runes.primary, true)}
      ${runeCol(runes.secondary_tree, runes.secondary, false)}
    </div>
    ${runes.fragments && runes.fragments.length
      ? `<p class="fragments">Fragmentos: ${runes.fragments.map(esc).join(" · ")}</p>` : ""}`;
}
function orderHtml(build) {
  if (!build.purchase_order || !build.purchase_order.length) {
    return `<p class="order-missing">Ordem de compra não identificada</p>`;
  }
  const parts = build.purchase_order.map(itemHtml)
    .join('<span class="arrow">→</span>');
  return `<div class="order">${parts}</div>
    ${build.order_note ? `<p class="order-note">${esc(build.order_note)}</p>` : ""}`;
}

function buildHtml(build) {
  const isOff = build.category === "OFF-META";
  const rs = build.route_stats;
  const core = build.core;
  const stats = [];
  if (rs) {
    stats.push(`Rota: <b>${pct(rs.win_rate)} de vitórias</b> em <b>${num(rs.play)} partidas</b>` +
      (rs.tier_data ? ` · Tier ${rs.tier_data.tier}` : ""));
  }
  if (core) {
    stats.push(`Core: <b>${winRate(core.play, core.win)} de vitórias</b> em ` +
      `<b>${num(core.play)} partidas</b> · escolhido em ${pct(core.pick_rate)} das partidas da rota`);
  }
  if (build.runes && build.runes.play) {
    stats.push(`Página de runas: ${winRate(build.runes.play, build.runes.win)} em ${num(build.runes.play)} partidas`);
  }
  if (build.skills && build.skills.length) {
    stats.push(`Habilidades: <span class="skills">${build.skills.map(esc).join(" › ")}</span>`);
  }
  return `<article class="build${isOff ? " off" : ""}">
    <div class="build-head">
      <span class="badge ${isOff ? "off" : "meta"}">${esc(build.category)}</span>
      ${isOff ? `<span class="badge low">⚠ chance ${esc(build.effectiveness || "baixa")}</span>` : ""}
      <h3>${esc(build.name)}</h3>
    </div>
    ${build.concept ? `<p class="concept">${esc(build.concept)}</p>` : ""}
    ${build.warning ? `<p class="warning">${esc(build.warning)}</p>` : ""}
    ${build.reason ? `<p class="concept">${esc(build.reason)}</p>` : ""}
    <div class="build-grid">
      <div class="block">
        <h4>Itens</h4>
        ${itemsHtml(build.items)}
        ${build.starter && build.starter.length ? `<h4 style="margin-top:16px">Itens iniciais</h4>${itemsHtml(build.starter)}` : ""}
        <h4 style="margin-top:16px">Ordem de compra</h4>
        ${orderHtml(build)}
        ${build.spells && build.spells.length ? `<h4 style="margin-top:16px">Feitiços</h4><div class="spells">${build.spells.map(itemHtml).join("")}</div>` : ""}
      </div>
      <div class="block">
        <h4>Página de runas</h4>
        ${runesHtml(build.runes)}
      </div>
    </div>
    ${stats.length ? `<div class="stats">${stats.join("<br>")}</div>` : ""}
    <p class="source">Fonte: ${esc(build.source)} · Patch ${esc(DB.meta.patch_label)}</p>
    ${build.method_note ? `<p class="source">${esc(build.method_note)}</p>` : ""}
  </article>`;
}

function searchRowHtml(placeholder) {
  return `<div class="search-row">
    <div class="search-box"><input id="search" type="search" placeholder="${esc(placeholder)}" autocomplete="off"></div>
    <a class="creator-btn" href="#/criador/vinylol1">@vinylol1</a>
    <a class="creator-btn" href="#/criador/mylon">Mylon</a>
  </div>`;
}

function renderHome() {
  const m = DB.meta;
  app.innerHTML = `
    ${searchRowHtml("Buscar campeão… (ex.: chogath)")}
    <p class="stats-line"><b>${m.champions} campeões</b> · <b>${m.meta_routes} rotas</b> com build META ·
      <b>${m.off_builds} builds OFF-META</b> de baixa utilização · Patch ${esc(m.patch_label)} ·
      Fonte: ${esc(m.source)}</p>
    <div class="grid" id="grid"></div>
    <div class="empty-msg" id="empty" hidden>${esc(TROLL_MSG)}</div>`;
  const grid = document.getElementById("grid");
  const empty = document.getElementById("empty");
  const input = document.getElementById("search");
  function draw(q) {
    const nq = norm(q);
    const list = DB.champions.filter((c) => !nq || norm(c.name).includes(nq) || norm(c.key).includes(nq));
    grid.innerHTML = list.map((c) => {
      const labels = ROUTES.filter((r) => c.routes[r].meta).map((r) => c.routes[r].label);
      const offCount = ROUTES.reduce((n, r) => n + c.routes[r].off.length, 0);
      return `<a class="champ-card" href="#/campeao/${encodeURIComponent(c.key)}">
        <img src="${esc(champIcon(c))}" alt="${esc(c.name)}" loading="lazy">
        <div class="name">${esc(c.name)}</div>
        <div class="routes">${labels.join(" · ") || "sem dados"}${offCount ? ` · ⚠ ${offCount} OFF-META` : ""}</div>
      </a>`;
    }).join("");
    empty.hidden = list.length > 0;
    grid.hidden = list.length === 0;
  }
  input.addEventListener("input", () => draw(input.value));
  draw("");
  input.focus();
}

function renderChampion(key, route) {
  const champ = DB.champions.find((c) => c.key === key);
  if (!champ) { renderHome(); return; }
  if (!ROUTES.includes(route)) {
    route = ROUTES.find((r) => champ.routes[r].meta) || "top";
  }
  const r = champ.routes[route];
  const tabs = ROUTES.map((rt) => {
    const hasOff = champ.routes[rt].off.length > 0;
    return `<a class="route-tab${rt === route ? " active" : ""}"
      href="#/campeao/${encodeURIComponent(key)}/${rt}">${champ.routes[rt].label}${hasOff ? ' <span class="dot">●</span>' : ""}</a>`;
  }).join("");
  app.innerHTML = `
    <a class="back" href="#/">← Todos os campeões</a>
    <div class="champ-head">
      <img src="${esc(champIcon(champ))}" alt="${esc(champ.name)}">
      <div><h1>${esc(champ.name)}</h1><p class="title">${esc(champ.title)}</p></div>
    </div>
    <nav class="route-tabs">${tabs}</nav>
    <h2 class="section-title meta">BUILDS META · ${esc(r.label)}</h2>
    ${r.meta ? buildHtml(r.meta)
             : `<div class="no-data"><b>${esc(champ.name)} ${esc(r.label)}: sem dados</b> —
                nenhuma build META com amostra suficiente nesta rota no patch ${esc(DB.meta.patch_label)}.
                Nada foi inventado aqui.</div>`}
    <h2 class="section-title off">BUILDS OFF-META · ${esc(r.label)}</h2>
    ${r.off.length ? r.off.map(buildHtml).join("")
      : `<div class="no-data">Nenhuma build OFF-META de baixa utilização catalogada nesta rota
         nesta versão web. A biblioteca completa tem muito mais opções por campeão.</div>`}`;
  window.scrollTo(0, 0);
}

function renderCreator(slug) {
  const creator = slug === "mylon" ? DB.creators[1] : DB.creators[0];
  app.innerHTML = `
    <a class="back" href="#/">← Biblioteca</a>
    <section class="creator-hero">
      <h1>Builds do ${esc(creator.name)}</h1>
      <p>As builds exóticas do ${esc(creator.name)} (${esc(creator.platform)}) fazem parte da
         biblioteca completa do OFF-Meta Builds e estão <b>${esc(creator.status)}</b> —
         os dados estruturados dos criadores ainda não foram exportados para esta versão.
         Enquanto isso, acompanhe direto na fonte:
         <a class="ext" href="${esc(creator.url)}" target="_blank" rel="noopener noreferrer">${esc(creator.name)} no ${esc(creator.platform)}</a>.</p>
    </section>
    ${searchRowHtml(`Buscar campeão nas builds do ${creator.name}…`)}
    <div class="empty-msg" id="creator-empty">${esc(TROLL_MSG)}</div>`;
  const input = document.getElementById("search");
  // Nesta v1 ainda não há builds de criadores exportadas: qualquer busca
  // mostra o aviso, exatamente como na biblioteca completa.
  input.addEventListener("input", () => {
    document.getElementById("creator-empty").hidden = false;
  });
  window.scrollTo(0, 0);
}

function router() {
  const hash = location.hash.replace(/^#\/?/, "");
  const parts = hash.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] === "campeao" && parts[1]) renderChampion(parts[1], parts[2]);
  else if (parts[0] === "criador" && parts[1]) renderCreator(parts[1]);
  else renderHome();
}

fetch("data.json")
  .then((r) => { if (!r.ok) throw new Error("data.json " + r.status); return r.json(); })
  .then((data) => {
    DB = data;
    document.getElementById("footer-meta").textContent =
      `Patch ${DB.meta.patch} · ${DB.meta.source}. ${DB.meta.note}`;
    window.addEventListener("hashchange", router);
    router();
  })
  .catch((err) => {
    app.innerHTML = `<div class="empty-msg">Não consegui carregar os dados da biblioteca (${esc(err.message)}). Tente recarregar a página.</div>`;
  });
