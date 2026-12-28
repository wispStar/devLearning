"use client";
import { useState, useEffect, useRef } from "react";
import Nav from "../Nav";
import History from "./History";
import { ShareDialog, CloudPool, Links, Shared, PublicPools } from "./Sharing";
import Draw from "./Draw";
import Manage from "./Manage";
import Account from "./Account";
import { api, db, clean } from "../../lib/food/store";
import { empty, enqueue, sync, persist } from "../../lib/food/sync";

export default function FoodView({ page: initial }) {
  const [page, route] = useState(initial),
    [state, set] = useState(null),
    [message, tell] = useState(""),
    [online, network] = useState(true);
  const [cached, cache] = useState(false),
    [busy, working] = useState(false),
    [result, share] = useState(null);
  const ref = useRef(),
    lock = useRef(),
    writing = useRef(Promise.resolve()),
    syncing = useRef(false),
    timer = useRef();
  function display(n) {
    ref.current = n;
    set(n);
  }
  function store(n) {
    display(n);
    const key = lock.current;
    writing.current = writing.current
      .then(() =>
        n.owner
          ? key
            ? persist(n, key)
            : null
          : db.state.put({ id: "guest", data: n.data }),
      )
      .catch(() => tell("本地写入失败，请导出备份"));
  }
  function save(fn) {
    const current = ref.current;
    const next = structuredClone(current.data);
    fn(next);
    clean(next);
    store(current.owner ? enqueue(current, next) : { ...current, data: next });
    if (current.owner) {
      clearTimeout(timer.current);
      timer.current = setTimeout(retry, 300);
    }
  }
  async function retry() {
    if (!navigator.onLine) return;
    // A pending logout must run even when a data pull is still in flight.
    if (localStorage.foodLogout) {
      try {
        const user = await api("auth/me").catch(() => null);
        api.csrf = user?.csrf || "";
        await api("auth/logout", {});
        localStorage.removeItem("foodLogout");
        api.csrf = "";
      } catch {
        return;
      }
    }
    const current = ref.current;
    if (syncing.current || !current?.owner) return;
    syncing.current = true;
    working(true);
    try {
      const updated = await sync(current);
      if (ref.current === current) store(updated);
      else if (ref.current?.owner === current.owner)
        timer.current = setTimeout(retry, 50);
    } catch (e) {
      tell("同步未完成 · " + e.message);
    } finally {
      working(false);
      syncing.current = false;
    }
  }
  function enter(n, key) {
    lock.current = key;
    store(n);
    cache(!!key);
    retry();
  }
  async function logout() {
    if (
      ref.current?.queue.length &&
      navigator.onLine &&
      confirm("有待同步内容。先同步再退出？")
    ) {
      await retry();
      if (ref.current.queue.length) {
        tell("同步未完成，已取消退出");
        return;
      }
    }
    if (!confirm("清除本机私人数据？未同步内容将丢失，可取消后先同步。"))
      return;
    clearTimeout(timer.current);
    lock.current = null;
    display(empty());
    share(null);
    localStorage.foodLogout = "1";
    localStorage.foodExit = String(Date.now());
    await writing.current;
    await db.state.delete("private");
    for (const key of Object.keys(sessionStorage))
      if (key.startsWith("skip:")) sessionStorage.removeItem(key);
    await retry();
    location.replace("/food");
  }
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator)
      navigator.serviceWorker
        .register("/food-sw.js", { scope: "/food" })
        .catch(() => tell("离线资源未就绪，请联网刷新"));
    function status() {
      network(navigator.onLine);
      retry();
    }
    function focus() {
      if (ref.current?.owner || localStorage.foodLogout) retry();
    }
    addEventListener("focus", focus);
    function exit(e) {
      if (e.key === "foodExit") location.reload();
    }
    function warn(e) {
      if (ref.current?.queue.length && !lock.current) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    function back(e) {
      if (e.persisted) location.reload();
    }
    addEventListener("online", status);
    addEventListener("offline", status);
    addEventListener("storage", exit);
    addEventListener("beforeunload", warn);
    addEventListener("pageshow", back);
    (async () => {
      network(navigator.onLine);
      const guest = await db.state.get("guest"),
        privateRow = await db.state.get("private");
      cache(!!privateRow);
      const n = empty();
      if (guest) n.data = guest.data;
      if (n.data.settings[0]?.remember === false && !sessionStorage.foodVisit)
        n.data.settings = [];
      sessionStorage.foodVisit = "1";
      display(n);
      if (localStorage.foodLogout) {
        await retry();
        return;
      }
      if (!privateRow && navigator.onLine && initial !== "share") {
        try {
          const user = await api("auth/me");
          api.csrf = user.csrf;
          if (ref.current === n) enter({ ...empty(), owner: user.id }, null);
        } catch {}
      }
    })().catch(() => tell("请允许浏览器本地存储"));
    return () => {
      removeEventListener("focus", focus);
      clearTimeout(timer.current);
      removeEventListener("online", status);
      removeEventListener("offline", status);
      removeEventListener("storage", exit);
      removeEventListener("beforeunload", warn);
      removeEventListener("pageshow", back);
    };
  }, []);
  useEffect(() => {
    if (!state || !location.hash || page !== "manage") return;
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [!!state, page]);
  useEffect(() => {
    const pop = () => route(location.pathname.split("/")[2] || "home");
    addEventListener("popstate", pop);
    return () => removeEventListener("popstate", pop);
  }, []);
  function go(e) {
    if (e.target.tagName !== "A" || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    history.pushState(null, "", e.target.href);
    route(location.pathname.split("/")[2] || "home");
    window.scrollTo(0, 0);
  }
  const data = state?.data,
    admin = !!state?.owner;
  const props = { data, save, tell, admin, share, retry };
  return (
    <div className="food">
      <Nav />
      <h1 className="ink">
        {
          {
            home: "今日食签",
            manage: "美食池管理",
            history: "食签记录",
            share: "分享食签",
          }[page]
        }
      </h1>
      {!online && <p>离线 · 营业信息依据已保存时段</p>}
      {admin && (
        <small>
          站主 · {busy ? "同步中" : "待同步 " + state.queue.length} · 上次成功{" "}
          {state.last ? new Date(state.last).toLocaleString() : "暂无"}{" "}
          <button onClick={retry}>重试</button>
        </small>
      )}
      {message && (
        <div className="notice" role="status">
          {message}
          <button onClick={() => tell("")}>关闭</button>
        </div>
      )}
      {data &&
        page === "home" &&
        (data.pools.length ? (
          <Draw {...props} pools={data.pools} shops={data.shops} />
        ) : (
          <section className="panel center" onClick={go}>
            <h2>今天想吃点什么？</h2>
            <a className="action" href="/food/manage">
              新建美食池
            </a>
            <a className="action" href="/food/manage#import">
              导入
            </a>
            <a className="action" href="/food/manage#near">
              附近找店
            </a>
          </section>
        ))}
      {data && page === "manage" && (
        <>
          <Manage
            key={state.owner || "guest"}
            {...props}
            cloud={(pool) => <CloudPool {...{ pool, tell, retry }} />}
          />
          {admin && <Links tell={tell} />}
        </>
      )}
      {data && page === "history" && <History {...props} />}
      {data && page === "share" && <Shared {...props} />}
      {data && page === "home" && !admin && <PublicPools {...props} />}
      {result && <ShareDialog {...props} result={result} />}
      <nav className="tabs" onClick={go}>
        <a href="/food">求签</a>
        <a href="/food/manage">美食池管理</a>
        <a href="/food/history">历史与统计</a>
      </nav>
      {data &&
        page !== "share" &&
        (page === "manage" || (cached && !admin)) && (
          <Account
            {...{ state, enter, logout, retry, tell, cached }}
            trusted={!!lock.current}
          />
        )}
      {data && !admin && page === "manage" && (
        <small>
          访客数据仅保存在当前浏览器，清理浏览器数据会丢失记录，请定期导出。
        </small>
      )}
    </div>
  );
}