import { candidates, defaults, pick } from "../../lib/food/engine.mjs";
const shops = Array.from({ length: 1000 }, (_, id) => ({
  id,
  hours: "00:00-00:00",
  weight: (id % 5) + 1,
}));
const pools = [{ id: 1, members: shops.map((s) => s.id) }];
const settings = {
  ...defaults,
  include: [1],
  open: true,
  prefer: true,
  recent: true,
  explore: true,
};
const meals = shops
  .slice(100)
  .map((s) => ({ shopId: s.id, at: Date.now() - 172800000 }));
const timings = [];
for (let i = 0; i < 30; i++) {
  const start = performance.now();
  pick(candidates(shops, pools, settings, meals).items);
  timings.push(performance.now() - start);
}
console.log(
  "1000 shops, 30 draws, P95 ms:",
  timings.sort((a, b) => a - b)[28].toFixed(2),
);
