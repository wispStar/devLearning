import Dexie from "dexie";
import { defaults } from "./engine.mjs";
export const kinds = [
  "shops",
  "pools",
  "settings",
  "rounds",
  "draws",
  "events",
  "meals",
];
export const blank = () => Object.fromEntries(kinds.map((k) => [k, []]));
export const db = new Dexie("today-food-v1");
db.version(1).stores({ state: "id" });
export const uid = () => crypto.randomUUID();
export function addPool(n, name, members = []) {
  const id = uid();
  n.pools.push({ id, name, members, visibility: "private" });
  if (!n.settings[0]?.include.length)
    n.settings = [
      { ...defaults, id: n.settings[0]?.id || uid(), include: [id] },
    ];
  return id;
}
export function clean(n) {
  const ids = new Set(n.pools.map((p) => p.id));
  for (const s of n.settings)
    for (const key of ["include", "exclude"])
      s[key] = s[key].filter((id) => ids.has(id));
}
export const api = async (
  path,
  body,
  method = body ? "POST" : "GET",
  signal,
) => {
  const res = await fetch(
    (process.env.NEXT_PUBLIC_API_BASE_URL || "") + "/api/food/" + path,
    {
      method,
      signal,
      credentials: "include",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": api.csrf || "",
      },
      body: body ? JSON.stringify(body) : undefined,
    },
  );
  if (res.ok && path === "maps/image") {
    if (!res.headers.get("Content-Type")?.startsWith("image/png"))
      throw Error("地图格式错误");
    return res.blob();
  }
  const payload = await res.json().catch(() => ({}));
  if (!res.ok)
    throw Error(
      typeof payload.detail === "string"
        ? payload.detail
        : "请求失败，请检查输入或登录状态",
    );
  return payload;
};
