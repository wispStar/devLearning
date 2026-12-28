import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: process.env.CI ? undefined : "chrome",
});
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 740 } });
  page.setDefaultTimeout(7000);
  page.on("pageerror", (e) => console.error(e.message));
  page.on("response", async (r) => {
    if (r.status() > 399) console.log(r.status(), new URL(r.url()).pathname);
  });
  const go = (path) => page.goto("http://localhost:35482/food" + path);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const label = (name) => page.getByLabel(name, { exact: true });
  const text = (name) => page.getByText(name, { exact: true });
  await go("/manage");
  await text("站主管理员登录").click();
  await label("用户名").fill("owner");
  await label("登录密码").fill("test-password-only");
  await label("动态码或恢复码").fill("temporary-recovery");
  await label("本机解锁密码").fill("device-lock-testing");
  await click("登录");
  await text("站主空间")
    .waitFor()
    .catch(async (e) => {
      console.error(await page.locator(".notice").allTextContents());
      throw e;
    });
  await label("美食池名称").fill("周末");
  await click("新建美食池");
  await click("新增店铺");
  await label("店铺名称").fill("小馆");
  await label("私人备注").fill("不要分享");
  await click("保存店铺");
  await page.waitForTimeout(1200);
  await page.getByText(/待同步 0/).waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.context().setOffline(true);
  await go("");
  await label("本机解锁密码").fill("device-lock-testing");
  await click("解锁");
  await click("求一支食签");
  await click("就吃这家");
  await page.waitForTimeout(400);
  await page.context().setOffline(false);
  await page.getByText(/待同步 0/).waitFor();
  await text("历史与统计").click();
  await page.getByText(/采纳率 100/).waitFor();
  await text("食签 · 小馆").click();
  await click("分享");
  await label("确认对外展示以上信息").check();
  await click("生成 24 小时链接");
  const link = await label("分享链接").inputValue();
  const visitor = await browser.newPage();
  await visitor.goto(link);
  await visitor.getByText("小馆", { exact: true }).waitFor({ timeout: 5000 });
  assert.ok(!(await visitor.locator("body").innerText()).includes("不要分享"));
  await click("关闭");
  await text("美食池管理").click();
  page.on("dialog", (dialog) => dialog.accept());
  // Isolate upstream traffic in CI. The real session and sync APIs still use PostgreSQL.
  if (!process.env.FOOD_LIVE_MAP) {
    await page.route("**/api/food/maps/search", (route) =>
      route.fulfill({
        json: {
          center: { lng: 116.3974, lat: 39.9087 },
          shops: [
            {
              id: "5bdb7de4-3653-46bd-a85d-b90847a0a6ac",
              name: "测试餐厅",
              provider: "amap",
              poi: "sample-poi",
              lng: 116.3974,
              lat: 39.9087,
              distance: 0,
            },
          ],
        },
      }),
    );
    await page.route("**/api/food/maps/image", (route) =>
      route.fulfill({ status: 503, json: { detail: "地图暂时无法显示" } }),
    );
  }
  await label("经度").fill("116.3974");
  await label("纬度").fill("39.9087");
  await click("搜索餐饮");
  await page.getByRole("button", { name: "清空选择" }).waitFor();
  if (process.env.FOOD_LIVE_MAP) await page.locator(".map-sheet img").waitFor();
  else await page.getByText("地图暂时无法显示", { exact: false }).waitFor();
  await click("清空选择");
  await click("勾选此店");
  await label("加入指定池").selectOption({ label: "周末" });
  const pulled = page.waitForResponse(
    (r) => r.url().includes("/admin/sync/pull") && r.ok(),
  );
  await click("加入所选");
  await pulled;
  await page.getByText(/待同步 0/).waitFor();
  const second = await browser.newPage();
  await second.goto("http://localhost:35482/food/manage");
  await second.getByText("站主管理员登录", { exact: true }).click();
  await second.getByLabel("用户名", { exact: true }).fill("owner");
  await second
    .getByLabel("登录密码", { exact: true })
    .fill("test-password-only");
  await second
    .getByLabel("动态码或恢复码", { exact: true })
    .fill("second-device-test");
  await second.getByRole("button", { name: "登录", exact: true }).click();
  await second
    .getByRole("link", { name: "周末 · 2 家" })
    .click({ timeout: 8000 });
  await second
    .getByRole("button", { name: "查看池内地图" })
    .waitFor({ timeout: 5000 });
  await second.close();
  console.log("Admin map import and second-device pull OK");
  await page.reload();
  await label("本机解锁密码").fill("device-lock-testing");
  await click("解锁");
  await page.getByRole("link", { name: "周末 · 2 家" }).waitFor();
  const revoked = page.waitForResponse(
    (r) => r.url().endsWith("/auth/logout") && r.ok(),
    { timeout: 7000 },
  );
  await click("退出并清除本机私人数据");
  await revoked;
  await page.waitForURL("http://localhost:35482/food");
  await text("今天想吃点什么？").waitFor();
  assert.equal(
    (
      await page.request.get("http://localhost:35482/api/food/auth/me")
    ).status(),
    401,
  );
  console.log("admin offline, resync, stats, share, logout OK");
} finally {
  await browser.close();
}
