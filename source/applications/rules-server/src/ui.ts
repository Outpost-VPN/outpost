export function renderUi(): string {
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Outpost Rules</title>
<style>
  :root {
    --bg: #f4f7fc; --card: #ffffff; --line: #e2e8f4; --text: #17213d;
    --muted: #667594; --brand: #0b56d9; --brand-soft: #eaf1ff;
    --green: #0d8a5f; --green-soft: #e6f7f0; --red: #c93737; --red-soft: #fdeeee;
  }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--text); }
  .wrap { max-width: 1020px; margin: 0 auto; padding: 28px 18px 64px; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 20px; margin-bottom: 16px; }
  .top { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 20px; }
  h1 { margin: 0; font-size: 22px; }
  h2 { margin: 0 0 12px; font-size: 16px; }
  p.muted { margin: 6px 0 0; font-size: 13px; color: var(--muted); }
  .tabs { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 16px; }
  .tab { border: 1px solid var(--line); background: #fff; color: var(--text); padding: 9px 14px; border-radius: 10px; cursor: pointer; font-weight: 600; font-size: 13px; }
  .tab.active { background: var(--brand); color: #fff; border-color: var(--brand); }
  button, .btn { border: 0; background: var(--brand); color: #fff; padding: 9px 14px; border-radius: 9px; font-weight: 650; font-size: 13px; cursor: pointer; }
  button.sec { background: var(--brand-soft); color: var(--brand); }
  button.ghost { background: transparent; color: var(--muted); border: 1px solid var(--line); }
  button.danger { background: var(--red-soft); color: var(--red); }
  button:disabled { opacity: .5; cursor: default; }
  input, select, textarea { border: 1px solid var(--line); border-radius: 9px; padding: 9px 11px; font-size: 13px; color: var(--text); background: #fff; font-family: inherit; }
  input:focus, select:focus, textarea:focus { outline: 2px solid var(--brand-soft); border-color: var(--brand); }
  .row-form { display: grid; grid-template-columns: 115px 120px 1fr auto; gap: 8px; margin-bottom: 12px; }
  .rules { border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
  .rule { display: grid; grid-template-columns: 36px 76px 86px 1fr auto; gap: 10px; align-items: center; padding: 10px 12px; border-bottom: 1px solid var(--line); font-size: 13px; }
  .rule:last-child { border-bottom: 0; }
  .rule.off { opacity: .5; }
  .badge { display: inline-block; padding: 3px 7px; border-radius: 6px; font-size: 11px; font-weight: 750; }
  .DIRECT { background: var(--green-soft); color: var(--green); }
  .PROXY { background: var(--brand-soft); color: var(--brand); }
  .BLOCK { background: var(--red-soft); color: var(--red); }
  .actions { display: flex; gap: 6px; flex-wrap: wrap; }
  .actions button { padding: 5px 8px; font-size: 12px; }
  .bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--line); }
  .err { background: var(--red-soft); color: var(--red); padding: 10px 12px; border-radius: 9px; font-size: 13px; margin-bottom: 12px; }
  .ok { background: var(--green-soft); color: var(--green); padding: 10px 12px; border-radius: 9px; font-size: 13px; margin-bottom: 12px; word-break: break-all; }
  .secret-box { background: #fff9e6; border: 1px solid #f0d070; border-radius: 12px; padding: 14px 16px; margin-bottom: 14px; }
  .secret-box strong { display: block; font-size: 13px; color: #6e4e00; margin-bottom: 8px; }
  .secret-row { display: flex; gap: 8px; align-items: center; }
  .secret-row input { flex: 1; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; background: #fff; }
  .auth-box { max-width: 440px; margin: 72px auto; }
  .list-item { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 0; border-bottom: 1px solid var(--line); font-size: 13px; flex-wrap: wrap; }
  .list-item:last-child { border-bottom: 0; }
  code, pre { background: var(--bg); padding: 2px 6px; border-radius: 6px; font-size: 12px; }
  pre { padding: 12px; overflow-x: auto; border: 1px solid var(--line); }
  @media (max-width: 720px) {
    .row-form { grid-template-columns: 1fr 1fr; }
    .row-form input { grid-column: span 2; }
    .rule { grid-template-columns: 28px 66px 76px 1fr; }
    .rule .actions { grid-column: span 4; }
  }
</style>
</head>
<body>
<div class="wrap" id="app">Загрузка…</div>
<script>
const app = document.getElementById('app');
const params = new URLSearchParams(location.search);
let tab = 'rules';
let state = { auth: null, rules: null, revisions: [], feeds: [], passkeys: [], tokens: [], msg: null, err: null, secret: null };

function esc(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function b64uToBuf(s) {
  const pad = '='.repeat((4 - s.length % 4) % 4);
  const bin = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, c => c.charCodeAt(0)).buffer;
}
function bufToB64u(buf) {
  const bytes = new Uint8Array(buf);
  let s = ''; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
}
function serializeReg(c) {
  return {
    id: c.id, rawId: bufToB64u(c.rawId), type: c.type,
    response: {
      clientDataJSON: bufToB64u(c.response.clientDataJSON),
      attestationObject: bufToB64u(c.response.attestationObject),
      transports: c.response.getTransports ? c.response.getTransports() : [],
    },
    clientExtensionResults: c.getClientExtensionResults(),
    authenticatorAttachment: c.authenticatorAttachment || undefined,
  };
}
function serializeAuth(c) {
  return {
    id: c.id, rawId: bufToB64u(c.rawId), type: c.type,
    response: {
      clientDataJSON: bufToB64u(c.response.clientDataJSON),
      authenticatorData: bufToB64u(c.response.authenticatorData),
      signature: bufToB64u(c.response.signature),
      userHandle: c.response.userHandle ? bufToB64u(c.response.userHandle) : undefined,
    },
    clientExtensionResults: c.getClientExtensionResults(),
    authenticatorAttachment: c.authenticatorAttachment || undefined,
  };
}
async function api(method, path, body) {
  const r = await fetch(path, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || ('HTTP ' + r.status));
  return data;
}
function setErr(e) { state.err = e?.message || String(e); state.msg = null; render(); }
function setMsg(m) { state.msg = m; state.err = null; render(); }
function setSecret(title, value) {
  state.secret = { title, value, copied: false };
  state.err = null; state.msg = null;
  render();
  const box = document.getElementById('secret-box');
  if (box) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function loadAll() {
  state.auth = await api('GET', '/api/auth/state');
  if (!state.auth.authenticated) return render();
  const [rules, rev, feeds, passkeys, tokens] = await Promise.all([
    api('GET', '/api/rules'),
    api('GET', '/api/revisions'),
    api('GET', '/api/feeds'),
    api('GET', '/api/auth/passkeys'),
    api('GET', '/api/auth/tokens'),
  ]);
  state.rules = rules; state.revisions = rev.revisions; state.feeds = feeds.feeds;
  state.passkeys = passkeys.passkeys; state.tokens = tokens.tokens;
  render();
}

async function doRegister(claimToken, inviteToken, label) {
  try {
    const { challengeId, options } = await api('POST', '/api/auth/register/options', { claimToken, inviteToken, label });
    options.challenge = b64uToBuf(options.challenge);
    options.user.id = b64uToBuf(options.user.id);
    if (options.excludeCredentials) options.excludeCredentials = options.excludeCredentials.map(x => ({ ...x, id: b64uToBuf(x.id) }));
    const cred = await navigator.credentials.create({ publicKey: options });
    await api('POST', '/api/auth/register/verify', { challengeId, response: serializeReg(cred) });
    history.replaceState({}, '', '/');
    state.msg = null; state.err = null;
    await loadAll();
  } catch (e) { setErr(e); }
}

async function doLogin() {
  try {
    const { challengeId, options } = await api('POST', '/api/auth/login/options', {});
    options.challenge = b64uToBuf(options.challenge);
    if (options.allowCredentials) options.allowCredentials = options.allowCredentials.map(x => ({ ...x, id: b64uToBuf(x.id) }));
    const cred = await navigator.credentials.get({ publicKey: options });
    await api('POST', '/api/auth/login/verify', { challengeId, response: serializeAuth(cred) });
    state.msg = null; state.err = null;
    await loadAll();
  } catch (e) { setErr(e); }
}

function renderAuth() {
  const claim = params.get('claim');
  const invite = params.get('invite');
  const secretHtml = state.secret
    ? '<div id="secret-box" class="secret-box"><strong>' + esc(state.secret.title) + ' (сохраните сейчас — больше не покажется)</strong>' +
      '<div class="secret-row"><input id="secret-val" readonly value="' + esc(state.secret.value) + '">' +
      '<button type="button" id="btn-copy-secret">' + (state.secret.copied ? 'Скопировано!' : 'Скопировать') + '</button>' +
      '<button type="button" class="ghost" id="btn-close-secret">Скрыть</button></div></div>'
    : '';
  const banner = secretHtml + (state.err ? '<div class="err">' + esc(state.err) + '</div>' : '') + (state.msg ? '<div class="ok">' + esc(state.msg) + '</div>' : '');
  if (!state.auth.initialized || invite) {
    return '<div class="card auth-box"><h1>Outpost Rules</h1>' +
      '<p class="muted">' + (invite ? 'Добавление нового Passkey по приглашению.' : 'Создайте Passkey владельца для управления общими правилами.') + '</p>' +
      '<div style="margin-top:16px">' + banner +
      '<input id="pk-label" placeholder="Название устройства (например MacBook)" style="width:100%;margin-bottom:10px">' +
      '<button id="btn-reg" style="width:100%">Создать Passkey</button></div></div>';
  }
  return '<div class="card auth-box"><h1>Outpost Rules</h1><p class="muted">Войдите с помощью Passkey.</p>' +
    '<div style="margin-top:16px">' + banner + '<button id="btn-login" style="width:100%">Войти по Passkey</button></div></div>';
}

function renderRulesTab() {
  const r = state.rules;
  const rows = r.draft.map((rule, i) => '<div class="rule ' + (rule.enabled ? '' : 'off') + '">' +
    '<span style="color:var(--muted);font-size:12px">' + (i + 1) + '</span>' +
    '<span class="badge ' + rule.action + '">' + rule.action + '</span>' +
    '<span style="color:var(--muted);font-size:11px;font-weight:700">' + rule.matcher + '</span>' +
    '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(rule.value) + '</span>' +
    '<div class="actions">' +
      '<button class="ghost" data-move="up" data-id="' + rule.id + '"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
      '<button class="ghost" data-move="down" data-id="' + rule.id + '"' + (i === r.draft.length - 1 ? ' disabled' : '') + '>↓</button>' +
      '<button class="sec" data-toggle="' + rule.id + '" data-en="' + (!rule.enabled) + '">' + (rule.enabled ? 'Выкл' : 'Вкл') + '</button>' +
      '<button class="danger" data-del="' + rule.id + '">✕</button>' +
    '</div></div>').join('');
  const revs = state.revisions.map(v => '<div class="list-item"><div><strong>Ревизия №' + v.version + '</strong> · ' + v.rulesCount + ' правил ' +
    '<span style="color:var(--muted)">(' + esc(v.created_at.slice(0, 19).replace('T', ' ')) + ' UTC · ' + esc(v.actor) + (v.note ? ' · ' + esc(v.note) : '') + ')</span></div>' +
    (v.version !== r.activeVersion ? '<button class="ghost" data-rollback="' + v.version + '">Откатить</button>' : '<span class="badge DIRECT">Активна</span>') +
    '</div>').join('');
  return '<div class="card"><h2>Добавить правило в черновик</h2>' +
    '<form id="add-form" class="row-form">' +
      '<select id="f-action"><option>DIRECT</option><option>PROXY</option><option>BLOCK</option></select>' +
      '<select id="f-matcher"><option>SUFFIX</option><option>DOMAIN</option><option>IP_CIDR</option><option>GEOSITE</option><option>GEOIP</option></select>' +
      '<input id="f-value" placeholder="example.com или ru или 203.0.113.1/32" required>' +
      '<button type="submit">Добавить</button>' +
    '</form>' +
    '<div class="rules">' + (rows || '<div style="padding:16px;color:var(--muted)">Черновик пуст.</div>') + '</div>' +
    '<div class="bar"><div><strong>' + (r.dirty ? 'Есть неопубликованные изменения' : 'Все правила опубликованы') + '</strong>' +
    '<div class="muted" style="font-size:12px">Активная ревизия: ' + (r.activeVersion || 'нет') + ' · Правил в черновике: ' + r.draft.length + '</div></div>' +
    '<div class="actions">' +
      '<input id="pub-note" placeholder="Заметка к публикации" style="width:210px">' +
      '<button class="ghost" id="btn-discard"' + (!r.dirty || !r.activeVersion ? ' disabled' : '') + '>Отменить</button>' +
      '<button id="btn-publish"' + (!r.dirty || !r.draft.length ? ' disabled' : '') + '>Опубликовать</button>' +
    '</div></div></div>' +
    '<div class="card"><h2>История ревизий</h2>' + (revs || '<p class="muted">Пока нет публикаций.</p>') + '</div>';
}

function renderFeedsTab() {
  const feedUrl = location.origin + '/feed/v1/routes';
  const rows = state.feeds.map(f => '<div class="list-item"><div><strong>' + esc(f.name) + '</strong> ' +
    (f.revoked_at ? '<span class="badge BLOCK">Отозван</span>' : '<span class="badge DIRECT">Активен</span>') +
    '<div style="font-size:12px;color:var(--muted);margin-top:3px">Последняя ревизия: ' + (f.last_version ?? 'ещё не забирал') +
    (f.last_fetched_at ? ' · ' + esc(f.last_fetched_at.slice(0, 19).replace('T', ' ')) + ' UTC' : '') +
    (f.last_ip ? ' · ' + esc(f.last_ip) : '') + '</div></div>' +
    (!f.revoked_at ? '<button class="danger" data-rev-feed="' + f.id + '">Отозвать</button>' : '') + '</div>').join('');
  return '<div class="card"><h2>Подключения серверов Outpost</h2>' +
    '<p class="muted">Feed URL для настройки в Outpost: <code>' + esc(feedUrl) + '</code></p>' +
    '<form id="feed-form" style="display:flex;gap:8px;margin:14px 0"><input id="feed-name" placeholder="Имя сервера (например outpost3.leaderbo.com)" style="flex:1" required><button type="submit">Создать токен чтения</button></form>' +
    (rows || '<p class="muted">Токенов пока нет.</p>') + '</div>';
}

function renderAccessTab() {
  const pks = state.passkeys.map(k => '<div class="list-item"><div><strong>' + esc(k.label) + '</strong>' +
    '<div style="font-size:12px;color:var(--muted)">Создан ' + esc(k.created_at.slice(0, 19).replace('T', ' ')) + ' UTC</div></div>' +
    '<button class="danger" data-del-pk="' + esc(k.id) + '"' + (state.passkeys.length <= 1 ? ' disabled' : '') + '>Удалить</button></div>').join('');
  const toks = state.tokens.map(t => '<div class="list-item"><div><strong>' + esc(t.name) + '</strong> ' +
    (t.revoked_at ? '<span class="badge BLOCK">Отозван</span>' : '<span class="badge PROXY">' + esc(t.scopes.join(', ')) + '</span>') +
    '<div style="font-size:12px;color:var(--muted)">' + (t.last_used_at ? 'Последнее использование: ' + esc(t.last_used_at.slice(0, 19).replace('T', ' ')) + ' UTC' : 'Ещё не использовался') + '</div></div>' +
    (!t.revoked_at ? '<button class="danger" data-rev-tok="' + t.id + '">Отозвать</button>' : '') + '</div>').join('');
  return '<div class="card"><h2>Passkeys</h2>' + pks +
    '<form id="inv-form" style="display:flex;gap:8px;margin-top:12px"><input id="inv-label" placeholder="Устройство (например iPhone)" style="flex:1" required><button type="submit" class="sec">Создать ссылку-приглашение</button></form></div>' +
    '<div class="card"><h2>API-токены и MCP</h2><p class="muted">MCP endpoint: <code>' + esc(location.origin) + '/mcp</code> (POST, Bearer-токен)</p>' +
    '<form id="tok-form" style="display:grid;gap:8px;margin:12px 0"><input id="tok-name" placeholder="Название токена (например Codex / Antigravity)" required>' +
    '<div style="display:flex;gap:12px;flex-wrap:wrap;font-size:13px">' +
      '<label><input type="checkbox" name="sc" value="rules:read" checked> rules:read</label>' +
      '<label><input type="checkbox" name="sc" value="rules:write" checked> rules:write</label>' +
      '<label><input type="checkbox" name="sc" value="feeds:read" checked> feeds:read</label>' +
      '<label><input type="checkbox" name="sc" value="feeds:write"> feeds:write</label>' +
    '</div><div><button type="submit">Выпустить API-токен</button></div></form>' +
    (toks || '<p class="muted">Токенов пока нет.</p>') + '</div>';
}

function render() {
  if (!state.auth) return;
  if (!state.auth.authenticated) {
    app.innerHTML = renderAuth();
    const reg = document.getElementById('btn-reg');
    if (reg) reg.onclick = () => doRegister(params.get('claim') || undefined, params.get('invite') || undefined, document.getElementById('pk-label').value || 'Passkey');
    const login = document.getElementById('btn-login');
    if (login) login.onclick = doLogin;
    return;
  }
  const secretHtml = state.secret
    ? '<div id="secret-box" class="secret-box"><strong>' + esc(state.secret.title) + ' (сохраните сейчас — больше не покажется)</strong>' +
      '<div class="secret-row"><input id="secret-val" readonly value="' + esc(state.secret.value) + '">' +
      '<button type="button" id="btn-copy-secret">' + (state.secret.copied ? 'Скопировано!' : 'Скопировать') + '</button>' +
      '<button type="button" class="ghost" id="btn-close-secret">Скрыть</button></div></div>'
    : '';
  const banner = secretHtml + (state.err ? '<div class="err">' + esc(state.err) + '</div>' : '') + (state.msg ? '<div class="ok">' + esc(state.msg) + '</div>' : '');
  const body = tab === 'rules' ? renderRulesTab() : tab === 'feeds' ? renderFeedsTab() : renderAccessTab();
  app.innerHTML = '<div class="top"><div><h1>Outpost Rules</h1><p class="muted">Единый источник правил для серверов Outpost</p></div>' +
    '<button class="ghost" id="btn-logout">Выйти</button></div>' +
    '<div class="tabs">' +
      '<button class="tab ' + (tab === 'rules' ? 'active' : '') + '" data-tab="rules">Правила</button>' +
      '<button class="tab ' + (tab === 'feeds' ? 'active' : '') + '" data-tab="feeds">Серверы Outpost</button>' +
      '<button class="tab ' + (tab === 'access' ? 'active' : '') + '" data-tab="access">Доступ и MCP</button>' +
    '</div>' + banner + body;

  document.getElementById('btn-logout').onclick = async () => { await api('POST', '/api/auth/logout'); await loadAll(); };
  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); });
  const copySecret = document.getElementById('btn-copy-secret');
  if (copySecret) copySecret.onclick = async () => {
    const el = document.getElementById('secret-val');
    try { await navigator.clipboard.writeText(state.secret.value); } catch { el.select(); document.execCommand('copy'); }
    state.secret.copied = true; render();
  };
  const closeSecret = document.getElementById('btn-close-secret');
  if (closeSecret) closeSecret.onclick = () => { state.secret = null; render(); };
  const addForm = document.getElementById('add-form');
  if (addForm) addForm.onsubmit = async e => {
    e.preventDefault();
    try {
      state.rules = await api('POST', '/api/rules', {
        action: document.getElementById('f-action').value,
        matcher: document.getElementById('f-matcher').value,
        value: document.getElementById('f-value').value,
        enabled: true,
      });
      state.err = null; render();
    } catch (err) { setErr(err); }
  };
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    try { state.rules = await api('DELETE', '/api/rules/' + b.dataset.del); state.err = null; render(); } catch (err) { setErr(err); }
  });
  document.querySelectorAll('[data-toggle]').forEach(b => b.onclick = async () => {
    try { state.rules = await api('PATCH', '/api/rules/' + b.dataset.toggle, { enabled: b.dataset.en === 'true' }); state.err = null; render(); } catch (err) { setErr(err); }
  });
  document.querySelectorAll('[data-move]').forEach(b => b.onclick = async () => {
    const ids = state.rules.draft.map(x => x.id);
    const i = ids.indexOf(b.dataset.id);
    const j = b.dataset.move === 'up' ? i - 1 : i + 1;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try { state.rules = await api('POST', '/api/rules/reorder', { ids }); state.err = null; render(); } catch (err) { setErr(err); }
  });
  const pub = document.getElementById('btn-publish');
  if (pub) pub.onclick = async () => {
    try {
      state.rules = await api('POST', '/api/rules/publish', { note: document.getElementById('pub-note').value });
      state.revisions = (await api('GET', '/api/revisions')).revisions;
      setMsg('Опубликована ревизия №' + state.rules.activeVersion);
    } catch (err) { setErr(err); }
  };
  const disc = document.getElementById('btn-discard');
  if (disc) disc.onclick = async () => {
    try { state.rules = await api('POST', '/api/rules/discard'); state.err = null; render(); } catch (err) { setErr(err); }
  };
  document.querySelectorAll('[data-rollback]').forEach(b => b.onclick = async () => {
    try {
      state.rules = await api('POST', '/api/rules/rollback/' + b.dataset.rollback);
      state.revisions = (await api('GET', '/api/revisions')).revisions;
      setMsg('Откат выполнен — опубликована ревизия №' + state.rules.activeVersion);
    } catch (err) { setErr(err); }
  });
  const feedForm = document.getElementById('feed-form');
  if (feedForm) feedForm.onsubmit = async e => {
    e.preventDefault();
    try {
      const res = await api('POST', '/api/feeds', { name: document.getElementById('feed-name').value });
      state.feeds = (await api('GET', '/api/feeds')).feeds;
      setSecret('Токен чтения для ' + res.name, res.token);
    } catch (err) { setErr(err); }
  };
  document.querySelectorAll('[data-rev-feed]').forEach(b => b.onclick = async () => {
    try { await api('DELETE', '/api/feeds/' + b.dataset.revFeed); state.feeds = (await api('GET', '/api/feeds')).feeds; render(); } catch (err) { setErr(err); }
  });
  const invForm = document.getElementById('inv-form');
  if (invForm) invForm.onsubmit = async e => {
    e.preventDefault();
    try {
      const res = await api('POST', '/api/auth/invites', { label: document.getElementById('inv-label').value });
      setSecret('Ссылка-приглашение для ' + res.label + ' (24 часа)', res.url);
    } catch (err) { setErr(err); }
  };
  document.querySelectorAll('[data-del-pk]').forEach(b => b.onclick = async () => {
    try { await api('DELETE', '/api/auth/passkeys/' + encodeURIComponent(b.dataset.delPk)); state.passkeys = (await api('GET', '/api/auth/passkeys')).passkeys; render(); } catch (err) { setErr(err); }
  });
  const tokForm = document.getElementById('tok-form');
  if (tokForm) tokForm.onsubmit = async e => {
    e.preventDefault();
    const scopes = Array.from(document.querySelectorAll('input[name="sc"]:checked')).map(x => x.value);
    try {
      const res = await api('POST', '/api/auth/tokens', { name: document.getElementById('tok-name').value, scopes });
      state.tokens = (await api('GET', '/api/auth/tokens')).tokens;
      setSecret('API-токен для ' + res.name, res.token);
    } catch (err) { setErr(err); }
  };
  document.querySelectorAll('[data-rev-tok]').forEach(b => b.onclick = async () => {
    try { await api('DELETE', '/api/auth/tokens/' + b.dataset.revTok); state.tokens = (await api('GET', '/api/auth/tokens')).tokens; render(); } catch (err) { setErr(err); }
  });
}

loadAll().catch(setErr);
</script>
</body>
</html>`;
}
