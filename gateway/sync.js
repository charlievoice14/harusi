/*
  Shared wedding sync for the installed Harusi app.

  A "wedding" is one shared copy of the app's data. Whoever starts sharing gets an Admin key.
  The Admin makes invite links, each with a role (Admin, Planner, Finance, Committee, Vendor, Guest).
  An invite link carries a personal key in the part after #, so it never reaches any server log.
  Only the SHA-256 hash of each key is stored. Removing a person stops their key at once.

  Each app list (tasks, guests, budget...) is one document with a revision number. A save with an
  old revision is refused with 409 and the current document, so the app can merge and save again.

    POST   /wd                     {name}            -> {wed, key, role:'Admin'}   start sharing
    GET    /wd/me                                     -> {wed, name, role, label}
    GET    /wd/pull?since=<ts>                        -> {now, docs:[{k, v, rev, ts}]}  changes after ts
    PUT    /wd/doc/<k>             {v, rev}           -> {rev, ts}   409 {doc} when rev is stale
    POST   /wd/invite              {role, label}      -> {key, id}   Admin only
    GET    /wd/members                                -> {members}   Admin only
    DELETE /wd/members/<id>                           Admin only
  Every call except POST /wd needs the header X-Wed-Key.
*/
const ROLES = ['Admin', 'Planner', 'Finance', 'Committee', 'Vendor', 'Guest'];
const READ_ONLY = ['Vendor', 'Guest'];
const DOC_MAX = 1800 * 1024;
const now = () => Date.now();
const rand = n => crypto.getRandomValues(new Uint8Array(n));
const b64u = b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
const newId = () => { const a = 'abcdefghijkmnpqrstuvwxyz23456789', r = rand(12); return [...r].map(x => a[x % a.length]).join(''); };
async function sha(t) { return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))); }
const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, max);

let ready = false;
async function schema(env) {
  if (ready) return;
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS wd_weds (id TEXT PRIMARY KEY, name TEXT, created INTEGER, last_ts INTEGER DEFAULT 0)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS wd_keys (id TEXT PRIMARY KEY, wed TEXT, hash TEXT UNIQUE, role TEXT, label TEXT, created INTEGER, seen INTEGER, revoked INTEGER DEFAULT 0)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS wd_docs (wed TEXT, k TEXT, v TEXT, rev INTEGER, ts INTEGER, by TEXT, PRIMARY KEY (wed, k))'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS wd_docs_ts ON wd_docs (wed, ts)')
  ]);
  ready = true;
}

async function body(req) { try { return await req.json(); } catch (e) { return {}; } }

async function newKey(env, wed, role, label) {
  const key = b64u(rand(24)), id = newId();
  await env.DB.prepare('INSERT INTO wd_keys (id, wed, hash, role, label, created, revoked) VALUES (?,?,?,?,?,?,0)')
    .bind(id, wed, await sha(key), role, label, now()).run();
  return { key, id };
}

async function nextTs(env, wed) {
  const t = now();
  const r = await env.DB.prepare('UPDATE wd_weds SET last_ts = MAX(?, last_ts + 1) WHERE id = ? RETURNING last_ts').bind(t, wed).first();
  return r ? r.last_ts : t;
}

export async function syncRoute(req, env, url, json, originOk) {
  const p = url.pathname;
  if (p !== '/wd' && !p.startsWith('/wd/')) return null;
  if (!env.DB) return json({ ok: false, error: 'no_database' }, 500);
  if (!originOk) return json({ ok: false, error: 'origin_not_allowed' }, 403);
  await schema(env);

  if (p === '/wd' && req.method === 'POST') {
    const b = await body(req);
    const wed = newId(), name = clean(b.name, 80) || 'Our wedding';
    await env.DB.prepare('INSERT INTO wd_weds (id, name, created, last_ts) VALUES (?,?,?,0)').bind(wed, name, now()).run();
    const { key } = await newKey(env, wed, 'Admin', clean(b.label, 40) || 'Owner');
    return json({ ok: true, wed, key, role: 'Admin', name });
  }

  const key = req.headers.get('X-Wed-Key') || '';
  if (key.length < 20 || key.length > 64) return json({ ok: false, error: 'no_key' }, 401);
  const me = await env.DB.prepare('SELECT k.id, k.wed, k.role, k.label, k.seen, w.name FROM wd_keys k JOIN wd_weds w ON w.id = k.wed WHERE k.hash = ? AND k.revoked = 0')
    .bind(await sha(key)).first();
  if (!me) return json({ ok: false, error: 'not_a_member' }, 401);
  const isAdmin = me.role === 'Admin';

  if (p === '/wd/me' && req.method === 'GET') {
    await env.DB.prepare('UPDATE wd_keys SET seen = ? WHERE id = ?').bind(now(), me.id).run();
    return json({ ok: true, wed: me.wed, name: me.name, role: me.role, label: me.label, id: me.id });
  }

  if (p === '/wd/pull' && req.method === 'GET') {
    const since = Math.max(0, parseInt(url.searchParams.get('since') || '0', 10) || 0);
    if (now() - (me.seen || 0) > 10 * 60e3) await env.DB.prepare('UPDATE wd_keys SET seen = ? WHERE id = ?').bind(now(), me.id).run();
    const rs = await env.DB.prepare('SELECT k, v, rev, ts FROM wd_docs WHERE wed = ? AND ts > ? ORDER BY ts').bind(me.wed, since).all();
    const docs = (rs.results || []).map(d => ({ k: d.k, v: JSON.parse(d.v), rev: d.rev, ts: d.ts }));
    const w = await env.DB.prepare('SELECT last_ts FROM wd_weds WHERE id = ?').bind(me.wed).first();
    return json({ ok: true, now: Math.max(since, w ? w.last_ts : 0), docs });
  }

  const dm = p.match(/^\/wd\/doc\/([A-Za-z]{2,24})$/);
  if (dm && req.method === 'PUT') {
    if (READ_ONLY.includes(me.role)) return json({ ok: false, error: 'read_only' }, 403);
    const text = await req.text();
    if (text.length > DOC_MAX + 100) return json({ ok: false, error: 'too_big' }, 413);
    let b; try { b = JSON.parse(text); } catch (e) { return json({ ok: false, error: 'bad_json' }, 400); }
    if (b.v === undefined) return json({ ok: false, error: 'no_value' }, 400);
    const v = JSON.stringify(b.v), rev = parseInt(b.rev, 10) || 0;
    if (v.length > DOC_MAX) return json({ ok: false, error: 'too_big' }, 413);
    const cur = await env.DB.prepare('SELECT v, rev, ts FROM wd_docs WHERE wed = ? AND k = ?').bind(me.wed, dm[1]).first();
    if ((cur ? cur.rev : 0) !== rev) return json({ ok: false, error: 'conflict', doc: cur ? { k: dm[1], v: JSON.parse(cur.v), rev: cur.rev, ts: cur.ts } : { k: dm[1], v: null, rev: 0, ts: 0 } }, 409);
    const ts = await nextTs(env, me.wed);
    const r = cur
      ? await env.DB.prepare('UPDATE wd_docs SET v = ?, rev = rev + 1, ts = ?, by = ? WHERE wed = ? AND k = ? AND rev = ?').bind(v, ts, me.id, me.wed, dm[1], rev).run()
      : await env.DB.prepare('INSERT OR IGNORE INTO wd_docs (wed, k, v, rev, ts, by) VALUES (?,?,?,1,?,?)').bind(me.wed, dm[1], v, ts, me.id).run();
    if (!r.meta || !r.meta.changes) {
      const c2 = await env.DB.prepare('SELECT v, rev, ts FROM wd_docs WHERE wed = ? AND k = ?').bind(me.wed, dm[1]).first();
      return json({ ok: false, error: 'conflict', doc: { k: dm[1], v: c2 ? JSON.parse(c2.v) : null, rev: c2 ? c2.rev : 0, ts: c2 ? c2.ts : 0 } }, 409);
    }
    return json({ ok: true, rev: rev + 1, ts });
  }

  if (p === '/wd/invite' && req.method === 'POST') {
    if (!isAdmin) return json({ ok: false, error: 'admin_only' }, 403);
    const b = await body(req);
    const role = ROLES.includes(b.role) ? b.role : 'Planner';
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM wd_keys WHERE wed = ? AND revoked = 0').bind(me.wed).first();
    if (n && n.n >= 200) return json({ ok: false, error: 'too_many_people' }, 400);
    const k = await newKey(env, me.wed, role, clean(b.label, 40));
    return json({ ok: true, key: k.key, id: k.id, role });
  }

  if (p === '/wd/members' && req.method === 'GET') {
    if (!isAdmin) return json({ ok: false, error: 'admin_only' }, 403);
    const rs = await env.DB.prepare('SELECT id, role, label, created, seen FROM wd_keys WHERE wed = ? AND revoked = 0 ORDER BY created').bind(me.wed).all();
    return json({ ok: true, me: me.id, members: rs.results || [] });
  }

  const mm = p.match(/^\/wd\/members\/([a-z0-9]{12})$/);
  if (mm && req.method === 'DELETE') {
    if (!isAdmin) return json({ ok: false, error: 'admin_only' }, 403);
    if (mm[1] === me.id) return json({ ok: false, error: 'cannot_remove_yourself' }, 400);
    await env.DB.prepare('UPDATE wd_keys SET revoked = 1 WHERE id = ? AND wed = ?').bind(mm[1], me.wed).run();
    return json({ ok: true });
  }

  return json({ ok: false, error: 'not_found' }, 404);
}
