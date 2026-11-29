// Local preview on http://localhost:5196 (not part of the published app)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, join, basename, extname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json" };

createServer(async (req, res) => {
  const name = basename(new URL(req.url, "http://x").pathname) || "index.html";
  try {
    if (!types[extname(name)]) throw new Error("not served");
    res.writeHead(200, { "Content-Type": types[extname(name)], "Cache-Control": "no-store" }).end(await readFile(join(root, name)));
  } catch {
    res.writeHead(404).end("Not found");
  }
}).listen(5196, "127.0.0.1", () => console.log("http://localhost:5196"));
