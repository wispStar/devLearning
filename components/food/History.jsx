import { useState } from "react";
import { day, snapshot } from "../../lib/food/engine.mjs";
import { stats } from "../../lib/food/stats.mjs";
import { uid } from "../../lib/food/store";
import { Result } from "./Draw";

export default function History({ data, save, share }) {
  const [month, setMonth] = useState(() => day(Date.now()).slice(0, 7)),
    [date, filter] = useState(""),
    [query, search] = useState(""),
    [pool, choose] = useState("");
  const s = stats(data, month);
  const all = [...data.meals, ...data.draws].sort((a, b) => b.at - a.at);
  const days = new Date(
    Date.UTC(+month.slice(0, 4), +month.slice(5), 0),
  ).getUTCDate();
  const first = new Date(month + "-01").getUTCDay();
  const selected = all.filter(
    (r) =>
      day(r.at).startsWith(date || month) &&
      r.shop.name.includes(query) &&
      (!pool || r.pools?.some((p) => p.name.includes(pool))),
  );
  function supplement(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget),
      shop = data.shops.find((s) => s.id === f.get("shop"));
    if (!shop) return;
    save((n) =>
      n.meals.push({
        id: uid(),
        shop: snapshot(shop),
        shopId: shop.id,
        at: Date.parse(f.get("at") + "+08:00"),
        pools: data.pools
          .filter((p) => p.members.includes(shop.id))
          .map(({ id, name }) => ({ id, name })),
      }),
    );
    setMonth(f.get("at").slice(0, 7));
    filter("");
  }
  return (
    <>
      <section className="panel">
        <label>
          统计月份
          <input
            type="month"
            value={month}
            onChange={(e) => {
              if (e.target.value) setMonth(e.target.value);
              filter("");
            }}
          />
        </label>
        <h2>月度食运</h2>
        <p>
          {s.newCount > 2
            ? "寻味达人，本月解锁了不少新店。"
            : s.visits
              ? "熟悉的滋味，也有新欢喜。"
              : "等一顿好饭，开启这个月。"}
        </p>
        <p>
          用餐 {s.visits} 次 · 光顾 {s.diversity} 家 · 新店 {s.newCount} 家
        </p>
        <p>
          采纳率{" "}
          {s.adoption == null
            ? "暂无数据"
            : (100 * s.adoption).toFixed(1) + "%"}{" "}
          · 纠结指数 {s.hesitation?.toFixed(2) ?? "暂无数据"}
        </p>
        {s.most && (
          <p>
            最纠结的一轮 · {s.most.shop.name}，抽了 {s.most.count} 签
          </p>
        )}
        <details>
          <summary>光顾榜与美食池探索度</summary>
          {s.ranking.map((r, i) => (
            <p key={i}>
              {i + 1}. {r.name} · {r.count} 次
            </p>
          ))}
          <small>按当前池成员及全部用餐记录统计</small>
          {s.exploration.map((p) => (
            <p key={p.id}>
              {p.name} · {p.total ? p.tried + " / " + p.total : "暂无数据"}
            </p>
          ))}
        </details>
      </section>
      <section className="panel">
        <details>
          <summary>手动补录用餐</summary>
          <form onSubmit={supplement}>
            <label>
              店铺
              <select name="shop" required>
                {data.shops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} {s.address}
                  </option>
                ))}
              </select>
            </label>
            <label>
              北京时间
              <input
                type="datetime-local"
                name="at"
                required
                defaultValue={day(Date.now()) + "T12:00"}
              />
            </label>
            <button>保存用餐</button>
          </form>
        </details>
        <div className="calendar">
          {Array.from("日一二三四五六").map((x) => (
            <small key={x}>{x}</small>
          ))}
          {Array.from({ length: days }, (_, i) => {
            const d = month + "-" + String(i + 1).padStart(2, "0");
            return (
              <button
                key={i}
                style={i ? {} : { gridColumnStart: first + 1 }}
                className={
                  date === d
                    ? "primary"
                    : all.some((r) => day(r.at) === d)
                      ? "tinted"
                      : ""
                }
                onClick={() => filter(date === d ? "" : d)}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
        <div className="row">
          <input
            placeholder="搜索店名"
            aria-label="搜索店名"
            onChange={(e) => search(e.target.value)}
          />
          <input
            placeholder="搜索历史池名"
            aria-label="搜索历史池名"
            onChange={(e) => choose(e.target.value)}
          />
        </div>
        {date && <button onClick={() => filter("")}>查看整月</button>}
        {selected.length === 0 && <p>暂无数据</p>}
        {selected.map((r) => (
          <div className="line" key={r.id}>
            <small>
              {new Date(r.at).toLocaleString("zh-CN", {
                timeZone: "Asia/Shanghai",
              })}{" "}
              · {r.pools?.map((p) => p.name).join(" / ")}
            </small>
            {r.fortune ? (
              <details>
                <summary>食签 · {r.shop.name}</summary>
                <Result draw={r} />
                <button onClick={() => share(r)}>分享</button>
              </details>
            ) : (
              <>
                <p>用餐 · {r.shop.name}</p>
                <input
                  aria-label="更正用餐时间"
                  type="datetime-local"
                  defaultValue={new Date(r.at + 28800000)
                    .toISOString()
                    .slice(0, 16)}
                  onChange={(e) => {
                    if (e.target.value)
                      save(
                        (n) =>
                          (n.meals.find((m) => m.id === r.id).at = Date.parse(
                            e.target.value + "+08:00",
                          )),
                      );
                  }}
                />
                <button
                  onClick={() =>
                    confirm("删除这条用餐记录？") &&
                    save(
                      (n) => (n.meals = n.meals.filter((m) => m.id !== r.id)),
                    )
                  }
                >
                  删除用餐
                </button>
              </>
            )}
          </div>
        ))}
      </section>
    </>
  );
}
