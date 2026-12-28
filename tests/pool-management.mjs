import assert from "node:assert/strict";

export async function checkPoolManagement(page) {
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const open = async (name) =>
    page.getByRole("link", { name: new RegExp("^" + name + " ·") }).click();
  const title = (name) =>
    page.getByRole("heading", { name, exact: true }).waitFor();
  const back = () => page.getByText("‹ 返回全部美食池").click();
  await page.getByLabel("美食池名称").fill("周末");
  await click("新建美食池");
  await open("周末");
  await title("周末 · 0 家");
  await click("新增店铺");
  assert.ok(await page.getByRole("checkbox", { name: "周末" }).isChecked());
  assert.ok(!(await page.getByRole("checkbox", { name: "午餐" }).isChecked()));
  await page.getByLabel("店铺名称").fill("新店");
  await click("保存店铺");
  await title("周末 · 1 家");
  await click("从已有店铺添加");
  await page.getByText("已添加", { exact: true }).waitFor();
  const query = page.getByLabel("搜索已有店铺");
  await query.fill("面");
  await click("全选当前结果");
  await query.fill("食堂");
  await page.getByRole("checkbox", { name: "食堂" }).check();
  await click("确认添加（2）");
  await title("周末 · 3 家");
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= 360));
  await page.getByLabel("搜索池内店铺").fill("面");
  page.once("dialog", (dialog) => dialog.dismiss());
  await click("移出");
  await title("周末 · 3 家");
  page.once("dialog", (dialog) => dialog.accept());
  await click("移出");
  await title("周末 · 2 家");
  await click("批量移出");
  await click("全选当前结果");
  page.once("dialog", (dialog) => dialog.accept());
  await click("确认移出（2）");
  await title("周末 · 0 家");
  await click("导入店铺");
  await page
    .getByLabel("选择文件")
    .setInputFiles({
      name: "shops.json",
      mimeType: "application/json",
      buffer: Buffer.from('[{"name":"导入小店"}]'),
    });
  await page.getByLabel("追加到").waitFor();
  assert.equal(
    await page.getByLabel("追加到").locator("option:checked").innerText(),
    "周末",
  );
  await click("确认导入");
  await title("周末 · 1 家");
  await page.getByText("导入小店", { exact: true }).waitFor();
  await back();
  await title("店铺 · 5");
  await open("午餐");
  await title("午餐 · 3 家");
  await page.getByText("面馆", { exact: true }).waitFor();
  await page.reload();
  await title("午餐 · 3 家");
  await back();
  await page.getByText("历史与统计", { exact: true }).click();
  await page.getByText("食签 · 面馆", { exact: true }).waitFor();
  console.log(
    "Pool add, filtered multi-select, cancel, remove, import, reload, history OK",
  );
}
