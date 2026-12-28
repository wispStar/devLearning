import ShopMap from "./ShopMap";
import { useState, useEffect, useRef } from "react";
import {
  defaults,
  candidates,
  pick,
  snapshot,
  fortune,
  isOpen,
} from "../../lib/food/engine.mjs";

function Tube({ moving }) {
  return (
    <svg
      viewBox="0 0 220 195"
      className={moving ? "tube shake" : "tube"}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="wood">
          <stop stopColor="#982d33" />
          <stop offset=".36" stopColor="#e9634e" />
          <stop offset="1" stopColor="#ab2f30" />
        </linearGradient>
        <linearGradient id="gold">
          <stop stopColor="#cc843c" />
          <stop offset=".5" stopColor="#ffe7a0" />
          <stop offset="1" stopColor="#da9446" />
        </linearGradient>
      </defs>
      <ellipse cx="110" cy="180" rx="66" ry="7" fill="#24181c" opacity=".08" />
      <ellipse cx="110" cy="79" rx="51" ry="14" fill="#72252a" />
      {[-25, 20, -16, 13, -7, 5, 0].map((angle, i) => (
        <g key={i} transform={`rotate(${angle} 110 116)`}>
          <g className={i === 6 ? "stick" : ""}>
            <rect
              x="103"
              y={i === 6 ? 5 : 14 + (i % 3) * 7}
              width="14"
              height="110"
              rx="5"
              fill="#ffdb96"
              stroke="#ce904e"
            />
            <path
              d={`M106 ${i === 6 ? 14 : 23 + (i % 3) * 7}h8`}
              stroke="#bd3b35"
              strokeWidth="7"
            />
          </g>
        </g>
      ))}
      <path
        d="M59 78 Q110 100 161 78 L154 168 Q110 190 66 168Z"
        fill="url(#wood)"
      />
      <path
        d="M59 81 Q110 103 161 81 M65 162 Q110 183 155 162"
        fill="none"
        stroke="url(#gold)"
        strokeWidth="5"
      />
      <path d="M110 101l26 27-26 27-26-27Z" fill="#972a30" stroke="#ffdd99" />
      <text
        x="110"
        y="136"
        fill="#ffe5ac"
        textAnchor="middle"
        fontFamily="serif"
        fontSize="24"
      >
        食
      </text>
    </svg>
  );
}
export function Result({ draw }) {
  const s = draw.shop,
    open = isOpen(s.hours);
  return (
    <div className="signature">
      <b className="ink">{draw.fortune.sign}</b>
      <p>{draw.fortune.poem}</p>
      <small>{draw.fortune.tip}</small>
      <h2>{s.name}</h2>
      <p>{s.dishes?.map((d) => d.name).join(" · ")}</p>
      <p>
        {[
          s.price != null ? "人均 ¥" + s.price : null,
          s.distance != null ? s.distance + " 米" : null,
          open === null ? null : open ? "营业中" : "休息中",
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <small>{s.address}</small>
      {s.updated && !navigator.onLine && (
        <small> · 数据更新于 {new Date(s.updated).toLocaleDateString()}</small>
      )}
      {s.lng != null && (
        <a href={navigation(s)} target="_blank" rel="noreferrer">
          {" "}
          去导航 ↗
        </a>
      )}
      {s.lng != null && (
        <div>
          <ShopMap key={s.id} shops={[s]} />
        </div>
      )}
    </div>
  );
}
export const navigation = (s) =>
  "https://uri.amap.com/marker?position=" +
  s.lng +
  "," +
  s.lat +
  "&name=" +
  encodeURIComponent(s.name);
export default function Draw({ data, save, pools, shops, share, temporary }) {
  const [now, tick] = useState(Date.now),
    [moving, animate] = useState(false),
    [reduce, setReduce] = useState(false);
  const lock = useRef(false),
    timer = useRef();
  useEffect(() => {
    setReduce(
      localStorage.foodReduce === "1" ||
        matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
    const id = setInterval(() => tick(Date.now()), 30000);
    return () => {
      clearInterval(id);
      clearTimeout(timer.current);
    };
  }, []);
  const settings = { ...defaults, ...data.settings[0], ...temporary?.settings };
  const round = data.rounds.find(
    (r) =>
      !r.ended &&
      r.temporary === !!temporary &&
      (!temporary || r.scope.includes(pools[0].id)),
  );
  const draws = data.draws.filter((d) => d.roundId === round?.id);
  const [selected, show] = useState(null),
    draw = draws.find((d) => d.id === selected) || draws.at(-1);
  const skip = round
    ? JSON.parse(sessionStorage.getItem("skip:" + round.id) || "[]")
    : [];
  const calc = (t) =>
    candidates(
      shops,
      pools,
      settings,
      data.meals,
      { skip, drawn: draws.map((d) => d.shop.id) },
      t,
    );
  const { items, reason, unknown } = calc(now);
  const [receipt, confirmMeal] = useState(null);
  function reset(next, why = "重置") {
    if (round) {
      Object.assign(
        next.rounds.find((r) => r.id === round.id),
        { ended: Date.now(), reason: why },
      );
      sessionStorage.removeItem("skip:" + round.id);
    }
    show(null);
  }
  function change(patch, scope = false) {
    const value = {
      ...settings,
      ...patch,
      id: settings.id || crypto.randomUUID(),
    };
    if (temporary) {
      temporary.change(value);
      if (scope) save((n) => reset(n));
      return;
    }
    save((n) => {
      if (scope) reset(n, "变更范围");
      n.settings = [value];
    });
  }
  function finish() {
    clearTimeout(timer.current);
    animate(false);
    lock.current = false;
  }
  function run() {
    if (lock.current) return;
    const at = Date.now(),
      { items } = calc(at);
    tick(at);
    if (!items.length) return;
    lock.current = true;
    const restaurant = pick(items),
      id = crypto.randomUUID(),
      roundId = round?.id || crypto.randomUUID();
    const entry = {
      id,
      roundId,
      at,
      shop: snapshot(restaurant),
      fortune: fortune(restaurant),
      pools: pools
        .filter(
          (p) =>
            settings.include.includes(p.id) &&
            p.members.includes(restaurant.id),
        )
        .map((p) => ({ id: p.id, name: p.name })),
    };
    save((n) => {
      if (!round)
        n.rounds.push({
          id: roundId,
          at,
          temporary: !!temporary,
          scope: settings.include,
        });
      n.draws.push(entry);
    });
    show(id);
    confirmMeal(null);
    if (!reduce && items.length > 1) animate(true);
    timer.current = setTimeout(
      finish,
      reduce || items.length === 1 ? 350 : 980,
    );
  }
  function accept() {
    const id = crypto.randomUUID(),
      at = Date.now();
    save((n) => {
      reset(n, "确认");
      n.meals.push({
        id,
        drawId: draw.id,
        roundId: round.id,
        shopId: draw.shop.id,
        shop: draw.shop,
        at,
        confirmed: at,
        count: draws.length,
        pools: draw.pools,
      });
    });
    confirmMeal(id);
  }
  const flags = {
    all: "同时匹配所有参与池",
    open: "仅选营业中",
    prefer: "个人喜好",
    recent: "避免近期重复",
    unique: "本轮不重复",
    explore: "探索新店",
    remember: "记住上次设置",
  };
  return (
    <section className="panel center" aria-live="polite">
      {!temporary && (
        <details className="choose">
          <summary>
            {pools
              .filter((p) => settings.include.includes(p.id))
              .map((p) => p.name)
              .join(" · ") || "选择美食池"}
          </summary>
          {pools.map((p) => (
            <label key={p.id}>
              {p.name} · {p.members.length} 家
              <select
                value={
                  settings.include.includes(p.id)
                    ? "include"
                    : settings.exclude.includes(p.id)
                      ? "exclude"
                      : ""
                }
                disabled={moving}
                onChange={(e) =>
                  change(
                    Object.fromEntries(
                      ["include", "exclude"].map((k) => [
                        k,
                        [
                          ...settings[k].filter((x) => x !== p.id),
                          ...(e.target.value === k ? [p.id] : []),
                        ],
                      ]),
                    ),
                    true,
                  )
                }
              >
                <option value="">不选</option>
                <option value="include">参与</option>
                <option value="exclude">排除</option>
              </select>
            </label>
          ))}
        </details>
      )}
      <p className="count">
        还有 <strong>{items.length}</strong> 家可抽
      </p>
      {receipt && (
        <p>
          已记餐{" "}
          <button
            onClick={() => {
              save((n) => (n.meals = n.meals.filter((m) => m.id !== receipt)));
              confirmMeal(null);
            }}
          >
            撤销
          </button>
        </p>
      )}
      {moving || !draw ? (
        <Tube moving={moving} />
      ) : (
        <Result
          draw={{
            ...draw,
            shop: {
              ...draw.shop,
              distance: shops.find((s) => s.id === draw.shop.id)?.distance,
            },
          }}
        />
      )}
      {moving ? (
        <button onClick={finish}>跳过动画</button>
      ) : (
        <>
          {draw && (
            <button className="primary" onClick={accept}>
              就吃这家
            </button>
          )}
          {reason ? (
            <p>{reason}</p>
          ) : (
            <button className={draw ? "" : "primary"} onClick={run}>
              {draw ? "再求一签" : "求一支食签"}
            </button>
          )}
          {draw && (
            <div>
              <button
                disabled={skip.includes(draw.shop.id)}
                onClick={() => {
                  sessionStorage.setItem(
                    "skip:" + round.id,
                    JSON.stringify([...skip, draw.shop.id]),
                  );
                  save((n) =>
                    n.events.push({
                      id: crypto.randomUUID(),
                      roundId: round.id,
                      drawId: draw.id,
                      at: Date.now(),
                      type: "排除",
                    }),
                  );
                  tick(Date.now());
                }}
              >
                临时排除
              </button>
              <button onClick={() => share(draw)}>分享</button>
              <details>
                <summary>回看本轮 {draws.length} 签</summary>
                {draws.map((d, i) => (
                  <button key={d.id} onClick={() => show(d.id)}>
                    {i + 1}. {d.shop.name}
                  </button>
                ))}
              </details>
            </div>
          )}
          {round && (
            <button onClick={() => save((n) => reset(n))}>重新开始</button>
          )}
          {settings.open && (
            <p>
              营业时间未知 {unknown} 家{" "}
              <button onClick={() => change({ open: false })}>放宽条件</button>
            </p>
          )}
          <details className="strategy">
            <summary>抽签策略</summary>
            {Object.entries(flags).map(([k, label]) => (
              <label key={k}>
                {label}
                <input
                  type="checkbox"
                  checked={settings[k]}
                  onChange={(e) =>
                    change({ [k]: e.target.checked }, k === "all")
                  }
                />
              </label>
            ))}
            <label>
              减少动态效果
              <input
                type="checkbox"
                checked={reduce}
                onChange={(e) => {
                  setReduce(e.target.checked);
                  localStorage.foodReduce = e.target.checked ? "1" : "0";
                }}
              />
            </label>
          </details>
        </>
      )}
    </section>
  );
}
