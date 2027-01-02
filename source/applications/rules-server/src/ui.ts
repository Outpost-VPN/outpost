export interface UiOptions {
  basePath?: string;
  version?: string;
  demo?: boolean;
}

function inlineJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

export function renderUi(opts: UiOptions = {}): string {
  const basePath = (opts.basePath ?? "").replace(/\/+$/, "");
  const version = opts.version ?? "2.2.2";
  const demo = Boolean(opts.demo);

  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Outpost Rules</title>
<style>
  :root {
    --blue: #0B56D9;
    --blue-dark: #0849BA;
    --blue-soft: #EAF2FF;
    --blue-tint: #DCE9FF;
    --navy: #0A1430;
    --text: #17213D;
    --muted: #69748D;
    --line: #D9E3F0;
    --soft: #F6F9FE;
    --white: #FFFFFF;
    --green: #159447;
    --green-soft: #E9F8ED;
    --orange: #E97400;
    --orange-soft: #FFF8F1;
    --red: #D92D20;
    --red-soft: #FEF3F2;
    --red-line: #FECDCA;
  }
  *, *::before, *::after { box-sizing: border-box; }
  html, body { margin: 0; min-height: 100%; background: var(--white); color: var(--text); font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased; }
  button, input, select { font: inherit; }
  button { cursor: pointer; }
  button:disabled { opacity: .5; cursor: not-allowed; }
  h1, h2, h3, p { margin: 0; }
  code { background: var(--soft); border: 1px solid var(--line); padding: 2px 7px; border-radius: 7px; font-size: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--navy); }

  /* Layout matching Outpost Panel */
  .shell { display: flex; min-height: 100vh; }
  .sidebar { position: fixed; inset: 0 auto 0 0; width: 272px; background: var(--soft); border-right: 1px solid var(--line); padding: 24px 18px 20px; display: flex; flex-direction: column; gap: 20px; z-index: 20; }
  .brand { display: flex; align-items: center; gap: 12px; padding: 2px 6px; }
  .brand-mark { width: 42px; height: 42px; border-radius: 12px; background: linear-gradient(145deg, #0B56D9, #2E7BFF); display: grid; place-items: center; flex: 0 0 42px; box-shadow: 0 6px 16px rgba(11, 86, 217, .22); }
  .brand-copy strong { display: block; font-size: 18px; font-weight: 780; color: var(--navy); line-height: 1.1; letter-spacing: -.01em; }
  .brand-copy small { display: block; margin-top: 3px; font-size: 11px; font-weight: 600; color: var(--muted); }
  .nav { display: grid; gap: 5px; }
  .nav-btn { width: 100%; display: flex; align-items: center; gap: 11px; padding: 11px 13px; border: 0; border-radius: 11px; background: transparent; color: var(--muted); font-size: 14px; font-weight: 650; text-align: left; transition: background 140ms ease, color 140ms ease; }
  .nav-btn svg { width: 18px; height: 18px; flex: 0 0 18px; opacity: .85; }
  .nav-btn:hover { background: #EDF3FC; color: var(--text); }
  .nav-btn.active { background: var(--white); color: var(--blue); box-shadow: 0 1px 2px rgba(10, 20, 48, .05), 0 0 0 1px var(--line); }
  .nav-btn .pill { margin-left: auto; font-size: 11px; font-weight: 750; padding: 2px 7px; border-radius: 99px; background: var(--blue-soft); color: var(--blue); }
  .sidebar-foot { margin-top: auto; display: grid; gap: 10px; }
  .side-stat { background: var(--white); border: 1px solid var(--line); border-radius: 12px; padding: 12px 13px; }
  .side-stat-row { display: flex; justify-content: space-between; font-size: 12px; color: var(--muted); padding: 3px 0; }
  .side-stat-row strong { color: var(--navy); font-weight: 700; }
  .demo-chip { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; border-radius: 9px; background: var(--orange-soft); border: 1px solid #FAD9B4; color: #A65200; font-size: 11px; font-weight: 700; }

  .main { margin-left: 272px; flex: 1; min-width: 0; padding: 34px 40px 72px; background: var(--white); }
  .container { max-width: 980px; margin: 0 auto; }

  .eyebrow { display: block; color: var(--blue); font-size: 11px; font-weight: 750; letter-spacing: .1em; margin-bottom: 10px; text-transform: uppercase; }
  .page-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 18px; flex-wrap: wrap; margin-bottom: 22px; }
  .page-head h1 { font-size: 30px; font-weight: 780; color: var(--navy); letter-spacing: -.02em; line-height: 1.15; }
  .page-head p { margin-top: 8px; color: var(--muted); font-size: 14px; line-height: 1.5; max-width: 640px; }

  /* Buttons */
  .btn { height: 40px; padding: 0 15px; border: 0; border-radius: 10px; background: var(--blue); color: #fff; font-size: 13px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; gap: 7px; white-space: nowrap; transition: background 140ms ease, transform 80ms ease; }
  .btn:hover:not(:disabled) { background: var(--blue-dark); }
  .btn.small { height: 34px; padding: 0 11px; font-size: 12px; border-radius: 9px; }
  .btn.secondary { background: var(--blue-soft); color: var(--blue); }
  .btn.secondary:hover:not(:disabled) { background: var(--blue-tint); }
  .btn.quiet { background: var(--white); color: var(--text); border: 1px solid var(--line); }
  .btn.quiet:hover:not(:disabled) { background: var(--soft); }
  .btn.danger { background: var(--red-soft); color: var(--red); border: 1px solid var(--red-line); }
  .btn.danger:hover:not(:disabled) { background: #FEE4E2; }
  .btn svg { width: 15px; height: 15px; }

  .icon-btn { width: 30px; height: 30px; padding: 0; border: 1px solid var(--line); border-radius: 8px; background: var(--white); color: var(--muted); display: inline-grid; place-items: center; transition: background 120ms ease, color 120ms ease; }
  .icon-btn:hover:not(:disabled) { background: var(--soft); color: var(--navy); }
  .icon-btn.danger:hover:not(:disabled) { background: var(--red-soft); color: var(--red); border-color: var(--red-line); }
  .icon-btn svg { width: 14px; height: 14px; }

  input, select { height: 38px; padding: 0 12px; border: 1px solid var(--line); border-radius: 9px; background: var(--white); color: var(--text); font-size: 13px; }
  input:focus, select:focus { outline: 2px solid var(--blue-tint); border-color: var(--blue); }

  /* Cards & Banners */
  .card { background: var(--white); border: 1px solid var(--line); border-radius: 14px; overflow: hidden; margin-bottom: 18px; }
  .card-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 18px 20px; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
  .card-head h2 { font-size: 17px; font-weight: 760; color: var(--navy); }
  .card-head p { margin-top: 4px; font-size: 13px; color: var(--muted); }
  .card-body { padding: 18px 20px; }

  .status-banner { display: grid; grid-template-columns: 44px minmax(0, 1fr) auto; align-items: center; gap: 15px; padding: 16px 18px; border: 1px solid var(--blue-tint); border-radius: 14px; background: var(--soft); margin-bottom: 18px; }
  .status-banner.dirty { border-color: #B9D1FF; background: var(--blue-soft); }
  .status-mark { width: 44px; height: 44px; border-radius: 12px; background: var(--green-soft); color: var(--green); display: grid; place-items: center; }
  .status-banner.dirty .status-mark { background: var(--blue-tint); color: var(--blue); }
  .status-mark svg { width: 22px; height: 22px; }
  .status-copy strong { display: block; font-size: 15px; font-weight: 760; color: var(--navy); }
  .status-copy small { display: block; margin-top: 4px; font-size: 12px; color: var(--muted); line-height: 1.4; }
  .status-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

  .secret-box { background: var(--orange-soft); border: 1px solid #F7C988; border-radius: 13px; padding: 14px 16px; margin-bottom: 16px; }
  .secret-box strong { display: block; font-size: 13px; color: #8A4500; margin-bottom: 8px; }
  .secret-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .secret-row input { flex: 1; min-width: 200px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  .alert { padding: 11px 14px; border-radius: 10px; font-size: 13px; font-weight: 600; margin-bottom: 16px; display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .alert.err { background: var(--red-soft); border: 1px solid var(--red-line); color: var(--red); }
  .alert.ok { background: var(--green-soft); border: 1px solid #B7E4C7; color: var(--green); }

  /* Toolbar */
  .toolbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; }
  .search-wrap { position: relative; flex: 1; min-width: 220px; max-width: 380px; }
  .search-wrap svg { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); width: 15px; height: 15px; color: var(--muted); pointer-events: none; }
  .search-wrap input { width: 100%; padding-left: 36px; background: var(--soft); }
  .toolbar-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

  /* Add/Edit Form */
  .add-panel { background: var(--soft); border: 1px solid var(--line); border-radius: 13px; padding: 16px; margin-bottom: 16px; }
  .add-grid { display: grid; grid-template-columns: 112px 116px minmax(0, 1.3fr) minmax(0, 1fr) auto; gap: 8px; align-items: center; }

  /* Collapsible Groups (matching Outpost outpost-route-modes accordion) */
  .groups { display: grid; gap: 12px; }
  .group { border: 1px solid var(--line); border-radius: 14px; background: var(--white); overflow: hidden; transition: border-color 140ms ease; }
  .group.expanded { border-color: #C2D4EC; }
  .group-head { width: 100%; display: grid; grid-template-columns: 42px minmax(0, 1fr) auto 20px; align-items: center; gap: 12px; padding: 13px 16px; border: 0; background: var(--soft); color: var(--text); text-align: left; }
  .group.expanded .group-head { border-bottom: 1px solid var(--line); }
  .group-head:hover { background: #EEF4FD; }
  .group-icon { width: 42px; height: 42px; border-radius: 11px; background: var(--blue-tint); color: var(--blue); display: grid; place-items: center; }
  .group-icon.block { background: var(--red-soft); color: var(--red); }
  .group-icon.green { background: var(--green-soft); color: var(--green); }
  .group-icon svg { width: 20px; height: 20px; }
  .group-meta { min-width: 0; }
  .group-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .group-title strong { font-size: 15px; font-weight: 760; color: var(--navy); }
  .group-sub { margin-top: 3px; font-size: 12px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .group-stats { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .group-actions { display: flex; align-items: center; gap: 6px; }
  .chevron { width: 16px; height: 16px; color: var(--muted); transition: transform 180ms ease; }
  .group.expanded .chevron { transform: rotate(180deg); }

  .group-body { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows 240ms cubic-bezier(.22,1,.36,1), opacity 180ms ease; }
  .group.expanded .group-body { grid-template-rows: 1fr; opacity: 1; }
  .group-inner { min-height: 0; overflow: hidden; }
  .group-top-actions { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 16px; background: #FAFBFD; border-bottom: 1px solid var(--line); font-size: 12px; color: var(--muted); flex-wrap: wrap; }

  .rule-row { display: grid; grid-template-columns: 36px 76px 86px minmax(0, 1fr) auto; align-items: center; gap: 10px; padding: 10px 16px; border-bottom: 1px solid var(--line); font-size: 13px; background: var(--white); }
  .rule-row:last-child { border-bottom: 0; }
  .rule-row.off { opacity: .5; background: #FAFBFD; }
  .rule-pos { font-size: 11px; font-weight: 700; color: var(--muted); font-variant-numeric: tabular-nums; }
  .rule-matcher { font-size: 10px; font-weight: 780; color: var(--muted); letter-spacing: .04em; text-transform: uppercase; }
  .rule-value { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; color: var(--navy); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .rule-actions { display: flex; align-items: center; gap: 5px; }
  .edit-row { display: grid; grid-template-columns: 104px 108px minmax(0, 1.2fr) minmax(0, 1fr) auto; gap: 7px; padding: 10px 16px; border-bottom: 1px solid var(--line); background: var(--blue-soft); align-items: center; }

  /* Badges */
  .badge { display: inline-flex; align-items: center; justify-content: center; padding: 3px 8px; border-radius: 7px; font-size: 10px; font-weight: 800; letter-spacing: .03em; white-space: nowrap; }
  .badge.DIRECT, .badge.ok { background: var(--green-soft); color: var(--green); }
  .badge.PROXY, .badge.info { background: var(--blue-soft); color: var(--blue); }
  .badge.BLOCK, .badge.bad { background: var(--red-soft); color: var(--red); }
  .badge.neutral { background: var(--white); border: 1px solid var(--line); color: var(--muted); font-weight: 700; }

  /* Lists */
  .list-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 13px 20px; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
  .list-row:last-child { border-bottom: 0; }
  .list-row strong { font-size: 14px; color: var(--navy); }
  .list-row .meta { margin-top: 3px; font-size: 12px; color: var(--muted); }
  .inline-form { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .inline-form input { flex: 1; min-width: 220px; }
  .copy-field { display: flex; gap: 8px; align-items: center; background: var(--soft); border: 1px solid var(--line); border-radius: 10px; padding: 7px 10px; margin-top: 10px; }
  .copy-field code { border: 0; background: transparent; padding: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  /* Auth */
  .auth-wrap { min-height: 100vh; display: grid; place-items: center; padding: 24px; background: linear-gradient(155deg, #F6F9FE 0%, #EAF2FF 100%); }
  .auth-card { width: 100%; max-width: 440px; background: var(--white); border: 1px solid var(--line); border-radius: 18px; padding: 32px 28px; box-shadow: 0 20px 50px rgba(10, 20, 48, .08); }
  .auth-card .brand { padding: 0; margin-bottom: 20px; }
  .auth-card h1 { font-size: 24px; font-weight: 780; color: var(--navy); }
  .auth-card p { margin-top: 8px; font-size: 14px; color: var(--muted); line-height: 1.5; margin-bottom: 20px; }

  /* Mobile */
  .mobile-nav { display: none; }
  @media (max-width: 960px) {
    .sidebar { display: none; }
    .main { margin-left: 0; padding: 18px 16px 72px; }
    .mobile-nav { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 16px; border-bottom: 1px solid var(--line); background: var(--soft); position: sticky; top: 0; z-index: 20; flex-wrap: wrap; }
    .mobile-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
    .add-grid, .edit-row { grid-template-columns: 1fr 1fr; }
    .add-grid .span2, .edit-row .span2 { grid-column: span 2; }
    .status-banner { grid-template-columns: 40px minmax(0, 1fr); }
    .status-actions { grid-column: span 2; }
    .rule-row { grid-template-columns: 28px 66px 68px minmax(0, 1fr); }
    .rule-actions { grid-column: span 4; justify-content: flex-end; }
    .group-stats { display: none; }
  }
</style>
</head>
<body>
<div id="app">Загрузка…</div>
<script>
const BASE = ${inlineJson(basePath)};
const VERSION = ${inlineJson(version)};
const IS_DEMO = ${inlineJson(demo)};

const ICONS = {
  rules: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h10M4 18h16"/><circle cx="19" cy="12" r="2"/></svg>',
  servers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="6" rx="2"/><rect x="3" y="14" width="18" height="6" rx="2"/><circle cx="7" cy="7" r="1" fill="currentColor"/><circle cx="7" cy="17" r="1" fill="currentColor"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
  chevron: '<svg class="chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 15l-6-6-6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>',
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12"/></svg>',
  undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 00-15-6.7L3 13"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/></svg>',
  globe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/></svg>',
  bank: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M2 18h20"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9l5 3-5 3z"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z"/></svg>',
  block: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M5.7 5.7l12.6 12.6"/></svg>',
  bag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 7h12l1 13H5z"/><path d="M9 7a3 3 0 016 0"/></svg>',
  logo: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M12 3l8 4v6c0 4.6-3.4 8-8 9-4.6-1-8-4.4-8-9V7l8-4z" stroke="#fff" stroke-width="2.1" stroke-linejoin="round"/><path d="M8.5 12.5l2.5 2.5 4.8-5.2" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

const app = document.getElementById('app');
let tab = 'rules';
let search = '';
let showAdd = false;
let addGroup = '';
let editId = null;
let showHistory = false;
const expanded = new Set(['Российские домены и IP', 'Яндекс']);
let state = { auth: null, rules: null, revisions: [], feeds: [], passkeys: [], tokens: [], invitations: [], msg: null, err: null, secret: null };

const GROUP_ORDER = [
  'Реклама',
  'Российские домены и IP',
  'Банки (Сбер, Т-Банк)',
  'Яндекс',
  'VK и соцсети',
  'Маркетплейсы и сервисы',
  'Кинопаб',
  'Китайские сервисы и AI',
  'Служебные сети и IP',
  'Шрифты и утилиты',
  'Другое',
];

function groupVisual(name) {
  const n = name.toLowerCase();
  if (n.includes('реклам')) return { icon: ICONS.block, cls: 'block', desc: 'Блокировка рекламных и трекинг-доменов' };
  if (n.includes('российск')) return { icon: ICONS.globe, cls: 'green', desc: 'GeoSite tld-ru, category-ru, GeoIP ru, .ru/.рф' };
  if (n.includes('банк') || n.includes('сбер')) return { icon: ICONS.bank, cls: 'green', desc: 'Сбер, Т-Банк и платёжные домены' };
  if (n.includes('яндекс')) return { icon: ICONS.spark, cls: '', desc: 'Яндекс Go, поиск, облако, статика и Кинопоиск' };
  if (n.includes('vk') || n.includes('соц')) return { icon: ICONS.servers, cls: '', desc: 'VK, OK и CDN-домены' };
  if (n.includes('маркет')) return { icon: ICONS.bag, cls: 'green', desc: 'Wildberries, Ozon, Avito, 2ГИС, М.Видео' };
  if (n.includes('кинопаб') || n.includes('kino')) return { icon: ICONS.play, cls: '', desc: 'KinoPub и зеркала видеопотоков' };
  if (n.includes('китай') || n.includes('ai')) return { icon: ICONS.spark, cls: '', desc: 'Alibaba, Qwen, DeepSeek, Kimi, GLM' };
  if (n.includes('служебн') || n.includes('сет')) return { icon: ICONS.shield, cls: '', desc: 'Link-local, CGNAT, multicast и IPv6-служебные' };
  return { icon: ICONS.folder, cls: '', desc: 'Пользовательская группа правил' };
}

function esc(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function fmtTime(iso) {
  if (!iso) return 'никогда';
  const diff = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (diff < 1) return 'только что';
  if (diff < 60) return diff + ' мин назад';
  if (diff < 1440) return Math.round(diff / 60) + ' ч назад';
  return iso.slice(0, 16).replace('T', ' ') + ' UTC';
}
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
  return { id: c.id, rawId: bufToB64u(c.rawId), type: c.type,
    response: { clientDataJSON: bufToB64u(c.response.clientDataJSON), attestationObject: bufToB64u(c.response.attestationObject), transports: c.response.getTransports ? c.response.getTransports() : [] },
    clientExtensionResults: c.getClientExtensionResults(), authenticatorAttachment: c.authenticatorAttachment || undefined };
}
function serializeAuth(c) {
  return { id: c.id, rawId: bufToB64u(c.rawId), type: c.type,
    response: { clientDataJSON: bufToB64u(c.response.clientDataJSON), authenticatorData: bufToB64u(c.response.authenticatorData), signature: bufToB64u(c.response.signature), userHandle: c.response.userHandle ? bufToB64u(c.response.userHandle) : undefined },
    clientExtensionResults: c.getClientExtensionResults(), authenticatorAttachment: c.authenticatorAttachment || undefined };
}
async function api(method, path, body) {
  const headers = (method !== 'GET' && method !== 'HEAD') ? { 'content-type': 'application/json' } : {};
  const r = await fetch(BASE + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || ('HTTP ' + r.status));
  return data;
}
function refreshAlerts() {
  const el = document.getElementById('alerts');
  if (el) {
    el.innerHTML = renderAlerts();
    bindAlertClose();
    return true;
  }
  return false;
}
function setErr(e) {
  state.err = e?.message || String(e);
  state.msg = null;
  if (!refreshAlerts()) render();
}
function setMsg(m) { state.msg = m; state.err = null; render(); }
function setSecret(title, value) {
  state.secret = { title, value, copied: false };
  state.err = null; state.msg = null;
  render();
  const box = document.getElementById('secret-box');
  if (box) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function loadAll() {
  const auth = await api('GET', '/api/auth/state');
  if (!auth.authenticated) {
    state.auth = auth;
    state.rules = null; state.revisions = []; state.feeds = []; state.passkeys = []; state.tokens = []; state.invitations = [];
    state.secret = null; state.err = null; state.msg = null;
    return render();
  }
  const [rules, rev, feeds, passkeys, tokens, invitations] = await Promise.all([
    api('GET', '/api/rules'),
    api('GET', '/api/revisions'),
    api('GET', '/api/feeds'),
    api('GET', '/api/auth/passkeys'),
    api('GET', '/api/auth/tokens'),
    api('GET', '/api/auth/invitations'),
  ]);
  state.auth = auth;
  state.rules = rules; state.revisions = rev.revisions; state.feeds = feeds.feeds;
  state.passkeys = passkeys.passkeys; state.tokens = tokens.tokens; state.invitations = invitations.invitations;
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
    history.replaceState({}, '', BASE + '/');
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

function groupedRules() {
  const q = search.trim().toLowerCase();
  const map = new Map();
  for (const rule of state.rules.draft) {
    const name = rule.group || 'Другое';
    if (q && !rule.value.toLowerCase().includes(q) && !name.toLowerCase().includes(q) && !rule.matcher.toLowerCase().includes(q) && !rule.action.toLowerCase().includes(q)) continue;
    if (!map.has(name)) map.set(name, []);
    map.get(name).push(rule);
  }
  const names = [...map.keys()].sort((a, b) => {
    const ia = GROUP_ORDER.indexOf(a);
    const ib = GROUP_ORDER.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b, 'ru');
  });
  return names.map(name => ({ name, items: map.get(name) }));
}

function allGroupNames() {
  const set = new Set([...GROUP_ORDER, ...(state.rules?.groups || [])]);
  return [...set];
}

function renderAlerts() {
  const secretHtml = state.secret
    ? '<div id="secret-box" class="secret-box"><strong>' + esc(state.secret.title) + ' (сохраните сейчас — больше не покажется)</strong>' +
      '<div class="secret-row"><input id="secret-val" readonly value="' + esc(state.secret.value) + '">' +
      '<button type="button" class="btn small" id="btn-copy-secret">' + (state.secret.copied ? 'Скопировано' : 'Скопировать') + '</button>' +
      '<button type="button" class="btn small quiet" id="btn-close-secret">Скрыть</button></div></div>'
    : '';
  const errHtml = state.err ? '<div class="alert err"><span>' + esc(state.err) + '</span><button type="button" class="icon-btn danger" id="btn-close-err">✕</button></div>' : '';
  const okHtml = state.msg ? '<div class="alert ok"><span>' + esc(state.msg) + '</span><button type="button" class="icon-btn" id="btn-close-msg">✕</button></div>' : '';
  return secretHtml + errHtml + okHtml;
}

function renderAuth() {
  const invite = new URLSearchParams(location.search).get('invite');
  const head = '<div class="brand"><div class="brand-mark">' + ICONS.logo + '</div><div class="brand-copy"><strong>Outpost Rules</strong><small>Версия ' + esc(VERSION) + '</small></div></div>';
  if (!state.auth.initialized || invite) {
    return '<div class="auth-wrap"><div class="auth-card">' + head +
      '<h1>' + (invite ? 'Новый Passkey' : 'Первичная настройка') + '</h1>' +
      '<p>' + (invite ? 'Подключите дополнительное устройство по ссылке-приглашению.' : 'Создайте Passkey владельца для управления общими правилами маршрутизации.') + '</p>' +
      '<div id="alerts">' + renderAlerts() + '</div>' +
      '<input id="pk-label" placeholder="Название устройства (например MacBook)" style="width:100%;margin-bottom:10px">' +
      '<button class="btn" id="btn-reg" style="width:100%">Создать Passkey</button></div></div>';
  }
  return '<div class="auth-wrap"><div class="auth-card">' + head +
    '<h1>Вход в Outpost Rules</h1><p>Единый источник правил маршрутизации для ваших серверов Outpost.</p>' +
    '<div id="alerts">' + renderAlerts() + '</div><button class="btn" id="btn-login" style="width:100%">Войти по Passkey</button></div></div>';
}

function renderRulesTab() {
  const r = state.rules;
  const groups = groupedRules();
  const groupOpts = allGroupNames().map(g => '<option value="' + esc(g) + '"></option>').join('');
  const enabledCount = r.draft.filter(x => x.enabled).length;

  const addPanel = showAdd ? '<div class="add-panel"><form id="add-form">' +
    '<div class="add-grid">' +
      '<select id="f-action"><option>DIRECT</option><option>PROXY</option><option>BLOCK</option></select>' +
      '<select id="f-matcher"><option>SUFFIX</option><option>DOMAIN</option><option>IP_CIDR</option><option>GEOSITE</option><option>GEOIP</option></select>' +
      '<input class="span2" id="f-value" placeholder="example.com, category-ru или 203.0.113.1/32" required>' +
      '<input class="span2" id="f-group" list="group-list" value="' + esc(addGroup) + '" placeholder="Группа (например Яндекс)">' +
      '<button class="btn small" type="submit">Добавить</button>' +
    '</div></form></div>' : '';

  const qActive = search.trim().length > 0;
  const draft = r.draft;
  const draftIndex = new Map(draft.map((rule, i) => [rule.id, i]));
  const groupCards = groups.map(g => {
    const vis = groupVisual(g.name);
    const isOpen = qActive || expanded.has(g.name);
    const directN = g.items.filter(x => x.action === 'DIRECT').length;
    const blockN = g.items.filter(x => x.action === 'BLOCK').length;
    const proxyN = g.items.filter(x => x.action === 'PROXY').length;
    const stats = [
      '<span class="badge neutral">' + g.items.length + '</span>',
      directN ? '<span class="badge DIRECT">' + directN + ' DIRECT</span>' : '',
      proxyN ? '<span class="badge PROXY">' + proxyN + ' PROXY</span>' : '',
      blockN ? '<span class="badge BLOCK">' + blockN + ' BLOCK</span>' : '',
    ].join('');

    const rows = g.items.map((rule, idx) => {
      if (editId === rule.id) {
        return '<form class="edit-row" data-edit-form="' + rule.id + '">' +
          '<select name="action"><option' + (rule.action === 'DIRECT' ? ' selected' : '') + '>DIRECT</option><option' + (rule.action === 'PROXY' ? ' selected' : '') + '>PROXY</option><option' + (rule.action === 'BLOCK' ? ' selected' : '') + '>BLOCK</option></select>' +
          '<select name="matcher"><option' + (rule.matcher === 'SUFFIX' ? ' selected' : '') + '>SUFFIX</option><option' + (rule.matcher === 'DOMAIN' ? ' selected' : '') + '>DOMAIN</option><option' + (rule.matcher === 'IP_CIDR' ? ' selected' : '') + '>IP_CIDR</option><option' + (rule.matcher === 'GEOSITE' ? ' selected' : '') + '>GEOSITE</option><option' + (rule.matcher === 'GEOIP' ? ' selected' : '') + '>GEOIP</option></select>' +
          '<input class="span2" name="value" value="' + esc(rule.value) + '" required>' +
          '<input class="span2" name="group" list="group-list" value="' + esc(rule.group) + '" placeholder="Группа">' +
          '<div style="display:flex;gap:5px"><button class="btn small" type="submit">Ок</button><button class="btn small quiet" type="button" data-cancel-edit>Отмена</button></div>' +
        '</form>';
      }
      const di = draftIndex.get(rule.id);
      const canUp = di > 0 && (draft[di - 1].group || 'Другое') === g.name;
      const canDown = di >= 0 && di < draft.length - 1 && (draft[di + 1].group || 'Другое') === g.name;
      return '<div class="rule-row ' + (rule.enabled ? '' : 'off') + '">' +
        '<span class="rule-pos">' + (rule.position + 1) + '</span>' +
        '<span class="badge ' + rule.action + '">' + rule.action + '</span>' +
        '<span class="rule-matcher">' + rule.matcher + '</span>' +
        '<span class="rule-value" title="' + esc(rule.value) + '">' + esc(rule.value) + '</span>' +
        '<div class="rule-actions">' +
          '<button type="button" class="icon-btn" title="Выше" data-move="up" data-id="' + rule.id + '"' + (!canUp ? ' disabled' : '') + '>' + ICONS.up + '</button>' +
          '<button type="button" class="icon-btn" title="Ниже" data-move="down" data-id="' + rule.id + '"' + (!canDown ? ' disabled' : '') + '>' + ICONS.down + '</button>' +
          '<button type="button" class="icon-btn" title="Редактировать" data-edit="' + rule.id + '">' + ICONS.edit + '</button>' +
          '<button type="button" class="icon-btn" title="' + (rule.enabled ? 'Отключить' : 'Включить') + '" data-toggle="' + rule.id + '" data-en="' + (!rule.enabled) + '">' + ICONS.eye + '</button>' +
          '<button type="button" class="icon-btn danger" title="Удалить" data-del="' + rule.id + '">' + ICONS.trash + '</button>' +
        '</div></div>';
    }).join('');

    return '<section class="group ' + (isOpen ? 'expanded' : '') + '">' +
      '<button type="button" class="group-head" data-toggle-group="' + esc(g.name) + '" aria-expanded="' + isOpen + '">' +
        '<span class="group-icon ' + vis.cls + '">' + vis.icon + '</span>' +
        '<div class="group-meta"><div class="group-title"><strong>' + esc(g.name) + '</strong></div><div class="group-sub">' + esc(vis.desc) + '</div></div>' +
        '<div class="group-stats">' + stats + '</div>' +
        ICONS.chevron +
      '</button>' +
      '<div class="group-body"><div class="group-inner">' +
        '<div class="group-top-actions"><span>' + g.items.length + ' правил в группе</span>' +
          '<div class="group-actions">' +
            '<button type="button" class="btn small quiet" data-add-in="' + esc(g.name) + '">' + ICONS.plus + '<span>В группу</span></button>' +
            '<button type="button" class="btn small quiet" data-rename-group="' + esc(g.name) + '">Переименовать</button>' +
          '</div></div>' +
        rows +
      '</div></div></section>';
  }).join('');

  const revs = state.revisions.map(v => '<div class="list-row"><div><strong>Ревизия №' + v.version + '</strong> · ' + v.rulesCount + ' правил' +
    '<div class="meta">' + esc(fmtTime(v.created_at)) + ' · ' + esc(v.actor) + (v.note ? ' · ' + esc(v.note) : '') + '</div></div>' +
    (v.version !== r.activeVersion ? '<button class="btn small quiet" data-rollback="' + v.version + '">Откатить</button>' : '<span class="badge ok">Активна</span>') +
    '</div>').join('');

  return '<span class="eyebrow">ЕДИНЫЙ ИСТОЧНИК ПРАВИЛ</span>' +
    '<div class="page-head"><div><h1>Правила маршрутизации</h1><p>Группы существуют только здесь для удобства — серверы Outpost получают плоский упорядоченный список и накладывают его под свои локальные исключения.</p></div>' +
    '<button type="button" class="btn" id="btn-toggle-add">' + ICONS.plus + '<span>' + (showAdd ? 'Скрыть форму' : 'Добавить правило') + '</span></button></div>' +
    '<div id="alerts">' + renderAlerts() + '</div>' +
    '<div class="status-banner ' + (r.dirty ? 'dirty' : '') + '">' +
      '<span class="status-mark">' + (r.dirty ? ICONS.upload : ICONS.check) + '</span>' +
      '<div class="status-copy"><strong>' + (r.dirty ? 'Есть неопубликованные изменения' : 'Все правила опубликованы') + '</strong>' +
      '<small>Активная ревизия: №' + (r.activeVersion || '0') + ' · Правил в черновике: ' + r.draft.length + ' (' + enabledCount + ' вкл.) · Групп: ' + r.groups.length + '</small></div>' +
      '<div class="status-actions">' +
        (r.dirty ? '<input id="pub-note" placeholder="Заметка к публикации" style="height:34px;width:190px">' : '') +
        '<button type="button" class="btn small quiet" id="btn-discard"' + (!r.dirty || !r.activeVersion ? ' disabled' : '') + '>' + ICONS.undo + '<span>Отменить</span></button>' +
        '<button type="button" class="btn small" id="btn-publish"' + (!r.dirty || !r.draft.length ? ' disabled' : '') + '>' + ICONS.upload + '<span>Опубликовать</span></button>' +
      '</div></div>' +
    addPanel +
    '<datalist id="group-list">' + groupOpts + '</datalist>' +
    '<div class="toolbar">' +
      '<div class="search-wrap">' + ICONS.search + '<input id="search-input" value="' + esc(search) + '" placeholder="Поиск по домену, группе, действию…"></div>' +
      '<div class="toolbar-right">' +
        '<button type="button" class="btn small quiet" id="btn-expand-all">Развернуть все</button>' +
        '<button type="button" class="btn small quiet" id="btn-collapse-all">Свернуть все</button>' +
      '</div></div>' +
    '<div class="groups">' + (groupCards || '<div class="card"><div class="card-body" style="color:var(--muted)">По запросу правил не найдено.</div></div>') + '</div>' +
    '<section class="card" style="margin-top:20px">' +
      '<div class="card-head" style="cursor:pointer" id="btn-toggle-history"><div><h2>История ревизий</h2><p>Неизменяемые публикации и быстрый откат</p></div>' +
      '<span class="badge neutral">' + state.revisions.length + '</span></div>' +
      (showHistory ? (revs || '<div class="card-body" style="color:var(--muted)">Пока нет публикаций.</div>') : '') +
    '</section>';
}

function renderFeedsTab() {
  const feedUrl = location.origin + BASE + '/feed/v1/routes';
  const rows = state.feeds.map(f => {
    const synced = f.last_version && state.rules && f.last_version === state.rules.activeVersion;
    return '<div class="list-row"><div><strong>' + esc(f.name) + '</strong> ' +
      (synced ? '<span class="badge ok">Актуальная ревизия №' + f.last_version + '</span>' : '<span class="badge neutral">' + (f.last_version ? 'Ревизия №' + f.last_version : 'Ожидает первый запрос') + '</span>') +
      '<div class="meta">Синхронизация: ' + esc(fmtTime(f.last_fetched_at)) + (f.last_ip ? ' · IP ' + esc(f.last_ip) : '') + '</div></div>' +
      '<button type="button" class="btn small danger" data-rev-feed="' + f.id + '">Отозвать</button></div>';
  }).join('');
  return '<span class="eyebrow">СИНХРОНИЗАЦИЯ УЗЛОВ</span>' +
    '<div class="page-head"><div><h1>Серверы Outpost</h1><p>Каждый узел получает отдельный токен чтения и опрашивает feed раз в 30 минут с проверкой ETag.</p></div></div>' +
    '<div id="alerts">' + renderAlerts() + '</div>' +
    '<section class="card"><div class="card-head"><div><h2>Адрес подписки</h2><p>Укажите этот URL в разделе «Маршруты» на каждом сервере Outpost</p></div></div>' +
    '<div class="card-body"><div class="copy-field"><code>' + esc(feedUrl) + '</code><button type="button" class="btn small secondary" data-copy="' + esc(feedUrl) + '">' + ICONS.copy + '<span>Копировать</span></button></div>' +
    '<form id="feed-form" class="inline-form" style="margin-top:14px"><input id="feed-name" placeholder="Имя сервера (например outpost.example.com)" required><button class="btn" type="submit">' + ICONS.plus + '<span>Создать токен чтения</span></button></form></div></section>' +
    '<section class="card"><div class="card-head"><div><h2>Подключённые серверы</h2><p>Показываются только активные токены чтения</p></div><span class="badge neutral">' + state.feeds.length + '</span></div>' +
    (rows || '<div class="card-body" style="color:var(--muted)">Токенов пока нет.</div>') + '</section>';
}

function renderAccessTab() {
  const mcpUrl = location.origin + BASE + '/mcp';
  const pks = state.passkeys.map(k => '<div class="list-row"><div><strong>' + esc(k.label) + '</strong>' +
    '<div class="meta">Добавлен ' + esc(fmtTime(k.created_at)) + (k.last_used_at ? ' · использован ' + esc(fmtTime(k.last_used_at)) : '') + '</div></div>' +
    '<button type="button" class="btn small danger" data-del-pk="' + esc(k.id) + '"' + (state.passkeys.length <= 1 ? ' disabled' : '') + '>Удалить</button></div>').join('');
  const toks = state.tokens.map(t => '<div class="list-row"><div><strong>' + esc(t.name) + '</strong> ' +
    '<span class="badge info">' + esc(t.scopes.join(', ')) + '</span>' +
    '<div class="meta">' + (t.last_used_at ? 'Последнее использование: ' + esc(fmtTime(t.last_used_at)) : 'Ещё не использовался') + '</div></div>' +
    '<button type="button" class="btn small danger" data-rev-tok="' + t.id + '">Отозвать</button></div>').join('');
  const invs = state.invitations.map(inv => '<div class="list-row"><div><strong>' + esc(inv.label) + '</strong>' +
    '<div class="meta">Создано ' + esc(fmtTime(inv.created_at)) + ' · истекает ' + esc(inv.expires_at.slice(0, 16).replace('T', ' ')) + ' UTC</div></div>' +
    '<button type="button" class="btn small danger" data-rev-inv="' + esc(inv.id) + '">Отозвать</button></div>').join('');
  return '<span class="eyebrow">БЕЗОПАСНОСТЬ И АГЕНТЫ</span>' +
    '<div class="page-head"><div><h1>Доступ и MCP</h1><p>Управление Passkeys владельца, приглашениями для других устройств и API-токенами для AI-агентов.</p></div></div>' +
    '<div id="alerts">' + renderAlerts() + '</div>' +
    '<section class="card"><div class="card-head"><div><h2>Passkeys владельца</h2><p>Беспарольный вход на ' + esc(location.host) + '</p></div><span class="badge neutral">' + state.passkeys.length + '</span></div>' + pks +
    '<div class="card-body" style="border-top:1px solid var(--line)"><form id="inv-form" class="inline-form"><input id="inv-label" placeholder="Устройство (например iPhone)" required><button type="submit" class="btn secondary">Создать ссылку-приглашение</button></form></div>' +
    (invs ? '<div style="border-top:1px solid var(--line)"><div style="padding:10px 20px 4px;font-size:12px;font-weight:700;color:var(--muted)">Активные приглашения</div>' + invs + '</div>' : '') +
    '</section>' +
    '<section class="card"><div class="card-head"><div><h2>API-токены и MCP</h2><p>Полное управление правилами, группами, публикациями и статусом серверов через агента</p></div><span class="badge neutral">' + state.tokens.length + '</span></div>' +
    '<div class="card-body" style="border-bottom:1px solid var(--line)"><div class="copy-field"><code>' + esc(mcpUrl) + '</code><button type="button" class="btn small secondary" data-copy="' + esc(mcpUrl) + '">' + ICONS.copy + '<span>Копировать</span></button></div>' +
    '<form id="tok-form" style="display:grid;gap:10px;margin-top:14px"><input id="tok-name" placeholder="Название токена (например Manifest)" required>' +
    '<div style="display:flex;gap:14px;flex-wrap:wrap;font-size:13px">' +
      '<label><input type="checkbox" name="sc" value="rules:read" checked> rules:read</label>' +
      '<label><input type="checkbox" name="sc" value="rules:write" checked> rules:write</label>' +
      '<label><input type="checkbox" name="sc" value="feeds:read" checked> feeds:read</label>' +
      '<label><input type="checkbox" name="sc" value="feeds:write"> feeds:write</label>' +
    '</div><div><button type="submit" class="btn">Выпустить API-токен</button></div></form></div>' +
    (toks || '<div class="card-body" style="color:var(--muted)">Активных API-токенов нет.</div>') + '</section>';
}

function bindAlertClose() {
  const copySecret = document.getElementById('btn-copy-secret');
  if (copySecret) copySecret.onclick = async () => {
    const el = document.getElementById('secret-val');
    let ok = false;
    try {
      await navigator.clipboard.writeText(state.secret.value);
      ok = true;
    } catch {
      try {
        el.select();
        ok = Boolean(document.execCommand('copy'));
      } catch {
        ok = false;
      }
    }
    if (ok) {
      state.secret.copied = true;
      if (!refreshAlerts()) render();
    } else {
      setErr('Не удалось скопировать в буфер обмена');
    }
  };
  const closeSecret = document.getElementById('btn-close-secret');
  if (closeSecret) closeSecret.onclick = () => { state.secret = null; if (!refreshAlerts()) render(); };
  const closeErr = document.getElementById('btn-close-err');
  if (closeErr) closeErr.onclick = () => { state.err = null; if (!refreshAlerts()) render(); };
  const closeMsg = document.getElementById('btn-close-msg');
  if (closeMsg) closeMsg.onclick = () => { state.msg = null; if (!refreshAlerts()) render(); };
}

function render() {
  if (!state.auth || (state.auth.authenticated && !state.rules)) {
    if (state.err) {
      app.innerHTML = '<div class="auth-wrap"><div class="auth-card">' +
        '<div class="brand"><div class="brand-mark">' + ICONS.logo + '</div><div class="brand-copy"><strong>Outpost Rules</strong><small>Версия ' + esc(VERSION) + '</small></div></div>' +
        '<div id="alerts">' + renderAlerts() + '</div>' +
        '<button type="button" class="btn" id="btn-retry" style="width:100%">Повторить</button>' +
        '</div></div>';
      bindAlertClose();
      const retry = document.getElementById('btn-retry');
      if (retry) retry.onclick = () => { state.err = null; render(); loadAll().catch(setErr); };
    } else {
      app.textContent = 'Загрузка…';
    }
    return;
  }
  if (!state.auth.authenticated) {
    app.innerHTML = renderAuth();
    bindAlertClose();
    const reg = document.getElementById('btn-reg');
    if (reg) reg.onclick = () => {
      const p = new URLSearchParams(location.search);
      doRegister(p.get('claim') || undefined, p.get('invite') || undefined, document.getElementById('pk-label').value || 'Passkey');
    };
    const login = document.getElementById('btn-login');
    if (login) login.onclick = doLogin;
    return;
  }
  const activeNav = (id, label, icon, pill) => '<button type="button" class="nav-btn ' + (tab === id ? 'active' : '') + '" data-tab="' + id + '">' + icon + '<span>' + label + '</span>' + (pill !== undefined ? '<span class="pill">' + pill + '</span>' : '') + '</button>';
  const body = tab === 'rules' ? renderRulesTab() : tab === 'feeds' ? renderFeedsTab() : renderAccessTab();
  app.innerHTML = '<div class="shell">' +
    '<aside class="sidebar">' +
      '<div class="brand"><div class="brand-mark">' + ICONS.logo + '</div><div class="brand-copy"><strong>Outpost Rules</strong><small>Версия ' + esc(VERSION) + '</small></div></div>' +
      '<nav class="nav">' +
        activeNav('rules', 'Правила', ICONS.rules, state.rules.draft.length) +
        activeNav('feeds', 'Серверы Outpost', ICONS.servers, state.feeds.length) +
        activeNav('access', 'Доступ и MCP', ICONS.shield) +
      '</nav>' +
      '<div class="sidebar-foot">' +
        (IS_DEMO ? '<div class="demo-chip">Демо-режим · локальный стенд</div>' : '') +
        '<div class="side-stat">' +
          '<div class="side-stat-row"><span>Ревизия</span><strong>№' + (state.rules.activeVersion || '0') + '</strong></div>' +
          '<div class="side-stat-row"><span>Групп</span><strong>' + state.rules.groups.length + '</strong></div>' +
          '<div class="side-stat-row"><span>Узлов</span><strong>' + state.feeds.length + '</strong></div>' +
        '</div>' +
        (IS_DEMO ? '' : '<button type="button" class="btn small quiet" id="btn-logout" data-logout>Выйти</button>') +
      '</div>' +
    '</aside>' +
    '<div class="mobile-nav">' +
      '<div class="brand" style="padding:0"><div class="brand-mark" style="width:34px;height:34px;flex:0 0 34px">' + ICONS.logo + '</div><div class="brand-copy"><strong style="font-size:15px">Outpost Rules</strong></div></div>' +
      '<div class="mobile-tabs">' +
        '<button type="button" class="btn small ' + (tab === 'rules' ? '' : 'quiet') + '" data-tab="rules">Правила</button>' +
        '<button type="button" class="btn small ' + (tab === 'feeds' ? '' : 'quiet') + '" data-tab="feeds">Серверы</button>' +
        '<button type="button" class="btn small ' + (tab === 'access' ? '' : 'quiet') + '" data-tab="access">Доступ</button>' +
        (IS_DEMO ? '' : '<button type="button" class="btn small quiet" data-logout>Выйти</button>') +
      '</div>' +
    '</div>' +
    '<main class="main"><div class="container">' + body + '</div></main></div>';

  bind();
}

function bind() {
  document.querySelectorAll('[data-logout]').forEach(btn => btn.onclick = async () => {
    try {
      await api('POST', '/api/auth/logout');
      await loadAll();
    } catch (err) { setErr(err); }
  });
  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); });
  document.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => {
    try {
      await navigator.clipboard.writeText(b.dataset.copy);
      setMsg('Скопировано: ' + b.dataset.copy);
    } catch {
      setErr('Не удалось скопировать в буфер обмена');
    }
  });
  bindAlertClose();

  const toggleAdd = document.getElementById('btn-toggle-add');
  if (toggleAdd) toggleAdd.onclick = () => { showAdd = !showAdd; if (!showAdd) addGroup = ''; render(); };
  const searchEl = document.getElementById('search-input');
  if (searchEl) {
    searchEl.oninput = e => {
      const pos = e.target.selectionStart;
      search = e.target.value;
      render();
      const next = document.getElementById('search-input');
      if (next) { next.focus(); try { next.setSelectionRange(pos, pos); } catch {} }
    };
  }
  const expAll = document.getElementById('btn-expand-all');
  if (expAll) expAll.onclick = () => { allGroupNames().forEach(g => expanded.add(g)); render(); };
  const colAll = document.getElementById('btn-collapse-all');
  if (colAll) colAll.onclick = () => { expanded.clear(); render(); };
  const histBtn = document.getElementById('btn-toggle-history');
  if (histBtn) histBtn.onclick = () => { showHistory = !showHistory; render(); };

  document.querySelectorAll('[data-toggle-group]').forEach(b => b.onclick = () => {
    const name = b.dataset.toggleGroup;
    if (expanded.has(name)) expanded.delete(name); else expanded.add(name);
    render();
  });
  document.querySelectorAll('[data-add-in]').forEach(b => b.onclick = () => {
    addGroup = b.dataset.addIn; showAdd = true; expanded.add(addGroup); render();
    const v = document.getElementById('f-value'); if (v) v.focus();
  });
  document.querySelectorAll('[data-rename-group]').forEach(b => b.onclick = async () => {
    const from = b.dataset.renameGroup;
    const to = prompt('Новое название группы:', from);
    if (!to || !to.trim() || to.trim() === from) return;
    try {
      state.rules = await api('POST', '/api/rules/groups/rename', { from, to: to.trim() });
      expanded.delete(from); expanded.add(to.trim());
      setMsg('Группа переименована');
    } catch (err) { setErr(err); }
  });

  const addForm = document.getElementById('add-form');
  if (addForm) addForm.onsubmit = async e => {
    e.preventDefault();
    try {
      const grp = document.getElementById('f-group').value.trim();
      state.rules = await api('POST', '/api/rules', {
        action: document.getElementById('f-action').value,
        matcher: document.getElementById('f-matcher').value,
        value: document.getElementById('f-value').value,
        group: grp || undefined,
        enabled: true,
      });
      if (grp) expanded.add(grp);
      showAdd = false; addGroup = ''; state.err = null; render();
    } catch (err) { setErr(err); }
  };
  document.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { editId = b.dataset.edit; render(); });
  document.querySelectorAll('[data-cancel-edit]').forEach(b => b.onclick = () => { editId = null; render(); });
  document.querySelectorAll('[data-edit-form]').forEach(f => f.onsubmit = async e => {
    e.preventDefault();
    const id = f.dataset.editForm;
    try {
      state.rules = await api('PATCH', '/api/rules/' + id, {
        action: f.elements.action.value,
        matcher: f.elements.matcher.value,
        value: f.elements.value.value,
        group: f.elements.group.value.trim(),
      });
      const g = f.elements.group.value.trim();
      expanded.add(g || 'Другое');
      editId = null; state.err = null; render();
    } catch (err) { setErr(err); }
  });
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    try { state.rules = await api('DELETE', '/api/rules/' + b.dataset.del); state.err = null; render(); } catch (err) { setErr(err); }
  });
  document.querySelectorAll('[data-toggle]').forEach(b => b.onclick = async () => {
    try { state.rules = await api('PATCH', '/api/rules/' + b.dataset.toggle, { enabled: b.dataset.en === 'true' }); state.err = null; render(); } catch (err) { setErr(err); }
  });
  document.querySelectorAll('[data-move]').forEach(b => b.onclick = async () => {
    const draft = state.rules.draft;
    const ids = draft.map(x => x.id);
    const i = ids.indexOf(b.dataset.id);
    if (i < 0) return;
    const groupName = draft[i].group || 'Другое';
    const step = b.dataset.move === 'up' ? -1 : 1;
    const j = i + step;
    if (j < 0 || j >= draft.length || (draft[j].group || 'Другое') !== groupName) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try { state.rules = await api('POST', '/api/rules/reorder', { ids }); state.err = null; render(); } catch (err) { setErr(err); }
  });
  const pub = document.getElementById('btn-publish');
  if (pub) pub.onclick = async () => {
    try {
      const noteEl = document.getElementById('pub-note');
      state.rules = await api('POST', '/api/rules/publish', { note: noteEl ? noteEl.value : '' });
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
      state.invitations = (await api('GET', '/api/auth/invitations')).invitations;
      setSecret('Ссылка-приглашение для ' + res.label + ' (24 часа)', res.url);
    } catch (err) { setErr(err); }
  };
  document.querySelectorAll('[data-rev-inv]').forEach(b => b.onclick = async () => {
    try {
      await api('DELETE', '/api/auth/invitations/' + encodeURIComponent(b.dataset.revInv));
      state.invitations = (await api('GET', '/api/auth/invitations')).invitations;
      render();
    } catch (err) { setErr(err); }
  });
  document.querySelectorAll('[data-del-pk]').forEach(b => b.onclick = async () => {
    try {
      await api('DELETE', '/api/auth/passkeys/' + encodeURIComponent(b.dataset.delPk));
      await loadAll();
    } catch (err) { setErr(err); }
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
