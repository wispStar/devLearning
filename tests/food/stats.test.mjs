import test from "node:test";
import assert from "node:assert/strict";
import { stats } from "../../lib/food/stats.mjs";
test("三抽一确认及撤销", () => {
  const at = Date.now(),
    data = {
      draws: [1, 2, 3].map((id) => ({ id, at })),
      meals: [
        {
          at,
          confirmed: at,
          shop: { name: "面" },
          shopId: 4,
          drawId: 2,
          count: 3,
        },
      ],
      pools: [],
    };
  const s = stats(data, "");
  assert.equal(s.adoption, 1 / 3);
  assert.equal(s.hesitation, 3);
  data.meals = [];
  assert.equal(stats(data, "").visits, 0);
  assert.equal(stats(data, "").adoption, 0);
});
