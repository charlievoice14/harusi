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

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const origin = req.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGIN || '').split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean);
    const originOk = !origin || !allowed.length || allowed.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': origin && originOk ? origin : (allowed[0] || '*'),
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-App-Token',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin'
    };
    const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (url.pathname === '/' && req.method === 'GET') return json({ ok: true, service: 'Harusi WhatsApp gateway' });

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
    if (!env.WA_TOKEN || !env.WA_PHONE_ID) return json({ ok: false, error: 'WA_TOKEN or WA_PHONE_ID is missing on the gateway.' }, 500);
    if (!env.DB) return json({ ok: false, error: 'The D1 database binding (DB) is missing on the gateway.' }, 500);
    await schema(env);

    try {
      if (url.pathname === '/send' && req.method === 'POST') return json(await sendTemplates(env, await req.json()));
      if (url.pathname === '/reply' && req.method === 'POST') return json(await sendReply(env, await req.json()));
      if (url.pathname === '/inbox' && req.method === 'GET') return json(await inbox(env, +(url.searchParams.get('after') || 0)));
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
    env.DB.prepare('CREATE TABLE IF NOT EXISTS seen (wamid TEXT PRIMARY KEY, at INTEGER)')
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
