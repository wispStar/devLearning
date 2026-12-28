import ShopMap from "./ShopMap";
import { useState } from "react";

export default function PoolMembers({
  pool,
  shops,
  save,
  tell,
  edit,
  openImport,
}) {
  const [mode, setMode] = useState("view");
  const [query, search] = useState("");
  const [selected, select] = useState([]);
  const members = new Set(pool.members);
  const adding = mode === "add";
  const picking = mode !== "view";
  const visible = shops.filter(
    (s) =>
      (adding || members.has(s.id)) &&
      [s.name, s.address].some((v) =>
        v?.toLowerCase().includes(query.trim().toLowerCase()),
      ),
  );
  const eligible = visible.filter((s) => !adding || !members.has(s.id));
  const checked = new Set(selected);
  const all = eligible.length > 0 && eligible.every((s) => checked.has(s.id));
  function switchMode(next) {
    select([]);
    search("");
    setMode(next);
  }
  function change(ids) {
    const chosen = new Set(ids);
    const affected = shops.filter(
      (s) => chosen.has(s.id) && members.has(s.id) !== adding,
    );
    if (!affected.length) return;
    const label =
      affected.length === 1
        ? "「" + affected[0].name + "」"
        : affected.length + " 家店铺";
    if (
      !adding &&
      !confirm(
        "从「" +
          pool.name +
          "」移出" +
          label +
          "？店铺、其他池和历史记录都会保留。",
      )
    )
      return;
    if (
      adding &&
      pool.visibility === "public" &&
      !confirm(
        "「" +
          pool.name +
          "」是公开池。确认公开展示" +
          label +
          "的店名、地址、坐标、菜品、价格和营业时间？",
      )
    )
      return;
    save((n) => {
      const target = n.pools.find((p) => p.id === pool.id);
      if (!target) return;
      target.members = adding
        ? [...new Set([...target.members, ...affected.map((s) => s.id)])]
        : target.members.filter((id) => !chosen.has(id));
    });
    switchMode("view");
    tell((adding ? "已添加" : "已移出") + label);
  }
  return (
    <div className="pool-members">
      {!picking ? (
        <div className="pool-actions">
          <button onClick={() => edit({})}>
            <span aria-hidden="true">＋ </span>新增店铺
          </button>
          <button onClick={() => switchMode("add")}>从已有店铺添加</button>
          <button onClick={openImport}>导入店铺</button>
          <button disabled={!members.size} onClick={() => switchMode("remove")}>
            批量移出
          </button>
        </div>
      ) : (
        <div className="row">
          <b>{adding ? "从已有店铺添加" : "批量移出"}</b>
          <button onClick={() => switchMode("view")}>取消</button>
        </div>
      )}
      {!picking && <ShopMap shops={visible} title="查看池内地图" />}
      <input
        type="search"
        aria-label={adding ? "搜索已有店铺" : "搜索池内店铺"}
        placeholder={
          adding ? "搜索全部店铺名称或地址" : "搜索池内店铺名称或地址"
        }
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      {picking && (
        <div className="row pool-selection">
          <button
            disabled={!eligible.length}
            onClick={() => {
              const next = new Set(selected);
              for (const s of eligible)
                all ? next.delete(s.id) : next.add(s.id);
              select([...next]);
            }}
          >
            {all ? "取消全选" : "全选当前结果"}
          </button>
          <button
            className={adding ? "tinted" : "danger"}
            disabled={!selected.length}
            onClick={() => change(selected)}
          >
            {adding ? "确认添加" : "确认移出"}（{selected.length}）
          </button>
        </div>
      )}
      {!visible.length && (
        <p className="muted">
          {query
            ? "没有匹配的店铺"
            : adding
              ? "尚无店铺，请先新增店铺。"
              : "池内暂无店铺，可新增或从已有店铺添加。"}
        </p>
      )}
      {visible.map((s) => {
        const title = (
          <span>
            <b>{s.name}</b>
            {s.address && <small>{s.address}</small>}
          </span>
        );
        const included = adding && members.has(s.id);
        return picking ? (
          <label key={s.id} className="line">
            {title}
            {included ? (
              <small>已添加</small>
            ) : (
              <input
                type="checkbox"
                checked={checked.has(s.id)}
                onChange={(e) =>
                  select(
                    e.target.checked
                      ? [...selected, s.id]
                      : selected.filter((id) => id !== s.id),
                  )
                }
              />
            )}
          </label>
        ) : (
          <div className="row line" key={s.id}>
            {title}
            <div>
              <button onClick={() => edit(s)}>编辑</button>
              <button className="danger" onClick={() => change([s.id])}>
                移出
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
