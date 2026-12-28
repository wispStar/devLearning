import { useEffect, useState } from "react";
import Nearby from "./Nearby";
import PoolMembers from "./PoolMembers";
import { addPool } from "../../lib/food/store";
import {
  normalize,
  preview,
  readRows,
  output,
  download,
} from "../../lib/food/files.mjs";

export function upsert(n, shop, ids) {
  n.shops = n.shops.filter((s) => s.id !== shop.id).concat(shop);
  for (const p of n.pools) {
    if (!ids.includes(p.id))
      p.members = p.members.filter((id) => id !== shop.id);
    else if (!p.members.includes(shop.id)) p.members.push(shop.id);
  }
}
export default function Manage(props) {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  const pool = props.data.pools.find((p) => hash === "#pool-" + p.id);
  return (
    <>
      <Manager key={pool?.id || "all"} {...props} pool={pool} />
      <Nearby
        key={"near-" + (pool?.id || "all")}
        {...props}
        defaultPool={pool?.id}
      />
    </>
  );
}
function Manager({ data, save, tell, admin, cloud, pool }) {
  const [editing, edit] = useState(null),
    [name, rename] = useState(""),
    [rows, setRows] = useState([]),
    [query, search] = useState("");
  const { shops, pools } = data;
  const [target, choose] = useState(pool?.id || "");
  const [importing, setImporting] = useState(false);
  function closeImport() {
    setRows([]);
    setImporting(false);
    choose(pool?.id || "");
  }
  useEffect(() => {
    if (pool) window.scrollTo(0, 0);
  }, [pool?.id]);
  function approvePublish(ids) {
    const names = pools
      .filter((p) => p.visibility === "public" && ids.includes(p.id))
      .map((p) => p.name);
    return (
      !names.length ||
      confirm(
        "将更新公开池「" +
          names.join("、") +
          "」中的店铺信息，包含名称、地址、坐标、菜品、价格和营业时间。确认继续？",
      )
    );
  }
  function submit(e) {
    e.preventDefault();
    const form = new FormData(e.target);
    try {
      const shop = normalize(
        { ...editing, ...Object.fromEntries(form) },
        editing,
      );
      if (
        shop.poi &&
        shops.some(
          (s) =>
            s.id !== shop.id &&
            s.provider === shop.provider &&
            s.poi === shop.poi,
        )
      )
        throw Error("地图来源 ID 重复");
      const ids = form.getAll("pool");
      if (!approvePublish(ids)) return;
      save((n) => upsert(n, shop, ids));
      edit(null);
      tell("店铺已保存");
    } catch (error) {
      tell(error.message);
    }
  }
  const fields = {
    name: "店铺名称",
    address: "地址",
    dishes: "推荐菜品",
    price: "人均",
    tags: "标签",
    weight: "权重",
    hours: "营业时间",
    note: "私人备注",
    lng: "经度",
    lat: "纬度",
  };
  return (
    <>
      {pool ? (
        <section className="panel">
          <a className="action" href="#pools">
            ‹ 返回全部美食池
          </a>
          <h2>
            {pool.name} · {pool.members.length} 家
          </h2>
          {pool.visibility === "public" && (
            <small>公开池 · 加入的店铺将对外展示</small>
          )}
          {!editing && !importing && (
            <PoolMembers
              {...{ pool, shops, save, tell, edit }}
              openImport={() => setImporting(true)}
            />
          )}
        </section>
      ) : (
        <section className="panel" id="pools">
          <h2>美食池</h2>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) {
                save((n) => addPool(n, name.trim()));
                rename("");
              }
            }}
          >
            <input
              aria-label="美食池名称"
              maxLength="80"
              value={name}
              onChange={(e) => rename(e.target.value)}
              placeholder="例如，学校附近"
              required
            />
            <button>新建美食池</button>
          </form>
          {pools.map((p) => (
            <div className="row" key={p.id}>
              <a className="pool-link" href={"#pool-" + p.id}>
                <strong>{p.name}</strong> · {p.members.length} 家{" "}
                <span aria-hidden="true">›</span>
              </a>
              <div>
                <button
                  onClick={() => {
                    const value = prompt("美食池名称", p.name)?.trim();
                    if (value)
                      save(
                        (n) =>
                          (n.pools.find((x) => x.id === p.id).name = value),
                      );
                  }}
                >
                  改名
                </button>
                {admin && cloud(p)}
                <button
                  className="danger"
                  onClick={() =>
                    confirm("仅删除美食池，保留店铺和历史？") &&
                    save(
                      (n) => (n.pools = n.pools.filter((x) => x.id !== p.id)),
                    )
                  }
                >
                  删除池
                </button>
              </div>
            </div>
          ))}
        </section>
      )}
      {(!pool || editing) && (
        <section className="panel">
          {pool ? (
            <h2>{editing.id ? "编辑店铺" : "新增店铺"}</h2>
          ) : (
            <div className="row">
              <h2>店铺 · {shops.length}</h2>
              <button onClick={() => edit({})}>新增店铺</button>
            </div>
          )}
          {editing && (
            <form key={editing.id || "new"} onSubmit={submit}>
              {Object.entries(fields).map(([k, title]) => (
                <label key={k}>
                  {title}
                  <input
                    name={k}
                    autoFocus={k === "name"}
                    required={k === "name"}
                    maxLength={k === "name" ? 150 : 1000}
                    placeholder={
                      k === "hours"
                        ? "12345 11:00-14:00;18:00-02:00"
                        : k === "dishes" || k === "tags"
                          ? "用顿号分隔"
                          : ""
                    }
                    defaultValue={
                      Array.isArray(editing[k])
                        ? editing[k].map((x) => x.name || x).join("、")
                        : (editing[k] ?? (k === "weight" ? 1 : ""))
                    }
                  />
                </label>
              ))}
              <small>
                星期用 1 至 7 表示，省略为每天。00:00-00:00
                表示全天。坐标使用高德坐标系。
              </small>
              {pools.map((p) => (
                <label key={p.id}>
                  {p.name}
                  <input
                    name="pool"
                    value={p.id}
                    type="checkbox"
                    defaultChecked={
                      editing.id
                        ? p.members.includes(editing.id)
                        : pool
                          ? pool.id === p.id
                          : pools.length === 1
                    }
                  />
                </label>
              ))}
              <button className="primary">保存店铺</button>
              <button type="button" onClick={() => edit(null)}>
                取消
              </button>
            </form>
          )}
          {!pool && (
            <>
              <label>
                查找
                <input
                  value={query}
                  onChange={(e) => search(e.target.value)}
                  placeholder="店名或地址"
                />
              </label>
              {shops
                .filter((s) => (s.name + s.address).includes(query))
                .map((s) => (
                  <div className="row line" key={s.id}>
                    <div>
                      <b>{s.name}</b>
                      <br />
                      <small>{s.address}</small>
                    </div>
                    <div>
                      <button
                        onClick={() => {
                          edit(s);
                          document.querySelector(".food h1").scrollIntoView();
                        }}
                      >
                        编辑
                      </button>
                      <button
                        className="danger"
                        onClick={() =>
                          confirm(
                            "删除 " +
                              s.name +
                              "？影响 " +
                              pools.filter((p) => p.members.includes(s.id))
                                .length +
                              " 个池，保留历史。",
                          ) &&
                          save((n) => {
                            n.shops = n.shops.filter((x) => x.id !== s.id);
                            n.pools.forEach(
                              (p) =>
                                (p.members = p.members.filter(
                                  (id) => id !== s.id,
                                )),
                            );
                          })
                        }
                      >
                        删除
                      </button>
                    </div>
                  </div>
                ))}
            </>
          )}
        </section>
      )}
      {(!pool || importing) && (
        <section id="import" className="panel">
          <div className="row">
            <h2>{pool ? "导入店铺" : "导入与导出"}</h2>
            {pool && <button onClick={closeImport}>取消导入</button>}
          </div>
          {pool && <p>默认加入「{pool.name}」，同时保留文件中的所属池。</p>}
          <small>
            下载空表可作模板。最多 5 MB、5000 行。导出包含私人备注，请妥善保管。
          </small>
          <label>
            选择文件
            <input
              type="file"
              accept=".xlsx,.csv,.json"
              onChange={async (e) => {
                const file = e.target.files[0];
                e.target.value = "";
                setRows([]);
                if (file)
                  try {
                    setRows(preview(await readRows(file), shops));
                  } catch (error) {
                    tell(error.message);
                  }
              }}
            />
          </label>
          {!!rows.length && (
            <>
              <p>
                新增 {rows.filter((r) => r.shop && !r.duplicate).length} ·
                疑似重复 {rows.filter((r) => r.duplicate).length} · 错误{" "}
                {rows.filter((r) => r.error).length}
              </p>
              <label>
                追加到
                <select value={target} onChange={(e) => choose(e.target.value)}>
                  <option value="">仅按表中所属池</option>
                  {pools.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <div style={{ maxHeight: 350, overflow: "auto" }}>
                {rows.map((r) => (
                  <label key={r.i}>
                    {r.i + 1}. {r.error || r.shop.name}{" "}
                    {r.duplicate ? "确认覆盖" : ""}
                    {!r.error && (
                      <input
                        type="checkbox"
                        checked={r.use}
                        onChange={() =>
                          setRows(
                            rows.map((x) =>
                              x === r ? { ...r, use: !r.use } : x,
                            ),
                          )
                        }
                      />
                    )}
                  </label>
                ))}
              </div>
              <button
                onClick={() => {
                  const selected = rows.filter((r) => r.use);
                  const affected = pools.filter((p) =>
                    selected.some(
                      (r) =>
                        r.pools.includes(p.name) ||
                        p.members.includes(r.shop.id),
                    ),
                  );
                  if (!approvePublish([target, ...affected.map((p) => p.id)]))
                    return;
                  save((n) => {
                    for (const r of selected) {
                      const ids = r.pools.map(
                        (name) =>
                          n.pools.find((p) => p.name === name)?.id ||
                          addPool(n, name),
                      );
                      upsert(n, r.shop, [
                        ...ids,
                        target,
                        ...n.pools
                          .filter((p) => p.members.includes(r.shop.id))
                          .map((p) => p.id),
                      ]);
                    }
                  });
                  closeImport();
                  tell("已导入所选行");
                }}
              >
                确认导入
              </button>
              {!pool && <button onClick={closeImport}>取消</button>}
            </>
          )}
          {!pool && (
            <>
              <div>
                {["xlsx", "csv", "json"].map((type) => (
                  <button
                    key={type}
                    onClick={async () =>
                      download(await output(data, type), "今日食签." + type)
                    }
                  >
                    导出 {type.toUpperCase()}
                  </button>
                ))}
              </div>
              <button
                onClick={() =>
                  download(JSON.stringify(data), "食签完整备份.json")
                }
              >
                保存完整备份（含历史）
              </button>
            </>
          )}
        </section>
      )}
    </>
  );
}
