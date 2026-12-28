import test from "node:test";
import assert from "node:assert/strict";
import { candidates, defaults, pick, isOpen } from "../../lib/food/engine.mjs";
const shops = [1, 2, 3, 4].map((id) => ({ id, weight: id === 1 ? 1 : 3 }));
const pools = [[1, 2, 3], [2, 3, 4], [3]].map((members, id) => ({
  members,
  id,
}));
const run = (extra = {}, round = {}) =>
  candidates(
    shops,
    pools,
    { ...defaults, include: [0, 1], exclude: [2], ...extra },
    [],
    round,
  );
test("组合去重", () => {
  assert.deepEqual(
    run().items.map((x) => x.shop.id),
    [1, 2, 4],
  );
  assert.deepEqual(
    run({ all: true }).items.map((x) => x.shop.id),
    [2],
  );
  assert.equal(run({ include: [] }).items.length, 0);
});
test("本轮限制", () => {
  assert.equal(
    run({ unique: false }, { drawn: [2], skip: [1] }).items.length,
    2,
  );
  assert.match(run({}, { drawn: [1, 2, 4] }).reason, /用尽/);
  assert.match(
    candidates([{ id: 1, weight: 0 }], pools, {
      ...defaults,
      include: [0],
      prefer: true,
    }).reason,
    /零/,
  );
});
test("权重分界", () => {
  const items = run({ prefer: true }).items.slice(0, 2);
  assert.equal(pick(items, () => 0.24999).id, 1);
  assert.equal(pick(items, () => 0.25).id, 2);
});
test("周五跨午夜", () => {
  assert.equal(isOpen("5 18:00-02:00", "2026-12-26T01:00:00+08:00"), true);
  assert.equal(isOpen("5 18:00-02:00", "2026-12-26T02:00:00+08:00"), false);
});
