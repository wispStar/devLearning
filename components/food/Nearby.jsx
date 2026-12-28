import { useState } from "react";
import { api, uid, addPool } from "../../lib/food/store";
import { normalize } from "../../lib/food/files.mjs";
import ShopMap from "./ShopMap";
import { Temporary } from "./Sharing";
export default function Nearby(props) {
  const { data, save, tell } = props;
  const [point, set] = useState({ lng: "", lat: "", gps: false }),
    [pool, show] = useState(null),
    [busy, wait] = useState(false),
    [target, choose] = useState(props.defaultPool || ""),
    [ids, select] = useState([]),
    [draw, start] = useState(false);
  const [preview, previewAt] = useState(null);
  function changePoint(next) {
    set(next);
    show(null);
    start(false);
    previewAt(null);
    select([]);
  }
  function pickPoint(coords) {
    changePoint({ ...coords, gps: false });
    previewAt(coords);
  }
  function toggle(id) {
    select((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
    );
  }
  function locate() {
    if (!navigator.geolocation) return tell("定位不可用，请手选中心坐标");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        changePoint({ lng: coords.longitude, lat: coords.latitude, gps: true }),
      () => tell("未取得位置，可手选中心或继续使用已有池"),
      { timeout: 8000 },
    );
  }
  async function search(e) {
    e.preventDefault();
    wait(true);
    start(false);
    try {
      const { shops, center } = await api("maps/search", {
        ...point,
        include_center: true,
        radius: Number(new FormData(e.target).get("radius")),
      });
      previewAt(null);
      show({ id: uid(), name: "本次附近搜索", shops, center });
      select(shops.map((s) => s.id));
    } catch (e) {
      tell(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <section className="panel" id="near">
      <h2>附近找店</h2>
      <small>
        搜索和加载地图时将中心坐标发送给高德。可使用定位或手填高德坐标。
      </small>
      <div className="row">
        <button disabled={busy} onClick={locate}>
          使用当前位置
        </button>
        <button
          disabled={busy}
          onClick={() => {
            if (point.gps) {
              tell("GPS 坐标请先搜索餐饮，转换后即可在地图上选点。");
              return;
            }
            if (point.lng === "" || point.lat === "") {
              tell(
                "尚无定位，先显示北京中心示例。可使用当前位置或输入当地坐标。",
              );
              pickPoint({ lng: 116.3974, lat: 39.9087 });
              return;
            }
            if (Math.abs(+point.lng) > 180 || Math.abs(+point.lat) > 85) {
              tell("请输入有效的高德坐标");
              return;
            }
            pickPoint({ lng: +point.lng, lat: +point.lat });
          }}
        >
          地图选点
        </button>
      </div>
      <form onSubmit={search}>
        {["lng", "lat"].map((k, i) => (
          <label key={k}>
            {i ? "纬度" : "经度"}
            <input
              type="number"
              disabled={busy}
              step="any"
              required
              value={point[k]}
              onChange={(e) =>
                changePoint({ ...point, [k]: e.target.value, gps: false })
              }
            />
          </label>
        ))}
        <label>
          搜索半径
          <select name="radius" defaultValue="1000">
            {[500, 1000, 3000, 5000].map((r) => (
              <option key={r} value={r}>
                {r} 米
              </option>
            ))}
          </select>
        </label>
        {preview && (
          <ShopMap
            key={preview.lng + "," + preview.lat}
            center={preview}
            shops={[]}
            chooseCenter={busy ? null : pickPoint}
            expanded
          />
        )}
        <button className="primary" type="submit" disabled={busy}>
          {busy ? "搜索中…" : "搜索餐饮"}
        </button>
      </form>
      {pool && (
        <>
          <ShopMap
            key={pool.id}
            shops={pool.shops}
            center={pool.center}
            chooseCenter={
              busy
                ? null
                : (coords) => {
                    if (
                      confirm(
                        "使用新中心？将清空本次搜索结果和勾选，已保存的店铺不受影响。",
                      )
                    )
                      pickPoint(coords);
                  }
            }
            expanded
            ids={ids}
            toggle={toggle}
          />
          {!!pool.shops.length && (
            <div className="row">
              <b>
                已选 {ids.length} / {pool.shops.length} 家
              </b>
              <button
                onClick={() =>
                  select(
                    ids.length === pool.shops.length
                      ? []
                      : pool.shops.map((s) => s.id),
                  )
                }
              >
                {ids.length === pool.shops.length ? "清空选择" : "全选"}
              </button>
            </div>
          )}
          {!pool.shops.length && <p>暂无结果，试试扩大半径。</p>}
          {pool.shops.map((s, i) => (
            <label key={s.id}>
              <span>
                {i + 1}. {s.name} {s.distance != null ? s.distance + " 米" : ""}
              </span>
              <input
                type="checkbox"
                checked={ids.includes(s.id)}
                onChange={() => toggle(s.id)}
              />
            </label>
          ))}
          <select
            aria-label="加入指定池"
            value={target}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">新建附近美食池</option>
            {data.pools.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button
            disabled={!ids.length || busy}
            onClick={() => {
              try {
                const destination = data.pools.find((p) => p.id === target);
                if (
                  destination?.visibility === "public" &&
                  !confirm(
                    "确认将所选店铺的名称、地址、坐标、菜品、价格及营业信息公开到「" +
                      destination.name +
                      "」？",
                  )
                )
                  return;
                let id = target;
                save((n) => {
                  if (!id) id = addPool(n, "附近美食");
                  const poolTarget = n.pools.find((p) => p.id === id);
                  for (const s of pool.shops.filter((s) =>
                    ids.includes(s.id),
                  )) {
                    let shop = n.shops.find(
                      (x) => x.poi === s.poi && x.provider === s.provider,
                    );
                    if (!shop) {
                      shop = normalize(s, { id: s.id });
                      n.shops.push(shop);
                    }
                    if (!poolTarget.members.includes(shop.id))
                      poolTarget.members.push(shop.id);
                  }
                });
                choose(id);
                tell("已加入美食池");
              } catch (e) {
                tell(e.message);
              }
            }}
          >
            加入所选
          </button>
          <button disabled={!pool.shops.length} onClick={() => start(true)}>
            仅从本次结果抽取
          </button>
          {draw && <Temporary {...props} pool={pool} />}
        </>
      )}
    </section>
  );
}
