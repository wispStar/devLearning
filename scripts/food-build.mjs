import { readFile, writeFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
const root = "out/_next/static";
const assets = (await readdir(root, { recursive: true }))
  .filter((file) => /\.(js|css|woff2)$/.test(file))
  .map((file) => "/_next/static/" + file.replaceAll("\\", "/"));
const src = await readFile("public/food-sw.js", "utf8");
const digest = createHash("sha256")
  .update(src + assets.join())
  .digest("hex")
  .slice(0, 16);
await writeFile(
  "out/food-sw.js",
  src
    .replace("__BUILD__", digest)
    .replace("/* manifest */[]", JSON.stringify(assets)),
);
