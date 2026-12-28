import { hours } from "./engine.mjs";
const fields = {
  name: "店铺名称",
  address: "地址",
  dishes: "推荐菜品",
  price: "人均",
  tags: "标签",
  pools: "所属美食池",
  weight: "权重",
  hours: "营业时间",
  note: "私人备注",
  provider: "地图来源",
  poi: "地图ID",
  lng: "经度",
  lat: "纬度",
};
export const split = (s) =>
  Array.isArray(s)
    ? s.map((x) => {
        const name = typeof x === "string" ? x : x?.name;
        if (typeof name !== "string" || !name.trim() || name.length > 150)
          throw Error("无效的名称");
        return name.trim();
      })
    : String(s || "")
        .split(/[、,，]/)
        .map((x) => x.trim())
        .filter(Boolean);
const text = (s) => String(s ?? "").trim();
const number = (s, min, max, empty = null) => {
  if (!text(s)) return empty;
  if (!Number.isFinite(+s) || +s < min || +s > max)
    throw Error("金额、权重或坐标超出范围");
  return +s;
};
export function normalize(r, old = {}) {
  const name = text(r.name);
  if (!name || name.length > 150) throw Error("请填写有效店铺名称");
  hours(text(r.hours));
  const dishes = split(r.dishes).map((name) => ({
    name,
    id: old.dishes?.find((d) => d.name === name)?.id || crypto.randomUUID(),
  }));
  if (dishes.some((d) => d.name.length > 150)) throw Error("菜名过长");
  const shop = {
    id: old.id || crypto.randomUUID(),
    name,
    dishes,
    tags: split(r.tags),
    price: number(r.price, 0, 999999),
    weight: number(r.weight, 0, 100000, 1),
    lat: number(r.lat, -90, 90),
    lng: number(r.lng, -180, 180),
    updated: Date.now(),
  };
  for (const k of ["address", "note", "provider", "poi", "hours"])
    shop[k] = text(r[k]);
  if ((shop.lat == null) !== (shop.lng == null))
    throw Error("经纬度需要成对填写");
  if (JSON.stringify(shop).length > 16000) throw Error("内容过长");
  return shop;
}
export function preview(rows, shops) {
  if (!Array.isArray(rows) || rows.length > 5000 || !rows.length)
    throw Error("请提供 1～5000 条数据");
  const seen = [...shops];
  return rows.map((raw, i) => {
    try {
      const r = Object.fromEntries(
        Object.entries(fields).map(([k, title]) => [k, raw[title] ?? raw[k]]),
      );
      let shop = normalize(r);
      const match =
        seen.find(
          (s) =>
            shop.poi &&
            shop.provider &&
            s.poi === shop.poi &&
            s.provider === shop.provider,
        ) ||
        seen.find(
          (s) =>
            s.name === shop.name &&
            s.address === shop.address &&
            !(s.poi && shop.poi && s.poi !== shop.poi),
        );
      if (match) shop = normalize(r, match);
      else seen.push(shop);
      return {
        i,
        shop,
        pools: split(r.pools),
        duplicate: !!match,
        use: !match,
      };
    } catch (e) {
      return { i, error: e.message };
    }
  });
}
function checkArchive(buffer) {
  const view = new DataView(buffer);
  let count = 0,
    size = 0;
  for (let i = 0; i + 46 <= buffer.byteLength; i++) {
    if (view.getUint32(i, true) !== 0x02014b50) continue;
    size += view.getUint32(i + 24, true);
    if (++count > 300 || size > 24 * 1024 * 1024)
      throw Error("Excel 解压规模过大");
  }
  if (!count || new TextDecoder().decode(buffer).includes("vbaProject.bin"))
    throw Error("无效或含宏的工作簿");
}
export async function readRows(file) {
  if (file.size > 5242880) throw Error("文件不能超过 5 MB");
  const type = file.name.split(".").pop().toLowerCase();
  if (type === "json") return JSON.parse(await file.text());
  if (type === "csv") {
    const { default: csv } = await import("papaparse");
    const result = csv.parse(await file.text(), {
      header: true,
      skipEmptyLines: "greedy",
    });
    if (result.errors.length)
      throw Error(
        "CSV 格式错误，请检查第 " + (result.errors[0].row + 2) + " 行",
      );
    return result.data;
  }
  if (type !== "xlsx") throw Error("仅支持 .xlsx、.csv、.json");
  const bytes = await file.arrayBuffer();
  checkArchive(bytes);
  const { default: Excel } = await import("exceljs/dist/exceljs.min.js");
  const wb = new Excel.Workbook();
  await wb.xlsx.load(bytes);
  const sheet = wb.worksheets[0];
  if (!sheet || sheet.rowCount > 5001 || sheet.columnCount > 40)
    throw Error("请检查表格行列数");
  const [head, ...rows] = sheet.getSheetValues().filter(Boolean);
  return rows.map((row) =>
    Object.fromEntries(
      Object.keys(head).map((i) => {
        if (row[i] && typeof row[i] === "object")
          throw Error("请将公式或富文本转换为纯文本");
        return [head[i], row[i]];
      }),
    ),
  );
}
export const safe = (v) =>
  typeof v === "string" && /^[\s]*[=+@\-]/.test(v) ? "'" + v : v;
export async function output(data, type) {
  const rows = data.shops.map((s) => ({
    ...s,
    pools: data.pools
      .filter((p) => p.members.includes(s.id))
      .map((p) => p.name),
  }));
  if (type === "json") return JSON.stringify(rows, null, 2);
  const table = [
    Object.values(fields),
    ...rows.map((s) =>
      Object.keys(fields).map((k) =>
        safe(Array.isArray(s[k]) ? split(s[k]).join("、") : (s[k] ?? "")),
      ),
    ),
  ];
  if (type === "csv")
    return "\ufeff" + (await import("papaparse")).default.unparse(table);
  const { default: Excel } = await import("exceljs/dist/exceljs.min.js");
  const wb = new Excel.Workbook();
  wb.addWorksheet("店铺").addRows(table);
  return wb.xlsx.writeBuffer();
}
export function download(bytes, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes]));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
