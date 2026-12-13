import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, rank, eligible, fit } from "./engine.js";
import {
  validateEvent, validateBatch, snapshotFromBuild, canonicalKey,
} from "./ratings-core.js";
import { createStore, deriveCurrent, deriveCurrentByKind, deriveBatchId } from "./api/_lib/store.js";
import { experiment } from "./experiment.js";
import {
  sha256Hex, verifySecret, makeSessionCookie, verifySession,
  authRateLimited, recordAuthFailure, clearAuthFailures,
} from "./api/_lib/auth.js";

const read = (p) => JSON.parse(readFileSync("data/" + p + ".json"));
const index = read("index");
const creators = read("creators");
const nau = read("champions/Nautilus");
const support = nau.combos.find((c) => c.position === "support");
const meta = support.builds.filter((b) => b.category === "meta");
const offRows = support.builds
  .filter((b) => b.category === "offmeta")
  .map((b) => describe(b, meta, index));

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
function event(overrides = {}) {
  const build = creators.vinylolBuilds.find((b) => eligible(b, index.catalog));
  const { snapshot, fingerprint } = snapshotFromBuild(build, { patch: index.meta.patch });
  return {
    event_id: uuid(1),
    build_id: build.id,
    canonical_key: canonicalKey(build.id, build.layer),
    champion_key: build.championKey,
    position: build.position,
    category: build.category,
    layer: build.layer,
    build_name: build.name,
    stars: 5,
    tags: ["divertida"],
    win: true,
    outcome: "vitoria",
    origin: "vercel",
    client_ts: "2026-12-12T21:00:00.000Z",
    snapshot,
    fingerprint,
    patch: index.meta.patch,
    ...overrides,
  };
}

test("regressão NaN: 1 voto (0 ou 5) mantém personal finito e ordenação pessoal", () => {
  for (const stars of [0, 5]) {
    const vote = { ...offRows[0], stars, half_stars: stars * 2 };
    const predict = fit([vote]);
    for (const row of offRows) {
      const result = predict(row);
      assert(Number.isFinite(result.personal), `personal NaN (nota ${stars}) para ${row.id}`);
      assert(result.personal >= 0 && result.personal <= 1);
    }
    const ranked = rank(offRows, [vote], { limit: 10 });
    assert(ranked.length > 0);
    assert(ranked.every((r) => Number.isFinite(r.personal)));
    // Build já avaliada (inclusive nota 0) não volta como novidade.
    assert(!ranked.some((r) => r.id === vote.id));
  }
  const vote5 = { ...offRows[0], stars: 5, half_stars: 10 };
  const ranked = rank(offRows, [vote5], { limit: 10 });
  const withRated = rank(offRows, [vote5], { limit: 10, excludeRated: false });
  assert(withRated.length >= ranked.length);
  // Aversão: família de nota 0–1 sai das recomendações; nota 2 não bane.
  const family = offRows[0].family;
  const banned = rank(offRows, [{ ...offRows[0], stars: 0, half_stars: 0 }],
    { limit: 60, excludeRated: false });
  assert(!banned.some((r) => r.family === family));
  const notBanned = rank(offRows, [{ ...offRows[0], stars: 2, half_stars: 4 }],
    { limit: 60, excludeRated: false });
  assert(notBanned.some((r) => r.family === family));
});

test("criadores/curadoria com itens + keystone são elegíveis ao Gabinete", () => {
  const creatorRows = [...creators.vinylolBuilds, ...creators.mylonBuilds]
    .map((b) => describe(b, [], index));
  const eligibleCreators = creatorRows.filter((r) => r.eligible);
  assert(eligibleCreators.length > 0, "nenhum criador elegível");
  assert(eligibleCreators.some((r) => r.layer === "vinylol"));
  assert(eligibleCreators.some((r) => r.layer === "mylon"));
  // Sem estatística: score parcial rotulado, finito, sem win rate inventado.
  for (const row of eligibleCreators) {
    assert.equal(row.partial, true);
    assert(Number.isFinite(row.base));
    assert.equal(row.signals.E, null);
  }
  const ranked = rank(creatorRows, [], { objective: true, limit: 10 });
  assert(ranked.length > 0);
  assert(ranked.every((r) => Number.isFinite(r.rankingScore)));
});

test("E ligado aos dados e amostra minúscula penalizada", () => {
  const [row] = offRows;
  assert.notEqual(row.signals.E, null);
  assert.notEqual(row.signals.R, null);
  const tiny = describe(
    { ...support.builds.find((b) => b.category === "offmeta"), play: 1, winRate: 1 },
    meta, index,
  );
  const solid = describe(
    { ...support.builds.find((b) => b.category === "offmeta"), play: 200, winRate: 0.55 },
    meta, index,
  );
  assert(tiny.sample.penalty > 0.15);
  assert.equal(solid.sample.penalty, 0);
  assert(tiny.signals.E < 0.75, "1 partida a 100% não vira efetividade máxima");
});

test("validação de evento: estrelas inteiras, tags, UUID, snapshot", () => {
  const ok = validateEvent(event());
  assert.equal(ok.stars, 5);
  assert.equal(ok.half_stars, 10);
  assert.equal(ok.type, "set");
  // Nota 0 é válida (totalmente META/nada interessante), ≠ remoção.
  const zero = validateEvent(event({ stars: 0 }));
  assert.equal(zero.stars, 0);
  assert.equal(zero.half_stars, 0);
  assert.equal(zero.type, "set");
  const removal = validateEvent(event({ stars: null, type: "remove" }));
  assert.equal(removal.stars, null);
  assert.equal(removal.half_stars, null);
  assert.equal(removal.type, "remove");
  for (const bad of [
    { stars: -1 }, { stars: 6 }, { stars: 3.5 }, { stars: "5" },
    { stars: 0, half_stars: 2 }, { stars: 5, half_stars: 12 },
    { stars: null, type: "remove", half_stars: 0 },
    { tags: ["tag-inventada"] }, { event_id: "não-uuid" },
    { build_id: "com espaço" }, { win: "sim" },
    { client_ts: "2999-01-01T00:00:00Z" }, { snapshot: null },
    { origin: "desconhecida" },
  ]) {
    assert.throws(() => validateEvent(event(bad)), undefined, JSON.stringify(bad));
  }
  const batch = validateBatch({ events: [event(), event({ event_id: uuid(2), stars: 9 })] });
  assert.equal(batch.valid.length, 1);
  assert.equal(batch.rejected.length, 1);
  assert.throws(() => validateBatch({ events: Array.from({ length: 101 }, () => event()) }));
});

test("snapshot completo e fingerprint estável", () => {
  const build = creators.vinylolBuilds[0];
  const a = snapshotFromBuild(build, { patch: "16.24.1" });
  const b = snapshotFromBuild(build, { patch: "16.24.1" });
  assert.equal(a.fingerprint, b.fingerprint);
  for (const key of ["coreIds", "fullIds", "keystoneId", "spells", "sourceLabel", "category", "patch"]) {
    assert(key in a.snapshot, `snapshot sem ${key}`);
  }
});

// Mock do Blob: put com allowOverwrite false, list por prefixo, get privado.
function mockBlob() {
  const files = new Map();
  return {
    files,
    async put(pathname, body, options) {
      assert.equal(options.access, "private");
      assert.equal(options.allowOverwrite, false);
      if (files.has(pathname)) throw Error("blob already exists");
      files.set(pathname, String(body));
      return { pathname, url: "https://blob.invalid/" + pathname };
    },
    async list({ prefix }) {
      return {
        blobs: [...files.keys()].filter((p) => p.startsWith(prefix))
          .sort().map((pathname) => ({ pathname })),
        hasMore: false,
      };
    },
    async get(pathname, options) {
      assert.equal(options.access, "private");
      if (!files.has(pathname)) return null;
      return { stream: new Response(files.get(pathname)).body };
    },
  };
}

test("lotes Blob: idempotência, derivação, tombstone e cursor", async () => {
  const blob = mockBlob();
  const store = createStore(blob, {});
  const e1 = validateEvent(event());
  const first = await store.writeBatch([e1], uuid(100));
  assert.equal(first.duplicate, false);
  const retry = await store.writeBatch([e1], uuid(100));
  assert.equal(retry.duplicate, true);
  assert.equal(blob.files.size, 1);

  // Mesmo lote sem batch_id deriva o mesmo id (retry idempotente).
  const e2 = validateEvent(event({ event_id: uuid(2), stars: 2, client_ts: "2026-12-12T22:00:00.000Z" }));
  assert.equal(deriveBatchId([e2]), deriveBatchId([e2]));
  await store.writeBatch([e2]);
  const again = await store.writeBatch([e2]);
  assert.equal(again.duplicate, true);

  // Derivação: voto mais novo vence; remoção vira tombstone.
  let { batches, cursor } = await store.readBatches();
  let current = deriveCurrent(batches.flatMap((b) => b.events));
  assert.equal(current[e1.build_id].stars, 2);
  const removal = validateEvent(event({
    event_id: uuid(3), stars: null, type: "remove",
    client_ts: "2026-12-12T23:00:00.000Z",
  }));
  await store.writeBatch([removal], uuid(101));
  ({ batches, cursor } = await store.readBatches());
  current = deriveCurrent(batches.flatMap((b) => b.events));
  assert.equal(current[e1.build_id], undefined);

  // Cursor: só lotes depois do cursor são lidos.
  const incremental = await store.readBatches(cursor);
  assert.equal(incremental.batches.length, 0);
  const fromFirst = await store.readBatches(first.pathname);
  assert(fromFirst.batches.length >= 1);
  assert(fromFirst.batches.every((b) => b.pathname > first.pathname));

  // Evento duplicado entre lotes não duplica na derivação.
  const dup = deriveCurrent([e1, e1]);
  assert.equal(dup[e1.build_id].revision, 1);

  // Nota 0 é voto atual (conta em contador/média/distribuição);
  // tombstone posterior remove, e 0 posterior a tombstone volta como nota.
  const zeroEvent = validateEvent(event({
    event_id: uuid(4), stars: 0, client_ts: "2026-12-13T00:00:00.000Z",
  }));
  const fiveOther = validateEvent(event({
    event_id: uuid(5), build_id: "Outra:top:offmeta:statistical:1-2-3",
    stars: 5, client_ts: "2026-12-13T00:00:00.000Z",
  }));
  const withZero = deriveCurrent([removal, zeroEvent, fiveOther]);
  assert.equal(withZero[e1.build_id].stars, 0);
  const votes = Object.values(withZero);
  assert.equal(votes.length, 2);
  assert.equal(votes.reduce((s, v) => s + v.stars, 0) / votes.length, 2.5);
  assert.equal(votes.filter((v) => v.stars === 0).length, 1);
  const removedAfterZero = deriveCurrent([zeroEvent, validateEvent(event({
    event_id: uuid(6), stars: null, type: "remove",
    client_ts: "2026-12-13T01:00:00.000Z",
  }))]);
  assert.equal(removedAfterZero[e1.build_id], undefined);
});

test("auth: hash SHA-256 hex, cookie assinado, rate-limit em memória", () => {
  const hash = sha256Hex("codigo-pessoal-longo");
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert(verifySecret("codigo-pessoal-longo", hash));
  assert(!verifySecret("errado", hash));
  assert(!verifySecret("codigo-pessoal-longo", null));
  const cookie = makeSessionCookie("segredo-hex", Date.now());
  assert.match(cookie.header, /HttpOnly/);
  assert(verifySession(`ratings_session=${cookie.value}`, "segredo-hex"));
  assert(!verifySession(`ratings_session=${cookie.value}`, "outro-segredo"));
  assert(!verifySession("", "segredo-hex"));
  const ip = sha256Hex("1.2.3.4");
  clearAuthFailures(ip);
  for (let i = 0; i < 5; i++) recordAuthFailure(ip);
  assert(authRateLimited(ip));
  clearAuthFailures(ip);
  assert(!authRateLimited(ip));
});

test("API sem Blob configurado responde 503 locked", async () => {
  const saved = { ...process.env };
  delete process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.BLOB_STORE_ID;
  try {
    const { GET } = await import("./api/ratings.js?locked-test");
    const response = await GET(new Request("http://localhost/api/ratings"));
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, "locked");
    assert.equal(response.headers.get("cache-control"), "no-store");
  } finally {
    Object.assign(process.env, saved);
  }
});

test("serviço local: interesse 0 válido, diversão separada, tombstones independentes", () => {
  const dir = mkdtempSync(join(tmpdir(), "off-meta-ratings-"));
  const buildVersionId = offRows[0].build_version_id;
  const script = `
    import { invoke } from "./service.js";
    const id = ${JSON.stringify(buildVersionId)};
    const zero = invoke("set_interest", { build_version_id: id, event_id: "evt-zero", expected_revision: 0, stars: 0 });
    console.log(JSON.stringify({ kind: zero.kind, stars: zero.stars, half: zero.half_stars, type: zero.type, revision: zero.revision }));
    for (const bad of [-1, 6]) {
      try {
        invoke("set_interest", { build_version_id: id, event_id: "evt-bad-" + bad, expected_revision: 1, stars: bad });
        console.log("ACEITOU " + bad);
      } catch { console.log("rejeitou " + bad); }
    }
    const fun = invoke("set_rating", { build_version_id: id, event_id: "evt-fun", expected_revision: 0, half_stars: 9, tags: ["divertida"], victory: true });
    console.log(JSON.stringify({ kind: fun.kind, stars: fun.stars, half: fun.half_stars, revision: fun.revision }));
    for (const bad of [0, 11, 4.5]) {
      try {
        invoke("set_rating", { build_version_id: id, event_id: "evt-fun-bad-" + bad, expected_revision: 1, half_stars: bad });
        console.log("ACEITOU FUN " + bad);
      } catch { console.log("rejeitou fun " + bad); }
    }
    console.log("interesses " + invoke("list_interests", {}).ratings.length);
    console.log("diversoes " + invoke("list_ratings", {}).ratings.length);
    const removedFun = invoke("remove_rating", { build_version_id: id, event_id: "evt-fun-remove", expected_revision: 1 });
    console.log(JSON.stringify({ kind: removedFun.kind, stars: removedFun.stars, type: removedFun.type }));
    const interestAfter = invoke("list_interests", {}).ratings;
    console.log("interesse apos remover diversao " + interestAfter.length + " nota " + interestAfter[0].stars);
    const removed = invoke("remove_interest", { build_version_id: id, event_id: "evt-remove", expected_revision: 1 });
    console.log(JSON.stringify({ kind: removed.kind, stars: removed.stars, type: removed.type }));
    for (const model of ["current", "mechanical", "feed", "feedNoPick"]) {
      const out = invoke("recommend_builds", { model, limit: 5 });
      console.log("modelo " + model + " " + out.results.length + " " + out.results.every((r) => Number.isFinite(r.value ?? r.personal ?? r.rankingScore)));
    }
  `;
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: new URL(".", import.meta.url).pathname,
    env: { ...process.env, OFF_META_DIR: dir },
    encoding: "utf8",
  });
  assert.match(out, /"kind":"interest","stars":0,"half":0,"type":"set"/);
  assert.match(out, /rejeitou -1/);
  assert.match(out, /rejeitou 6/);
  assert(!out.includes("ACEITOU"));
  assert.match(out, /"kind":"fun","stars":4.5,"half":9,"revision":1/);
  assert.match(out, /rejeitou fun 0/);
  assert.match(out, /rejeitou fun 11/);
  assert.match(out, /interesses 1/);
  assert.match(out, /diversoes 1/);
  assert.match(out, /"kind":"fun","stars":null,"type":"remove"/);
  assert.match(out, /interesse apos remover diversao 1 nota 0/);
  assert.match(out, /"kind":"interest","stars":null,"type":"remove"/);
  for (const model of ["current", "mechanical", "feed", "feedNoPick"]) {
    assert.match(out, new RegExp(`modelo ${model} [1-9] true`));
  }
});

test("kind fun: validação estrita, independência e round-trip idempotente", async () => {
  const interest = validateEvent(event({ event_id: uuid(201), stars: 5 }));
  assert.equal(interest.kind, "interest"); // antigo sem kind = interesse
  const fun = validateEvent(event({
    event_id: uuid(202), kind: "fun", stars: undefined, half_stars: 9,
    client_ts: "2026-12-12T22:00:00.000Z",
  }));
  assert.equal(fun.kind, "fun");
  assert.equal(fun.stars, 4.5);
  assert.equal(fun.half_stars, 9);
  const funFromStars = validateEvent(event({
    event_id: uuid(203), kind: "fun", stars: 0.5, half_stars: 1,
  }));
  assert.equal(funFromStars.half_stars, 1);
  for (const bad of [
    { kind: "fun", stars: undefined, half_stars: 0 },
    { kind: "fun", stars: undefined, half_stars: 11 },
    { kind: "fun", stars: undefined, half_stars: 4.5 },
    { kind: "fun", stars: 5, half_stars: 9 },
    { kind: "fun", stars: 0, half_stars: undefined },
    { kind: "interest", stars: 4.5 },
    { kind: "outro", stars: 5 },
  ]) {
    assert.throws(() => validateEvent(event(bad)), undefined, JSON.stringify(bad));
  }
  // Tombstone de diversão não apaga interesse e vice-versa.
  const funRemove = validateEvent(event({
    event_id: uuid(204), kind: "fun", stars: null, half_stars: null,
    type: "remove", client_ts: "2026-12-12T23:00:00.000Z",
  }));
  let byKind = deriveCurrentByKind([interest, fun, funRemove]);
  assert.equal(byKind.interest[interest.build_id].stars, 5);
  assert.equal(byKind.fun[interest.build_id], undefined);
  const interestRemove = validateEvent(event({
    event_id: uuid(205), stars: null, type: "remove",
    client_ts: "2026-12-12T23:30:00.000Z",
  }));
  byKind = deriveCurrentByKind([interest, fun, interestRemove]);
  assert.equal(byKind.interest[interest.build_id], undefined);
  assert.equal(byKind.fun[interest.build_id].half_stars, 9);
  assert.equal(deriveCurrent([interest, fun])[interest.build_id].stars, 5);

  // Export/import: lote com os dois kinds, retry idempotente, dedupe.
  const blob = mockBlob();
  const store = createStore(blob, {});
  const batch = validateBatch({ events: [interest, fun] });
  assert.equal(batch.valid.length, 2);
  assert.equal(batch.rejected.length, 0);
  const first = await store.writeBatch(batch.valid, uuid(300));
  const retry = await store.writeBatch(batch.valid, uuid(300));
  assert.equal(first.duplicate, false);
  assert.equal(retry.duplicate, true);
  const { batches } = await store.readBatches();
  const exported = batches.flatMap((b) => b.events);
  const reimported = validateBatch({ events: exported });
  assert.equal(reimported.valid.length, 2);
  assert.deepEqual(
    reimported.valid.map((e) => [e.kind, e.stars, e.half_stars]).sort(),
    [["fun", 4.5, 9], ["interest", 5, 10]],
  );
  const again = await store.writeBatch(reimported.valid, uuid(300));
  assert.equal(again.duplicate, true);
  assert.equal(blob.files.size, 1);
});

test("modelos experimentais: sem NaN, distintos, incompletas rotuladas", () => {
  const poolRows = index.champions.slice(0, 16).flatMap(({ key }) => {
    const page = read("champions/" + key);
    return page.combos.flatMap((combo) => {
      const metaRows = combo.builds.filter((b) => b.category === "meta");
      return combo.builds
        .filter((b) => b.category === "offmeta")
        .map((b) => describe(b, metaRows, index));
    });
  });
  assert(poolRows.length > 60);
  const history = poolRows.slice(0, 12).map((r, i) => ({ ...r, interest: [5, 4, 1, 5, 3, 4, 5, 2, 4, 5, 3, 4][i] }));
  const tops = {};
  for (const model of ["mechanical", "feed", "feedNoPick"]) {
    const results = experiment(poolRows, history, { model, limit: 10 });
    assert(results.length > 0, model);
    assert(results.every((r) => Number.isFinite(r.value)), model);
    assert(results.every((r) => r.experimental && r.model === model), model);
    assert(results.every((r) => typeof r.reason === "string" && r.reason.includes("experimental")), model);
    assert(!results.some((r) => history.some((h) => h.family === r.family)), model);
    tops[model] = results.map((r) => r.id).join(",");
  }
  // Feed com pick e sem pick não podem ser o mesmo ranking por construção
  // quando há pick rates variados; mecânica difere do feed.
  assert.notEqual(tops.mechanical, tops.feed);
  // Sem histórico também não quebra nem gera NaN.
  for (const model of ["mechanical", "feed", "feedNoPick"]) {
    const results = experiment(poolRows, [], { model, limit: 5 });
    assert(results.every((r) => Number.isFinite(r.value)), model);
  }
  assert.throws(() => experiment(poolRows, history, { model: "current" }));
});
