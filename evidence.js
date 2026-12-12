import { params } from "./weights.js";
export function participants(matches) {
  const unique = new Map();
  for (const match of matches) {
    for (const p of match.info.participants) {
      const id = match.metadata.matchId + "/" + p.participantId;
      unique.set(id, {
        ...p,
        id,
        patch: match.info.gameVersion.split(".").slice(0, 2).join("."),
        queue: match.info.queueId,
        platform: match.info.platformId,
      });
    }
  }
  return [...unique.values()];
}
export function concentration(rows) {
  const players = Map.groupBy(
    rows.filter((r) => r.puuid),
    (r) => r.puuid,
  );
  const groups = [...players.values()];
  if (!groups.length || groups.flat().length !== rows.length) return null;
  const share = Math.max(...groups.map((g) => g.length)) / rows.length;
  let seed = 123;
  const sample = () =>
    groups[
      Math.floor(
        ((seed = (seed * 16807) % 2147483647) / 2147483647) * groups.length,
      )
    ];
  const rates = Array.from({ length: 1000 }, () => {
    const games = groups.flatMap(sample);
    return games.filter((g) => g.win).length / games.length;
  }).sort((a, b) => a - b);
  return { players: groups.length, share, bootstrap: [rates[24], rates[974]] };
}
export function peak(treatment, controls) {
  const keys = [
    "route",
    "minute",
    "level",
    "lead",
    "patch",
    "queue",
    "elo",
    "champion",
  ];
  const peers = controls.filter((c) =>
    keys.every((k) => c[k] != null && c[k] === treatment[k]),
  );
  if (peers.length < params.minimum) return null;
  const metrics = ["gold", "damage", "participation", "towers"];
  const gain = (r, key) => r.after[key] - r.before[key];
  const percentiles = metrics.map((key) => {
    const value = gain(treatment, key);
    if (
      !Number.isFinite(value) ||
      peers.some((p) => !Number.isFinite(gain(p, key)))
    )
      return null;
    return (
      peers.reduce(
        (s, p) =>
          s + (gain(p, key) < value ? 1 : gain(p, key) === value ? 0.5 : 0),
        0,
      ) / peers.length
    );
  });
  if (percentiles.includes(null)) return null;
  return {
    sample: peers.length,
    minutes: params.window,
    percentiles,
    value: percentiles.reduce((a, b) => a + b) / metrics.length,
  };
}
