'use strict';

// Every setting, grouped into tabs and cards.
// switches: [key, label, hint]  ·  checks: [key, label]  ·  list: [switchKey, listKey, label, hint, placeholder]
const TABS = [
  {
    id: 'video', label: 'Video',
    cards: [
      {
        wide: true,
        speed: true,
        switches: [
          ['speedKeys', 'Use speed keys', 'Shift+. faster · Shift+, slower, on the video under the mouse or the one playing'],
          ['videoKeys', 'Use YouTube keys', 'J back 10s · K pause · L forward 10s · ← → 5s. Only while a video plays or is under the mouse'],
        ],
        checks: [
          ['speedOverlay', 'Show speed on video'],
          ['rememberSpeed', 'Start new videos at my speed'],
        ],
      },
    ],
  },
  {
    id: 'cleanup', label: 'Clean up',
    cards: [
      {
        title: 'Page',
        switches: [
          ['hideAds', 'Hide ads', 'Promoted posts in feeds, comments and sidebar'],
          ['hideNags', 'Hide app and login nags', '"Get the app", sign-up walls and pop-ups'],
          ['hideAwards', 'Hide award buttons', ''],
          ['hideJoin', 'Hide Join on posts', 'In feeds. Join on a subreddit page stays'],
          ['hideRecentPosts', 'Hide Recent posts', 'The box on the right'],
          ['centerFeed', 'Centre the feed', 'When nothing is left on the right'],
          ['foldRight', 'Tuck away the community column', 'Click the ☰ at the right edge to show or hide it. The post never moves'],
        ],
      },
      {
        title: 'Top bar',
        switches: [
          ['hideCreate', 'Hide Create', ''],
          ['hideInbox', 'Hide inbox', 'The notifications bell'],
          ['hideAdvertise', 'Hide Advertise', ''],
          ['hideChat', 'Hide Chat', ''],
        ],
      },
      {
        title: 'Posts and search',
        switches: [
          ['hideModRecruit', 'Hide moderator ad', '"Help lead our community" beside posts'],
          ['hideRelated', 'Hide related posts', 'Beside and under a post'],
          ['hideAnswers', 'Hide Reddit Answers', 'AI suggestions under posts'],
          ['hideTrending', 'Hide trending searches', 'In the search box'],
          ['hideCommunityRecs', 'Hide community suggestions', '"Communities you might like" in the feed'],
        ],
      },
      {
        title: 'Focus',
        switches: [['hideHomeFeed', 'Hide home feed', 'Subreddits, Popular and search still work']],
      },
      {
        title: 'Left menu and footer',
        switches: [
          ['foldMenu', 'Start with the menu folded', 'Reddit then remembers what you pick'],
          ['hideGames', 'Hide Games', ''],
          ['hideNews', 'Hide News', ''],
          ['hideExplore', 'Hide Explore', ''],
          ['hideCommunities', 'Hide Communities', 'Your joined list. Recent stays'],
          ['hideStartCommunity', 'Hide Start a community', ''],
          ['hideCustomFeed', 'Hide Create a custom feed', ''],
          ['hideRedditLinks', 'Hide Reddit company links', 'About, Advertise, Developer Platform, Reddit Pro, Help, Blog, Careers, Press'],
          ['hideBestOf', 'Hide Best of Reddit', ''],
          ['hideLegal', 'Hide rules and legal links', 'Rules, Privacy, User Agreement, Accessibility, OSA, © line'],
        ],
      },
    ],
  },
  {
    id: 'reading', label: 'Reading',
    cards: [
      {
        title: 'Comments',
        switches: [
          ['threadColors', 'Colour thread lines', 'A different colour for each reply level'],
          ['collapseAutoMod', 'Fold AutoMod comments', 'Click to open them'],
          ['nextCommentKey', 'Enter jumps to next comment', 'On a post page, when you\'re not typing'],
        ],
      },
      {
        title: 'Images',
        switches: [
          ['uncroppedImages', 'Show whole images', 'Tall images aren\'t squeezed into a small box'],
          ['openImagesDirect', 'Open images directly', 'Just the image, not Reddit\'s page around it'],
        ],
        checks: [['fullSizeImages', 'Open the full size image']],
      },
      { title: 'Sort order', sorts: true },
      { title: 'Post size', zoom: true },
    ],
  },
  {
    id: 'blocking', label: 'Blocking',
    cards: [
      { wide: true, list: ['blockSubs', 'blockedSubs', 'Block subreddits', 'Their posts disappear from every feed', 'pics\nfunny'] },
      { wide: true, list: ['blockUsers', 'blockedUsers', 'Block users', 'Their posts and comments disappear', 'AutoModerator'] },
      { wide: true, list: ['blockWords', 'blockedWords', 'Block words', 'Hides posts with the word in the title, and comments that use it. Whole words only', 'spoiler\nelection'] },
    ],
  },
  {
    id: 'speed', label: 'Speed-ups',
    cards: [
      {
        title: 'Lighter pages',
        switches: [
          ['skipOffscreen', 'Skip off-screen posts', 'Long feeds and threads scroll smoothly'],
          ['noAnimations', 'Skip animations', 'Menus and pop-ups appear at once'],
        ],
      },
    ],
  },
];

const $ = (id) => document.getElementById(id);
const ORIGINS = { origins: ['https://*.reddit.com/*', 'https://*.redd.it/*'] };
let current = { ...MSR_DEFAULTS };
const confirmed = {};
const pending = new Map();
const refresh = new Map();
const failures = new Map();

function reportSaveErrors() {
  $('save-error').hidden = failures.size === 0;
  $('save-message').textContent = failures.size
    ? 'Couldn’t save changes. Retry before closing this popup.' : '';
}

// Start each write inside the input event, even if the popup is about to
// close. A stale completion must not undo a newer edit to the same field.
async function save(obj) {
  const [key] = Object.keys(obj);
  pending.set(key, obj);
  try {
    await browser.storage.local.set(obj);
    confirmed[key] = obj[key];
    if (pending.get(key) !== obj) return;
    failures.delete(key);
  } catch {
    if (pending.get(key) !== obj) return;
    failures.set(key, obj);
    current[key] = confirmed[key];
    refresh.get(key)?.(); // Leave text drafts intact for retry.
  } finally {
    if (pending.get(key) === obj) pending.delete(key);
    reportSaveErrors();
  }
}

$('retry-save').addEventListener('click', () => {
  for (const [key, obj] of failures) {
    if (pending.has(key)) continue;
    current[key] = obj[key];
    refresh.get(key)?.();
    save(obj);
  }
});

async function hasAccess() {
  try { return await browser.permissions.contains(ORIGINS); } catch { return true; }
}

function h(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v);
  }
  n.append(...kids.filter((k) => k != null));
  return n;
}

function bindInput(input, key) {
  input.checked = !!current[key];
  refresh.set(key, () => { input.checked = !!current[key]; });
  input.addEventListener('change', () => { current[key] = input.checked; save({ [key]: input.checked }); });
  return input;
}

function switchRow([key, label, hint]) {
  const input = bindInput(h('input', { type: 'checkbox', role: 'switch' }), key);
  return h('label', { class: 'row' },
    h('span', { class: 'switch' }, input, h('span', { 'aria-hidden': 'true' })),
    h('span', { class: 'label' }, h('span', { class: 'name' }, label), hint ? h('small', {}, hint) : null));
}

function checkRow([key, label]) {
  const input = bindInput(h('input', { type: 'checkbox' }), key);
  return h('label', { class: 'check' }, input, h('span', { class: 'box', 'aria-hidden': 'true' }), h('span', {}, label));
}

// ---------- max speed ----------
function speedBlock() {
  const out = h('output', { 'aria-live': 'polite' });
  const down = h('button', { type: 'button', 'aria-label': 'Lower max speed', onclick: () => bump(-1) }, '−');
  const up = h('button', { type: 'button', 'aria-label': 'Raise max speed', onclick: () => bump(1) }, '+');
  const render = () => {
    out.textContent = `${current.maxSpeed}×`;
    down.disabled = current.maxSpeed <= 1;
    up.disabled = current.maxSpeed >= 16;
  };
  function bump(dir) {
    current.maxSpeed = Math.min(16, Math.max(1, Math.round((current.maxSpeed + dir * 0.25) * 100) / 100));
    render();
    save({ maxSpeed: current.maxSpeed });
  }
  render();
  refresh.set('maxSpeed', render);
  const step = h('select', { id: 'speed-step' },
    ...[0.05, 0.1, 0.25, 0.5].map((v) => h('option', { value: String(v) }, `${v}×`)));
  step.value = String(current.speedStep);
  refresh.set('speedStep', () => { step.value = String(current.speedStep); });
  step.addEventListener('change', () => { current.speedStep = Number(step.value); save({ speedStep: current.speedStep }); });
  return h('div', { class: 'speed' },
    h('div', { class: 'speed-top' },
      h('span', { class: 'name' }, 'Max speed'),
      h('div', { class: 'stepper', role: 'group', 'aria-label': 'Max speed' }, down, out, up)),
    h('label', { class: 'step-field', for: 'speed-step' }, 'Step per press', step));
}

// ---------- post size ----------
function zoomBlock() {
  const out = h('output', { 'aria-live': 'polite' });
  const down = h('button', { type: 'button', 'aria-label': 'Make posts smaller', onclick: () => bump(-1) }, '−');
  const up = h('button', { type: 'button', 'aria-label': 'Make posts bigger', onclick: () => bump(1) }, '+');
  const render = () => {
    out.textContent = `${current.postZoom}%`;
    down.disabled = current.postZoom <= 80;
    up.disabled = current.postZoom >= 200;
  };
  function bump(dir) {
    current.postZoom = Math.min(200, Math.max(80, current.postZoom + dir * 10));
    render();
    save({ postZoom: current.postZoom });
  }
  render();
  refresh.set('postZoom', render);
  return h('div', { class: 'speed' },
    h('div', { class: 'speed-top' },
      h('span', { class: 'name' }, 'Size of posts and comments'),
      h('div', { class: 'stepper', role: 'group', 'aria-label': 'Post size' }, down, out, up)),
    h('small', {}, 'Only the feed and post column. Menus and top bar stay the same.'));
}

// ---------- sort order ----------
function pick(key, label, hint, options) {
  const sel = h('select', { id: 'pick-' + key }, ...options.map(([v, t]) => h('option', { value: v }, t)));
  sel.value = current[key] || '';
  refresh.set(key, () => { sel.value = current[key] || ''; });
  sel.addEventListener('change', () => { current[key] = sel.value; save({ [key]: sel.value }); });
  return h('label', { class: 'pick', for: 'pick-' + key }, h('span', { class: 'name' }, label), sel, hint ? h('small', {}, hint) : null);
}

function sortsBlock() {
  return h('div', {},
    switchRow(['rememberFeedSort', 'Remember feed sort', 'Pick Hot, New or Top once and every subreddit opens that way']),
    pick('feedSort', 'Subreddits open sorted by', '', [
      ['', 'Reddit\'s choice'], ['hot', 'Hot'], ['new', 'New'], ['top', 'Top'], ['rising', 'Rising'], ['controversial', 'Controversial']]),
    pick('commentSort', 'Comments sorted by', '', [
      ['', 'Reddit\'s choice'], ['confidence', 'Best'], ['top', 'Top'], ['new', 'New'], ['controversial', 'Controversial'], ['old', 'Old'], ['qa', 'Q&A']]));
}

// ---------- blocking lists ----------
function listBlock([switchKey, listKey, label, hint, placeholder]) {
  const ta = h('textarea', { 'aria-label': label, placeholder, spellcheck: 'false' });
  ta.value = (current[listKey] || []).join('\n');
  ta.addEventListener('input', () => {
    current[listKey] = ta.value.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
    save({ [listKey]: current[listKey] });
  });
  return h('div', { class: 'list' },
    switchRow([switchKey, label, hint]),
    ta,
    h('small', {}, 'One per line.'));
}

function card(c) {
  return h('section', { class: 'card' + (c.wide ? ' wide' : '') },
    c.title ? h('h2', {}, c.title) : null,
    ...(c.switches || []).map(switchRow),
    c.speed ? speedBlock() : null,
    c.sorts ? sortsBlock() : null,
    c.zoom ? zoomBlock() : null,
    c.list ? listBlock(c.list) : null,
    c.checks ? h('div', { class: 'checks' }, ...c.checks.map(checkRow)) : null);
}

// ---------- tabs ----------
function selectTab(id, focus = false) {
  for (const t of document.querySelectorAll('.tab')) {
    const sel = t.dataset.id === id;
    t.setAttribute('aria-selected', String(sel));
    t.tabIndex = sel ? 0 : -1;
    if (sel && focus) t.focus();
  }
  for (const p of document.querySelectorAll('.panel')) p.hidden = p.dataset.id !== id;
  try { localStorage.setItem('rp-tab', id); } catch { /* ignore */ }
}

function render() {
  const tabs = $('tabs');
  const panels = $('panels');
  for (const tab of TABS) {
    tabs.append(h('button', {
      type: 'button', class: 'tab', role: 'tab', id: 'tab-' + tab.id, 'data-id': tab.id,
      'aria-controls': 'panel-' + tab.id, onclick: () => selectTab(tab.id),
    }, tab.label));
    panels.append(h('div', {
      class: 'panel', role: 'tabpanel', id: 'panel-' + tab.id, 'data-id': tab.id, 'aria-labelledby': 'tab-' + tab.id,
    }, ...tab.cards.map(card)));
  }
  tabs.addEventListener('keydown', (e) => {
    const ids = TABS.map((t) => t.id);
    const i = ids.indexOf(document.activeElement?.dataset?.id);
    if (i < 0) return;
    if (e.key === 'ArrowRight') selectTab(ids[(i + 1) % ids.length], true);
    else if (e.key === 'ArrowLeft') selectTab(ids[(i - 1 + ids.length) % ids.length], true);
    else if (e.key === 'Home') selectTab(ids[0], true);
    else if (e.key === 'End') selectTab(ids[ids.length - 1], true);
    else return;
    e.preventDefault();
  });
  let start = null;
  try { start = localStorage.getItem('rp-tab'); } catch { /* ignore */ }
  selectTab(TABS.some((t) => t.id === start) ? start : TABS[0].id);
}

// ---------- power button (whole add-on on/off) ----------
// Everything switches on and off on open pages straight away, so there's no reload to ask for.
function setupPower() {
  const show = (isOn) => {
    $('power').setAttribute('aria-checked', String(isOn));
    $('power').title = isOn ? 'Turn everything off' : 'Turn everything on';
    document.body.classList.toggle('off', !isOn);
    $('rest').inert = !isOn;
    $('off-msg').textContent = isOn ? '' : 'Off. Nothing is changed on Reddit.';
    $('off-bar').hidden = isOn;
  };
  show(current.enabled !== false);
  refresh.set('enabled', () => show(current.enabled !== false));
  $('power').addEventListener('click', () => {
    current.enabled = current.enabled === false;
    show(current.enabled);
    save({ enabled: current.enabled });
  });
}

// ---------- host permission check (Firefox MV3 lets users turn site access off) ----------
let permBar = null;
async function setupPermissions() {
  if (await hasAccess()) return;
  const btn = h('button', {
    type: 'button', class: 'btn primary',
    onclick: () => {
      // permissions.request must be called straight from the click (Firefox user-gesture rule).
      Promise.resolve(browser.permissions.request(ORIGINS)).then((granted) => {
        if (granted) { permBar?.remove(); permBar = null; }
      }).catch(() => {});
    },
  }, 'Grant access');
  permBar = h('div', { class: 'perm-bar', role: 'alert' },
    h('span', {}, 'Site access for reddit.com is off. Grant access so the settings work.'),
    btn);
  $('off-bar').before(permBar);
}

// A Reddit tab that was open before the add-on was installed or updated has no working copy of it yet.
async function checkTabConnected() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true }).catch(() => []);
  if (!tab?.id || !/^https:\/\/www\.reddit\.com\//.test(tab.url || '') || tab.status !== 'complete') return;
  const ok = await browser.tabs.sendMessage(tab.id, { type: 'ping' }).then((r) => r === true, () => false);
  if (ok || permBar) return;
  const bar = h('div', { class: 'perm-bar', role: 'alert' },
    h('span', {}, 'This Reddit tab was open before the add-on loaded. Reload it to use the add-on here.'),
    h('button', { type: 'button', class: 'btn primary', onclick: () => { browser.tabs.reload(tab.id); window.close(); } },
      'Reload tab'));
  $('off-bar').before(bar);
}

// Include changes made by Reddit (e.g. picking a feed sort) while opening.
browser.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  for (const [key, change] of Object.entries(changes)) {
    if (!Object.hasOwn(MSR_DEFAULTS, key)) continue;
    confirmed[key] = change.newValue ?? MSR_DEFAULTS[key];
    if (!pending.has(key)) {
      current[key] = confirmed[key];
      refresh.get(key)?.();
    }
  }
});
browser.storage.local.get(MSR_DEFAULTS).catch(() => ({ ...MSR_DEFAULTS })).then((s) => {
  current = { ...s, ...confirmed };
  Object.assign(confirmed, current);
  render();
  setupPermissions().then(checkTabConnected);
  setupPower();
});
