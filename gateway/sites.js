/*
  Wedding Website Builder — multi-couple ("tenant") API for the Harusi gateway.

  Every wedding website is a "site". A site owns its own content (draft and published),
  personal invitation links, RSVPs, guest wishes, media files, analytics and an event feed
  for the Harusi app. Nothing is shared between sites: every query below is scoped by site_id,
  and the site is always looked up from the URL, never from data the client sends.

  Who can do what
    JRarts (platform admin) ... X-App-Token: APP_TOKEN   create, list, delete sites, reset a site's key, and everything a couple can do
    Couple (site editor) ....... X-Site-Key: <site key>   edit, publish and manage only their own site
    Guests (public) ............ nothing                  read a published site, open their own link, RSVP, leave a wish
  A site key is 32 random bytes, shown once when it is created or reset; only its SHA-256 hash is stored.

  Admin
    GET    /sites                       list sites
    POST   /sites                       {name, slug}            -> {site, key}
    DELETE /sites/<id>                  {confirm: <slug>}       deletes the site, its links, RSVPs, wishes, stats and media
    POST   /sites/<id>/key                                      -> {key}  (old key stops working)
  Editor (admin or the site's key)
    GET    /s/<id>                      draft, settings, status
    PUT    /s/<id>/draft                {content, rev}          autosave; refuses a stale rev with 409
    POST   /s/<id>/publish              {at?}                   publish the draft now, or schedule it
    POST   /s/<id>/unpublish
    PUT    /s/<id>/settings             {slug, password, noindex, og}
    GET    /s/<id>/slug?slug=x          availability
    GET    /s/<id>/media                list + usage
    POST   /s/<id>/media?name=x         raw body, Content-Type image/* audio/* video/mp4|webm
    DELETE /s/<id>/media/<mid>
    PUT    /s/<id>/links                {links:[{token,guest,first,label,seats,functions,revoked}]}  upsert, max 3000
    GET    /s/<id>/stats                links with visits and RSVPs, views per day and language
    GET    /s/<id>/events?after=n       RSVP / visit / wish events for the Harusi app
    GET    /s/<id>/wishes               all wishes incl. hidden
    POST   /s/<id>/wishes/<wid>         {hidden}
  Public
    GET    /w/<slug>                    published content (X-Site-Pass when the site has a password, or ?k=<guest token>)
    GET    /w/<slug>/g/<token>          one guest's invitation: name, seats, invited functions, previous RSVP
    POST   /w/<slug>/g/<token>/rsvp     validated RSVP
    POST   /w/<slug>/view               {lang, token?}  counts a visit (privacy: daily-salted hash, no IP stored)
    GET    /w/<slug>/wishes             visible wishes
    POST   /w/<slug>/wishes             {name, message, website(honeypot)}
    GET    /m2/<site>/<mid>             a media file
    GET    /p/<slug>[/<token>]          share link: WhatsApp/Facebook preview tags, then opens the site
*/

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
const RESERVED = new Set(['admin', 'api', 'edit', 'editor', 'www', 'app', 'harusi', 'jrarts', 'login', 'new', 'site', 'sites', 'test']);
const TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;
const ID_RE = /^[a-z0-9]{12}$/;
const MID_RE = /^[a-f0-9]{32}$/;
const MEDIA_RULES = { image: { max: 6 << 20, types: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] }, audio: { max: 10 << 20, types: ['audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/wav'] }, video: { max: 20 << 20, types: ['video/mp4', 'video/webm'] } };
const SITE_QUOTA = 300 << 20;
const now = () => Date.now();
const rand = n => crypto.getRandomValues(new Uint8Array(n));
const b64u = b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
const newId = () => { const a = 'abcdefghijkmnpqrstuvwxyz23456789', r = rand(12); return [...r].map(x => a[x % a.length]).join(''); };
async function sha(t) { return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))); }
function same(a, b) { if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);
const dayOf = t => new Date(t + 3 * 3600e3).toISOString().slice(0, 10);   // East Africa time

let ready = false;
async function schema(env) {
  if (ready) return;
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS w_sites (id TEXT PRIMARY KEY, slug TEXT UNIQUE, name TEXT, key_hash TEXT, status TEXT, draft TEXT, rev INTEGER DEFAULT 0, published TEXT, pub_version INTEGER DEFAULT 0, publish_at INTEGER, pass_hash TEXT, noindex INTEGER DEFAULT 1, og TEXT, created INTEGER, updated INTEGER, published_at INTEGER)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS w_links (site_id TEXT, token TEXT, guest TEXT, first TEXT, label TEXT, seats INTEGER, functions TEXT, revoked INTEGER DEFAULT 0, created INTEGER, updated INTEGER, PRIMARY KEY (site_id, token))'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS w_rsvps (site_id TEXT, token TEXT, data TEXT, updated INTEGER, edits INTEGER DEFAULT 0, PRIMARY KEY (site_id, token))'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS w_opens (site_id TEXT, token TEXT, first INTEGER, last INTEGER, count INTEGER DEFAULT 0, PRIMARY KEY (site_id, token))'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS w_views (site_id TEXT, day TEXT, lang TEXT, n INTEGER DEFAULT 0, PRIMARY KEY (site_id, day, lang))'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS w_uniques (site_id TEXT, day TEXT, h TEXT, PRIMARY KEY (site_id, day, h))'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS w_wishes (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT, at INTEGER, name TEXT, message TEXT, who TEXT, hidden INTEGER DEFAULT 0)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS w_media (id TEXT PRIMARY KEY, site_id TEXT, kind TEXT, mime TEXT, size INTEGER, name TEXT, created INTEGER)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS w_events (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT, at INTEGER, kind TEXT, action TEXT, ref TEXT, msg TEXT, text TEXT)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS w_wishes_site ON w_wishes (site_id, id)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS w_media_site ON w_media (site_id)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS w_events_site ON w_events (site_id, id)')
  ]);
  ready = true;
}
const ev = (env, site, kind, action, ref, msg, text) => env.DB.prepare('INSERT INTO w_events (site_id, at, kind, action, ref, msg, text) VALUES (?,?,?,?,?,?,?)').bind(site, now(), kind, action, ref || '', msg || '', text || '').run();

/* a site's published content; a scheduled publish goes live on the first read after its time */
async function livePublic(env, slug) {
  const s = await env.DB.prepare('SELECT * FROM w_sites WHERE slug = ?').bind(slug).first();
  if (!s) return null;
  if (s.status === 'scheduled' && s.publish_at && s.publish_at <= now()) {
    await env.DB.prepare("UPDATE w_sites SET status = 'published', published = draft, pub_version = pub_version + 1, published_at = ?, publish_at = NULL WHERE id = ?").bind(now(), s.id).run();
    return await env.DB.prepare('SELECT * FROM w_sites WHERE id = ?').bind(s.id).first();
  }
  return s;
}
const isLive = s => s && s.status === 'published' && s.published;
const pubEvents = c => (c && Array.isArray(c.events) ? c.events : []).map(e => String(e && e.id || '')).filter(Boolean);

export async function sitesRoute(req, env, url, json, originOk) {
  const p = url.pathname;
  if (!/^\/(sites|s|w|m2|p)(\/|$)/.test(p)) return null;
  if (!env.DB) return json({ ok: false, error: 'database_missing' }, 503);
  await schema(env);
  const isAdmin = !!env.APP_TOKEN && same(req.headers.get('X-App-Token') || '', env.APP_TOKEN);
  let m;

  /* ---------- public: media and share previews (no origin check: opened by WhatsApp and browsers) ---------- */
  if ((m = p.match(/^\/m2\/([a-z0-9]{12})\/([a-f0-9]{32})$/)) && req.method === 'GET') {
    if (!env.MEDIA) return new Response('Not found', { status: 404 });
    const r = await env.MEDIA.getWithMetadata(`s/${m[1]}/${m[2]}`, { type: 'stream' });
    if (!r || !r.value) return new Response('Not found', { status: 404 });
    return new Response(r.value, { headers: { 'Content-Type': (r.metadata && r.metadata.mime) || 'application/octet-stream', 'Cache-Control': 'public, max-age=31536000, immutable', 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff' } });
  }
  if ((m = p.match(/^\/p\/([a-z0-9-]{3,40})(?:\/([A-Za-z0-9_-]{16,64}))?$/)) && req.method === 'GET') return preview(env, url, m[1], m[2]);

  /* ---------- public site API ---------- */
  if ((m = p.match(/^\/w\/([a-z0-9-]{3,40})(\/.*)?$/))) {
    if (!originOk) return json({ ok: false, error: 'origin_not_allowed' }, 403);
    const s = await livePublic(env, m[1]);
    if (!isLive(s)) return json({ ok: false, error: 'not_found' }, 404);
    const rest = m[2] || '';
    const token = url.searchParams.get('k') || '';
    let link = null;
    const g = rest.match(/^\/g\/([A-Za-z0-9_-]{16,64})(\/rsvp)?$/);
    const tk = g ? g[1] : (TOKEN_RE.test(token) ? token : '');
    if (tk) link = await env.DB.prepare('SELECT * FROM w_links WHERE site_id = ? AND token = ?').bind(s.id, tk).first();
    if (s.pass_hash && !(link && !link.revoked)) {
      const pass = req.headers.get('X-Site-Pass') || '';
      if (!pass || !same(await sha(s.id + '|' + pass), s.pass_hash)) return json({ ok: false, error: 'locked', locked: true, name: s.name }, 401);
    }
    const content = JSON.parse(s.published);
    if (rest === '' && req.method === 'GET') {
      delete content.private;
      return json({ ok: true, content, version: s.pub_version, updated: s.published_at, site: s.id, noindex: !!s.noindex });
    }
    if (g && !g[2] && req.method === 'GET') {
      if (!link) return json({ ok: false, error: 'not_found' }, 404);
      if (link.revoked) return json({ ok: false, error: 'revoked' }, 410);
      const r = await env.DB.prepare('SELECT data FROM w_rsvps WHERE site_id = ? AND token = ?').bind(s.id, tk).first();
      const t = now(), o = await env.DB.prepare('SELECT last FROM w_opens WHERE site_id = ? AND token = ?').bind(s.id, tk).first();
      if (!o || t - o.last > 30 * 60e3) {
        await env.DB.prepare('INSERT INTO w_opens (site_id, token, first, last, count) VALUES (?,?,?,?,1) ON CONFLICT(site_id, token) DO UPDATE SET last = excluded.last, count = count + 1').bind(s.id, tk, t, t).run();
        await ev(env, s.id, 'invite', 'visit', link.guest, tk, '');
      }
      const fns = JSON.parse(link.functions || '[]');
      return json({ ok: true, guest: { first: link.first, label: link.label, seats: link.seats, functions: fns.length ? fns : pubEvents(content) }, rsvp: r ? JSON.parse(r.data) : null, closed: deadlinePassed(content) });
    }
    if (g && g[2] && req.method === 'POST') { const [o, st] = await rsvp(env, s, link, content, await req.json().catch(() => ({}))); return json(o, st); }
    if (rest === '/view' && req.method === 'POST') {
      const b = await req.json().catch(() => ({})), day = dayOf(now()), lang = b.lang === 'en' ? 'en' : 'sw';
      await env.DB.prepare('INSERT INTO w_views (site_id, day, lang, n) VALUES (?,?,?,1) ON CONFLICT(site_id, day, lang) DO UPDATE SET n = n + 1').bind(s.id, day, lang).run();
      const ip = req.headers.get('CF-Connecting-IP') || '', ua = (req.headers.get('User-Agent') || '').slice(0, 120);
      if (ip) await env.DB.prepare('INSERT OR IGNORE INTO w_uniques (site_id, day, h) VALUES (?,?,?)').bind(s.id, day, (await sha(s.id + day + ip + ua)).slice(0, 20)).run();
      return json({ ok: true });
    }
    if (rest === '/wishes' && req.method === 'GET') {
      const r = await env.DB.prepare('SELECT id, at, name, message FROM w_wishes WHERE site_id = ? AND hidden = 0 ORDER BY id DESC LIMIT 200').bind(s.id).all();
      return json({ ok: true, wishes: r.results || [] });
    }
    if (rest === '/wishes' && req.method === 'POST') { const [o, st] = await wish(env, s, req, await req.json().catch(() => ({}))); return json(o, st); }
    return json({ ok: false, error: 'not_found' }, 404);
  }

  /* ---------- admin ---------- */
  if (p === '/sites' || p.startsWith('/sites/')) {
    if (!originOk) return json({ ok: false, error: 'origin_not_allowed' }, 403);
    if (!isAdmin) return json({ ok: false, error: 'unauthorized' }, 401);
    if (p === '/sites' && req.method === 'GET') {
      const r = await env.DB.prepare('SELECT id, slug, name, status, pub_version, updated, published_at, publish_at FROM w_sites ORDER BY updated DESC').all();
      return json({ ok: true, sites: r.results || [] });
    }
    if (p === '/sites' && req.method === 'POST') {
      const b = await req.json().catch(() => ({})), name = clean(b.name, 80), slug = clean(b.slug, 40).toLowerCase();
      if (name.length < 2) return json({ ok: false, error: 'name_required' }, 400);
      if (!SLUG_RE.test(slug) || RESERVED.has(slug)) return json({ ok: false, error: 'bad_slug' }, 400);
      if (await env.DB.prepare('SELECT 1 FROM w_sites WHERE slug = ?').bind(slug).first()) return json({ ok: false, error: 'slug_taken' }, 409);
      const id = newId(), key = b64u(rand(32)), t = now();
      await env.DB.prepare("INSERT INTO w_sites (id, slug, name, key_hash, status, draft, rev, created, updated, noindex) VALUES (?,?,?,?, 'draft', ?, 0, ?, ?, 1)").bind(id, slug, name, await sha(key), JSON.stringify(b.content && typeof b.content === 'object' ? b.content : {}), t, t).run();
      return json({ ok: true, site: { id, slug, name, status: 'draft' }, key });
    }
    if ((m = p.match(/^\/sites\/([a-z0-9]{12})\/key$/)) && req.method === 'POST') {
      const key = b64u(rand(32));
      const r = await env.DB.prepare('UPDATE w_sites SET key_hash = ?, updated = ? WHERE id = ?').bind(await sha(key), now(), m[1]).run();
      if (!r.meta || !r.meta.changes) return json({ ok: false, error: 'not_found' }, 404);
      return json({ ok: true, key });
    }
    if ((m = p.match(/^\/sites\/([a-z0-9]{12})$/)) && req.method === 'DELETE') {
      const b = await req.json().catch(() => ({}));
      const s = await env.DB.prepare('SELECT slug FROM w_sites WHERE id = ?').bind(m[1]).first();
      if (!s) return json({ ok: false, error: 'not_found' }, 404);
      if (b.confirm !== s.slug) return json({ ok: false, error: 'confirm_slug' }, 400);
      const media = await env.DB.prepare('SELECT id FROM w_media WHERE site_id = ?').bind(m[1]).all();
      if (env.MEDIA) for (const x of media.results || []) await env.MEDIA.delete(`s/${m[1]}/${x.id}`);
      await env.DB.batch(['w_links', 'w_rsvps', 'w_opens', 'w_views', 'w_uniques', 'w_wishes', 'w_media', 'w_events'].map(tb => env.DB.prepare(`DELETE FROM ${tb} WHERE site_id = ?`).bind(m[1])).concat([env.DB.prepare('DELETE FROM w_sites WHERE id = ?').bind(m[1])]));
      return json({ ok: true });
    }
    return json({ ok: false, error: 'not_found' }, 404);
  }

  /* ---------- editor ---------- */
  if ((m = p.match(/^\/s\/([a-z0-9]{12})(\/.*)?$/))) {
    if (!originOk) return json({ ok: false, error: 'origin_not_allowed' }, 403);
    const s = await env.DB.prepare('SELECT * FROM w_sites WHERE id = ?').bind(m[1]).first();
    const key = req.headers.get('X-Site-Key') || '';
    if (!s || !(isAdmin || (key && same(await sha(key), s.key_hash)))) return json({ ok: false, error: 'unauthorized' }, 401);
    const id = s.id, rest = m[2] || '', t = now();
    if (rest === '' && req.method === 'GET') {
      const live = await livePublic(env, s.slug);
      return json({ ok: true, site: { id, slug: s.slug, name: s.name, status: live.status, rev: s.rev, pub_version: live.pub_version, published_at: live.published_at, publish_at: live.publish_at, has_password: !!s.pass_hash, noindex: !!s.noindex, og: s.og ? JSON.parse(s.og) : {} }, draft: JSON.parse(s.draft || '{}'), dirty: s.draft !== live.published });
    }
    if (rest === '/draft' && req.method === 'PUT') {
      const raw = await req.text();
      if (raw.length > 700000) return json({ ok: false, error: 'too_large' }, 413);
      let b; try { b = JSON.parse(raw); } catch { return json({ ok: false, error: 'bad_json' }, 400); }
      if (!b.content || typeof b.content !== 'object' || Array.isArray(b.content)) return json({ ok: false, error: 'content_required' }, 400);
      if (Number(b.rev) !== s.rev && !b.force) return json({ ok: false, error: 'stale', rev: s.rev }, 409);
      const r = await env.DB.prepare('UPDATE w_sites SET draft = ?, rev = rev + 1, updated = ? WHERE id = ? AND rev = ?').bind(JSON.stringify(b.content), t, id, b.force ? s.rev : Number(b.rev)).run();
      if (!r.meta || !r.meta.changes) return json({ ok: false, error: 'stale' }, 409);
      return json({ ok: true, rev: s.rev + 1 });
    }
    if (rest === '/publish' && req.method === 'POST') {
      const b = await req.json().catch(() => ({}));
      const at = Number(b.at) || 0;
      if (at && at > t + 60e3) {
        await env.DB.prepare("UPDATE w_sites SET status = 'scheduled', publish_at = ?, updated = ? WHERE id = ?").bind(at, t, id).run();
        return json({ ok: true, status: 'scheduled', publish_at: at });
      }
      await env.DB.prepare("UPDATE w_sites SET status = 'published', published = draft, pub_version = pub_version + 1, published_at = ?, publish_at = NULL, updated = ? WHERE id = ?").bind(t, t, id).run();
      await ev(env, id, 'site', 'publish', '', '', 'v' + (s.pub_version + 1));
      return json({ ok: true, status: 'published', version: s.pub_version + 1, published_at: t });
    }
    if (rest === '/unpublish' && req.method === 'POST') {
      await env.DB.prepare("UPDATE w_sites SET status = 'unpublished', publish_at = NULL, updated = ? WHERE id = ?").bind(t, id).run();
      return json({ ok: true, status: 'unpublished' });
    }
    if (rest === '/slug' && req.method === 'GET') {
      const slug = clean(url.searchParams.get('slug'), 40).toLowerCase();
      if (!SLUG_RE.test(slug) || RESERVED.has(slug)) return json({ ok: true, available: false, reason: 'bad_slug' });
      const o = await env.DB.prepare('SELECT id FROM w_sites WHERE slug = ?').bind(slug).first();
      return json({ ok: true, available: !o || o.id === id });
    }
    if (rest === '/settings' && req.method === 'PUT') {
      const b = await req.json().catch(() => ({}));
      const sets = [], vals = [];
      if (b.name != null) { const n = clean(b.name, 80); if (n.length < 2) return json({ ok: false, error: 'name_required' }, 400); sets.push('name = ?'); vals.push(n); }
      if (b.slug != null) {
        const slug = clean(b.slug, 40).toLowerCase();
        if (!SLUG_RE.test(slug) || RESERVED.has(slug)) return json({ ok: false, error: 'bad_slug' }, 400);
        const o = await env.DB.prepare('SELECT id FROM w_sites WHERE slug = ?').bind(slug).first();
        if (o && o.id !== id) return json({ ok: false, error: 'slug_taken' }, 409);
        sets.push('slug = ?'); vals.push(slug);
      }
      if (b.password !== undefined) {
        if (b.password === null || b.password === '') { sets.push('pass_hash = NULL'); }
        else { const pw = String(b.password); if (pw.length < 4 || pw.length > 64) return json({ ok: false, error: 'bad_password' }, 400); sets.push('pass_hash = ?'); vals.push(await sha(id + '|' + pw)); }
      }
      if (b.noindex != null) { sets.push('noindex = ?'); vals.push(b.noindex ? 1 : 0); }
      if (b.og != null) { const og = { title: clean(b.og.title, 90), desc: clean(b.og.desc, 200), image: MID_RE.test(b.og.image || '') ? b.og.image : '' }; sets.push('og = ?'); vals.push(JSON.stringify(og)); }
      if (!sets.length) return json({ ok: true });
      await env.DB.prepare(`UPDATE w_sites SET ${sets.join(', ')}, updated = ? WHERE id = ?`).bind(...vals, t, id).run();
      return json({ ok: true });
    }
    if (rest === '/media' && req.method === 'GET') {
      const r = await env.DB.prepare('SELECT id, kind, mime, size, name, created FROM w_media WHERE site_id = ? ORDER BY created DESC').bind(id).all();
      const used = (r.results || []).reduce((a, x) => a + (x.size || 0), 0);
      return json({ ok: true, media: r.results || [], used, quota: SITE_QUOTA });
    }
    if (rest === '/media' && req.method === 'POST') {
      if (!env.MEDIA) return json({ ok: false, error: 'media_storage_missing' }, 503);
      const mime = (req.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
      const kind = Object.keys(MEDIA_RULES).find(k => MEDIA_RULES[k].types.includes(mime));
      if (!kind) return json({ ok: false, error: 'bad_type' }, 415);
      const body = await req.arrayBuffer();
      if (!body.byteLength) return json({ ok: false, error: 'empty' }, 400);
      if (body.byteLength > MEDIA_RULES[kind].max) return json({ ok: false, error: 'too_large', max: MEDIA_RULES[kind].max }, 413);
      const u = await env.DB.prepare('SELECT COALESCE(SUM(size),0) AS n FROM w_media WHERE site_id = ?').bind(id).first();
      if ((u.n || 0) + body.byteLength > SITE_QUOTA) return json({ ok: false, error: 'quota_full', used: u.n, quota: SITE_QUOTA }, 413);
      const mid = hex(rand(16));
      await env.MEDIA.put(`s/${id}/${mid}`, body, { metadata: { mime } });
      await env.DB.prepare('INSERT INTO w_media (id, site_id, kind, mime, size, name, created) VALUES (?,?,?,?,?,?,?)').bind(mid, id, kind, mime, body.byteLength, clean(url.searchParams.get('name'), 120), t).run();
      return json({ ok: true, id: mid, kind, size: body.byteLength, url: `/m2/${id}/${mid}` });
    }
    if ((m = rest.match(/^\/media\/([a-f0-9]{32})$/)) && req.method === 'DELETE') {
      const r = await env.DB.prepare('DELETE FROM w_media WHERE site_id = ? AND id = ?').bind(id, m[1]).run();
      if (r.meta && r.meta.changes && env.MEDIA) await env.MEDIA.delete(`s/${id}/${m[1]}`);
      return json({ ok: true });
    }
    if (rest === '/links' && req.method === 'PUT') {
      const b = await req.json().catch(() => ({}));
      const links = Array.isArray(b.links) ? b.links : [];
      if (links.length > 3000) return json({ ok: false, error: 'too_many' }, 400);
      for (const l of links) if (!TOKEN_RE.test(l.token || '')) return json({ ok: false, error: 'bad_token' }, 400);
      const stmts = links.map(l => env.DB.prepare('INSERT INTO w_links (site_id, token, guest, first, label, seats, functions, revoked, created, updated) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(site_id, token) DO UPDATE SET guest = excluded.guest, first = excluded.first, label = excluded.label, seats = excluded.seats, functions = excluded.functions, revoked = excluded.revoked, updated = excluded.updated')
        .bind(id, l.token, clean(l.guest, 64), clean(l.first, 40), clean(l.label, 60), Math.max(1, Math.min(50, parseInt(l.seats, 10) || 1)), JSON.stringify((Array.isArray(l.functions) ? l.functions : []).map(f => clean(f, 40)).slice(0, 20)), l.revoked ? 1 : 0, t, t));
      for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
      return json({ ok: true, count: links.length });
    }
    if (rest === '/stats' && req.method === 'GET') {
      const L = await env.DB.prepare('SELECT l.token, l.guest, l.first, l.label, l.seats, l.revoked, o.count AS opens, o.last AS last_open, r.data AS rsvp FROM w_links l LEFT JOIN w_opens o ON o.site_id = l.site_id AND o.token = l.token LEFT JOIN w_rsvps r ON r.site_id = l.site_id AND r.token = l.token WHERE l.site_id = ?').bind(id).all();
      const V = await env.DB.prepare('SELECT day, lang, n FROM w_views WHERE site_id = ? ORDER BY day DESC LIMIT 180').bind(id).all();
      const U = await env.DB.prepare('SELECT day, COUNT(*) AS n FROM w_uniques WHERE site_id = ? GROUP BY day ORDER BY day DESC LIMIT 90').bind(id).all();
      const W = await env.DB.prepare('SELECT COUNT(*) AS n FROM w_wishes WHERE site_id = ? AND hidden = 0').bind(id).first();
      return json({ ok: true, links: (L.results || []).map(x => ({ ...x, rsvp: x.rsvp ? JSON.parse(x.rsvp) : null })), views: V.results || [], uniques: U.results || [], wishes: W ? W.n : 0 });
    }
    if (rest === '/events' && req.method === 'GET') {
      const after = Number(url.searchParams.get('after')) || 0;
      const r = await env.DB.prepare('SELECT id, at, kind, action, ref, msg, text FROM w_events WHERE site_id = ? AND id > ? ORDER BY id LIMIT 200').bind(id, after).all();
      return json({ ok: true, events: r.results || [] });
    }
    if (rest === '/wishes' && req.method === 'GET') {
      const r = await env.DB.prepare('SELECT id, at, name, message, hidden FROM w_wishes WHERE site_id = ? ORDER BY id DESC LIMIT 500').bind(id).all();
      return json({ ok: true, wishes: r.results || [] });
    }
    if ((m = rest.match(/^\/wishes\/(\d+)$/)) && req.method === 'POST') {
      const b = await req.json().catch(() => ({}));
      await env.DB.prepare('UPDATE w_wishes SET hidden = ? WHERE site_id = ? AND id = ?').bind(b.hidden ? 1 : 0, id, Number(m[1])).run();
      return json({ ok: true });
    }
    return json({ ok: false, error: 'not_found' }, 404);
  }
  return json({ ok: false, error: 'not_found' }, 404);
}

function deadlinePassed(c) {
  const d = c && c.rsvp && c.rsvp.deadline;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return false;
  return now() > Date.parse(d + 'T23:59:59+03:00');
}

async function rsvp(env, s, link, content, b) {
  if (!link) return [{ ok: false, error: 'not_found' }, 404];
  if (link.revoked) return [{ ok: false, error: 'revoked' }, 410];
  if (deadlinePassed(content)) return [{ ok: false, error: 'closed' }, 403];
  const all = pubEvents(content), mine = JSON.parse(link.functions || '[]'), allowed = mine.length ? mine.filter(f => all.includes(f)) : all;
  const rs = Array.isArray(b.responses) ? b.responses : [];
  if (!rs.length) return [{ ok: false, error: 'empty' }, 400];
  const seen = new Set(), out = [];
  for (const r of rs) {
    const fn = String(r && r.fn || '');
    if (!all.includes(fn)) return [{ ok: false, error: 'unknown_function' }, 400];
    if (!allowed.includes(fn)) return [{ ok: false, error: 'not_invited' }, 403];
    if (seen.has(fn)) return [{ ok: false, error: 'duplicate_function' }, 400];
    seen.add(fn);
    const attending = !!r.attending, count = attending ? parseInt(r.count, 10) : 0;
    if (attending && !(count >= 1 && count <= link.seats)) return [{ ok: false, error: 'seats', seats: link.seats }, 400];
    out.push({ fn, attending, count });
  }
  const names = (Array.isArray(b.companions) ? b.companions : []).map(n => clean(n, 60)).filter(Boolean).slice(0, Math.max(0, link.seats - 1));
  const data = { responses: out, companions: names, diet: clean(b.diet, 80), requests: clean(b.requests, 300), message: clean(b.message, 500), lang: b.lang === 'en' ? 'en' : 'sw', at: now() };
  const prev = await env.DB.prepare('SELECT edits FROM w_rsvps WHERE site_id = ? AND token = ?').bind(s.id, link.token).first();
  if (prev && prev.edits >= 30) return [{ ok: false, error: 'too_many_edits' }, 429];
  await env.DB.prepare('INSERT INTO w_rsvps (site_id, token, data, updated, edits) VALUES (?,?,?,?,1) ON CONFLICT(site_id, token) DO UPDATE SET data = excluded.data, updated = excluded.updated, edits = edits + 1').bind(s.id, link.token, JSON.stringify(data), data.at).run();
  await ev(env, s.id, 'invite', 'rsvp', link.guest, link.token, JSON.stringify(data));
  return [{ ok: true, rsvp: data, updated: !!prev }, 200];
}

async function wish(env, s, req, b) {
  if (b.website) return [{ ok: true }, 200];
  const name = clean(b.name, 60), message = clean(b.message, 600);
  if (name.length < 2) return [{ ok: false, error: 'name_required' }, 400];
  if (message.length < 2) return [{ ok: false, error: 'message_required' }, 400];
  if (/https?:\/\/|www\./i.test(name + message)) return [{ ok: false, error: 'no_links' }, 400];
  const ip = req.headers.get('CF-Connecting-IP') || '', who = ip ? (await sha('w|' + s.id + '|' + ip)).slice(0, 32) : '';
  if (who) { const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM w_wishes WHERE site_id = ? AND who = ? AND at > ?').bind(s.id, who, now() - 3600e3).first(); if (c && c.n >= 5) return [{ ok: false, error: 'too_many' }, 429]; }
  if (await env.DB.prepare('SELECT id FROM w_wishes WHERE site_id = ? AND name = ? AND message = ?').bind(s.id, name, message).first()) return [{ ok: true }, 200];
  await env.DB.prepare('INSERT INTO w_wishes (site_id, at, name, message, who) VALUES (?,?,?,?,?)').bind(s.id, now(), name, message, who).run();
  await ev(env, s.id, 'wish', 'new', '', '', JSON.stringify({ name, message }));
  return [{ ok: true }, 200];
}

const escH = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function preview(env, url, slug, token) {
  const base = (env.SITE_PAGE_URL || 'https://charlievoice14.github.io/harusi/w/').replace(/\/?$/, '/');
  const dest = `${base}?s=${encodeURIComponent(slug)}${token ? '&k=' + encodeURIComponent(token) : ''}`;
  const s = await livePublic(env, slug);
  let title = 'Wedding · Harusi', desc = '', img = '';
  if (isLive(s)) {
    const c = JSON.parse(s.published), og = s.og ? JSON.parse(s.og) : {};
    const names = [c.n1, c.n2].filter(Boolean).join(' & ');
    title = og.title || (names ? `${names} · Harusi` : s.name);
    desc = og.desc || '';
    if (token && !s.pass_hash) {
      const l = await env.DB.prepare('SELECT first, label, revoked FROM w_links WHERE site_id = ? AND token = ?').bind(s.id, token).first();
      if (l && !l.revoked) desc = `${l.label || l.first}, ${desc ? desc.charAt(0).toLowerCase() + desc.slice(1) : 'you are invited'}`;
    }
    const im = og.image || (c.hero && c.hero.photo) || '';
    if (/^[a-f0-9]{32}$/.test(im) && !s.pass_hash) img = `${url.origin}/m2/${s.id}/${im}`;
  }
  const robots = !s || s.noindex ? '<meta name="robots" content="noindex">' : '';
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escH(title)}</title>${robots}<meta property="og:type" content="website"><meta property="og:title" content="${escH(title)}"><meta property="og:description" content="${escH(desc)}">${img ? `<meta property="og:image" content="${escH(img)}"><meta name="twitter:card" content="summary_large_image">` : ''}<meta http-equiv="refresh" content="0;url=${escH(dest)}"></head><body><script>location.replace(${JSON.stringify(dest)})</script><a href="${escH(dest)}">Open</a></body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=120' } });
}
