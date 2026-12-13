import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import assert from "node:assert/strict";
const dir = mkdtempSync(join(tmpdir(), "off-demo-"));
const env = { ...process.env, OFF_META_DIR: dir, PORT: "8181" };
const site = spawn(process.execPath, ["server.js"], {
  env,
  stdio: ["ignore", "pipe", "inherit"],
});
const client = new Client({ name: "demo", version: "1" });
const browser = await chromium.launch({ channel: "chrome" });
async function call(name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  assert(!result.isError, result.content[0].text);
  return result.structuredContent.data;
}
try {
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["mcp.js"],
      env,
    }),
  );
  assert.equal((await client.listTools()).tools.length, 9);
  const partial = (await call("search_builds", { creator: "mylon", limit: 1 }))
    .results[0];
  assert.equal(partial.ready, false);
  assert.equal(
    (await call("get_build", { build_version_id: partial.build_version_id })).b
      .layer,
    "mylon",
  );
  const filters = {
    champion: "Nautilus",
    position: "support",
    strange: true,
    early: true,
    limit: 3,
    seed: "1",
  };
  const { results } = await call("recommend_builds", filters);
  console.log(
    "Me dê três Nautilus suporte bem estranhos, com pico cedo",
    results.map((r) => [r.name, r.reason]),
  );
  assert.equal(results.length, 2);
  console.log(
    "Por que esse ficou na frente?",
    (
      await call("explain_score", {
        build_version_id: results[0].build_version_id,
      })
    ).contributions,
  );
  const build_version_id = results[1].build_version_id;
  const event = {
    build_version_id,
    expected_revision: 0,
    event_id: "demo",
    stars: 5,
  };
  console.log(
    "Dou 5 para o segundo",
    await call("set_interest", event).then((v) => v.stars),
  );
  assert.equal((await call("set_interest", event)).revision, 1);
  assert(
    (
      await client.callTool({
        name: "set_interest",
        arguments: { ...event, event_id: "conflict" },
      })
    ).isError,
  );
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  const url = "http://127.0.0.1:8181/";
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const web = await page.evaluate(
    async (q) =>
      (
        await fetch("/private/recommend_builds", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(q),
        })
      ).json(),
    filters,
  );
  assert.deepEqual(
    web.results.map((r) => r.id),
    results.map((r) => r.id),
  );
  await page.goto(url + "#/campeao/Nautilus/support");
  const panel = page.locator('[data-rating="' + results[1].id + '"]');
  await panel.locator("b").filter({ hasText: "5" }).first().waitFor();
  await panel.locator('[data-stars="3"]').press("Enter");
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("off.ratings.outbox.v2") || "[]").length === 0);
  const current = async () =>
    (await call("list_interests")).ratings.find(
      (r) => r.build_version_id === build_version_id,
    );
  assert.equal((await current()).stars, 3);
  await page.context().setOffline(true);
  await panel.locator('[data-remove-rating]').click();
  await page.waitForFunction(() =>
    document.querySelector("#sync").textContent.includes("Sem conexão"),
  );
  await page.context().setOffline(false);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("off.ratings.outbox.v2") || "[]").length === 0);
  assert.equal((await current()).stars, null);
  assert.deepEqual((await call("recommend_builds", filters)).results, results);
  await page.evaluate(
    (id) =>
      localStorage.setItem(
        "off-meta-builds:favoritos",
        JSON.stringify([{ id, championKey: "Nautilus", source: "champion" }]),
      ),
    results[1].id,
  );
  await page.goto(url + "#/favoritos");
  await page.locator("#fav-list .build").waitFor();
  console.log("Edição, remoção offline, replay, favoritos e reversão OK");
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(url + "#/");
    await page.locator("#search").fill("Nautilus");
    const capture = async (name) => {
      await page.waitForTimeout(1100);
      await page.evaluate(() =>
        Promise.allSettled(
          Array.from(document.querySelectorAll(".strip img"))
            .filter((i) => i.getBoundingClientRect().top < innerHeight)
            .map((i) => i.decode()),
        ),
      );
      assert(
        await page.evaluate(() => document.body.scrollWidth <= innerWidth),
      );
      await page.screenshot({ path: "docs/capturas/" + name + width + ".png" });
    };
    await page.evaluate(() => window.scrollTo(0, 0));
    await capture("busca");
    await page.goto(url + "#/campeao/Nautilus/support");
    await page
      .locator("#choices .build")
      .first()
      .evaluate((el) => el.scrollIntoView());
    await capture("card");
    await panel.locator('[data-stars="5"]').press("Enter");
    await panel.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await capture("nota");
    assert.equal((await current()).stars, 5);
    await panel.locator('[data-remove-rating]').click();
    await page.waitForFunction(
      () => JSON.parse(localStorage.getItem("off.ratings.outbox.v2") || "[]").length === 0,
    );
  }
  console.log(
    "Cinco sugestões sem perfil",
    (await call("recommend_builds", { limit: 5 })).results.map((r) => [
      r.id,
      r.contributions,
    ]),
  );
} finally {
  await browser.close();
  await client.close();
  site.kill();
  if (site.exitCode === null && site.signalCode === null)
    await once(site, "exit");
  rmSync(dir, { recursive: true, force: true });
}
