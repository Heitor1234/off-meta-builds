import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { homedir } from "node:os";
import { fit } from "../engine.js";
const db = new DatabaseSync(
  join(
    process.env.OFF_META_DIR || join(homedir(), ".off-meta"),
    "profile.sqlite",
  ),
  { readOnly: true },
);
const active = new Map();
const errors = { base: [], personal: [], wr: [] };
const mean = (values) =>
  values.length ? values.reduce((a, b) => a + b) / values.length : null;
const impressions = db
  .prepare("SELECT payload,created FROM impressions ORDER BY rowid")
  .all();
const events = db
  .prepare("SELECT snapshot,created FROM events ORDER BY rowid")
  .all();
const judged = [];
for (const event of events) {
  const row = JSON.parse(event.snapshot);
  const id = row.build_version_id;
  if (row.half_stars && !active.has(id)) {
    const y = (row.half_stars - 1) / 9;
    const prediction = fit([...active.values()])(row);
    for (const key of Object.keys(errors))
      if (prediction[key] != null)
        errors[key].push(Math.abs(y - prediction[key]));
    judged.push({ ...row, created: event.created });
  }
  if (row.half_stars) active.set(id, row);
  else active.delete(id);
}
const lists = impressions.map((r) => ({
  ...JSON.parse(r.payload),
  created: r.created,
}));
const shown = lists.flatMap((l) => l.results);
const ndcg = { base: [], personal: [], wr: [] };
const dcg = (rows) =>
  rows
    .slice(0, 5)
    .reduce((s, r, i) => s + (2 ** r.stars - 1) / Math.log2(i + 2), 0);
for (const list of lists) {
  const rows = list.results.map((r) => ({
    ...r,
    stars:
      judged.find(
        (v) =>
          v.build_version_id === r.build_version_id && v.created > list.created,
      )?.half_stars / 2,
  }));
  if (rows.length < 5 || rows.some((r) => !r.stars || r.wr == null)) continue;
  const ideal = dcg(rows.toSorted((a, b) => b.stars - a.stars));
  for (const key of Object.keys(ndcg))
    ndcg[key].push(dcg(rows.toSorted((a, b) => b[key] - a[key])) / ideal);
}
const summarize = (groups) =>
  Object.fromEntries(
    Object.entries(groups).map(([k, v]) => [k, { n: v.length, mean: mean(v) }]),
  );
console.log(
  JSON.stringify(
    {
      judged: judged.length,
      fun: mean(judged.map((r) => r.half_stars / 2)),
      fourPlus: mean(judged.map((r) => Number(r.half_stars >= 8))),
      coverage: mean(
        shown.map((r) =>
          Number(judged.some((v) => v.build_version_id === r.build_version_id)),
        ),
      ),
      diversity: mean(
        lists
          .filter((l) => l.results.length)
          .map(
            (l) =>
              new Set(l.results.map((r) => r.style)).size / l.results.length,
          ),
      ),
      repetition: shown.length
        ? 1 - new Set(shown.map((r) => r.family)).size / shown.length
        : null,
      mae: summarize(errors),
      ndcg5: summarize(ndcg),
      uncertain: judged.length < 20,
    },
    null,
    2,
  ),
);
