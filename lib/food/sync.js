import { api, blank, db, kinds, uid } from "./store";
export const empty = () => ({
  data: blank(),
  cursor: 0,
  versions: {},
  queue: [],
  conflicts: [],
  last: 0,
});
export function enqueue(state, next) {
  const queue = [...state.queue];
  for (const kind of kinds) {
    const before = new Map(state.data[kind].map((x) => [x.id, x]));
    const after = new Map(next[kind].map((x) => [x.id, x]));
    for (const id of new Set([...before.keys(), ...after.keys()])) {
      const value = after.get(id) ?? null;
      if (JSON.stringify(value) === JSON.stringify(before.get(id) ?? null))
        continue;
      const prev = queue.findLast((x) => x.kind === kind && x.id === id);
      queue.push({
        op: uid(),
        kind,
        id,
        previous: prev?.op,
        base: prev ? prev.base + 1 : state.versions[kind + id] || 0,
        value,
      });
    }
  }
  return { ...state, queue, data: next };
}
export async function sync(state) {
  const current = structuredClone(state);
  const user = await api("auth/me");
  if (user.id !== state.owner) throw Error("登录身份已变更");
  api.csrf = user.csrf;
  while (current.queue.length) {
    const operations = current.queue.slice(0, 100);
    const results = await api("admin/sync/push", { operations });
    if (results.some((x) => x.conflict)) {
      current.data = blank();
      current.versions = {};
      current.cursor = 0;
    }
    current.queue.splice(0, operations.length);
  }
  const entries = Object.fromEntries(
    kinds.map((k) => [k, new Map(current.data[k].map((x) => [x.id, x]))]),
  );
  let more;
  do {
    const page = await api("admin/sync/pull?cursor=" + current.cursor);
    for (const row of page.rows) {
      current.versions[row.kind + row.id] = row.version;
      if (row.value) entries[row.kind].set(row.id, row.value);
      else entries[row.kind].delete(row.id);
    }
    current.cursor = page.cursor;
    more = page.more;
  } while (more);
  for (const kind of kinds) current.data[kind] = [...entries[kind].values()];
  current.conflicts = await api("admin/sync/conflicts");
  current.last = Date.now();
  return current;
}
const encoder = new TextEncoder();
export async function derive(
  password,
  salt = crypto.getRandomValues(new Uint8Array(16)),
) {
  const material = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  return { key, salt };
}
export async function persist(state, lock) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    lock.key,
    encoder.encode(JSON.stringify(state)),
  );
  await db.state.put({ id: "private", iv, salt: lock.salt, bytes });
}
export async function unlock(password, row) {
  const lock = await derive(password, row.salt);
  const bytes = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: row.iv },
    lock.key,
    row.bytes,
  );
  const state = JSON.parse(new TextDecoder().decode(bytes));
  if (Date.now() - state.last > 7 * 86400000) {
    const user = await api("auth/me");
    if (user.id !== state.owner) throw Error("需重新验证身份");
  }
  return { lock, state };
}
