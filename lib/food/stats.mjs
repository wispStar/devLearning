import { day } from "./engine.mjs";
export function stats(data, month) {
  const within = (t) => day(t).startsWith(month);
  const meals = data.meals.filter((m) => within(m.at));
  const accepted = new Set(data.meals.map((m) => m.drawId).filter(Boolean));
  const draws = data.draws.filter((d) => within(d.at));
  const confirmed = data.meals.filter((m) => m.drawId && within(m.confirmed));
  const counts = new Map(),
    first = new Map();
  for (const m of data.meals)
    first.set(m.shopId, Math.min(first.get(m.shopId) ?? Infinity, m.at));
  for (const m of meals) {
    const count = counts.get(m.shopId)?.count || 0;
    counts.set(m.shopId, { name: m.shop.name, count: count + 1 });
  }
  return {
    visits: meals.length,
    diversity: counts.size,
    ranking: [...counts.values()].sort((a, b) => b.count - a.count),
    adoption: draws.length
      ? draws.filter((d) => accepted.has(d.id)).length / draws.length
      : null,
    hesitation: confirmed.length
      ? confirmed.reduce((n, m) => n + m.count, 0) / confirmed.length
      : null,
    most: confirmed.sort((a, b) => b.count - a.count)[0],
    newCount: [...first.values()].filter(within).length,
    exploration: data.pools.map((p) => ({
      ...p,
      total: p.members.length,
      tried: p.members.filter((id) => first.has(id)).length,
    })),
  };
}
