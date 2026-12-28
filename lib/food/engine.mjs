export const defaults = {
  include: [],
  exclude: [],
  all: false,
  open: false,
  prefer: false,
  recent: false,
  explore: false,
  unique: true,
  remember: true,
};
const dateFormat = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai",
});
export const day = (time) => dateFormat.format(new Date(time));
const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Shanghai",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
// 每行一个时段，1 为周一。未注明星期时每天生效。
export function hours(value = "") {
  return value.trim()
    ? value
        .trim()
        .split(/[;；\n]+/)
        .map((line) => {
          const m = line
            .trim()
            .match(
              /^(?:([1-7]+)\s+)?([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/,
            );
          if (!m) throw Error("时段格式示例 12345 11:00-14:00，多段用分号分隔");
          return [m[1] || "1234567", +m[2] * 60 + +m[3], +m[4] * 60 + +m[5]];
        })
    : [];
}
function localClock(now) {
  const d = new Date(day(now)).getUTCDay() || 7;
  const [h, m] = clock.format(new Date(now)).split(":").map(Number),
    t = h * 60 + m;
  return { d, t };
}
export function isOpen(value, now = Date.now(), local = localClock(now)) {
  const slots = hours(value);
  if (!slots.length) return null;
  const { d, t } = local;
  return slots.some(([days, a, b]) =>
    a < b
      ? days.includes(d) && t >= a && t < b
      : (days.includes(d) && t >= a) ||
        (days.includes(d === 1 ? 7 : d - 1) && t < b),
  );
}
export function candidates(
  shops,
  pools,
  settings,
  meals = [],
  round = {},
  now = Date.now(),
) {
  const byId = new Map(pools.map((p) => [p.id, new Set(p.members)]));
  const selected = settings.include.map((id) => byId.get(id)).filter(Boolean);
  const excluded = settings.exclude.map((id) => byId.get(id)).filter(Boolean);
  const empty = (reason) => ({ items: [], reason, unknown: 0 });
  if (!selected.length) return empty("请选择参与的美食池");
  const seen = new Set(),
    last = new Map();
  for (const meal of meals)
    if (!meal.deleted && meal.at > (last.get(meal.shopId) || 0))
      last.set(meal.shopId, meal.at);
  let list = shops.filter(({ id }) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return (
      selected[settings.all ? "every" : "some"]((set) => set.has(id)) &&
      !excluded.some((set) => set.has(id))
    );
  });
  if (!list.length) return empty("池组合中没有店铺，请调整选择");
  const unknown = list.filter((s) => !s.hours).length;
  if (settings.open) {
    const local = localClock(now);
    list = list.filter((s) => isOpen(s.hours, now, local));
  }
  if (!list.length)
    return { ...empty("没有已知营业中的店铺，请放宽营业条件"), unknown };
  const skip = new Set([
    ...(round.skip || []),
    ...(settings.unique ? round.drawn || [] : []),
  ]);
  list = list.filter((s) => !skip.has(s.id));
  if (!list.length) return { ...empty("本轮已用尽，请重新开始"), unknown };
  const today = Date.parse(day(now));
  const items = list
    .map((shop) => {
      const at = last.get(shop.id);
      const age = at ? (today - Date.parse(day(at))) / 86400000 : Infinity;
      const recency = settings.recent
        ? ([0, 0.2, 0.5, 0.8, 0.8, 0.8][age] ?? 1)
        : 1;
      const weight =
        (settings.prefer ? (shop.weight ?? 1) : 1) *
        recency *
        (settings.explore && !at ? 1.2 : 1);
      return { shop, weight };
    })
    .filter((item) => item.weight > 0);
  return {
    items,
    unknown,
    reason: items.length ? "" : "全部权重为零，请调整策略",
  };
}
export function pick(items, random = Math.random) {
  if (!items.length) throw Error("没有候选");
  const r = random();
  if (items.every((x) => x.weight === items[0].weight))
    return items[Math.floor(r * items.length)].shop;
  let n = r * items.reduce((sum, x) => sum + x.weight, 0);
  for (const x of items) if ((n -= x.weight) < 0) return x.shop;
  return items.at(-1).shop;
}
export function snapshot(s) {
  const { id, name, address, dishes, price, hours, lat, lng, updated } = s;
  return {
    id,
    name,
    address,
    dishes: dishes?.map(({ id, name }) => ({ id, name })),
    price,
    hours,
    lat,
    lng,
    updated,
  };
}
const signs = ["上上签", "上吉签", "小吉签", "如意签", "随缘签"];
const poems = [
  "一箸春风，满碗晴光。",
  "街巷深处，自有好味。",
  "闲来一席，恰逢知味。",
  "一桌烟火，半日清欢。",
  "千般滋味，此刻正好。",
  "好味相逢，何须远行。",
  "且把忙碌，换作一餐。",
  "风过街角，香到案前。",
  "此间有味，值得停筷细品。",
  "三餐有序，心有余闲。",
];
const tips = [
  "留点时间，慢慢吃。",
  "试试店里的招牌菜。",
  "约个饭搭子一起去吧。",
  "给今天加一道喜欢的小菜。",
  "先放下手机，趁热尝一口。",
  "今天就听第一直觉。",
  "换个靠窗的位置看看。",
  "一顿好饭，给忙碌按个暂停。",
];
const one = (list) => list[Math.floor(Math.random() * list.length)];
export function fortune(shop) {
  const tag = shop.tags?.join("");
  return {
    sign: one(signs),
    poem: one(poems),
    tip: tag?.includes("面")
      ? "面要趁热，汤要慢喝。"
      : tag?.includes("火锅")
        ? "邀三两好友，围炉正好。"
        : one(tips),
  };
}
