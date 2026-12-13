import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { invoke } from "./service.js";
const port = Number(process.env.PORT || 8170);
const host = "127.0.0.1:" + port;
const files =
  /^\/(index\.html|styles\.css|app\.js|engine\.js|experiment\.js|weights\.js|ratings-core\.js|route-rates\.json|data\.json|data\/(index|creators|champions\/[A-Za-z0-9]+)\.json)$/;
createServer(async (req, res) => {
  const path = req.url === "/" ? "/index.html" : req.url;
  res.setHeader("Cache-Control", "no-store");
  if (req.headers.host !== host) {
    res.writeHead(403).end();
    return;
  }
  try {
    if (
      req.method === "POST" &&
      path.startsWith("/private/") &&
      req.headers.origin === "http://" + host &&
      req.headers["content-type"] === "application/json"
    ) {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 16384) throw Error("Entrada muito grande");
      }
      const data = invoke(path.slice(9), JSON.parse(body));
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(data));
      return;
    }
    if (req.method !== "GET" || !files.test(path)) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader(
      "Content-Type",
      {
        html: "text/html",
        js: "text/javascript",
        json: "application/json",
        css: "text/css",
      }[path.split(".").at(-1)] + "; charset=utf-8",
    );
    const file = await readFile(new URL("." + path, import.meta.url));
    res.end(
      path === "/index.html"
        ? file
            .toString()
            .replace(
              "<head>",
              '<head><meta name="profile-api" content="local">',
            )
        : file,
    );
  } catch (error) {
    res
      .writeHead(error.message.includes("Conflito") ? 409 : 400)
      .end(error.message);
  }
}).listen(port, "127.0.0.1", () => console.log("http://" + host));
