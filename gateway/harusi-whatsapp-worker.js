/*
  Harusi WhatsApp gateway — Cloudflare Worker + D1 database (free plans are enough)

  What it does
  - Sends Harusi's WhatsApp messages (approved templates with tap-to-reply buttons).
  - Receives replies from WhatsApp (webhook), answers with a smart follow-up
    (e.g. "How many people?" after an RSVP yes), and keeps them in an inbox
    that the Harusi app collects.
  - Your Meta keys stay here, never inside the app.

  Bindings (Worker > Settings > Bindings)
    DB               D1 database (create one called harusi-wa)

  Variables and Secrets (Worker > Settings > Variables and Secrets)
    WA_TOKEN         (Secret) permanent System User access token from Meta
    WA_PHONE_ID      (Text)   Phone number ID (WhatsApp > API Setup)
    WA_WABA_ID       (Text)   WhatsApp Business Account ID (WhatsApp > API Setup)
    WA_APP_SECRET    (Secret) Meta app secret (App settings > Basic)
    WA_VERIFY_TOKEN  (Secret) any word you invent; type the same one into Meta's webhook setup
    APP_TOKEN        (Secret) a long password you invent; type the same one into Harusi > Settings
    ALLOWED_ORIGIN   (Text)   https://charlievoice14.github.io
    REPLY_LANG       (Text)   sw (Kiswahili, default) or en — language of automatic follow-up replies
    GRAPH_VERSION    (Text)   optional, default v23.0
    INVITE_PAGE_URL  (Text)   optional, default https://charlievoice14.github.io/harusi/i/

  Digital invitations (also in this worker)
    MEDIA            KV namespace binding for invitation photos and music
    GET  /i/<token>             share link: rich WhatsApp preview, then opens the invitation page
    GET  /inv/<token>           invitation data for one guest (public, token-scoped)
    POST /inv/<token>/rsvp      guest RSVP, validated against seats, functions and deadline
    GET  /m/<id>                photo or music file
    POST /inv/publish           (app) publish design and guest links
    POST /inv/media             (app) upload a photo or music file
    GET  /inv/stats             (app) visits and RSVPs per link
    GET  /gb                    couple website guestbook: latest visible wishes (public)
    POST /gb                    leave a wish {name, message} (public, origin-checked, rate-limited)
    POST /gb/hide               (app) hide or show a wish {id, hidden}
    GET  /gb/all                (app) every wish, hidden ones included, for moderation
    GET  /site                  couple website content (public)
    POST /site/save             (app) publish couple website content {content}

  Wedding Website Builder (many couples, one site each): routes /sites, /s, /w, /m2, /p — documented in sites.js
    SITE_PAGE_URL    (Text)   optional, default https://charlievoice14.github.io/harusi/w/
*/

const KINDS = new Set(['rsvp', 'contribution', 'meeting', 'task', 'announce', 'dayinfo', 'vendor']);

const T = {
  sw: {
    partyQ: 'Asante! 🎉 Mtakuwa watu wangapi (pamoja na wewe)?',
    partyBtn: 'Chagua idadi',
    partyRow: n => (n === 1 ? 'Mimi peke yangu' : `Watu ${n}`),
    partyOk: 'Tumepokea. Karibu sana! Tutakutumia maelekezo karibu na siku ya harusi. 💐',
    rsvpNo: 'Asante kwa kutujulisha. Tutakukosa! 🙏',
    rsvpMaybe: 'Sawa. Tutakukumbusha tena baadaye.',
    paidQ: 'Asante sana! 🙏 Tafadhali tuma namba ya muamala (mfano QK7H2LM9XP) ili kamati ya fedha ithibitishe.',
    refOk: 'Tumepokea, asante! Kamati ya fedha itathibitisha malipo yako.',
    whenQ: 'Sawa. Unatarajia kulipa lini?',
    when: [['week', 'Wiki hii'], ['next', 'Wiki ijayo'], ['month', 'Mwisho wa mwezi']],
    whenOk: 'Asante, tumezingatia. 🙏',
    callOk: 'Sawa, mtu wa kamati atakupigia hivi karibuni.',
    meetYes: 'Asante, tutaonana! 👍',
    meetNo: 'Sawa, asante kwa kutujulisha.',
    done: 'Kazi nzuri! ✅ Tumesasisha.',
    progress: 'Asante kwa taarifa. 👍',
    helpQ: 'Tueleze unahitaji msaada gani. Andika hapa.',
    noteOk: 'Tumepokea. Mratibu atakujibu hivi punde.',
    ok: 'Asante! 👍',
    questionQ: 'Andika swali lako hapa.',
    confirm: 'Asante kwa kuthibitisha! 🤝',
    vcall: 'Sawa, mratibu atakupigia hivi karibuni.'
  },
  en: {
    partyQ: 'Thank you! 🎉 How many people are coming, including you?',
    partyBtn: 'Choose number',
    partyRow: n => (n === 1 ? 'Just me' : `${n} people`),
    partyOk: 'Got it. You are most welcome! We will send directions closer to the wedding day. 💐',
    rsvpNo: 'Thank you for letting us know. You will be missed! 🙏',
    rsvpMaybe: 'No problem. We will check with you again later.',
    paidQ: 'Thank you! 🙏 Please send the transaction ID (for example QK7H2LM9XP) so the finance team can confirm it.',
    refOk: 'Received, thank you! The finance team will confirm your payment.',
    whenQ: 'No problem. When do you expect to pay?',
    when: [['week', 'This week'], ['next', 'Next week'], ['month', 'End of the month']],
    whenOk: 'Thank you, noted. 🙏',
    callOk: 'Sure, someone from the committee will call you soon.',
    meetYes: 'Thank you, see you there! 👍',
    meetNo: 'Okay, thank you for letting us know.',
    done: 'Great work! ✅ Updated.',
    progress: 'Thanks for the update. 👍',
    helpQ: 'Tell us what help you need. Type it here.',
    noteOk: 'Received. The coordinator will reply shortly.',
    ok: 'Thank you! 👍',
    questionQ: 'Type your question here.',
    confirm: 'Thank you for confirming! 🤝',
    vcall: 'Sure, the coordinator will call you soon.'
  }
};

// Typed replies ("1", "ndiyo", "yes"...) mapped to button actions
const WORDS = {
  yes: ['ndiyo', 'ndio', 'yes', 'nitakuja', 'nitahudhuria', 'nipo', 'i will attend'],
  no: ['hapana', 'no', 'sitaweza', 'siwezi', 'sitakuja', 'sitaweza kuja'],
  maybe: ['labda', 'bado', 'maybe', 'bado sijajua', 'not sure'],
  paid: ['nimelipa', 'paid', 'i have paid', 'nimeshalipa'],
  later: ['nitalipa', 'later', 'nitalipa baadaye'],
  call: ['nipigie', 'call me', 'nipigie simu'],
  done: ['nimemaliza', 'done', 'imekamilika'],
  progress: ['inaendelea', 'in progress'],
  help: ['msaada', 'help', 'nahitaji msaada'],
  ok: ['nimepokea', 'received', 'ok', 'sawa'],
  question: ['swali', 'nina swali', 'question'],
  confirm: ['nimethibitisha', 'confirmed', 'confirm', 'imethibitishwa']
};

let schemaReady = false;

import { sitesRoute } from './sites.js';
import { syncRoute } from './sync.js';

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const origin = req.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGIN || '').split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean);
    const originOk = !origin || !allowed.length || allowed.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': origin && originOk ? origin : (allowed[0] || '*'),
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-App-Token, X-Site-Key, X-Site-Pass, X-Wed-Key',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin'
    };
    const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (url.pathname === '/' && req.method === 'GET') return json({ ok: true, service: 'Harusi WhatsApp gateway' });

    // ---- Shared wedding sync for the app: see sync.js ----
    try { const yr = await syncRoute(req, env, url, json, originOk); if (yr) return yr; }
    catch (e) { console.log('sync error', e && e.stack || e); return json({ ok: false, error: 'server_error' }, 500); }

    // ---- Wedding Website Builder (multi-couple): see sites.js ----
    try { const sr = await sitesRoute(req, env, url, json, originOk); if (sr) return sr; }
    catch (e) { console.log('sites error', e && e.stack || e); return json({ ok: false, error: 'server_error' }, 500); }

    // ---- Digital invitations: public, token-scoped ----
    if (url.pathname.startsWith('/m/') && req.method === 'GET') return serveMedia(env, url.pathname.slice(3));
    if (url.pathname.startsWith('/i/') && req.method === 'GET') { if (env.DB) await schema(env); return invitePreview(env, url); }
    const im = url.pathname.match(/^\/inv\/([A-Za-z0-9_-]{16,64})(\/rsvp)?$/);
    if (im) {
      if (!originOk) return json({ ok: false, error: 'origin_not_allowed' }, 403);
      if (!env.DB) return json({ ok: false, error: 'unavailable' }, 503);
      await schema(env);
      try {
        if (!im[2] && req.method === 'GET') { const [o, st] = await invGet(env, im[1], url.searchParams.get('nv') === '1'); return json(o, st); }
        if (im[2] && req.method === 'POST') { const [o, st] = await invRsvp(env, im[1], await req.json().catch(() => ({}))); return json(o, st); }
      } catch (e) { console.log('invite error', e && e.stack || e); return json({ ok: false, error: 'server_error' }, 500); }
      return json({ ok: false, error: 'method_not_allowed' }, 405);
    }

    // ---- Couple website content (public read) ----
    if (url.pathname === '/site' && req.method === 'GET') {
      if (!originOk) return json({ ok: false, error: 'origin_not_allowed' }, 403);
      if (!env.DB) return json({ ok: false, error: 'unavailable' }, 503);
      await schema(env);
      const row = await env.DB.prepare('SELECT content, version, updated FROM site WHERE id = ?').bind('main').first();
      return json({ ok: true, content: row ? JSON.parse(row.content) : null, version: row ? row.version : 0, updated: row ? row.updated : 0 });
    }

    // ---- Couple website guestbook (public) ----
    if (url.pathname === '/gb' && (req.method === 'GET' || req.method === 'POST')) {
      if (!originOk) return json({ ok: false, error: 'origin_not_allowed' }, 403);
      if (!env.DB) return json({ ok: false, error: 'unavailable' }, 503);
      await schema(env);
      try {
        if (req.method === 'GET') return json(await gbList(env));
        const [o, st] = await gbAdd(env, req, await req.json().catch(() => ({}))); return json(o, st);
      } catch (e) { console.log('guestbook error', e && e.stack || e); return json({ ok: false, error: 'server_error' }, 500); }
    }

    // ---- Meta webhook (no app token; protected by Meta's signature) ----
    if (url.pathname === '/webhook') {
      if (req.method === 'GET') {
        const ok = url.searchParams.get('hub.mode') === 'subscribe' && env.WA_VERIFY_TOKEN && url.searchParams.get('hub.verify_token') === env.WA_VERIFY_TOKEN;
        return ok ? new Response(url.searchParams.get('hub.challenge') || '', { status: 200 }) : new Response('Forbidden', { status: 403 });
      }
      if (req.method === 'POST') {
        const raw = await req.arrayBuffer();
        if (!(await validSignature(env, raw, req.headers.get('X-Hub-Signature-256')))) return new Response('Bad signature', { status: 401 });
        if (!env.DB) return new Response('No database', { status: 500 });
        await schema(env);
        let body = {};
        try { body = JSON.parse(new TextDecoder().decode(raw)); } catch { return new Response('ok'); }
        try { await handleWebhook(env, body); } catch (e) { console.log('webhook error', e && e.stack || e); }
        return new Response('ok');
      }
      return new Response('Method not allowed', { status: 405 });
    }

    // ---- App endpoints ----
    if (!originOk) return json({ ok: false, error: 'This app address is not allowed (check ALLOWED_ORIGIN).' }, 403);
    if (!env.APP_TOKEN || req.headers.get('X-App-Token') !== env.APP_TOKEN) return json({ ok: false, error: 'Wrong app token.' }, 401);
    if (!env.DB) return json({ ok: false, error: 'The D1 database binding (DB) is missing on the gateway.' }, 500);
    await schema(env);

    try {
      // invitation admin (no WhatsApp keys needed)
      if (url.pathname === '/inv/publish' && req.method === 'POST') { const [o, st] = await invPublish(env, await req.json()); return json(o, st); }
      if (url.pathname === '/inv/media' && req.method === 'POST') { const [o, st] = await invMedia(env, req, url); return json(o, st); }
      if (url.pathname === '/site/save' && req.method === 'POST') { const [o, st] = await siteSave(env, await req.text()); return json(o, st); }
      if (url.pathname === '/gb/all' && req.method === 'GET') { const r = await env.DB.prepare('SELECT id, at, name, message, hidden FROM guestbook ORDER BY id DESC LIMIT 500').all(); return json({ ok: true, wishes: r.results || [] }); }
      if (url.pathname === '/gb/hide' && req.method === 'POST') { const b = await req.json().catch(() => ({})); await env.DB.prepare('UPDATE guestbook SET hidden = ? WHERE id = ?').bind(b.hidden ? 1 : 0, Number(b.id) || 0).run(); return json({ ok: true }); }
      if (url.pathname === '/inv/stats' && req.method === 'GET') return json(await invStats(env, url.searchParams.get('event') || 'main'));
      if (url.pathname === '/inbox' && req.method === 'GET') return json(await inbox(env, +(url.searchParams.get('after') || 0)));
      if (!env.WA_TOKEN || !env.WA_PHONE_ID) return json({ ok: false, error: 'WA_TOKEN or WA_PHONE_ID is missing on the gateway.' }, 500);
      if (url.pathname === '/send' && req.method === 'POST') return json(await sendTemplates(env, await req.json()));
      if (url.pathname === '/reply' && req.method === 'POST') return json(await sendReply(env, await req.json()));
      if (url.pathname === '/status' && req.method === 'GET') return json(await status(env));
      if (url.pathname === '/templates' && req.method === 'POST') return json(await createTemplates(env, await req.json()));
    } catch (e) {
      return json({ ok: false, error: String(e && e.message || e) }, 500);
    }
    return json({ ok: false, error: 'Not found.' }, 404);
  }
};

/* ---------------- helpers ---------------- */
const gv = env => env.GRAPH_VERSION || 'v23.0';
const now = () => Date.now();
const clean = t => String(t ?? '').replace(/[\r\n\t]+/g, ' · ').replace(/ {4,}/g, '   ').trim().slice(0, 700) || '-';
const lang = (env, l) => (l === 'en' || l === 'sw' ? l : (env.REPLY_LANG === 'en' ? 'en' : 'sw'));

async function graph(env, path, body, method) {
  const r = await fetch(`https://graph.facebook.com/${gv(env)}/${path}`, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { Authorization: `Bearer ${env.WA_TOKEN}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, j };
}
const errText = j => {
  const e = j && j.error;
  if (!e) return 'Unknown WhatsApp error';
  const d = e.error_data && e.error_data.details;
  return (d || e.message || 'WhatsApp error') + (e.code ? ` (code ${e.code})` : '');
};

async function validSignature(env, raw, header) {
  if (!env.WA_APP_SECRET || !header) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.WA_APP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, raw));
  const expected = 'sha256=' + [...sig].map(b => b.toString(16).padStart(2, '0')).join('');
  if (expected.length !== header.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ header.charCodeAt(i);
  return diff === 0;
}

async function schema(env) {
  if (schemaReady) return;
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, phone TEXT, name TEXT, kind TEXT, action TEXT, ref TEXT, msg TEXT, text TEXT, wamid TEXT, error TEXT)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS ctx (phone TEXT PRIMARY KEY, kind TEXT, ref TEXT, msg TEXT, buttons TEXT, state TEXT, lang TEXT, at INTEGER)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS seen (wamid TEXT PRIMARY KEY, at INTEGER)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS invitations (event_id TEXT PRIMARY KEY, content TEXT, version INTEGER, updated INTEGER)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS invite_links (token TEXT PRIMARY KEY, event_id TEXT, guest_ref TEXT, first TEXT, label TEXT, seats INTEGER, functions TEXT, revoked INTEGER DEFAULT 0, created INTEGER, updated INTEGER)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS rsvps (token TEXT PRIMARY KEY, data TEXT, updated INTEGER, edits INTEGER DEFAULT 0)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS visits (token TEXT PRIMARY KEY, first INTEGER, last INTEGER, count INTEGER DEFAULT 0)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS site (id TEXT PRIMARY KEY, content TEXT, version INTEGER, updated INTEGER)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS guestbook (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, name TEXT, message TEXT, who TEXT, hidden INTEGER DEFAULT 0)')
  ]);
  schemaReady = true;
}

const addEvent = (env, e) => env.DB.prepare('INSERT INTO events (at, phone, name, kind, action, ref, msg, text, wamid, error) VALUES (?,?,?,?,?,?,?,?,?,?)')
  .bind(now(), e.phone || '', e.name || '', e.kind || '', e.action || '', e.ref || '', e.msg || '', e.text || '', e.wamid || '', e.error || '').run();

const getCtx = async (env, phone) => env.DB.prepare('SELECT * FROM ctx WHERE phone = ?').bind(phone).first();
const setCtx = (env, phone, c) => env.DB.prepare('INSERT INTO ctx (phone, kind, ref, msg, buttons, state, lang, at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(phone) DO UPDATE SET kind=excluded.kind, ref=excluded.ref, msg=excluded.msg, buttons=excluded.buttons, state=excluded.state, lang=excluded.lang, at=excluded.at')
  .bind(phone, c.kind || '', c.ref || '', c.msg || '', JSON.stringify(c.buttons || []), c.state || null, c.lang || '', now());
const updCtx = (env, phone, fields) => {
  const keys = Object.keys(fields);
  return env.DB.prepare(`UPDATE ctx SET ${keys.map(k => `${k} = ?`).join(', ')}, at = ? WHERE phone = ?`)
    .bind(...keys.map(k => (k === 'buttons' ? JSON.stringify(fields[k]) : fields[k])), now(), phone).run();
};

/* ---------------- sending ---------------- */
async function sendTemplates(env, body) {
  const list = (Array.isArray(body.messages) ? body.messages : []).slice(0, 25); // stay within the free plan's request limit
  const results = [], ctxRows = [];
  for (const m of list) {
    const to = String(m.to || '').replace(/\D/g, '');
    if (!/^\d{10,15}$/.test(to)) { results.push({ ok: false, error: 'Invalid phone number' }); continue; }
    const components = [{ type: 'body', parameters: (m.params || []).map(p => ({ type: 'text', text: clean(p) })) }];
    (m.buttons || []).forEach((p, i) => components.push({ type: 'button', sub_type: 'quick_reply', index: String(i), parameters: [{ type: 'payload', payload: String(p).slice(0, 250) }] }));
    const { ok, j } = await graph(env, `${env.WA_PHONE_ID}/messages`, {
      messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'template',
      template: { name: m.template, language: { code: m.lang || 'sw' }, components }
    });
    if (ok && j.messages && j.messages[0]) {
      results.push({ ok: true, id: j.messages[0].id });
      ctxRows.push(setCtx(env, to, { kind: m.kind, ref: m.ref, msg: m.msg, buttons: m.buttons, state: null, lang: m.lang }));
    } else results.push({ ok: false, error: errText(j) });
  }
  if (ctxRows.length) await env.DB.batch(ctxRows);
  return { ok: results.some(r => r.ok), results };
}

async function sendReply(env, body) {
  const to = String(body.to || '').replace(/\D/g, '');
  const text = String(body.text || '').trim().slice(0, 4000);
  if (!/^\d{10,15}$/.test(to) || !text) return { ok: false, error: 'Phone number and text are required.' };
  const { ok, j } = await graph(env, `${env.WA_PHONE_ID}/messages`, { messaging_product: 'whatsapp', to, type: 'text', text: { body: text, preview_url: true } });
  if (ok) return { ok: true, id: j.messages && j.messages[0] && j.messages[0].id };
  const code = j.error && j.error.code;
  return { ok: false, error: code === 131047 ? 'More than 24 hours have passed since their last message, so WhatsApp only allows a template. Send them an Announcement instead.' : errText(j) };
}

const sendText = (env, to, text) => graph(env, `${env.WA_PHONE_ID}/messages`, { messaging_product: 'whatsapp', to, type: 'text', text: { body: text } });
async function sendButtons(env, to, text, buttons) { // buttons: [[id, title]] max 3
  return graph(env, `${env.WA_PHONE_ID}/messages`, {
    messaging_product: 'whatsapp', to, type: 'interactive',
    interactive: { type: 'button', body: { text }, action: { buttons: buttons.slice(0, 3).map(([id, title]) => ({ type: 'reply', reply: { id, title: title.slice(0, 20) } })) } }
  });
}
async function sendList(env, to, text, button, rows) { // rows: [[id, title]] max 10
  return graph(env, `${env.WA_PHONE_ID}/messages`, {
    messaging_product: 'whatsapp', to, type: 'interactive',
    interactive: { type: 'list', body: { text }, action: { button: button.slice(0, 20), sections: [{ title: button.slice(0, 24), rows: rows.slice(0, 10).map(([id, title]) => ({ id, title: title.slice(0, 24) })) }] } }
  });
}

/* ---------------- receiving ---------------- */
async function handleWebhook(env, body) {
  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      const v = change.value || {};
      const names = {};
      (v.contacts || []).forEach(c => { names[c.wa_id] = (c.profile && c.profile.name) || ''; });
      for (const st of v.statuses || []) {
        const er = st.errors && st.errors[0];
        await addEvent(env, { kind: 'status', action: st.status, wamid: st.id, phone: st.recipient_id, error: er ? ((er.error_data && er.error_data.details) || er.title || er.message || '') : '' });
      }
      for (const msg of v.messages || []) {
        const r = await env.DB.prepare('INSERT OR IGNORE INTO seen (wamid, at) VALUES (?, ?)').bind(msg.id, now()).run();
        if (r.meta && r.meta.changes === 0) continue; // already handled (Meta retry)
        await handleMessage(env, msg, names[msg.from] || '');
      }
    }
  }
  if (Math.random() < 0.05) { // tidy up now and then
    const old = now() - 120 * 864e5;
    await env.DB.batch([env.DB.prepare('DELETE FROM events WHERE at < ?').bind(old), env.DB.prepare('DELETE FROM seen WHERE at < ?').bind(old)]);
  }
}

function matchChoice(text, c) {
  if (!c) return null;
  let buttons = [];
  try { buttons = JSON.parse(c.buttons || '[]'); } catch {}
  if (!buttons.length || now() - (c.at || 0) > 21 * 864e5) return null;
  const t = String(text).trim().toLowerCase().replace(/[.!]+$/, '');
  const n = /^\d{1,2}$/.test(t) ? parseInt(t, 10) : 0;
  if (n >= 1 && n <= buttons.length) return buttons[n - 1];
  for (const p of buttons) {
    const action = String(p).split('|')[1] || '';
    if ((WORDS[action] || []).includes(t)) return p;
  }
  return null;
}

async function handleMessage(env, msg, profileName) {
  const from = msg.from;
  let payload = null, label = '', text = null;
  if (msg.type === 'button') { payload = msg.button && msg.button.payload; label = (msg.button && msg.button.text) || ''; }
  else if (msg.type === 'interactive') {
    const r = msg.interactive && (msg.interactive.button_reply || msg.interactive.list_reply);
    payload = r && r.id; label = (r && r.title) || '';
  } else if (msg.type === 'text') text = (msg.text && msg.text.body) || '';
  else text = `[${msg.type}]`;

  const c = await getCtx(env, from);
  const L = T[lang(env, c && c.lang)];

  if (!payload && text !== null) {
    if (c && c.state && msg.type === 'text') { // we asked them to type something
      await addEvent(env, { phone: from, name: profileName, kind: c.kind, action: c.state, ref: c.ref, msg: c.msg, text });
      await updCtx(env, from, { state: null, buttons: [] });
      await sendText(env, from, c.state === 'ref' ? L.refOk : L.noteOk);
      return;
    }
    const p = matchChoice(text, c);
    if (p) { payload = p; label = text; }
  }

  if (payload) {
    const [kind, action, ref, mid] = String(payload).split('|');
    if (KINDS.has(kind) && action) {
      await addEvent(env, { phone: from, name: profileName, kind, action, ref, msg: mid, text: label });
      await followUp(env, from, L, kind, action, ref, mid);
      return;
    }
  }
  await addEvent(env, { phone: from, name: profileName, kind: 'text', text: text !== null ? text : label });
}

async function followUp(env, to, L, kind, action, ref, mid) {
  const id = a => `${kind}|${a}|${ref || '-'}|${mid || '-'}`;
  const done = () => updCtx(env, to, { state: null, buttons: [] });
  if (kind === 'rsvp') {
    if (action === 'yes') {
      const rows = [1, 2, 3, 4, 5, 6, 7, 8].map(n => [id('party:' + n), L.partyRow(n)]);
      await sendList(env, to, L.partyQ, L.partyBtn, rows);
      return updCtx(env, to, { state: null, buttons: rows.map(r => r[0]) });
    }
    if (action.startsWith('party:')) { await sendText(env, to, L.partyOk); return done(); }
    if (action === 'no') { await sendText(env, to, L.rsvpNo); return done(); }
    if (action === 'maybe') { await sendText(env, to, L.rsvpMaybe); return done(); }
  }
  if (kind === 'contribution') {
    if (action === 'paid') { await sendText(env, to, L.paidQ); return updCtx(env, to, { state: 'ref', buttons: [] }); }
    if (action === 'later') {
      const b = L.when.map(([k, t]) => [id('when:' + k), t]);
      await sendButtons(env, to, L.whenQ, b);
      return updCtx(env, to, { state: null, buttons: b.map(x => x[0]) });
    }
    if (action.startsWith('when:')) { await sendText(env, to, L.whenOk); return done(); }
    if (action === 'call') { await sendText(env, to, L.callOk); return done(); }
  }
  if (kind === 'meeting') { await sendText(env, to, action === 'yes' ? L.meetYes : L.meetNo); return done(); }
  if (kind === 'task') {
    if (action === 'help') { await sendText(env, to, L.helpQ); return updCtx(env, to, { state: 'note', buttons: [] }); }
    await sendText(env, to, action === 'done' ? L.done : L.progress); return done();
  }
  if (kind === 'dayinfo' && action === 'question') { await sendText(env, to, L.questionQ); return updCtx(env, to, { state: 'note', buttons: [] }); }
  if (kind === 'vendor') { await sendText(env, to, action === 'confirm' ? L.confirm : L.vcall); return done(); }
  await sendText(env, to, L.ok); return done();
}

async function inbox(env, after) {
  const r = await env.DB.prepare('SELECT * FROM events WHERE id > ? ORDER BY id LIMIT 500').bind(after || 0).all();
  return { ok: true, events: r.results || [] };
}

/* ---------------- setup helpers ---------------- */
async function status(env) {
  const out = { ok: true };
  const p = await graph(env, `${env.WA_PHONE_ID}?fields=display_phone_number,verified_name,quality_rating,name_status`);
  if (!p.ok) return { ok: false, error: errText(p.j) };
  out.phone = p.j;
  if (env.WA_WABA_ID) {
    const t = await graph(env, `${env.WA_WABA_ID}/message_templates?fields=name,language,status,rejected_reason&limit=200`);
    out.templates = t.ok ? (t.j.data || []) : [];
    if (!t.ok) out.templateError = errText(t.j);
  } else out.templateError = 'WA_WABA_ID is not set on the gateway.';
  out.webhookSecret = !!env.WA_APP_SECRET;
  return out;
}

async function createTemplates(env, body) {
  if (!env.WA_WABA_ID) return { ok: false, error: 'WA_WABA_ID is not set on the gateway.' };
  const results = [];
  for (const t of (body.templates || []).slice(0, 20)) {
    const components = [
      { type: 'BODY', text: t.body, example: { body_text: [t.example] } },
      { type: 'FOOTER', text: t.footer || 'Harusi' },
      { type: 'BUTTONS', buttons: t.buttons.map(text => ({ type: 'QUICK_REPLY', text: String(text).slice(0, 25) })) }
    ];
    const { ok, j } = await graph(env, `${env.WA_WABA_ID}/message_templates`, { name: t.name, language: t.lang, category: 'UTILITY', components });
    results.push(ok ? { name: t.name, ok: true, status: j.status || 'PENDING' } : { name: t.name, ok: false, error: errText(j) });
  }
  return { ok: results.some(r => r.ok), results };
}

/* ================= Digital invitations ================= */
const TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;
const pageUrl = env => env.INVITE_PAGE_URL || 'https://charlievoice14.github.io/harusi/i/';
const attr = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/x-m4a', 'audio/wav'];
const MEDIA_MAX = 4 * 1024 * 1024;

function closedAt(c) { // RSVP deadline: end of that day, East Africa Time (UTC+3)
  if (!c || !c.deadline || !/^\d{4}-\d{2}-\d{2}$/.test(c.deadline)) return 0;
  return Date.parse(c.deadline + 'T23:59:59+03:00');
}

async function invitePreview(env, url) {
  const token = url.pathname.slice(3).replace(/\/+$/, '');
  const target = pageUrl(env) + '?k=' + encodeURIComponent(token);
  let title = 'Mwaliko · Invitation', desc = 'Fungua mwaliko wako · Open your invitation', img = '';
  if (env.DB && TOKEN_RE.test(token)) {
    const l = await env.DB.prepare('SELECT * FROM invite_links WHERE token = ?').bind(token).first();
    if (l && !l.revoked) {
      const inv = await env.DB.prepare('SELECT content FROM invitations WHERE event_id = ?').bind(l.event_id).first();
      if (inv) {
        let c = {}; try { c = JSON.parse(inv.content); } catch {}
        const og = c.og || {};
        if (og.title) title = og.title;
        if (og.desc) desc = String(og.desc).replace(/\{name\}/g, l.label || l.first || '');
        if (og.image && /^[a-f0-9]{24,64}$/.test(og.image)) img = url.origin + '/m/' + og.image;
      }
    }
  }
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${attr(title)}</title>
<meta property="og:type" content="website"><meta property="og:url" content="${attr(url.href)}">
<meta property="og:title" content="${attr(title)}"><meta property="og:description" content="${attr(desc)}">
${img ? `<meta property="og:image" content="${attr(img)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">` : ''}
<meta http-equiv="refresh" content="0;url=${attr(target)}"><meta name="robots" content="noindex">
</head><body style="font-family:system-ui;text-align:center;padding:40px"><a href="${attr(target)}">Fungua mwaliko · Open invitation</a>
<script>location.replace(${JSON.stringify(target)})</script></body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

async function serveMedia(env, id) {
  if (!/^[a-f0-9]{24,64}$/.test(id) || !env.MEDIA) return new Response('Not found', { status: 404 });
  const r = await env.MEDIA.getWithMetadata(id, { type: 'stream' });
  if (!r || !r.value) return new Response('Not found', { status: 404 });
  return new Response(r.value, { headers: { 'Content-Type': (r.metadata && r.metadata.mime) || 'application/octet-stream', 'Cache-Control': 'public, max-age=31536000, immutable', 'Access-Control-Allow-Origin': '*' } });
}

async function linkAndInvite(env, token) {
  const l = await env.DB.prepare('SELECT * FROM invite_links WHERE token = ?').bind(token).first();
  if (!l) return [null, null, { ok: false, error: 'not_found' }, 404];
  if (l.revoked) return [null, null, { ok: false, error: 'revoked' }, 410];
  const row = await env.DB.prepare('SELECT content, version FROM invitations WHERE event_id = ?').bind(l.event_id).first();
  if (!row) return [null, null, { ok: false, error: 'not_published' }, 404];
  let c = {}; try { c = JSON.parse(row.content); } catch {}
  return [l, c, null, 200];
}

async function invGet(env, token, noVisit) {
  const [l, c, err, st] = await linkAndInvite(env, token);
  if (err) return [err, st];
  let fns = []; try { fns = JSON.parse(l.functions || '[]'); } catch {}
  const content = { ...c, events: (c.events || []).filter(e => !fns.length || fns.includes(e.id)) };
  delete content.og;
  const r = await env.DB.prepare('SELECT data FROM rsvps WHERE token = ?').bind(token).first();
  if (!noVisit) {
    const v = await env.DB.prepare('SELECT * FROM visits WHERE token = ?').bind(token).first();
    const t = now();
    await env.DB.prepare('INSERT INTO visits (token, first, last, count) VALUES (?,?,?,1) ON CONFLICT(token) DO UPDATE SET last = excluded.last, count = count + 1').bind(token, t, t).run();
    if (!v || t - (v.last || 0) > 30 * 60 * 1000) await addEvent(env, { kind: 'invite', action: 'visit', ref: l.guest_ref, msg: token });
  }
  const ca = closedAt(c);
  return [{ ok: true, invitation: content, guest: { first: l.first || '', label: l.label || '', seats: l.seats || 1, functions: fns }, rsvp: r ? JSON.parse(r.data) : null, closed: !!(ca && now() > ca) }, 200];
}

async function invRsvp(env, token, body) {
  const [l, c, err, st] = await linkAndInvite(env, token);
  if (err) return [err, st];
  const ca = closedAt(c);
  if (ca && now() > ca) return [{ ok: false, error: 'closed' }, 403];
  const prev = await env.DB.prepare('SELECT edits FROM rsvps WHERE token = ?').bind(token).first();
  if (prev && prev.edits >= 30) return [{ ok: false, error: 'too_many_changes' }, 429];
  let allowed = []; try { allowed = JSON.parse(l.functions || '[]'); } catch {}
  const eventIds = (c.events || []).map(e => e.id);
  const seats = Math.max(1, Math.min(50, +l.seats || 1));
  const list = Array.isArray(body.responses) ? body.responses.slice(0, 20) : [];
  const clean = { responses: [], diet: String(body.diet || '').trim().slice(0, 60), message: String(body.message || '').trim().slice(0, 500), at: now() };
  const seen = new Set();
  for (const x of list) {
    const fn = String(x && x.fn || '');
    if (!eventIds.includes(fn) || seen.has(fn)) return [{ ok: false, error: 'invalid_function' }, 400];
    if (allowed.length && !allowed.includes(fn)) return [{ ok: false, error: 'not_invited_to_function' }, 403];
    seen.add(fn);
    const attending = !!x.attending;
    let count = attending ? Math.floor(+x.count || 1) : 0;
    if (attending && count < 1) count = 1;
    if (count > seats) return [{ ok: false, error: 'too_many_guests', seats }, 400];
    clean.responses.push({ fn, attending, count });
  }
  if (!clean.responses.length) return [{ ok: false, error: 'no_responses' }, 400];
  await env.DB.prepare('INSERT INTO rsvps (token, data, updated, edits) VALUES (?,?,?,1) ON CONFLICT(token) DO UPDATE SET data = excluded.data, updated = excluded.updated, edits = edits + 1').bind(token, JSON.stringify(clean), now()).run();
  await addEvent(env, { kind: 'invite', action: 'rsvp', ref: l.guest_ref, msg: token, text: JSON.stringify(clean) });
  return [{ ok: true, rsvp: clean }, 200];
}

async function invPublish(env, body) {
  const eventId = String(body.eventId || 'main').slice(0, 40);
  const stmts = [];
  let version = null;
  if (body.content) {
    const text = JSON.stringify(body.content);
    if (text.length > 300000) return [{ ok: false, error: 'Invitation is too large.' }, 413];
    const cur = await env.DB.prepare('SELECT version FROM invitations WHERE event_id = ?').bind(eventId).first();
    version = ((cur && cur.version) || 0) + 1;
    stmts.push(env.DB.prepare('INSERT INTO invitations (event_id, content, version, updated) VALUES (?,?,?,?) ON CONFLICT(event_id) DO UPDATE SET content = excluded.content, version = excluded.version, updated = excluded.updated').bind(eventId, text, version, now()));
  }
  const links = Array.isArray(body.links) ? body.links.slice(0, 3000) : [];
  for (const k of links) {
    if (!TOKEN_RE.test(String(k.token || ''))) return [{ ok: false, error: 'Invalid link token.' }, 400];
    const fns = Array.isArray(k.functions) ? k.functions.map(String).slice(0, 20) : [];
    stmts.push(env.DB.prepare('INSERT INTO invite_links (token, event_id, guest_ref, first, label, seats, functions, revoked, created, updated) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(token) DO UPDATE SET guest_ref = excluded.guest_ref, first = excluded.first, label = excluded.label, seats = excluded.seats, functions = excluded.functions, revoked = excluded.revoked, updated = excluded.updated')
      .bind(k.token, eventId, String(k.guest || '').slice(0, 64), String(k.first || '').slice(0, 40), String(k.label || '').slice(0, 60), Math.max(1, Math.min(50, +k.seats || 1)), JSON.stringify(fns), k.revoked ? 1 : 0, now(), now()));
  }
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  await addEvent(env, { kind: 'invite_audit', action: 'publish', ref: eventId, text: `content:${body.content ? 'v' + version : 'unchanged'} links:${links.length}` });
  return [{ ok: true, version, links: links.length }, 200];
}

async function invMedia(env, req, url) {
  if (!env.MEDIA) return [{ ok: false, error: 'The MEDIA storage binding is missing on the gateway.' }, 500];
  const mime = String(req.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (!MEDIA_TYPES.includes(mime)) return [{ ok: false, error: 'Only photos (JPG, PNG, WebP, GIF) and music (MP3, M4A, AAC, OGG) are allowed.' }, 415];
  const buf = await req.arrayBuffer();
  if (!buf.byteLength) return [{ ok: false, error: 'Empty file.' }, 400];
  if (buf.byteLength > MEDIA_MAX) return [{ ok: false, error: 'File is larger than 4 MB.' }, 413];
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
  await env.MEDIA.put(id, buf, { metadata: { mime, size: buf.byteLength, at: now() } });
  return [{ ok: true, id, url: url.origin + '/m/' + id, size: buf.byteLength }, 200];
}

async function invStats(env, eventId) {
  const r = await env.DB.prepare('SELECT l.token, l.guest_ref, l.revoked, l.seats, v.first AS vfirst, v.last AS vlast, v.count AS vcount, r.data AS rsvp, r.updated AS rupdated FROM invite_links l LEFT JOIN visits v ON v.token = l.token LEFT JOIN rsvps r ON r.token = l.token WHERE l.event_id = ?').bind(eventId).all();
  return { ok: true, links: (r.results || []).map(x => ({ ...x, rsvp: x.rsvp ? JSON.parse(x.rsvp) : null })) };
}


/* ---------- couple website guestbook ---------- */
const gbClean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\s+\n/g, '\n').trim().slice(0, max);
async function gbList(env) {
  const r = await env.DB.prepare('SELECT id, at, name, message FROM guestbook WHERE hidden = 0 ORDER BY id DESC LIMIT 200').all();
  return { ok: true, wishes: r.results || [] };
}
async function gbAdd(env, req, body) {
  if (body.website) return [{ ok: true }, 200];                       // honeypot field filled by bots
  const name = gbClean(body.name, 60), message = gbClean(body.message, 600);
  if (name.length < 2) return [{ ok: false, error: 'name_required' }, 400];
  if (message.length < 2) return [{ ok: false, error: 'message_required' }, 400];
  if (/https?:\/\/|www\./i.test(message + name)) return [{ ok: false, error: 'no_links' }, 400];
  const ip = req.headers.get('CF-Connecting-IP') || '';
  const who = ip ? await sha256Hex('gb|' + ip) : '';
  if (who) {
    const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM guestbook WHERE who = ? AND at > ?').bind(who, now() - 3600000).first();
    if (c && c.n >= 5) return [{ ok: false, error: 'too_many' }, 429];
  }
  const dup = await env.DB.prepare('SELECT id FROM guestbook WHERE name = ? AND message = ?').bind(name, message).first();
  if (dup) return [{ ok: true, id: dup.id }, 200];
  const r = await env.DB.prepare('INSERT INTO guestbook (at, name, message, who) VALUES (?,?,?,?)').bind(now(), name, message, who).run();
  await addEvent(env, { kind: 'guestbook', action: 'wish', name, text: message });
  return [{ ok: true, id: r.meta && r.meta.last_row_id }, 200];
}
async function sha256Hex(t) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

/* ---------- couple website content ---------- */
async function siteSave(env, raw) {
  if (!raw || raw.length > 600000) return [{ ok: false, error: 'too_large' }, 413];
  let body; try { body = JSON.parse(raw); } catch { return [{ ok: false, error: 'bad_json' }, 400]; }
  const c = body && body.content;
  if (!c || typeof c !== 'object' || Array.isArray(c)) return [{ ok: false, error: 'content_required' }, 400];
  const text = JSON.stringify(c);
  if (text.length > 500000) return [{ ok: false, error: 'too_large' }, 413];
  const cur = await env.DB.prepare('SELECT version FROM site WHERE id = ?').bind('main').first();
  const version = ((cur && cur.version) || 0) + 1, at = now();
  await env.DB.prepare('INSERT INTO site (id, content, version, updated) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET content = excluded.content, version = excluded.version, updated = excluded.updated').bind('main', text, version, at).run();
  await addEvent(env, { kind: 'site_audit', action: 'publish', ref: 'main', text: 'v' + version });
  return [{ ok: true, version, updated: at }, 200];
}
