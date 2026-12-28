import { useEffect, useState, useRef } from "react";
import { api, uid } from "../../lib/food/store";
import { defaults } from "../../lib/food/engine.mjs";
import { Result, navigation } from "./Draw";
import Draw from "./Draw";

function lines({ shop: s, fortune: f }) {
  return [
    "今日食签 · " + f.sign,
    f.poem,
    f.tip,
    s.name,
    s.dishes?.map((d) => d.name).join(" · "),
    s.price != null ? "人均 ¥" + s.price : "",
    s.address,
    s.hours,
  ].filter(Boolean);
}
async function paint(canvas, entry) {
  const list = lines(entry).flatMap((t) => t.match(/.{1,19}/gu) || []);
  canvas.width = 800;
  canvas.height = 180 + list.length * 58 + (entry.shop.lng != null ? 240 : 0);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#f5f5f7";
  ctx.fillRect(0, 0, 800, canvas.height);
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.roundRect(24, 24, 752, canvas.height - 48, 42);
  ctx.fill();
  ctx.textAlign = "center";
  list.forEach((t, i) => {
    ctx.fillStyle = i ? "#1d1d1f" : "#0071e3";
    ctx.font = i === 3 ? "bold 44px sans-serif" : "32px sans-serif";
    ctx.fillText(t, 400, 115 + i * 58, 660);
  });
  if (entry.shop.lng != null) {
    const qr = await import("qrcode");
    const image = new Image();
    image.src = await qr.default.toDataURL(navigation(entry.shop), {
      width: 220,
    });
    await image.decode();
    ctx.drawImage(image, 290, canvas.height - 280);
  }
}
export function ShareDialog({ result, share, admin, tell }) {
  const ref = useRef(),
    canvas = useRef();
  const [address, setAddress] = useState(false),
    [checked, check] = useState(false),
    [link, setLink] = useState(""),
    [error, fail] = useState("");
  const { id, name, dishes, price, hours } = result.shop;
  const shop = { id, name, dishes, price, hours };
  if (address)
    Object.assign(shop, {
      address: result.shop.address,
      lat: result.shop.lat,
      lng: result.shop.lng,
    });
  const entry = { shop, fortune: result.fortune };
  const text = [...lines(entry), shop.lng != null ? navigation(shop) : ""]
    .filter(Boolean)
    .join("\n");
  useEffect(() => {
    ref.current.showModal();
  }, []);
  useEffect(() => {
    paint(canvas.current, entry).catch(() => fail("二维码生成失败"));
  }, [address]);
  async function act(fn) {
    try {
      await fn();
    } catch (e) {
      fail(e.message);
    }
  }
  return (
    <dialog ref={ref} onClose={() => share(null)}>
      <h2>分享预览</h2>
      <label>
        包含店铺地址和导航
        <input
          type="checkbox"
          checked={address}
          onChange={(e) => {
            setAddress(e.target.checked);
            check(false);
            setLink("");
          }}
        />
      </label>
      <canvas ref={canvas} style={{ width: "100%" }} />
      <label>
        确认对外展示以上信息
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => check(e.target.checked)}
        />
      </label>
      <button
        disabled={!checked}
        onClick={() =>
          act(async () => {
            await navigator.clipboard.writeText(text);
            tell("文字已复制");
            share(null);
          })
        }
      >
        复制文字
      </button>
      <button
        disabled={!checked}
        onClick={() => {
          const a = document.createElement("a");
          a.href = canvas.current.toDataURL();
          a.download = "今日食签.png";
          a.click();
        }}
      >
        保存图片
      </button>
      {navigator.share && (
        <button
          disabled={!checked}
          onClick={() => act(() => navigator.share({ text }))}
        >
          系统分享
        </button>
      )}
      <button
        disabled={!checked || !navigator.onLine}
        onClick={() =>
          act(async () => {
            const response = await api(
              admin ? "admin/shares" : "public/result-shares",
              admin ? { result: entry } : entry,
            );
            setLink(location.origin + "/food/share#" + response.token);
          })
        }
      >
        生成 24 小时链接
      </button>
      {link && (
        <input
          aria-label="分享链接"
          readOnly
          value={link}
          onFocus={(e) => e.target.select()}
        />
      )}
      {error && <p>{error}</p>}
      <button onClick={() => share(null)}>关闭</button>
    </dialog>
  );
}
export function CloudPool({ pool: p, retry, tell }) {
  const [link, set] = useState("");
  async function run(action) {
    if (!navigator.onLine) return tell("请联网操作");
    if (
      !confirm(
        action === "share"
          ? "分享 7 天？将展示本池店名、菜品、价格、营业时间、店铺地址和坐标。"
          : p.visibility === "public"
            ? "改为私密，同时撤销本池链接？"
            : "公开本池的全部店铺、菜品、价格、营业时间、地址和坐标？",
      )
    )
      return;
    try {
      if (action === "share") {
        const { token } = await api("admin/shares", { pool: p.id });
        set(location.origin + "/food/share#" + token);
      } else {
        await api(
          "admin/pools/" +
            p.id +
            "/visibility?visibility=" +
            (p.visibility === "public" ? "private" : "public"),
          {},
          "PATCH",
        );
        set("");
        retry();
      }
    } catch (e) {
      tell(e.message);
    }
  }
  return (
    <>
      <button onClick={() => run("visibility")}>
        {p.visibility === "public" ? "转私密" : "公开"}
      </button>
      <button onClick={() => run("share")}>分享池</button>
      {link && (
        <input
          readOnly
          aria-label="池链接"
          value={link}
          onFocus={(e) => e.target.select()}
        />
      )}
    </>
  );
}
export function Links({ tell }) {
  const [links, set] = useState([]);
  const load = () =>
    api("admin/shares")
      .then(set)
      .catch((e) => tell(e.message));
  return (
    <details
      className="panel"
      onToggle={(e) => {
        if (e.currentTarget.open) load();
      }}
    >
      <summary>有效分享链接</summary>
      {links.map((l) => (
        <div key={l.id}>
          {l.pool_id ? "美食池" : "单签"} · {l.id.slice(0, 6)} ·{" "}
          {new Date(l.expires).toLocaleString()} 到期
          <button
            onClick={async () => {
              try {
                await api("admin/shares/" + l.id, null, "DELETE");
                load();
              } catch (e) {
                tell(e.message);
              }
            }}
          >
            撤销链接
          </button>
        </div>
      ))}
    </details>
  );
}
export function Temporary({ pool, ...props }) {
  const [settings, change] = useState({ ...defaults, include: [pool.id] });
  return (
    <>
      <h2>{pool.name}</h2>
      <Draw
        {...props}
        temporary={{ settings, change }}
        pools={[{ ...pool, members: pool.shops.map((s) => s.id) }]}
        shops={pool.shops}
      />
    </>
  );
}
export function Shared(props) {
  const token = useRef(null);
  const [value, set] = useState(null),
    [error, fail] = useState("");
  useEffect(() => {
    token.current ??= location.hash.slice(1);
    history.replaceState(null, "", location.pathname);
    const load = () => {
      set(null);
      if (!navigator.onLine) return fail("请联网查看分享");
      api("shares/resolve", { token: token.current })
        .then((v) => {
          set(v);
          fail("");
        })
        .catch((e) => fail(e.message));
    };
    load();
    addEventListener("offline", load);
    addEventListener("focus", load);
    const timer = setInterval(load, 60000);
    return () => {
      clearInterval(timer);
      removeEventListener("offline", load);
      removeEventListener("focus", load);
    };
  }, []);
  if (!value) return <p>{error || "正在验证链接…"}</p>;
  return value.result ? (
    <section className="panel center">
      <Result draw={value.result} />
    </section>
  ) : (
    <Temporary {...props} pool={value.pool} />
  );
}
export function PublicPools({ save, tell }) {
  const [pools, set] = useState([]);
  useEffect(() => {
    api("public/pools")
      .then(set)
      .catch(() => {});
  }, []);
  if (!pools.length) return null;
  return (
    <section className="panel">
      <b>公开美食池</b>
      <small> · 保存副本到本机</small>
      {pools.map((p) => (
        <button
          key={p.id}
          onClick={async () => {
            try {
              const pool = await api("public/pools/" + p.id);
              save((n) => {
                const id = uid(),
                  members = pool.shops.map((s) => s.id);
                for (const s of pool.shops)
                  if (!n.shops.some((x) => x.id === s.id)) n.shops.push(s);
                n.pools.push({
                  name: pool.name,
                  id,
                  members,
                  visibility: "private",
                });
                n.settings = [
                  {
                    ...defaults,
                    id: n.settings[0]?.id || uid(),
                    include: [id],
                  },
                ];
                n.rounds
                  .filter((r) => !r.ended)
                  .forEach((r) => (r.ended = Date.now()));
              });
            } catch (e) {
              tell(e.message);
            }
          }}
        >
          {p.name}
        </button>
      ))}
    </section>
  );
}
