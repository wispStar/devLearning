import { api, db } from "../../lib/food/store";
import { derive, empty, unlock } from "../../lib/food/sync";
export default function Account({
  state,
  enter,
  logout,
  retry,
  tell,
  trusted,
  cached,
}) {
  async function login(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const { username, password, code, local } = Object.fromEntries(
      new FormData(form),
    );
    try {
      let user;
      if (username) {
        user = await api("auth/login", { username, password, code });
        api.csrf = user.csrf;
      }
      if (cached) {
        const result = await unlock(local, await db.state.get("private"));
        if (user && user.id !== result.state.owner) throw Error("身份不一致");
        enter(result.state, result.lock);
      } else if (user)
        enter(
          { ...empty(), owner: user.id },
          local ? await derive(local) : null,
        );
      else throw Error("请输入账号");
      form.reset();
    } catch (err) {
      tell(err.message || "解锁失败");
    }
  }
  return (
    <section className="panel">
      {state.owner ? (
        <>
          <h2>站主空间</h2>
          <p>
            {trusted
              ? "可信设备 · 本地加密保存，有效期 7 天"
              : "未启用私人缓存，请在离开页面前完成同步"}
          </p>
          <details>
            <summary>重新验证登录</summary>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const f = e.currentTarget;
                try {
                  const user = await api(
                    "auth/login",
                    Object.fromEntries(new FormData(f)),
                  );
                  api.csrf = user.csrf;
                  f.reset();
                  retry();
                } catch (err) {
                  tell(err.message);
                }
              }}
            >
              <label>
                用户名
                <input name="username" required autoComplete="username" />
              </label>
              <label>
                密码
                <input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                />
              </label>
              <label>
                动态码
                <input name="code" required />
              </label>
              <button>验证并重试</button>
            </form>
          </details>
          <button onClick={retry}>立即同步</button>
          <button onClick={logout}>退出并清除本机私人数据</button>
          {state.conflicts.map((c) => (
            <div key={c.id} className="line">
              <b>存在修改冲突</b>
              {["local", "remote"].map((k) => (
                <div key={k}>
                  <details>
                    <summary>{k === "local" ? "本机版本" : "云端版本"}</summary>
                    <pre style={{ whiteSpace: "pre-wrap" }}>
                      {JSON.stringify(
                        k === "local"
                          ? c.local_data.value
                          : c.remote_data.payload,
                        null,
                        2,
                      )}
                    </pre>
                  </details>
                  <button
                    onClick={async () => {
                      try {
                        await api(
                          "admin/sync/conflicts/" +
                            c.id +
                            "/resolve?choice=" +
                            k,
                          {},
                        );
                        retry();
                      } catch (e) {
                        tell(e.message);
                      }
                    }}
                  >
                    使用{k === "local" ? "本机" : "云端"}版本
                  </button>
                </div>
              ))}
            </div>
          ))}
        </>
      ) : (
        <details open={cached}>
          <summary>{cached ? "解锁可信设备" : "站主管理员登录"}</summary>
          <form onSubmit={login}>
            <label>
              用户名
              <input
                name="username"
                autoComplete="username"
                required={!cached}
              />
            </label>
            <label>
              登录密码
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                required={!cached}
              />
            </label>
            <label>
              动态码或恢复码
              <input
                name="code"
                autoComplete="one-time-code"
                required={!cached}
              />
            </label>
            <label>
              本机解锁密码
              <input
                name="local"
                type="password"
                autoComplete="off"
                minLength={12}
                required={cached}
              />
            </label>
            <small>
              {cached
                ? "仅填写本机密码可离线解锁。会话过期时同时填写登录信息。"
                : "选填至少 12 位独立密码以启用可信设备。已解锁设备上的其他人也能读取私人信息。"}
            </small>
            <button className="primary">{cached ? "解锁" : "登录"}</button>
          </form>
          {cached && (
            <button onClick={logout}>放弃未同步数据并移除可信设备</button>
          )}
        </details>
      )}
    </section>
  );
}
