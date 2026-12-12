// Métricas locais do perfil SQLite a partir dos eventos de avaliação.
// Sem tabela de impressões: só o histórico append-only de notas.
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { homedir } from "node:os";
import { fit } from "../engine.js";
const db = new DatabaseSync(
  join(process.env.OFF_META_DIR || join(homedir(), ".off-meta"), "profile.sqlite"),
  { readOnly: true },
);
const active = new Map();
const errors = { base: [], personal: [], wr: [] };
const mean = (values) => (values.length ? values.reduce((a, b) => a + b) / values.length : null);
const events = db.prepare("SELECT snapshot,created FROM events ORDER BY rowid").all();
const judged = [];
for (const event of events) {
  const row = JSON.parse(event.snapshot);
  const id = row.build_version_id;
  const half = row.half_stars ?? (row.stars != null ? row.stars * 2 : null);
  if (half != null && !active.has(id)) {
    const y = half / 10; // stars/5 normalizado
    const prediction = fit([...active.values()])(row);
    for (const key of Object.keys(errors)) {
      if (prediction[key] != null && Number.isFinite(prediction[key])) {
        errors[key].push(Math.abs(y - prediction[key]));
      }
    }
    judged.push({ ...row, half_stars: half, created: event.created });
  }
  if (half != null) active.set(id, { ...row, half_stars: half });
  else active.delete(id);
}
const summarize = (groups) =>
  Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, { n: v.length, mean: mean(v) }]));
console.log(JSON.stringify({
  judged: judged.length,
  offMetaInterest: mean(judged.map((r) => r.half_stars / 2)),
  zeroShare: mean(judged.map((r) => Number(r.half_stars === 0))),
  fourPlus: mean(judged.map((r) => Number(r.half_stars >= 8))),
  mae: summarize(errors),
  uncertain: judged.length < 20,
}, null, 2));
