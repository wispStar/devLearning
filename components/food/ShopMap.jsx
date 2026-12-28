import { useEffect, useState, useRef } from "react";
import { api } from "../../lib/food/store";
import { frame, located, onMap, pointAt } from "../../lib/food/map.mjs";

function BaseMap({ view, attempt, children, reload }) {
  const [image, setImage] = useState(null),
    [error, fail] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let url;
    const timer = setTimeout(async () => {
      try {
        const blob = await api("maps/image", view, "POST", controller.signal);
        if (!controller.signal.aborted) {
          url = URL.createObjectURL(blob);
          setImage(url);
        }
      } catch (e) {
        if (!controller.signal.aborted)
          fail(navigator.onLine ? e.message : "离线时无法加载地图");
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [view.lng, view.lat, view.zoom, attempt]);
  if (error)
    return (
      <div className="map-error" role="status">
        {error}{" "}
        <button type="button" onClick={reload}>
          重试地图
        </button>
      </div>
    );
  return (
    <div className="map-sheet">
      {image ? (
        <>
          <img
            src={image}
            alt="高德街道地图"
            draggable={false}
            onError={() => fail("地图无法显示")}
          />
          {children}
        </>
      ) : (
        <small role="status">正在加载地图…</small>
      )}
    </div>
  );
}
export default function ShopMap({
  shops,
  center,
  chooseCenter,
  ids,
  toggle,
  expanded = false,
  title = "查看店铺地图",
}) {
  const [open, show] = useState(expanded),
    [manual, move] = useState(null),
    [selected, focus] = useState(null),
    [attempt, retry] = useState(0);
  const container = useRef(null);
  const [width, resize] = useState(320);
  const points = shops.filter(located);
  const visible = open && (points.length > 0 || located(center));
  useEffect(() => {
    if (!visible) return;
    const observer = new ResizeObserver(([entry]) =>
      resize(entry.contentRect.width),
    );
    observer.observe(container.current);
    return () => observer.disconnect();
  }, [visible]);
  if (!points.length && !located(center)) return null;
  if (!open)
    return (
      <button type="button" className="tinted" onClick={() => show(true)}>
        {title}
      </button>
    );
  const initial = frame(points, center);
  const view = manual || initial;
  const active = points.find((s) => s.id === selected) || points[0];
  const index = points.indexOf(active);
  const position = (s) => {
    const { x, y } = onMap(s, view);
    return { left: x * 100 + "%", top: y * 100 + "%" };
  };
  function select(s) {
    focus(s.id);
    const { x, y } = onMap(s, view);
    if (x < 0.05 || x > 0.95 || y < 0.08 || y > 0.9)
      move({ lng: s.lng, lat: s.lat, zoom: view.zoom });
  }
  function zoom(delta) {
    const anchor = delta > 0 && active ? active : view;
    move({ lat: anchor.lat, lng: anchor.lng, zoom: view.zoom + delta });
  }
  // Merge adjacent pins at the rendered width. Keep the current shop on top.
  const groups = [];
  for (const shop of active
    ? [active, ...points.filter((s) => s !== active)]
    : []) {
    const { x, y } = onMap(shop, view);
    if (x < 0 || x > 1 || y < 0 || y > 1) continue;
    const group = groups.find(
      (g) => Math.hypot(g.x - x, (g.y - y) * 0.75) * width < 34,
    );
    if (group) group.items.push(shop);
    else groups.push({ x, y, items: [shop] });
  }
  return (
    <div className="shop-map" ref={container}>
      <div className="row map-tools">
        <button type="button" onClick={() => show(false)}>
          收起地图
        </button>
        <div>
          <button type="button" onClick={() => move(null)}>
            全览
          </button>
          <button
            type="button"
            aria-label="缩小地图"
            disabled={view.zoom <= 3}
            onClick={() => zoom(-1)}
          >
            −
          </button>
          <button
            type="button"
            aria-label="放大地图"
            disabled={view.zoom >= 18}
            onClick={() => zoom(1)}
          >
            ＋
          </button>
        </div>
      </div>
      <BaseMap
        view={view}
        key={[view.lng, view.lat, view.zoom, attempt].join(":")}
        attempt={attempt}
        reload={() => retry(attempt + 1)}
      >
        {chooseCenter && (
          <div
            className="map-pick"
            aria-hidden="true"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const point = pointAt(
                view,
                (e.clientX - rect.left) / rect.width,
                (e.clientY - rect.top) / rect.height,
              );
              if (located(point)) chooseCenter(point);
            }}
          />
        )}
        {located(center) && (
          <span
            className="map-origin"
            style={position(center)}
            title="搜索中心"
          />
        )}
        {groups.map(({ items }) => {
          const s = items[0],
            grouped = items.length > 1;
          const name = grouped
            ? items.length + " 家店铺，点击展开"
            : "定位店铺 " + s.name;
          return (
            <button
              key={s.id}
              type="button"
              className="map-marker"
              style={position(s)}
              aria-pressed={s.id === active.id}
              aria-label={name}
              title={name}
              onClick={() => {
                if (!grouped) return select(s);
                if (view.zoom >= 18) return select(items[1]);
                focus(s.id);
                move({
                  lng: s.lng,
                  lat: s.lat,
                  zoom: Math.min(18, view.zoom + 2),
                });
              }}
            >
              {grouped ? items.length + "家" : points.indexOf(s) + 1}
            </button>
          );
        })}
      </BaseMap>
      {chooseCenter && (
        <small>蓝点为中心。点空白处选点，点聚合标记展开店铺。</small>
      )}
      {active && (
        <div className="map-detail">
          <div className="row">
            <b>
              {index + 1}. {active.name}
            </b>
            {points.length > 1 && (
              <div>
                <button
                  type="button"
                  aria-label="上一家"
                  onClick={() =>
                    select(points[(index + points.length - 1) % points.length])
                  }
                >
                  ‹
                </button>
                <button
                  type="button"
                  aria-label="下一家"
                  onClick={() => select(points[(index + 1) % points.length])}
                >
                  ›
                </button>
              </div>
            )}
          </div>
          <small>
            {[
              active.distance != null ? active.distance + " 米" : null,
              active.address,
            ]
              .filter(Boolean)
              .join(" · ")}
          </small>
          {toggle && (
            <button type="button" onClick={() => toggle(active.id)}>
              {ids.includes(active.id) ? "取消勾选此店" : "勾选此店"}
            </button>
          )}
        </div>
      )}
      {shops.length > points.length && (
        <small>另有 {shops.length - points.length} 家缺少可用坐标</small>
      )}
    </div>
  );
}
