import {
  mkdirSync,
  writeFileSync,
  renameSync,
  existsSync,
  statSync,
  readFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { participants } from "../evidence.js";
const dir = join(
  process.env.OFF_META_DIR || join(homedir(), ".off-meta"),
  "cache",
);
mkdirSync(dir, { recursive: true, mode: 0o700 });
async function request(url, headers = {}) {
  const path = join(dir, createHash("sha256").update(url).digest("hex"));
  if (existsSync(path) && Date.now() - statSync(path).mtimeMs < 3600000)
    return JSON.parse(readFileSync(path));
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(12000),
    });
    if (response.ok) {
      const data = await response.json();
      writeFileSync(path + "." + process.pid, JSON.stringify(data), {
        mode: 0o600,
      });
      renameSync(path + "." + process.pid, path);
      return data;
    }
    if (attempt === 2 || (response.status !== 429 && response.status < 500))
      throw Error("HTTP " + response.status);
    await delay(
      Math.max(
        1000 * 2 ** attempt,
        Number(response.headers.get("retry-after")) * 1000,
      ),
    );
  }
}
async function riot(platform, tier) {
  const auth = { "X-Riot-Token": process.env.RIOT_API_KEY };
  const entries = await request(
    "https://" +
      platform +
      ".api.riotgames.com/lol/league/v4/entries/RANKED_SOLO_5x5/" +
      tier +
      "/I?page=1",
    auth,
  );
  const base = "https://americas.api.riotgames.com/lol/match/v5/matches/";
  const matches = [];
  for (const entry of entries.slice(0, 2)) {
    const ids = await request(
      base +
        "by-puuid/" +
        encodeURIComponent(entry.puuid) +
        "/ids?queue=420&count=2",
      auth,
    );
    for (const id of ids) {
      if (!id.startsWith(platform + "_")) continue;
      matches.push(await request(base + id, auth));
      await request(base + id + "/timeline", auth);
      await delay(1500);
    }
  }
  return participants(matches).length;
}
async function opgg() {
  const client = new Client({ name: "off-meta", version: "1" });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL("https://mcp-api.op.gg/mcp")),
      { timeout: 15000 },
    );
    const tools = await client.listTools({}, { timeout: 15000 });
    const queries = {
      lol_get_champion_analysis: {
        champion: "NAUTILUS",
        game_mode: "ranked",
        desired_output_fields: ["data.core_items.ids", "data.core_items.play"],
      },
      lol_list_lane_meta_champions: {
        desired_output_fields: [
          "data.positions.support[].champion",
          "data.positions.support[].play",
        ],
      },
    };
    for (const [name, args] of Object.entries(queries)) {
      if (!tools.tools.some((t) => t.name === name))
        throw Error(name + " indisponível");
      const result = await client.callTool(
        { name, arguments: { position: "support", lang: "pt_BR", ...args } },
        undefined,
        { timeout: 20000 },
      );
      if (result.isError) throw Error(name);
      writeFileSync(join(dir, name + ".json"), JSON.stringify(result));
    }
  } finally {
    await client.close();
  }
}
const patch = (
  await request("https://ddragon.leagueoflegends.com/api/versions.json")
)[0];
console.log({ patch });
await request(
  "https://ddragon.leagueoflegends.com/cdn/" + patch + "/data/pt_BR/item.json",
);
await opgg();
if (process.env.RIOT_API_KEY) {
  for (const platform of ["BR1", "LA2", "LA1"])
    for (const tier of ["SILVER", "GOLD", "DIAMOND"])
      console.log({ platform, tier, participants: await riot(platform, tier) });
} else console.warn("RIOT_API_KEY ausente. Coleta de partidas pendente.");
