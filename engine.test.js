import test from "node:test";
import assert from "node:assert/strict";
import {
  readFileSync,
  mkdtempSync,
  rmSync,
  cpSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  family,
  ready,
  wilson,
  score,
  rarity,
  effectiveness,
  rank,
  describe,
  rescore,
} from "./engine.js";
import { weights, pilotWeights, resolveWeights } from "./weights.js";
import { participants, concentration, peak } from "./evidence.js";
const read = (p) => JSON.parse(readFileSync("data/" + p + ".json"));
const index = read("index");
const combo = read("champions/Nautilus").combos.find(
  (c) => c.position === "support",
);
const [meta] = combo.builds;
test("distingue amostra pequena de 50/100 e reduz concentração", () => {
  assert.deepEqual(
    wilson(50, 100).map((v) => v.toFixed(3)),
    ["0.404", "0.596"],
  );
  assert(wilson(9, 10)[1] - wilson(9, 10)[0] > 0.19);
  assert.equal(effectiveness(50, 100, 0.5), 0.5);
  assert(effectiveness(9, 10, 0.5) < 0.9);
  const stats = concentration(
    Array.from({ length: 100 }, () => ({ puuid: "fixture", win: true })),
  );
  assert.equal(stats.share, 1);
  assert.equal(
    score(meta, [meta], { ...stats, games: 100, wins: 100, baseline: 0.5 })
      .confidence,
    "exploratória",
  );
});
test("preserva ausência no top e separa Brasil da Coreia", () => {
  assert.equal(rarity({ total: 100 }), null);
  const br = { coverage: true, hits: 1, total: 10000 };
  const other = { coverage: true, hits: 2000, total: 10000 };
  assert(rarity(br) > 0.9);
  assert.equal(rarity(other), 0);
  assert(score(meta, [meta], { br, other }).signals.R > 0.7);
});
test("mantém família por ordem e bloqueia item removido, vídeo parcial e rota desconhecida", () => {
  const variant = { ...meta, coreIds: meta.coreIds.toReversed() };
  assert.equal(family(meta), family(variant));
  assert(
    score(variant, [meta]).signals.B - score(meta, [meta]).signals.B <= 0.051,
  );
  for (const b of [
    { ...meta, fullIds: [999999] },
    read("creators").mylonBuilds[0],
    { ...meta, position: null },
  ])
    assert.equal(ready(b, index.catalog), false);
});
test("deduplica fixture Match-V5 e exige janela comparável", () => {
  const match = {
    metadata: { matchId: "BR1_fixture" },
    info: {
      gameVersion: "16.24.1",
      queueId: 420,
      platformId: "BR1",
      participants: [{ participantId: 1 }],
    },
  };
  assert.equal(participants([match, match]).length, 1);
  assert.equal(peak({}, []), null);
});
test("repete seed, separa notas baixas e restaura ranking", () => {
  const rows = combo.builds.slice(3).map((b) => describe(b, [meta], index));
  const initial = rank(rows, []);
  assert.equal(initial.length, 2);
  assert.equal(rank(rows, [{ ...initial[0], half_stars: 1 }]).length, 1);
  assert.deepEqual(rank(rows, [{ ...initial[0], half_stars: null }]), initial);
});
test("reabre SQLite e reprocessa evento idempotente", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "off-db-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const script = `import {invoke} from './service.js';console.log(invoke('set_interest',{build_version_id:${JSON.stringify(meta.id)},event_id:'a',expected_revision:0,stars:5}).revision)`;
  for (let run = 0; run < 2; run++)
    assert.equal(
      execFileSync(process.execPath, ["--input-type=module", "-e", script], {
        env: { ...process.env, OFF_META_DIR: dir },
      })
        .toString()
        .trim(),
      "1",
    );
});
test("importa duas vezes e restaura snapshot anterior", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "off-snapshot-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const file of ["scripts", "data", "data.json"])
    cpSync(file, join(dir, file), { recursive: true });
  const changed = structuredClone(index);
  changed.meta.refreshStatus = "fixture";
  for (const file of ["data/index.json", "data.json"])
    writeFileSync(join(dir, file), JSON.stringify(changed));
  const run = (...args) =>
    execFileSync("python3", [join(dir, "scripts/snapshot.py"), ...args]);
  run("--source", process.cwd());
  run("--source", process.cwd());
  run("--rollback");
  assert.equal(
    JSON.parse(readFileSync(join(dir, "data.json"))).meta.refreshStatus,
    "fixture",
  );
});
test("prioriza a mudança de build mesmo com menos vitórias", () => {
  const evidence = { games: 200, baseline: 0.5 };
  const ordinary = describe(meta, [meta], index, { ...evidence, wins: 190 });
  const exotic = describe(combo.builds[3], [meta], index, { ...evidence, wins: 60 });
  assert(exotic.base > ordinary.base);
  assert.equal(ordinary.contributions.E, 0.05);
  assert.equal(ordinary.signals.B, 0);
  const reordered = describe({ ...meta, coreIds: meta.coreIds.toReversed() }, [meta], index);
  const missing = describe(meta, [{ ...meta, position: "top" }], index);
  assert.equal(missing.signals.B, null);
  assert.deepEqual(rank([ordinary, reordered, missing], [], { objective: true }), []);
});

for (const wins of [40, 45]) {
  test(`mantém build com ${wins}% de vitórias à frente de uma de 60% quando mecânica e pico compensam`, () => {
    const references = combo.builds.filter(build => build.category === "meta");
    const context = { games: 100, baseline: 0.5 };
    const candidate = describe(
      { ...combo.builds[3], play: 100, winRate: wins / 100, lowChance: true },
      references, index, { ...context, wins, peak: { intensity: 0.9, metaDifference: 1 } },
    );
    const alternative = describe(
      { ...combo.builds[4], play: 100, winRate: 0.6 },
      references, index, { ...context, wins: 60, peak: { intensity: 0.5, metaDifference: 1 } },
    );
    assert(candidate.signals.E < alternative.signals.E);
    for (const objective of [true, false]) {
      const ranked = rank([alternative, candidate], [], { objective });
      assert.deepEqual(ranked.map(row => row.id), [candidate.id, alternative.id]);
    }
  });
}

test("dá mais peso à rota incomum que à raridade geral do campeão", () => {
  const rareLane = score(meta, [meta], { routeShare: 0, championRarity: 0 });
  const rareChampion = score(meta, [meta], { routeShare: 1, championRarity: 1 });
  assert.equal(rareLane.contributions.L, 0.145);
  assert.equal(rareChampion.contributions.C, 0.05);
  assert(rareLane.base > rareChampion.base);
  assert.equal(score(meta, [meta]).signals.L, null);
});

test("prioriza amostra diversa sobre cinco partidas ou cem com um jogador", () => {
  const build = combo.builds[3];
  const small = describe({ ...build, play: 5 }, [meta], index);
  const concentrated = describe(build, [meta], index, { games: 100, players: 1, share: 1 });
  const diverse = describe(build, [meta], index, { games: 100, players: 20, share: 0.1 });
  assert.equal(small.sample.players, undefined);
  assert(small.sample.penalty > 0);
  assert(concentrated.sample.penalty > small.sample.penalty);
  assert.equal(diverse.sample.penalty, 0);
  for (const objective of [true, false]) {
    assert.equal(rank([small, concentrated, diverse], [], { objective })[0].sample.penalty, 0);
  }
});

test("premia apenas pico que combina intensidade e diferença da META", () => {
  const signal = peak => score(meta, [meta], { peak }).signals.P;
  assert.equal(signal({ intensity: 0.95 }), null);
  assert.equal(signal({ intensity: 0.95, metaDifference: 0 }), 0);
  assert.equal(signal({ intensity: 0.2, metaDifference: 1 }), 0.2);
  assert.equal(signal({ intensity: 0.95, metaDifference: 1 }), 0.95);
});

test("pesos do piloto: soma 100%, delta = 5×(B−L) e padrão inalterado", () => {
  const sum = (w) => Object.values(w).reduce((a, b) => a + b, 0);
  assert(Math.abs(sum(weights) - 1) < 1e-12);
  assert(Math.abs(sum(pilotWeights) - 1) < 1e-12);
  assert(Math.abs(pilotWeights.B - weights.B - 0.05) < 1e-12);
  assert(Math.abs(weights.L - pilotWeights.L - 0.05) < 1e-12);
  // Linha sintética com todos os sinais conhecidos e sem concentração:
  // o delta do piloto é exatamente 0,05 × (B − L).
  const signals = { B: 0.9, R: 0.5, L: 0.2, P: 0.5, C: 0.5, E: 0.5 };
  const row = {
    id: "sintetica", champion: "Teste", family: "f1", eligible: true,
    signals,
    contributions: Object.fromEntries(
      Object.entries(weights).map(([k, w]) => [k, w * signals[k]]),
    ),
    base: Object.entries(weights).reduce((a, [k, w]) => a + w * signals[k], 0),
    knownWeight: 1, partial: false, sample: { penalty: 0 }, region: "BR",
  };
  const pilot = rescore(row, "pilot");
  assert(Math.abs((pilot.base - row.base) - 0.05 * (signals.B - signals.L)) < 1e-12);
  assert.equal(pilot.weightsName, "pilot");
  // Sem mutação: linha original e pesos globais intactos.
  assert.equal(row.base, Object.entries(weights).reduce((a, [k, w]) => a + w * signals[k], 0));
  assert.equal(weights.B, 0.395);
  resolveWeights("pilot").B = 0;
  assert.equal(pilotWeights.B, 0.445);
  // score() com a configuração piloto bate com rescore e o padrão não muda.
  const build = combo.builds[3];
  const described = describe(build, [meta], index);
  const describedPilot = describe(build, [meta], index, { weights: "pilot" });
  assert.equal(described.weightsName, "current");
  assert.equal(describedPilot.weightsName, "pilot");
  assert(Math.abs(describedPilot.base - rescore(described, "pilot").base) < 1e-12);
});

test("pesos do piloto: ranking válido e distinto, padrão idêntico ao atual", () => {
  const mk = (id, champion, B, L) => {
    const signals = { B, R: 0.5, L, P: null, C: 0.5, E: 0.5 };
    const known = Object.entries(weights).filter(([k]) => signals[k] != null);
    const knownWeight = known.reduce((a, [, w]) => a + w, 0);
    const contributions = Object.fromEntries(
      Object.entries(weights).map(([k, w]) => [k, signals[k] == null ? null : w * signals[k]]),
    );
    const renormalized = known.reduce((a, [k]) => a + contributions[k], 0) / knownWeight;
    return {
      id, champion, family: "f-" + id, eligible: true, signals, contributions,
      knownWeight, partial: true,
      base: 0.5 + (renormalized - 0.5) * Math.sqrt(knownWeight),
      sample: { penalty: 0 }, region: "BR",
    };
  };
  // "rota" só é exótica pela rota; "diferente" muda a forma de jogar.
  const rows = [mk("rota", "A", 0.7, 1), mk("diferente", "B", 1, 0), mk("neutra", "C", 0.5, 0.5)];
  const padrao = rank(rows, [], { objective: true, limit: 3 });
  const explicito = rank(rows, [], { objective: true, limit: 3, weights: "current" });
  const piloto = rank(rows, [], { objective: true, limit: 3, weights: "pilot" });
  assert.deepEqual(explicito.map((r) => r.id), padrao.map((r) => r.id));
  assert.deepEqual(explicito.map((r) => r.rankingScore), padrao.map((r) => r.rankingScore));
  assert(piloto.every((r) => Number.isFinite(r.rankingScore) && r.weightsName === "pilot"));
  assert.equal(padrao[0].id, "rota");
  assert.notDeepEqual(piloto.map((r) => r.id), padrao.map((r) => r.id));
  assert.equal(piloto[0].id, "diferente");
  // Linhas de entrada não foram mutadas pelo ranking piloto.
  assert(rows.every((r) => r.weightsName === undefined));
});
