import { test } from "node:test";
import assert from "node:assert/strict";
import { output, readRows, preview, safe } from "../../lib/food/files.mjs";
test("重复、分店、缺菜品及错误", () => {
  const results = preview(
    [
      { name: "店", address: "A" },
      { name: "店", address: "A" },
      { name: "店", address: "B" },
      { name: "" },
    ],
    [],
  );
  assert.deepEqual(
    results.map((r) => r.use),
    [true, false, true, undefined],
  );
  assert.equal(results[0].shop.dishes.length, 0);
  assert.equal(safe("=1"), "'=1");
});
for (const type of ["csv", "xlsx", "json"])
  test(type + " 导出再导入", async () => {
    const bytes = await output(
      {
        shops: [{ name: "小店", price: 8, dishes: [{ name: "饭" }] }],
        pools: [],
      },
      type,
    );
    const [row] = preview(await readRows(new File([bytes], "a." + type)), []);
    assert.equal(row.shop.dishes[0].name, "饭");
  });
