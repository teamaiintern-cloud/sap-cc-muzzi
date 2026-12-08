import fs from 'node:fs';
import path from 'node:path';

// Builds the functional My Learning dashboard (learning.sap.com/my-learning)
// as static pages that reuse the captured SAP Learning shell (masthead,
// footer, design-system CSS) and talk to the local FastAPI backend for
// profile, interests, activity and certifications.

const PAGES_DIR = path.resolve(process.cwd(), 'public/captured/training/pages');
const SHELL_SOURCE = path.join(PAGES_DIR, 'learning/browse.html');

const shell = fs.readFileSync(SHELL_SOURCE, 'utf8');
const mainStart = shell.indexOf('<main');
const mainEnd = shell.indexOf('</main>') + '</main>'.length;
if (mainStart < 0 || mainEnd < 7) throw new Error('shell <main> not found');
const HEAD = shell.slice(0, mainStart);
const FOOT = shell.slice(mainEnd);

const CSS = `
<style>
:root{--ml-blue:#0a6ed1;--ml-banner1:#0064d9;--ml-banner2:#0047ab;--ml-bg:#f5f6f7;--ml-text:#1d2d3e;--ml-muted:#556b82;}
.ml-main{background:var(--ml-bg);min-height:60vh;font-family:"72",Arial,Helvetica,sans-serif;color:var(--ml-text);}
.ml-layout{display:flex;max-width:100%;align-items:stretch;}
.ml-sidebar{background:#fff;width:300px;min-width:260px;padding:32px 0 24px;border-right:1px solid #e5e5e5;display:flex;flex-direction:column;}
.ml-sidebar nav{flex:1;}
.ml-nav-item{display:flex;align-items:center;gap:14px;padding:12px 28px;color:var(--ml-text);text-decoration:none;font-size:15px;border-left:3px solid transparent;}
.ml-nav-item svg{width:18px;height:18px;fill:var(--ml-muted);flex:none;}
.ml-nav-item:hover{background:#f0f4fa;text-decoration:none;}
.ml-nav-item.active{color:var(--ml-blue);font-weight:700;border-left-color:var(--ml-blue);background:#f0f6fd;}
.ml-nav-item.active svg{fill:var(--ml-blue);}
.ml-sidebar .ml-help{margin-top:24px;border-top:1px solid #eee;padding-top:16px;}
.ml-content{flex:1;padding:0 0 48px;}
.ml-banner{background:linear-gradient(100deg,var(--ml-banner1),var(--ml-banner2));color:#fff;padding:44px 48px 40px;}
.ml-banner .ml-hi{font-size:17px;margin:0 0 4px;opacity:.95;color:#fff !important;}
.ml-banner h1{font-size:38px;font-weight:400;margin:0;line-height:1.15;color:#fff !important;}
.ml-body{padding:28px 48px;max-width:1100px;}
.ml-card{background:#fff;border-radius:12px;padding:26px 30px;margin-bottom:24px;box-shadow:0 1px 4px rgba(30,45,60,.08);}
.ml-card h2{font-size:21px;margin:0 0 16px;font-weight:700;}
.ml-card h2 .ml-browse-all{float:right;font-size:14px;font-weight:400;}
.ml-btn{display:inline-flex;align-items:center;gap:8px;border:1px solid var(--ml-blue);color:var(--ml-blue);background:#fff;border-radius:8px;padding:9px 18px;font-size:14px;font-weight:600;cursor:pointer;text-decoration:none;}
.ml-btn:hover{background:#f0f6fd;}
.ml-btn-primary{background:var(--ml-blue);color:#fff;border-color:var(--ml-blue);}
.ml-btn-primary:hover{background:#085caf;}
.ml-pill{display:inline-block;background:#e8f1fb;color:var(--ml-blue);border-radius:16px;padding:7px 16px;font-size:14px;margin:0 8px 8px 0;text-decoration:none;}
.ml-pill:hover{background:#d6e7f9;}
.ml-chip{display:inline-flex;align-items:center;gap:8px;background:#e8f1fb;color:var(--ml-text);border-radius:16px;padding:7px 14px;font-size:14px;margin:0 8px 8px 0;}
.ml-chip button{border:0;background:none;color:var(--ml-muted);cursor:pointer;font-size:15px;padding:0;line-height:1;}
.ml-cols{display:grid;grid-template-columns:repeat(4,1fr);gap:24px;}
.ml-col h3{display:flex;align-items:center;gap:10px;font-size:16px;margin:0 0 12px;font-weight:700;}
.ml-col h3 .ml-ico{width:40px;height:40px;border-radius:10px;display:flex;align-items:center;justify-content:center;flex:none;}
.ml-col h3 .ml-ico svg{width:20px;height:20px;}
.ml-link-list{list-style:none;margin:0;padding:0;}
.ml-link-list li{border-bottom:1px solid #eee;}
.ml-link-list a{display:flex;justify-content:space-between;align-items:center;padding:10px 0;color:var(--ml-blue);text-decoration:none;font-size:14px;}
.ml-link-list a:hover{text-decoration:underline;}
.ml-link-list a::after{content:"›";color:var(--ml-muted);}
.ml-empty{color:var(--ml-muted);font-size:14px;padding:8px 0;}
.ml-list{list-style:none;margin:0;padding:0;}
.ml-list li{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:14px 0;border-bottom:1px solid #eee;}
.ml-list .ml-item-title{font-size:15px;font-weight:600;}
.ml-list .ml-item-meta{font-size:13px;color:var(--ml-muted);margin-top:2px;}
.ml-list .ml-item-actions{display:flex;gap:8px;flex:none;}
.ml-tag{display:inline-block;font-size:12px;border-radius:10px;padding:2px 10px;background:#e5f3e8;color:#1e7b34;margin-left:8px;}
.ml-progress{height:6px;background:#e5e5e5;border-radius:6px;overflow:hidden;margin-top:8px;max-width:280px;}
.ml-progress>span{display:block;height:100%;background:#0070f2;}
.ml-modal-overlay{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:100000;display:none;align-items:center;justify-content:center;}
.ml-modal-overlay.open{display:flex;}
.ml-modal{background:#fff;border-radius:12px;max-width:640px;width:92%;max-height:80vh;overflow:auto;padding:28px 32px;}
.ml-modal h3{margin:0 0 6px;font-size:20px;}
.ml-modal p.ml-sub{color:var(--ml-muted);font-size:14px;margin:0 0 18px;}
.ml-interest-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px 24px;margin-bottom:22px;}
.ml-interest-grid label{display:flex;align-items:center;gap:10px;font-size:14px;padding:7px 4px;cursor:pointer;border-radius:6px;}
.ml-interest-grid label:hover{background:#f0f6fd;}
.ml-modal-actions{display:flex;justify-content:flex-end;gap:12px;}
.ml-field{display:block;font-size:13px;font-weight:700;margin:0 0 12px;}
.ml-field input{display:block;width:100%;box-sizing:border-box;margin-top:6px;font:inherit;font-weight:400;border:1px solid #d5dadd;border-radius:8px;padding:10px 12px;}
.ml-pay-row{display:grid;grid-template-columns:1fr 1fr;gap:12px;}
.ml-card-line{position:relative;}
.ml-card-line input{padding-right:96px;}
.ml-brand{position:absolute;right:12px;bottom:10px;font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#556b82;}
.ml-btn:disabled{opacity:.45;cursor:default;}
.ml-official{padding:32px 40px 56px;color:var(--ml-text);font-family:"72",Arial,Helvetica,sans-serif;}
.ml-official h1,.ml-official h2,.ml-official h3,.ml-official p,.ml-official button{font-family:inherit;color:var(--ml-text);font-weight:400;}
.ml-official>h1{margin:0;font-size:32px;font-weight:700;color:var(--ml-blue);line-height:1.2;}
.ml-tabs{display:flex;gap:10px;margin:18px 0 0;}
.ml-tab{border:0;background:#eceff1;color:var(--ml-text);border-radius:8px;padding:7px 16px;font:inherit;font-size:14px;font-weight:600;cursor:pointer;}
.ml-tab.on{background:#223548;color:#fff;}
.ml-section{margin:28px 0 0;font-size:28px;font-weight:700;color:var(--ml-text);}
.ml-panel{background:#fff;border-radius:16px;padding:36px 40px;margin-top:22px;max-width:860px;}
.ml-panel h2{font-size:26px;line-height:1.3;font-weight:700;margin:0 0 14px;color:var(--ml-text);}
.ml-panel h3{font-size:16px;margin:18px 0 8px;font-weight:700;color:var(--ml-text);}
.ml-panel p{font-size:15px;line-height:1.55;margin:0 0 12px;color:var(--ml-text);font-weight:400;}
.ml-panel a{color:var(--ml-blue);text-decoration:none;font-weight:400;}
.ml-panel a:hover{text-decoration:underline;}
.ml-actions{display:flex;flex-direction:column;align-items:flex-start;gap:12px;margin-top:20px;}
.ml-official .ml-btn{border-color:#d5dadd;color:var(--ml-text);font-weight:600;}
.ml-official .ml-btn-primary,.ml-official .ml-btn-primary:hover{background:var(--ml-blue);border-color:var(--ml-blue);color:#fff;}
@media(max-width:900px){.ml-cols{grid-template-columns:1fr 1fr;}.ml-sidebar{display:none;}}
</style>`;

const ICONS = {
  home: '<svg viewBox="0 0 16 16"><path d="M8 1 1 7h2v7h4v-4h2v4h4V7h2z"/></svg>',
  activity: '<svg viewBox="0 0 16 16"><path d="M2 2h12v2H2zm0 5h12v2H2zm0 5h8v2H2z"/></svg>',
  cert: '<svg viewBox="0 0 16 16"><path d="M8 1a4 4 0 0 1 2.2 7.3l1.3 5.2-3.5-2-3.5 2 1.3-5.2A4 4 0 0 1 8 1zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4z"/></svg>',
  practice: '<svg viewBox="0 0 16 16"><path d="M1 2h14v9H9v2h3v2H4v-2h3v-2H1zm2 2v5h10V4z"/></svg>',
  live: '<svg viewBox="0 0 16 16"><path d="M2 3h12v8H2zm4 10h4v2H6zM4 5v4l4-2z"/></svg>',
  sub: '<svg viewBox="0 0 16 16"><path d="M2 4h12v2H2zm0 4h12v2H2zm0 4h8v2H2z"/></svg>',
  instructor: '<svg viewBox="0 0 16 16"><path d="M8 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM2 14c0-3 3-4.5 6-4.5s6 1.5 6 4.5z"/></svg>',
  help: '<svg viewBox="0 0 16 16"><path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zm.9 11H7v-1.9h1.9zM9 9H7c0-2.5 2-2.3 2-3.5a1 1 0 0 0-2 0H5a3 3 0 0 1 6 0C11 7.4 9 7 9 9z"/></svg>',
  monitor: '<svg viewBox="0 0 20 20" fill="#7a4eb3"><path d="M2 3h16v10h-6v2h3v2H5v-2h3v-2H2zm2 2v6h12V5z"/></svg>',
  cloud: '<svg viewBox="0 0 20 20" fill="#0a6ed1"><path d="M6 16a4 4 0 0 1-.4-8A5.5 5.5 0 0 1 16 9a3.5 3.5 0 0 1 0 7z"/></svg>',
  role: '<svg viewBox="0 0 20 20" fill="#c0392b"><path d="M10 3a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM2 17c0-3.5 4-5 8-5s8 1.5 8 5z"/></svg>',
  industry: '<svg viewBox="0 0 20 20" fill="#5b9e2f"><path d="M3 17V7l5 3V7l5 3V4h4v13z"/></svg>',
};

function sidebar(active) {
  const items = [
    ['index', '/learning/my-learning', 'My Learning', ICONS.home],
    ['activity', '/learning/my-learning/activity', 'Activity', ICONS.activity],
    ['certifications', '/learning/my-learning/certifications', 'Certifications', ICONS.cert],
    ['practice-systems', '/learning/my-learning/practice-systems', 'Practice Systems', ICONS.practice],
    ['live-sessions', '/learning/my-learning/live-sessions', 'Live Sessions', ICONS.live],
    ['subscription', '/learning/my-learning/subscription', 'Subscription', ICONS.sub],
    ['instructor-led-training', '/learning/my-learning/instructor-led-training', 'Instructor-Led Training', ICONS.instructor],
  ];
  const nav = items.map(([key, href, label, icon]) =>
    `<a class="ml-nav-item${key === active ? ' active' : ''}" href="${href}">${icon}<span>${label}</span></a>`
  ).join('\n');
  return `<aside class="ml-sidebar">
<nav>${nav}</nav>
<div class="ml-help"><a class="ml-nav-item" href="/learning/helpcenter">${ICONS.help}<span>Help center</span></a></div>
</aside>`;
}

const INTEREST_OPTIONS = [
  'SAP S/4HANA Cloud Public Edition', 'SAP S/4HANA Cloud Private Edition', 'SAP S/4HANA',
  'SAP Business Technology Platform', 'SAP Business AI Platform', 'SAP Business Data Cloud',
  'Financial Management', 'Financial Accounting', 'Human Capital Management', 'SAP SuccessFactors',
  'Supply Chain Management', 'Procurement', 'Intelligent Spend Management', 'SAP Ariba',
  'Customer Experience', 'SAP Analytics Cloud', 'SAP Fiori', 'SAP Build', 'SAP Concur',
  'SAP Signavio', 'Artificial Intelligence', 'SAP HANA', 'SAP Integration Suite', 'SAP Datasphere',
];

const SHARED_JS = `
<script>
(function () {
  try {
    if (localStorage.getItem('sap-lh-sub-reset') !== '1') {
      localStorage.removeItem('sap-lh-subscription');
      localStorage.setItem('sap-lh-sub-reset', '1');
    }
  } catch (e) {}
  var API = (location.hostname === 'localhost' || location.hostname === '127.0.0.1') ? 'http://127.0.0.1:8000/api/v1' : '/api/v1';
  function readSession() {
    try { return JSON.parse(localStorage.getItem('sap-clone-session') || sessionStorage.getItem('sap-clone-session') || 'null'); } catch (e) { return null; }
  }
  function saveSession(s) {
    try {
      var v = JSON.stringify({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at || null });
      if (localStorage.getItem('sap-clone-session')) localStorage.setItem('sap-clone-session', v);
      else sessionStorage.setItem('sap-clone-session', v);
    } catch (e) {}
  }
  function loginRedirect() {
    /* local clone: no /login bounce on missing session */
  }
  async function refresh(s) {
    try {
      var r = await fetch(API + '/auth/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: s.refresh_token }) });
      if (!r.ok) return null;
      var next = await r.json();
      saveSession(next);
      return next;
    } catch (e) { return null; }
  }
  async function call(path, opts) {
    opts = opts || {};
    var s = readSession();
    if (!s) { return null; }
    if (s.expires_at && s.expires_at * 1000 - Date.now() < 60000) {
      s = await refresh(s);
      if (!s) { loginRedirect(); throw new Error('expired'); }
    }
    var r = await fetch(API + path, {
      method: opts.method || (opts.body ? 'POST' : 'GET'),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.access_token },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    if (r.status === 401) {
      var s2 = await refresh(s);
      if (!s2) { loginRedirect(); throw new Error('expired'); }
      r = await fetch(API + path, {
        method: opts.method || (opts.body ? 'POST' : 'GET'),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s2.access_token },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
      });
    }
    if (!r.ok) { var d = null; try { d = await r.json(); } catch (e) {} throw new Error((d && d.detail) || ('Request failed ' + r.status)); }
    return r.status === 204 ? null : r.json();
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function showSignedOut() {
    var next = encodeURIComponent(location.pathname);
    var link = '<a href="/login?next=' + next + '">sign in</a>';
    document.querySelectorAll('.ml-empty').forEach(function (el) {
      if (/loading/i.test(el.textContent || '')) el.innerHTML = 'Please ' + link + ' to view your learning.';
    });
    var seat = document.getElementById('mlSeat');
    if (seat && /loading/i.test(seat.textContent || '')) seat.textContent = 'Sign in to see your progress';
  }

  window.ML = { call: call, esc: esc, readSession: readSession, loginRedirect: loginRedirect };

  document.addEventListener('DOMContentLoaded', async function () {
    if (!readSession()) {
      var initPublic = window.ML_PAGE_INIT;
      if (__ML_PUBLIC__ && typeof initPublic === 'function') initPublic();
      else showSignedOut();
      return;
    }
    try {
      var profile = await call('/profile');
      var name = profile.first_name || (profile.display_name || '').split(' ')[0] || profile.email.split('@')[0];
      document.querySelectorAll('[data-ml-name]').forEach(function (el) { el.textContent = name; });
    } catch (e) { /* banner keeps generic text */ }
    var init = window.ML_PAGE_INIT;
    if (typeof init === 'function') init();
  });
})();
</script>`;

const INTERESTS_JS = `
<script>
window.ML_PAGE_INIT = function () {
  var INTERESTS = ${JSON.stringify(INTEREST_OPTIONS)};
  var overlay = document.getElementById('mlInterestModal');
  var grid = document.getElementById('mlInterestGrid');
  var chips = document.getElementById('mlChips');
  var current = [];

  grid.innerHTML = INTERESTS.map(function (p) {
    return '<label><input type="checkbox" value="' + ML.esc(p) + '"> ' + ML.esc(p) + '</label>';
  }).join('');

  function renderChips() {
    if (!current.length) {
      chips.innerHTML = '<span class="ml-empty">You have not added any interests yet. Add interests to personalize your recommendations.</span>';
      return;
    }
    chips.innerHTML = current.map(function (p) {
      return '<span class="ml-chip">' + ML.esc(p) + '<button data-remove="' + ML.esc(p) + '" title="Remove">&times;</button></span>';
    }).join('');
  }

  async function load() {
    try {
      var data = await ML.call('/profile/interests');
      current = data.products || [];
      renderChips();
    } catch (e) { chips.innerHTML = '<span class="ml-empty">Could not load interests.</span>'; }
  }

  document.getElementById('mlAddInterests').addEventListener('click', function () {
    grid.querySelectorAll('input').forEach(function (cb) { cb.checked = current.indexOf(cb.value) >= 0; });
    overlay.classList.add('open');
  });
  document.getElementById('mlInterestCancel').addEventListener('click', function () { overlay.classList.remove('open'); });
  overlay.addEventListener('click', function (e) { if (e.target === overlay) overlay.classList.remove('open'); });
  document.getElementById('mlInterestSave').addEventListener('click', async function () {
    var selected = [];
    grid.querySelectorAll('input:checked').forEach(function (cb) { selected.push(cb.value); });
    try {
      var data = await ML.call('/profile/interests', { method: 'PUT', body: { products: selected } });
      current = data.products || [];
      renderChips();
      overlay.classList.remove('open');
    } catch (e) { alert(e.message); }
  });
  chips.addEventListener('click', async function (e) {
    var p = e.target.getAttribute && e.target.getAttribute('data-remove');
    if (!p) return;
    var next = current.filter(function (x) { return x !== p; });
    try {
      var data = await ML.call('/profile/interests', { method: 'PUT', body: { products: next } });
      current = data.products || [];
      renderChips();
    } catch (err) { alert(err.message); }
  });

  load();

  var enrolledList = document.getElementById('mlEnrolled');
  if (enrolledList) {
    ML.call('/me/learnings').then(function (rows) {
      var active = (rows || []).filter(function (it) { return it.status !== 'completed'; });
      if (!rows || !rows.length) {
        enrolledList.innerHTML = '<li><span class="ml-empty">No enrolled courses yet. <a href="/learning/my-learning/activity">Add a course</a>.</span></li>';
        return;
      }
      enrolledList.innerHTML = rows.map(function (it) {
        return '<li><div><div class="ml-item-title">' + ML.esc(it.title) + (it.status === 'completed' ? '<span class="ml-tag">Completed</span>' : '<span class="ml-tag">In progress</span>') + '</div><div class="ml-item-meta">' + ML.esc(it.kind || 'course') + '</div></div></li>';
      }).join('') + '<li><span class="ml-empty">' + active.length + ' of 3 in progress. <a href="/learning/my-learning/activity">Continue or add a course</a>.</span></li>';
    }).catch(function () {
      enrolledList.innerHTML = '<li><span class="ml-empty">Sign in to see enrolled courses.</span></li>';
    });
  }
};
</script>`;

const ACTIVITY_JS = `
<script>
window.ML_PAGE_INIT = function () {
  var list = document.getElementById('mlActivityList');
  var addList = document.getElementById('mlAddList');
  var seat = document.getElementById('mlSeat');
  var search = document.getElementById('mlCourseSearch');
  var catalog = [];
  var items = [];
  var progress = {};
  function norm(s) { return String(s || '').replace(/\\s+/g, ' ').trim(); }
  function seats() { return items.filter(function (it) { return it.status !== 'completed'; }).length; }
  function matchOf(it) { return catalog.find(function (c) { return norm(c.title) === norm(it.title); }); }
  function render() {
    if (seat) seat.textContent = seats() + ' of 3 in progress';
    if (!items.length) {
      list.innerHTML = '<li><span class="ml-empty">No enrolled courses yet. Add one below. You can keep 3 in progress, and Continue brings you back to the next unit.</span></li>';
    } else {
      list.innerHTML = items.map(function (it) {
        var match = matchOf(it);
        var entry = match && progress[match.slug];
        if (!entry && match) {
          var titles = Object.keys(progress);
          for (var i = 0; i < titles.length; i++) {
            if (norm(progress[titles[i]].title) === norm(it.title)) entry = progress[titles[i]];
          }
        }
        var count = entry && entry.done ? entry.done.length : 0;
        var pct = it.status === 'completed' ? 100 : Math.round(count / 8 * 100);
        var view = match ? '<a class="ml-btn ml-btn-primary" href="/learning/courses/' + ML.esc(match.slug) + '?resume=1">Continue</a>' : '';
        return '<li><div style="flex:1"><div class="ml-item-title">' + ML.esc(it.title) + (it.status === 'completed' ? '<span class="ml-tag">Completed</span>' : '<span class="ml-tag">' + pct + '%</span>') + '</div>' +
          '<div class="ml-item-meta">' + ML.esc(it.kind || 'course') + (entry ? ' · ' + (entry.done || []).length + ' of 8 units' : '') + '</div>' +
          '<div class="ml-progress"><span style="width:' + pct + '%"></span></div></div>' +
          '<div class="ml-item-actions">' + view +
          '<button class="ml-btn" data-delete="' + it.id + '" data-slug="' + ML.esc(match ? match.slug : '') + '" data-title="' + ML.esc(it.title) + '">Remove</button></div></li>';
      }).join('');
    }
    var q = ((search && search.value) || '').trim().toLowerCase();
    var enrolled = {};
    items.forEach(function (it) { enrolled[norm(it.title)] = true; });
    var picks = catalog.filter(function (c) {
      if (enrolled[norm(c.title)]) return false;
      if (!q) return true;
      return (c.title + ' ' + (c.product || '') + ' ' + (c.code || '')).toLowerCase().indexOf(q) >= 0;
    }).slice(0, 8);
    if (addList) {
      addList.innerHTML = picks.map(function (c) {
        return '<li><div style="flex:1"><div class="ml-item-title">' + ML.esc(c.title) + '</div><div class="ml-item-meta">' + ML.esc([c.level, c.product, c.code].filter(Boolean).join(' · ')) + '</div></div>' +
          '<button class="ml-btn ml-btn-primary" data-add="' + ML.esc(c.slug) + '">Add</button></li>';
      }).join('') || '<li><span class="ml-empty">No courses match that search.</span></li>';
    }
  }
  async function load() {
    items = await ML.call('/me/learnings');
    var state = await ML.call('/me/state');
    progress = (state && state.courseProgress) || {};
    try { catalog = await (await fetch('/captured/training/assets/learning/hub-courses.json')).json(); } catch (e) { catalog = []; }
    render();
  }
  list.addEventListener('click', async function (e) {
    var d = e.target.getAttribute && e.target.getAttribute('data-delete');
    if (!d) return;
    try {
      await ML.call('/me/learnings/' + d, { method: 'DELETE' });
      var slug = e.target.getAttribute('data-slug');
      var title = e.target.getAttribute('data-title');
      var saved = await ML.call('/me/saved');
      var match = (saved || []).find(function (it) { return (slug && it.url === '/learning/courses/' + slug) || norm(it.title) === norm(title); });
      if (match) await ML.call('/me/saved/' + match.id, { method: 'DELETE' });
      if (slug) {
        var state = await ML.call('/me/state');
        var map = Object.assign({}, (state && state.courseProgress) || {});
        delete map[slug];
        await ML.call('/me/state', { method: 'PATCH', body: { data: { courseProgress: map } } });
        try {
          var local = JSON.parse(localStorage.getItem('sap-lh-course-progress') || '{}');
          delete local[slug];
          localStorage.setItem('sap-lh-course-progress', JSON.stringify(local));
        } catch (err) {}
      }
      load();
    } catch (err) { alert(err.message); }
  });
  if (addList) addList.addEventListener('click', async function (e) {
    var slug = e.target.getAttribute && e.target.getAttribute('data-add');
    if (!slug) return;
    var course = catalog.find(function (c) { return c.slug === slug; });
    if (!course) return;
    if (seats() >= 3) { alert('You can have 3 courses in progress. Complete or remove one before adding another.'); return; }
    try {
      await ML.call('/me/learnings', { method: 'POST', body: { title: course.title, kind: course.type === 'Learning Journey' ? 'journey' : 'course' } });
      await ML.call('/me/saved', { method: 'POST', body: { title: course.title, url: '/learning/courses/' + course.slug } });
      var state = await ML.call('/me/state');
      var map = Object.assign({}, (state && state.courseProgress) || {});
      if (!map[course.slug]) map[course.slug] = { done: [], total: 8, title: course.title, lastUnit: 0 };
      await ML.call('/me/state', { method: 'PATCH', body: { data: { courseProgress: map } } });
      try {
        var local = JSON.parse(localStorage.getItem('sap-lh-course-progress') || '{}');
        local[course.slug] = map[course.slug];
        localStorage.setItem('sap-lh-course-progress', JSON.stringify(local));
      } catch (err) {}
      await load();
    } catch (err) { alert(err.message); }
  });
  if (search) search.addEventListener('input', render);
  load().catch(function (e) {
    list.innerHTML = '<li><span class="ml-empty">Could not load activity: ' + ML.esc(e.message) + '</span></li>';
  });
};
</script>`;

const CERTS_JS = `
<script>
window.ML_PAGE_INIT = function () {
  var list = document.getElementById('mlCertList');
  var sub = document.getElementById('mlSubStatus');
  function subscription() {
    try { return JSON.parse(localStorage.getItem('sap-lh-subscription') || 'null'); } catch (e) { return null; }
  }
  function paymentPopup(plan) {
    var amount = /professional/i.test(plan) ? '€1,200' : /student/i.test(plan) ? '€0' : '€249';
    var overlay = document.getElementById('mlPay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'mlPay';
      overlay.className = 'ml-modal-overlay';
      document.body.appendChild(overlay);
      overlay.addEventListener('click', function (ev) { if (ev.target === overlay) overlay.classList.remove('open'); });
    }
    overlay.innerHTML = '<div class="ml-modal"><h3>Payment</h3><p class="ml-sub">' + ML.esc(plan) + '</p><p><strong>' + amount + '</strong> per user / year</p>' +
      '<label class="ml-field">Name on card<input autocomplete="off"></label>' +
      '<label class="ml-field">Card number<input inputmode="numeric" autocomplete="off" placeholder="•••• •••• •••• ••••"></label>' +
      '<div class="ml-pay-row"><label class="ml-field">Expiry<input autocomplete="off" placeholder="MM/YY"></label><label class="ml-field">CVC<input inputmode="numeric" autocomplete="off" placeholder="•••"></label></div>' +
      '<div class="ml-modal-actions"><button class="ml-btn" type="button" id="mlPayCancel">Cancel</button><button class="ml-btn ml-btn-primary" type="button" id="mlPayStop">Pay ' + amount + '</button></div></div>';
    overlay.classList.add('open');
    document.getElementById('mlPayCancel').onclick = function () { overlay.classList.remove('open'); };
    document.getElementById('mlPayStop').onclick = function () {};
  }
  function paintSub() {
    var s = subscription();
    if (!sub) return;
    if (!s) {
      sub.innerHTML = '<p><strong>No active subscription.</strong> SAP Certification exam attempts are included with SAP Learning Hub.</p>' +
        '<p style="margin-top:16px"><button class="ml-btn ml-btn-primary" id="mlSubscribe" type="button">Subscribe to get certified</button> ' +
        '<a class="ml-btn" href="/learning/learninghub-subscriptions">Compare plans</a></p>';
      return;
    }
    sub.innerHTML = '<p><strong>' + ML.esc(s.plan) + '</strong> is active. Certification attempts are included.</p>' +
      '<p class="ml-empty" style="margin-top:8px">Subscribed ' + ML.esc(new Date(s.since).toLocaleDateString()) + '.</p>' +
      '<p style="margin-top:16px"><a class="ml-btn ml-btn-primary" href="/learning/certifications">Browse certifications</a> ' +
      '<button class="ml-btn" id="mlUnsub" type="button">Unsubscribe</button></p>';
  }
  async function load() {
    paintSub();
    try {
      var items = (await ML.call('/me/saved')).filter(function (it) { return (it.url || '').indexOf('/certifications/') >= 0; });
      if (!items.length) {
        list.innerHTML = '<li><span class="ml-empty">No certificates yet. Open a certification and subscribe to take the assessment.</span></li>';
        return;
      }
      list.innerHTML = items.map(function (it) {
        var earned = (it.title || '').indexOf('Certificate:') === 0;
        return '<li><div><div class="ml-item-title"><a href="' + ML.esc(it.url) + '">' + ML.esc(it.title.replace(/^Certificate:\\s*/, '')) + '</a>' +
          (earned ? '<span class="ml-tag">Certified</span>' : '') + '</div><div class="ml-item-meta">' + (earned ? 'Digital certificate' : 'Saved') + '</div></div>' +
          '<div class="ml-item-actions"><a class="ml-btn" href="' + ML.esc(it.url) + '">Open</a><button class="ml-btn" data-delete="' + it.id + '">Remove</button></div></li>';
      }).join('');
    } catch (e) {
      list.innerHTML = '<li><span class="ml-empty">Could not load certifications: ' + ML.esc(e.message) + '</span></li>';
    }
  }
  document.body.addEventListener('click', async function (e) {
    if (e.target.id === 'mlSubscribe') { paymentPopup('SAP Learning Hub'); return; }
    if (e.target.id === 'mlUnsub') {
      localStorage.removeItem('sap-lh-subscription');
      paintSub();
      return;
    }
    var d = e.target.getAttribute && e.target.getAttribute('data-delete');
    if (!d) return;
    try { await ML.call('/me/saved/' + d, { method: 'DELETE' }); load(); } catch (err) { alert(err.message); }
  });
  load();
};
</script>`;

const PUBLIC_PAGES = new Set([
  'subscription',
  'practice-systems',
  'live-sessions',
  'instructor-led-training',
]);

function page({ title, active, content, js }) {
  const headWithTitle = HEAD.replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`);
  return `${headWithTitle}<main class="ml-main">
<div class="ml-layout">
${sidebar(active)}
<div class="ml-content">
${content}
</div>
</div>
</main>${FOOT}
${CSS}
${SHARED_JS.replace('__ML_PUBLIC__', PUBLIC_PAGES.has(active) ? 'true' : 'false')}
${js || ''}`;
}

function banner(inner) {
  return `<div class="ml-banner">
<p class="ml-hi">Welcome back, <span data-ml-name>there</span>!</p>
<h1>Where do you want to start today?</h1>
${inner || ''}
</div>`;
}

const learnColumn = (icon, bg, title, links) => `
<div class="ml-col">
<h3><span class="ml-ico" style="background:${bg}">${icon}</span>${title}</h3>
<ul class="ml-link-list">
${links.map(([label, href]) => `<li><a href="${href}">${label}</a></li>`).join('\n')}
</ul>
</div>`;

function loginNote(tag) {
  const head = tag === 'h2'
    ? '<h2>SAP Learning login is changing</h2>'
    : '<h3>SAP Learning login is changing</h3>';
  return `${head}
<p>SAP Universal ID is currently being <a href="/learning/helpcenter/certification-support/sap-universal-id">worked on</a>, which is also affecting the login to SAP Learning sites.</p>
<p>To continuously access your premium subscription benefits, instead of using your SAP Universal ID email address, please log in with the respective S-/P-user ID that carries the SAP Learning Hub subscription.</p>
<p>Don't know which of your S-/P-user IDs is holding a subscription? You can find a comprehensive list of your linked IDs in the <a href="/learning/helpcenter/certification-support/sap-universal-id">SAP Account Manager</a>.</p>
<p>PS: SAP Universal ID isn't going away. It will continue to store all your certifications, learning progress, all in one place!</p>`;
}

const PAGES = [
  {
    file: 'learning/my-learning.html',
    title: 'My Learning | SAP Learning',
    active: 'index',
    js: INTERESTS_JS,
    content: `${banner()}
<div class="ml-body">
<div class="ml-card">
<h2>Enrolled courses <a class="ml-browse-all" href="/learning/my-learning/activity">Manage</a></h2>
<ul class="ml-list" id="mlEnrolled"><li><span class="ml-empty">Loading…</span></li></ul>
</div>
<div class="ml-card">
<h2>My interests</h2>
<div id="mlChips"><span class="ml-empty">Loading…</span></div>
<button class="ml-btn" id="mlAddInterests">Add interests <span style="font-size:17px">＋</span></button>
</div>
<div class="ml-card">
<h2>For you</h2>
<a class="ml-pill" href="/learning/courses">Free learning resources</a>
<a class="ml-pill" href="/learning/learninghub-subscriptions">Upgrade your experience ↗</a>
</div>
<div class="ml-card">
<h2>Learn something new <a class="ml-browse-all" href="/learning/browse">Browse all</a></h2>
<div class="ml-cols">
${learnColumn(ICONS.monitor, '#f3eefe', 'By product', [
  ['SAP S/4HANA Cloud Public Edition', '/learning/products/s4hana-cloud'],
  ['SAP Concur', '/learning/browse/products/concur-expense'],
  ['SAP S/4HANA Cloud Private Edition', '/learning/products/s4hana-cloud-private'],
  ['Financial Accounting', '/learning/products/financial-management'],
  ['SAP Build', '/learning/products/business-technology-platform'],
])}
${learnColumn(ICONS.cloud, '#e5f3ff', 'By topic', [
  ['Artificial Intelligence', '/learning/artificial-intelligence'],
  ['Supply Chain Management', '/learning/products/supply-chain-management'],
  ['Financial Management', '/learning/products/financial-management'],
  ['Human Capital Management', '/learning/products/human-capital-management'],
  ['Intelligent Spend Management', '/learning/products/intelligent-spend-management'],
])}
${learnColumn(ICONS.role, '#fdeceb', 'By role', [
  ['Consultant', '/learning/browse/roles/consultant'],
  ['Developer', '/learning/browse/roles/developer'],
  ['Administrator', '/learning/browse/roles/administrator'],
  ['Business user', '/learning/browse/roles/business-user'],
  ['Data analyst', '/learning/browse/roles/data-analyst'],
])}
${learnColumn(ICONS.industry, '#eef7e6', 'By industry', [
  ['Automotive', '/learning/browse/industries/automotive'],
  ['Retail', '/learning/browse/industries/retail'],
  ['Utilities', '/learning/browse/industries/utilities'],
  ['Professional Services', '/learning/browse/industries/professional-services'],
  ['Industrial manufacturing', '/learning/browse/industries/industrial-manufacturing'],
])}
</div>
</div>
</div>
<div class="ml-modal-overlay" id="mlInterestModal">
<div class="ml-modal">
<h3>Add interests</h3>
<p class="ml-sub">Choose the SAP products and topics you want to learn about. We use them to personalize your recommendations.</p>
<div class="ml-interest-grid" id="mlInterestGrid"></div>
<div class="ml-modal-actions">
<button class="ml-btn" id="mlInterestCancel">Cancel</button>
<button class="ml-btn ml-btn-primary" id="mlInterestSave">Save interests</button>
</div>
</div>
</div>`,
  },
  {
    file: 'learning/my-learning/activity.html',
    title: 'Activity | My Learning | SAP Learning',
    active: 'activity',
    js: ACTIVITY_JS,
    content: `${banner()}
<div class="ml-body">
<div class="ml-card">
<h2>Enrolled courses <span id="mlSeat" style="float:right;font-size:14px;font-weight:400;color:#556b82"></span></h2>
<ul class="ml-list" id="mlActivityList"><li><span class="ml-empty">Loading…</span></li></ul>
</div>
<div class="ml-card">
<h2>Add a course</h2>
<p class="ml-empty">These are saved to your account. Eight courses are shown. You can have 3 in progress at a time.</p>
<input id="mlCourseSearch" type="search" placeholder="Search courses" aria-label="Search courses" style="font:inherit;border:1px solid #d5dadd;border-radius:8px;padding:8px 12px;width:100%;max-width:420px;margin:0 0 8px">
<ul class="ml-list" id="mlAddList"><li><span class="ml-empty">Loading…</span></li></ul>
</div>
</div>`,
  },
  {
    file: 'learning/my-learning/certifications.html',
    title: 'Certifications | My Learning | SAP Learning',
    active: 'certifications',
    js: CERTS_JS,
    content: `${banner()}
<div class="ml-body">
<div class="ml-card" id="mlSubStatus"><p class="ml-empty">Loading subscription…</p></div>
<div class="ml-card">
<h2>Your certifications <a class="ml-browse-all" href="/learning/certifications">Browse certifications</a></h2>
<ul class="ml-list" id="mlCertList"><li><span class="ml-empty">Loading…</span></li></ul>
</div>
</div>`,
  },
  {
    file: 'learning/my-learning/practice-systems.html',
    title: 'My Practice Systems | SAP Learning',
    active: 'practice-systems',
    js: `
<script>
window.ML_PAGE_INIT = function () {
  document.querySelectorAll('.ml-tab[data-tab]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.ml-tab[data-tab]').forEach(function (b) { b.classList.toggle('on', b === btn); });
      var tab = btn.getAttribute('data-tab');
      document.getElementById('mlPsEnrolled').hidden = tab !== 'enrolled';
      document.getElementById('mlPsArchived').hidden = tab !== 'archived';
    });
  });
};
</script>`,
    content: `<div class="ml-official">
<h1>My Practice Systems</h1>
<div class="ml-tabs" role="tablist">
<button class="ml-tab on" type="button" data-tab="enrolled">Enrolled</button>
<button class="ml-tab" type="button" data-tab="archived">Archived</button>
</div>
<div id="mlPsEnrolled">
<article class="ml-panel">
<h2>Unlock practice systems with SAP Learning Hub subscription</h2>
<p>Gain practical experience from live SAP environments and prepare for certification!</p>
${loginNote('h3')}
<div class="ml-actions">
<a class="ml-btn ml-btn-primary" href="/learning/practice-systems">Browse practice systems</a>
<a class="ml-btn" href="/learning/helpcenter/certification-support/sap-universal-id">Read more on upcoming changes</a>
</div>
</article>
</div>
<div id="mlPsArchived" hidden>
<article class="ml-panel"><p>No archived practice systems.</p></article>
</div>
</div>`,
  },
  {
    file: 'learning/my-learning/live-sessions.html',
    title: 'My Live Sessions | SAP Learning',
    active: 'live-sessions',
    content: `<div class="ml-official">
<h1>My Live Sessions</h1>
<div class="ml-tabs"><button class="ml-tab on" type="button">Upcoming</button></div>
<h2 class="ml-section">Upcoming</h2>
<article class="ml-panel">
<h2>Unlock live sessions with SAP experts through SAP Learning Hub subscription</h2>
<p>Enhance your skills, engage with peers, and deepen your understanding of SAP solutions in real time.</p>
<p>Already a subscriber? Make sure you're logged in with the account linked to your subscription.</p>
${loginNote('h3')}
<div class="ml-actions">
<a class="ml-btn ml-btn-primary" href="/learning/live-sessions">Browse live sessions</a>
<a class="ml-btn" href="/learning/helpcenter/certification-support/sap-universal-id">Read more on upcoming changes</a>
</div>
</article>
</div>`,
  },
  {
    file: 'learning/my-learning/subscription.html',
    title: 'My Subscription | SAP Learning',
    active: 'subscription',
    js: `
<script>
window.ML_PAGE_INIT = function () {
  var box = document.getElementById('mlPlan');
  function subscription() {
    try { return JSON.parse(localStorage.getItem('sap-lh-subscription') || 'null'); } catch (e) { return null; }
  }
  function paint() {
    var s = subscription();
    if (!s) {
      box.innerHTML = '<h2>Your subscription</h2><p><strong>No active subscription.</strong></p>' +
        '<p>Subscribe to SAP Learning Hub for practice systems, live sessions, and certification attempts.</p>' +
        '<div class="ml-actions"><button class="ml-btn ml-btn-primary" id="mlSubscribeNow" type="button">Subscribe</button>' +
        '<a class="ml-btn" href="/learning/learninghub-subscriptions">Compare plans</a></div>';
      return;
    }
    box.innerHTML = '<h2>Your subscription</h2><p><span class="ml-tag">Active</span></p>' +
      '<p style="margin-top:12px"><strong>' + ML.esc(s.plan) + '</strong> is subscribed.</p>' +
      '<p>Started ' + ML.esc(new Date(s.since).toLocaleDateString()) + '. Certification attempts included: ' + ML.esc(String(s.attempts)) + '.</p>' +
      '<div class="ml-actions"><button class="ml-btn" id="mlUnsub" type="button">Unsubscribe</button></div>';
  }
  function digits(value) { return String(value || '').replace(/\\D/g, '').slice(0, 16); }
  function luhn(num) {
    if (num.length !== 16) return false;
    var sum = 0, alt = false, i, n;
    for (i = num.length - 1; i >= 0; i--) {
      n = num.charCodeAt(i) - 48;
      if (alt) { n *= 2; if (n > 9) n -= 9; }
      sum += n;
      alt = !alt;
    }
    return sum % 10 === 0;
  }
  function brandName(num) {
    if (/^4/.test(num)) return 'Visa';
    if (/^3[47]/.test(num)) return 'Amex';
    if (/^(5[1-5]|2[2-7])/.test(num)) return 'Mastercard';
    return '';
  }
  function expiryOk(value) {
    var match = /^(\\d{2})\\/(\\d{2})$/.exec(value);
    if (!match) return false;
    var month = Number(match[1]);
    if (month < 1 || month > 12) return false;
    return new Date(2000 + Number(match[2]), month, 1) > new Date();
  }
  function paymentPopup(plan) {
    var amount = /professional/i.test(plan) ? '€1,200' : /student/i.test(plan) ? '€0' : '€249';
    var note = /student/i.test(plan) ? 'student edition' : 'per user / year';
    var overlay = document.getElementById('mlPay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'mlPay';
      overlay.className = 'ml-modal-overlay';
      document.body.appendChild(overlay);
      overlay.addEventListener('click', function (ev) { if (ev.target === overlay) overlay.classList.remove('open'); });
    }
    overlay.innerHTML = '<div class="ml-modal"><h3>Payment</h3><p class="ml-sub">' + ML.esc(plan) + '</p><p><strong>' + amount + '</strong> ' + note + '</p>' +
      '<label class="ml-field">Name on card<input id="ml-pay-name" autocomplete="off"></label>' +
      '<label class="ml-field ml-card-line">Card number<input id="ml-pay-card" inputmode="numeric" autocomplete="off" maxlength="19" placeholder="•••• •••• •••• ••••"><span class="ml-brand" id="ml-pay-brand"></span></label>' +
      '<div class="ml-pay-row"><label class="ml-field">Expiry<input id="ml-pay-exp" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="MM/YY"></label>' +
      '<label class="ml-field">CVV<input id="ml-pay-cvc" type="password" inputmode="numeric" autocomplete="off" maxlength="3" placeholder="•••"></label></div>' +
      '<div class="ml-modal-actions"><button class="ml-btn" type="button" id="mlPayCancel">Cancel</button><button class="ml-btn ml-btn-primary" type="button" id="mlPayStop" disabled>Pay ' + amount + '</button></div></div>';
    overlay.classList.add('open');
    var card = document.getElementById('ml-pay-card');
    var exp = document.getElementById('ml-pay-exp');
    var cvc = document.getElementById('ml-pay-cvc');
    var brand = document.getElementById('ml-pay-brand');
    var pay = document.getElementById('mlPayStop');
    function paintPay() {
      var num = digits(card.value);
      brand.textContent = brandName(num);
      pay.disabled = !(luhn(num) && expiryOk(exp.value) && /^\\d{3}$/.test(cvc.value));
    }
    card.addEventListener('input', function () {
      card.value = digits(card.value).replace(/(\\d{4})(?=\\d)/g, '$1 ');
      paintPay();
    });
    exp.addEventListener('input', function () {
      var d = digits(exp.value).slice(0, 4);
      exp.value = d.length > 2 ? d.slice(0, 2) + '/' + d.slice(2) : d;
      paintPay();
    });
    cvc.addEventListener('input', function () {
      cvc.value = digits(cvc.value).slice(0, 3);
      paintPay();
    });
    function wipe() {
      card.value = '';
      exp.value = '';
      cvc.value = '';
      brand.textContent = '';
      pay.disabled = true;
      overlay.classList.remove('open');
    }
    document.getElementById('mlPayCancel').onclick = wipe;
    pay.onclick = function () { if (!pay.disabled) wipe(); };
  }
  paint();
  document.body.addEventListener('click', function (e) {
    if (!e.target) return;
    if (e.target.id === 'mlSubscribeNow') paymentPopup('SAP Learning Hub');
    if (e.target.id === 'mlUnsub') {
      localStorage.removeItem('sap-lh-subscription');
      paint();
    }
  });
};
</script>`,
    content: `<div class="ml-official">
<h1>My Subscription</h1>
<article class="ml-panel">
${loginNote('h2')}
<div class="ml-actions">
<a class="ml-btn ml-btn-primary" href="/learning/helpcenter/certification-support/sap-universal-id">Read more on upcoming changes</a>
</div>
</article>
<article class="ml-panel" id="mlPlan"><p class="ml-empty">Loading subscription…</p></article>
</div>`,
  },
  {
    file: 'learning/my-learning/instructor-led-training.html',
    title: 'Instructor-Led Training | My Learning | SAP Learning',
    active: 'instructor-led-training',
    content: `<div class="ml-official">
<h1>Instructor-Led Training</h1>
<div class="ml-tabs"><button class="ml-tab on" type="button">Enrolled</button></div>
<article class="ml-panel">
<h2>Your next training starts here</h2>
<p>Explore all the resources available on our platform and discover new learning challenges.</p>
<p>Keep your favorites all in one place and come back any time.</p>
<div class="ml-actions">
<a class="ml-btn ml-btn-primary" href="/training-course-schedule">Browse instructor-led courses <span aria-hidden="true">↗</span></a>
</div>
</article>
</div>`,
  },
];

for (const p of PAGES) {
  const file = path.join(PAGES_DIR, p.file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, page(p), 'utf8');
  console.log('built', p.file);
}
console.log('Done.');
