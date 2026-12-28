import { checkPoolManagement } from "./pool-management.mjs";
import { chromium } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import assert from "node:assert/strict";
const server = createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, "http://localhost").pathname;
    const file = resolve(
      "out",
      "." +
        (pathname === "/" ? "/index" : pathname) +
        (extname(pathname) ? "" : ".html"),
    );
    if (!file.startsWith(resolve("out") + sep)) throw Error();
    const bytes = await readFile(file);
    res.setHeader(
      "Content-Type",
      {
        ".js": "application/javascript",
        ".css": "text/css",
        ".html": "text/html; charset=utf-8",
      }[extname(file)] || "text/plain",
    );
    res.setHeader("Service-Worker-Allowed", "/");
    res.end(bytes);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const browser = await chromium.launch({
  channel: process.env.CI ? undefined : "chrome",
});
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 740 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (r.url().includes("googletagmanager")) errors.push("GTM loaded");
  });
  const go = (path) =>
    page.goto("http://127.0.0.1:" + server.address().port + "/food" + path);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await go("/manage");
  await page.getByLabel("美食池名称").fill("午餐");
  await click("新建美食池");
  for (const name of ["面馆", "食堂", "饺子"]) {
    await click("新增店铺");
    await page.getByLabel("店铺名称").fill(name);
    await click("保存店铺");
  }
  await page.waitForTimeout(150);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.context().setOffline(true);
  await go("");
  const btn = page.getByRole("button", { name: "求一支食签" });
  const rect = await btn.boundingBox();
  assert.ok(rect.y + rect.height < 740);
  if (process.env.FOOD_SCREENSHOT)
    await page.screenshot({ path: process.env.FOOD_SCREENSHOT });
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= 360));
  await btn.evaluate((b) => {
    b.click();
    b.click();
  });
  await click("跳过动画");
  await page.getByText("回看本轮 1 签").waitFor();
  await click("再求一签");
  await click("跳过动画");
  await click("再求一签");
  await page.getByText("回看本轮 3 签").waitFor();
  await click("就吃这家");
  await click("撤销");
  await page.getByText("历史与统计", { exact: true }).click();
  await page.getByText(/采纳率 0.0/).waitFor();
  await page.getByText("求签", { exact: true }).click();
  await page.reload();
  await page.getByText("离线 · 营业信息依据已保存时段").waitFor();
  await page.getByText("美食池管理", { exact: true }).click();
  await checkPoolManagement(page);
  assert.deepEqual(errors, []);
  console.log("360px mobile, local CRUD, double click, skip, 3 draws, undo OK");
} finally {
  await browser.close();
  server.close();
}
