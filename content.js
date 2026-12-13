// More Settings for Reddit - content script for www.reddit.com (new Reddit).
// Switches become classes on <html> that content.css reads; this file does the parts CSS can't:
// video speed keys, sort order, blocking lists, AutoMod collapse, image shapes, next-comment button.
(() => {
  'use strict';
  let S = { ...MSR_DEFAULTS };
  let loaded = false;
  const html = document.documentElement;
  const on = (k) => loaded && S.enabled !== false && !!S[k];

  // ---------- open images directly (www.reddit.com/media?url=...) ----------
  // Runs before anything else so the wrapper page never draws. Only image hosts Reddit itself uses.
  function mediaRedirect() {
    if (location.pathname !== '/media' || !on('openImagesDirect')) return false;
    let u;
    try { u = new URL(new URLSearchParams(location.search).get('url') || ''); } catch { return false; }
    if (u.protocol !== 'https:' || !/(^|\.)(redd\.it|redditmedia\.com)$/.test(u.hostname)) return false;
    if (on('fullSizeImages') && u.hostname === 'preview.redd.it') {
      const m = u.pathname.match(/^\/(?:[^/]*-v0-)?([a-z0-9]{8,20})\.(jpe?g|png|gif|webp)$/i);
      if (m) u = new URL(`https://i.redd.it/${m[1]}.${m[2]}`);
    }
    location.replace(u.href);
    return true;
  }

  // ---------- sort order ----------
  const FEED_SORTS = ['hot', 'new', 'top', 'rising', 'controversial'];
  const SUB_HOME = /^\/r\/([A-Za-z0-9_]+)\/?$/;
  const SUB_SORTED = /^\/r\/([A-Za-z0-9_]+)\/(hot|new|top|rising|controversial)\/?$/;
  const COMMENTS = /^\/r\/[A-Za-z0-9_]+\/comments\//;

  // The address a link (or the page) should really go to, or null if it's fine as it is.
  function sortedUrl(href) {
    let u;
    try { u = new URL(href, location.href); } catch { return null; }
    if (u.origin !== location.origin) return null;
    const sub = u.pathname.match(SUB_HOME);
    if (sub && on('rememberFeedSort') && FEED_SORTS.includes(S.feedSort)) {
      u.pathname = `/r/${sub[1]}/${S.feedSort}/`;
      return u.href;
    }
    if (COMMENTS.test(u.pathname) && S.enabled !== false && S.commentSort && !u.searchParams.has('sort')) {
      u.searchParams.set('sort', S.commentSort);
      return u.href;
    }
    return null;
  }

  // Picking a sort on a subreddit (its address becomes /r/x/new/) is remembered for every subreddit.
  function recordFeedSort() {
    const m = location.pathname.match(SUB_SORTED);
    if (!m || !on('rememberFeedSort') || S.feedSort === m[2]) return;
    S.feedSort = m[2];
    try { browser.storage.local.set({ feedSort: m[2] }).catch(() => {}); } catch { /* add-on was updated */ }
  }

  // Rewrite a link just before it's followed, so Reddit's own page switching goes straight to the right sort.
  function onLinkClick(e) {
    if (!on('enabled') || !e.isTrusted) return;
    const a = e.composedPath().find((n) => n instanceof HTMLAnchorElement && n.href);
    if (!a) return;
    const to = sortedUrl(a.href);
    if (!to) return;
    const original = a.getAttribute('href');
    a.href = to;
    // The default click action and Reddit's handlers see the sorted URL. Leave
    // the original relative href for the next click, unless Reddit reused it.
    setTimeout(() => {
      if (a.getAttribute('href') === to) a.setAttribute('href', original);
    }, 0);
  }
  window.addEventListener('click', onLinkClick, true);
  window.addEventListener('auxclick', onLinkClick, true);

  // ---------- page state (Reddit switches pages without reloading) ----------
  const HOME = /^\/(best|hot|new|top|rising|home)?\/?$/;
  let lastHref = '';
  function onPageChange() {
    if (!on('enabled') || location.href === lastHref) return;
    const moved = !!lastHref;
    lastHref = location.href;
    html.classList.toggle('msr-at-home', HOME.test(location.pathname));
    html.classList.toggle('msr-on-post', COMMENTS.test(location.pathname));
    recordFeedSort();
    markMenusSoon();
    scheduleLayout();
    // A post opened in a way the link rewrite didn't catch: reload once with the comment order.
    if (moved && COMMENTS.test(location.pathname) && document.readyState !== 'loading') {
      const to = sortedUrl(location.href);
      if (to && to !== location.href) location.replace(to);
    }
  }
  // Older Firefox versions also check for SPA moves in the feed observer.
  window.navigation?.addEventListener('navigatesuccess', onPageChange);
  window.addEventListener('popstate', onPageChange);
  window.addEventListener('pageshow', onPageChange);

  // ---------- switches -> classes ----------
  const CLASS_KEYS = Object.keys(MSR_DEFAULTS).filter((k) => typeof MSR_DEFAULTS[k] === 'boolean' && k !== 'enabled');
  let blockStyle = null;

  function apply() {
    html.classList.toggle('msr-on', S.enabled !== false);
    for (const k of CLASS_KEYS) html.classList.toggle('msr-' + k, on(k));
    const z = S.enabled !== false ? Math.min(200, Math.max(80, Number(S.postZoom) || 100)) : 100;
    html.classList.toggle('msr-zoom', z !== 100);
    if (z !== 100) html.style.setProperty('--msr-zoom', String(z / 100));
    else html.style.removeProperty('--msr-zoom');
    if (!on('foldMenu')) {
      foldTries = 0;
      lastFold = 0;
      clearTimeout(foldTimer);
      try { localStorage.removeItem('msr-folded'); } catch { /* ignore */ }
    }
    if (!on('collapseAutoMod')) {
      for (const details of document.querySelectorAll('details[data-msr-autoclosed]')) {
        details.removeAttribute('data-msr-autoclosed');
        details.open = true;
      }
    }
    if (!on('enabled')) {
      stopWatching();
      clearTimeout(saveTimer);
      lastHref = '';
      html.classList.remove('msr-at-home', 'msr-on-post', 'msr-right-empty');
      rightFold(null, false);
      document.getElementById('msr-osd')?.remove();
      patchTopNav();
    }
    writeBlockStyle();
    patchSearchBoxes();
    if (document.body && on('enabled')) startWatching();
  }

  // ---------- blocking lists ----------
  const clean = (list, prefix) => (Array.isArray(list) ? list : [])
    .map((x) => String(x).trim().replace(prefix, '').replace(/\/$/, ''))
    .filter((x) => /^[A-Za-z0-9_-]{2,30}$/.test(x));

  function writeBlockStyle() {
    if (!blockStyle) {
      blockStyle = document.createElement('style');
      blockStyle.id = 'msr-block';
      (document.head || html).appendChild(blockStyle);
    }
    const rules = [];
    if (on('blockSubs')) {
      for (const n of clean(S.blockedSubs, /^\/?r\//i)) {
        rules.push(`article:has(> shreddit-post[subreddit-name="${n}" i])`, `shreddit-post[subreddit-name="${n}" i]`);
      }
    }
    if (on('blockUsers')) {
      for (const n of clean(S.blockedUsers, /^\/?u(ser)?\//i)) {
        rules.push(`article:has(> shreddit-post[author="${n}" i])`, `shreddit-post[author="${n}" i]`, `shreddit-comment[author="${n}" i]`);
      }
    }
    blockStyle.textContent = rules.length ? `${rules.join(',\n')} { display: none !important; }` : '';
  }

  let wordRe = null;
  function buildWordRe() {
    const words = on('blockWords') ? (S.blockedWords || []).map((w) => String(w).trim().toLowerCase()).filter(Boolean) : [];
    if (!words.length) { wordRe = null; return; }
    const esc = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    // Whole words only: "cat" hides "my cat" but not "category".
    wordRe = new RegExp(`(^|[^\\p{L}\\p{N}])(${esc.join('|')})(?=$|[^\\p{L}\\p{N}])`, 'iu');
  }

  function checkPost(p) {
    const target = p.closest('article') || p;
    const hit = wordRe && wordRe.test(p.getAttribute('post-title') || '');
    if (hit) target.setAttribute('data-msr-blocked', 'word');
    else if (target.getAttribute('data-msr-blocked') === 'word') target.removeAttribute('data-msr-blocked');
  }

  function checkComment(c) {
    const body = wordRe && c.querySelector(':scope > details [slot="comment"]');
    const hit = wordRe && body && wordRe.test(body.textContent || '');
    if (hit) c.setAttribute('data-msr-blocked', 'word');
    else if (c.getAttribute('data-msr-blocked') === 'word') c.removeAttribute('data-msr-blocked');
    if (on('collapseAutoMod') && c.getAttribute('author') === 'AutoModerator') {
      const d = c.querySelector(':scope > details');
      if (d?.open && !d.hasAttribute('data-msr-autoclosed')) {
        d.setAttribute('data-msr-autoclosed', '');
        d.open = false;
      }
    }
  }

  // ---------- uncropped images ----------
  // Reddit squeezes every image into a box at most 540px tall. Give the box the image's real shape instead.
  function fixImage(p) {
    if (!on('uncroppedImages')) return;
    const box = p.querySelector('[data-aspect-ratio-container]');
    if (!box) return;
    const img = [...box.querySelectorAll('img[width][height]')].find((i) => +i.getAttribute('width') > 0 && +i.getAttribute('height') > 0);
    if (!img) {
      box.removeAttribute('data-msr-ratio');
      box.style.removeProperty('--msr-ratio');
      return;
    }
    // The CSS rule only applies while enabled. Reddit owns its inline aspectRatio.
    box.style.setProperty('--msr-ratio', `${img.getAttribute('width')} / ${img.getAttribute('height')}`);
    box.setAttribute('data-msr-ratio', '');
  }

  // ---------- trending searches (inside the search box's shadow root) ----------
  function patchSearchBoxes() {
    for (const box of document.querySelectorAll('reddit-search-large, reddit-search-small')) {
      const root = box.openOrClosedShadowRoot || box.shadowRoot;
      if (!root) continue;
      let st = root.querySelector('#msr-trend');
      if (!st && !on('hideTrending')) continue;
      if (!st) {
        st = document.createElement('style');
        st.id = 'msr-trend';
        st.textContent = '#reddit-trending-searches-partial-container, [id$="_trending_query"], [id$="_trending_query"] ~ li { display: none !important; }';
        root.appendChild(st);
      }
      st.disabled = !on('hideTrending');
    }
  }
  document.addEventListener('focusin', (e) => {
    if (/^REDDIT-SEARCH-/.test(e.target?.tagName || '')) setTimeout(patchSearchBoxes, 50);
  }, true);

  // ---------- video speed ----------
  const PLAYERS = 'shreddit-player, shreddit-player-2';
  const shadowOf = (el) => el.openOrClosedShadowRoot || el.shadowRoot;
  const videoOf = (p) => shadowOf(p)?.querySelector('video') || null;
  const round2 = (x) => Math.round(x * 100) / 100;
  const sped = new WeakSet();   // videos that already got the remembered speed
  let hoverPlayer = null;
  let saveTimer = null;

  document.addEventListener('pointerover', (e) => {
    const p = e.composedPath().find((n) => n instanceof Element && /^SHREDDIT-PLAYER/.test(n.tagName));
    if (p) hoverPlayer = p;
  }, { capture: true, passive: true });

  function visibleArea(el) {
    const r = el.getBoundingClientRect();
    const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
    const h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    return w > 0 && h > 0 ? w * h : 0;
  }

  // The video the keys should change: the one under the mouse, else the biggest one playing on screen,
  // else the biggest one on screen.
  function pickVideo() {
    const hv = hoverPlayer?.isConnected && videoOf(hoverPlayer);
    if (hv && visibleArea(hv) > 0) return hv;
    const vids = [...document.querySelectorAll(PLAYERS)].map(videoOf).filter((v) => v && visibleArea(v) > 0);
    const best = (list) => list.sort((a, b) => visibleArea(b) - visibleArea(a))[0];
    return best(vids.filter((v) => !v.paused)) || best(vids) || null;
  }

  let osdTimer = null;
  function osd(v, text) {
    if (!on('speedOverlay')) return;
    let n = document.getElementById('msr-osd');
    if (!n) { n = document.createElement('div'); n.id = 'msr-osd'; n.setAttribute('role', 'status'); document.body.appendChild(n); }
    const r = v.getBoundingClientRect();
    n.style.left = `${Math.max(40, Math.min(innerWidth - 40, r.left + r.width / 2))}px`;
    n.style.top = `${Math.max(8, r.top) + 14}px`;
    n.textContent = text;
    n.classList.add('show');
    clearTimeout(osdTimer);
    osdTimer = setTimeout(() => n.classList.remove('show'), 800);
  }

  function changeSpeed(v, dir) {
    const step = Number(S.speedStep) || 0.25;
    const max = Math.min(16, Math.max(1, Number(S.maxSpeed) || 3));
    const min = Math.min(0.25, step);
    const cur = v.playbackRate;
    if ((dir > 0 && cur >= max) || (dir < 0 && cur <= min)) { osd(v, `${round2(cur)}×`); return; }
    // Snap to the step grid, so 1.1× + 0.25 goes to 1.25×, not 1.35×.
    const idx = cur / step;
    const next = dir > 0 ? (Math.floor(idx + 1e-6) + 1) * step : (Math.ceil(idx - 1e-6) - 1) * step;
    const r = round2(Math.min(max, Math.max(min, next)));
    v.playbackRate = r;
    sped.add(v);
    osd(v, `${r}×`);
    if (on('rememberSpeed')) {
      S.lastSpeed = r;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        try { browser.storage.local.set({ lastSpeed: r }).catch(() => {}); } catch { /* add-on was updated */ }
      }, 400);
    }
  }

  // A video that is playing in view, or the one under the mouse. Never a paused one elsewhere, so
  // Reddit's own J / K (next / previous post) still work when no video is in play.
  function activeVideo() {
    const hv = hoverPlayer?.isConnected && videoOf(hoverPlayer);
    if (hv && visibleArea(hv) > 0) return hv;
    const vids = [...document.querySelectorAll(PLAYERS)].map(videoOf).filter((v) => v && !v.paused && visibleArea(v) > 0);
    return vids.sort((a, b) => visibleArea(b) - visibleArea(a))[0] || null;
  }
  const typing = (e) => {
    const t = e.composedPath()[0];
    return t instanceof Element && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  };
  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || !e.isTrusted || typing(e)) return;
    // Enter on a post page: next comment (only when nothing clickable has focus)
    if (e.key === 'Enter' && !e.shiftKey && on('nextCommentKey') && COMMENTS.test(location.pathname)) {
      const f = e.composedPath()[0];
      if (!(f instanceof Element) || f === document.body || !f.closest('a, button, summary, [role="button"], [tabindex], faceplate-tracker')) {
        if (nextComment()) { e.preventDefault(); e.stopImmediatePropagation(); }
      }
      return;
    }
    if (on('videoKeys') && !e.shiftKey) {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const jump = { j: -10, l: 10, ArrowLeft: -5, ArrowRight: 5 }[k];
      if (jump || k === 'k') {
        const v = activeVideo();
        if (!v) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (k === 'k') { if (v.paused) v.play().catch(() => {}); else v.pause(); osd(v, v.paused ? 'Paused' : 'Play'); }
        else {
          const end = Number.isFinite(v.duration) ? v.duration : Infinity;
          v.currentTime = Math.max(0, Math.min(end - 0.1, v.currentTime + jump));
          osd(v, `${jump > 0 ? '+' : '−'}${Math.abs(jump)}s · ${fmt(v.currentTime)}`);
        }
        return;
      }
    }
    if (!on('speedKeys')) return;
    // Shift+. / Shift+, on English keyboards; > and < wherever other layouts put them.
    const dir = e.key === '>' || (e.shiftKey && e.code === 'Period') ? 1
      : e.key === '<' || (e.shiftKey && e.code === 'Comma') ? -1 : 0;
    if (!dir) return;
    const v = pickVideo();
    if (!v) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    changeSpeed(v, dir);
  }, true);

  // New videos start at the remembered speed. The <video> lives in the player's shadow root, so listen there.
  function hookPlayer(p, tries = 0) {
    if (!on('enabled') || !p.isConnected || p.hasAttribute('data-msr-hooked')) return;
    const root = shadowOf(p);
    if (!root) { if (tries < 6) setTimeout(() => hookPlayer(p, tries + 1), 400); return; }
    p.setAttribute('data-msr-hooked', '');
    root.addEventListener('playing', (e) => {
      const v = e.target;
      if (!(v instanceof HTMLVideoElement) || sped.has(v) || !on('speedKeys') || !on('rememberSpeed')) return;
      sped.add(v);
      const r = Number(S.lastSpeed) || 1;
      if (r !== 1 && r >= 0.0625 && r <= 16) v.playbackRate = r;
    }, true);
  }

  // ---------- next comment: Enter ----------
  function nextComment() {
    const header = document.querySelector('reddit-header-large, header')?.getBoundingClientRect().bottom || 56;
    const next = [...document.querySelectorAll('shreddit-comment[depth="0"]:not([data-msr-blocked])')]
      .find((c) => c.getBoundingClientRect().top > header + 12);
    if (next) window.scrollBy({ top: next.getBoundingClientRect().top - header - 8 });
    return !!next;
  }

  // ---------- menu and footer links, found by their text ----------
  // Only plain list rows on the page itself: an <li> holding exactly one link whose text matches. Rows built
  // inside Reddit's own components are left alone (guessing the box to hide there blanked the whole menu once).
  // The row gets data-msr-hide="<setting>" and content.css hides it while that switch is on.
  const LINK_TEXT = [
    [/^news$/i, 'hideNews'],
    [/^explore$/i, 'hideExplore'],
    [/^start a community$/i, 'hideStartCommunity'],
    [/^(\+\s*)?create a custom feed$/i, 'hideCustomFeed'],
    [/^(about reddit|advertise|developer platform|reddit pro( ?\(?beta\)?)?|help|blog|careers|press)$/i, 'hideRedditLinks'],
    [/^best of reddit/i, 'hideBestOf'],
    [/^(reddit rules|privacy policy|user agreement|accessibility|osa information|reddit,? inc\.?.*all rights reserved\.?)$/i, 'hideLegal'],
  ];
  const MENU_ROOTS = 'reddit-sidebar-nav, #left-sidebar-container, .legal-links';
  const norm = (t) => (t || '').replace(/\s+/g, ' ').trim();

  function markMenus() {
    if (S.enabled === false) return;
    for (const root of document.querySelectorAll(MENU_ROOTS)) {
      for (const li of root.querySelectorAll('li')) {
        const links = li.querySelectorAll('a, button');
        if (links.length !== 1) continue;
        const text = norm(links[0].textContent);
        if (!text || text.length > 60) continue;
        const hit = LINK_TEXT.find(([re]) => re.test(text));
        if (hit) li.setAttribute('data-msr-hide', hit[1]);
      }
    }
    // "Help lead our community / Apply to be a moderator": climb from the button while the box holds only that card.
    for (const root of document.querySelectorAll('#right-sidebar-container')) {
      for (const el of root.querySelectorAll('a, button')) {
        if (!/^apply to be a moderator$/i.test((el.textContent || '').trim())) continue;
        let box = el;
        while (box.parentElement && box.parentElement !== root && (box.parentElement.textContent || '').replace(/\s+/g, ' ').trim().length < 90) box = box.parentElement;
        box.setAttribute('data-msr-hide', 'hideModRecruit');
      }
    }
    markEmptySections();
    patchTopNav();
  }

  // Home / Popular / News / Explore sit inside the top section's shadow root (signed in), where content.css
  // can't reach, so a small style is added there. It only ever hides News and Explore by their ids.
  function patchTopNav() {
    for (const top of document.querySelectorAll('left-nav-top-section')) {
      const root = top.openOrClosedShadowRoot || top.shadowRoot;
      if (!root) continue;
      let st = root.querySelector('#msr-topnav');
      if (!on('enabled')) { st?.remove(); continue; }
      if (!st) { st = document.createElement('style'); st.id = 'msr-topnav'; root.prepend(st); }
      // If Reddit redraws the section and drops our style, put it straight back (before the next paint).
      if (!top.hasAttribute('data-msr-watched')) {
        top.setAttribute('data-msr-watched', '');
        new MutationObserver(() => { if (on('enabled') && !root.querySelector('#msr-topnav')) patchTopNav(); }).observe(root, { childList: true });
      }
      const ids = [];
      if (S.enabled !== false && on('hideNews')) ids.push('#news-posts');
      if (S.enabled !== false && on('hideExplore')) ids.push('#explore-communities');
      const css = ids.length ? `:is(${ids.join(', ')}), faceplate-tracker:has(> :is(${ids.join(', ')})) { display: none !important; }` : '';
      if (st.textContent !== css) st.textContent = css;
    }
  }

  // The Communities section, by its heading (content.css also matches #communities_section).
  function markEmptySections() {
    for (const sec of document.querySelectorAll('reddit-sidebar-nav faceplate-expandable-section-helper')) {
      if (sec.querySelector('faceplate-expandable-section-helper, a[href="/?feed=home"], a[href="/r/popular/"]')) continue;
      const heading = norm(sec.querySelector('summary')?.textContent);
      if (/^communities$/i.test(heading)) sec.setAttribute('data-msr-hide', 'hideCommunities');
    }
  }

  let menuTimer = null;
  const markMenusSoon = () => { clearTimeout(menuTimer); menuTimer = setTimeout(() => { markMenus(); scheduleLayout(); }, 250); };

  // ---------- folded menu, centred feed ----------
  // The menu is folded once (by clicking Reddit's own fold button), then Reddit remembers it, so if you
  // open it again it stays open.
  let foldTries = 0;
  let lastFold = 0;
  let layoutFrame = 0, foldTimer = 0;
  let sidebar = null, nav = null;
  const sidebarChanges = new MutationObserver((records) => {
    scheduleLayout();
    if (records.some((r) => r.type !== 'attributes')) markMenusSoon();
  });
  const sidebarSize = new ResizeObserver(scheduleLayout);
  const navChanges = new MutationObserver(scheduleLayout);

  function scheduleLayout() {
    if (!layoutFrame && on('enabled') && !document.hidden) layoutFrame = requestAnimationFrame(layoutCheck);
  }

  function watchLayout(rc, left) {
    if (rc !== sidebar) {
      sidebarChanges.disconnect();
      sidebarSize.disconnect();
      sidebar = rc;
      if (rc) {
        sidebarChanges.observe(rc, {
          subtree: true, childList: true, characterData: true,
          attributeFilter: ['class', 'style', 'hidden', 'open'],
        });
        sidebarSize.observe(rc);
      }
    }
    if (left !== nav) {
      navChanges.disconnect();
      nav = left;
      if (nav) navChanges.observe(nav, { attributeFilter: ['expanded'] });
    }
  }

  function layoutCheck() {
    layoutFrame = 0;
    if (!on('enabled') || document.hidden || !document.body) return;
    const rc = document.getElementById('right-sidebar-container');
    watchLayout(rc, document.querySelector('flex-left-nav-container'));
    // fold once
    if (on('foldMenu') && nav?.getAttribute('expanded') === '1') {
      let done = false;
      try { done = localStorage.getItem('msr-folded') === '1'; } catch { /* ignore */ }
      const btn = document.getElementById('flex-nav-collapse-button');
      // Reddit may not be ready for the first click, so try a few times; it's only marked done once folded.
      if (!done && btn && foldTries < 4 && Date.now() - lastFold >= 3000) {
        foldTries++;
        lastFold = Date.now();
        btn.click();
        clearTimeout(foldTimer);
        if (foldTries < 4) foldTimer = setTimeout(scheduleLayout, 3010);
      }
    }
    if (nav?.getAttribute('expanded') === '0' && foldTries) {
      clearTimeout(foldTimer);
      try { localStorage.setItem('msr-folded', '1'); } catch { /* ignore */ }
    }
    // The empty state leaves the column measurable. Read before writing classes.
    let empty = false;
    if (rc && on('centerFeed')) {
      empty = true;
      for (const el of rc.querySelectorAll('*')) {
        if (el.shadowRoot && el.getBoundingClientRect().height > 20) { empty = false; break; }
        if (el.childElementCount || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
        if (!(el.textContent || '').trim() && !/^(IMG|SVG|VIDEO|SHREDDIT-PLAYER)$/i.test(el.tagName)) continue;
        if (el.getBoundingClientRect().height > 2) { empty = false; break; }
      }
    }
    html.classList.toggle('msr-right-empty', empty);
    rightFold(rc, empty);
  }
  // ---------- community column: a panel tucked off the right edge ----------
  // Mirrors the left menu: a strip on the right edge with a round button. Click to slide the panel out over
  // the page, click again to tuck it away. Reddit doesn't do this, so the choice is kept in localStorage.
  let rbtn = null;
  const rightOpen = () => { try { return localStorage.getItem('msr-right-open') === '1'; } catch { return false; } };
  function rightFold(rc, empty) {
    const want = !!rc && !empty && on('foldRight');
    html.classList.toggle('msr-rfold', want);
    html.classList.toggle('msr-ropen', want && rightOpen());
    if (!want) return;
    if (!document.getElementById('msr-rstrip')) {
      const strip = document.createElement('div');
      strip.id = 'msr-rstrip';
      document.body.appendChild(strip);
    }
    if (!rbtn || !rbtn.isConnected) {
      rbtn = document.createElement('button');
      rbtn.id = 'msr-rbtn';
      rbtn.type = 'button';
      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 20 20');
      svg.setAttribute('fill', 'currentColor');
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', 'M3 4.25h14v1.5H3zm0 5h14v1.5H3zm0 5h14v1.5H3z');
      svg.appendChild(path);
      rbtn.appendChild(svg);
      rbtn.addEventListener('click', () => {
        try { localStorage.setItem('msr-right-open', rightOpen() ? '0' : '1'); } catch { /* ignore */ }
        scheduleLayout();
      });
      document.body.appendChild(rbtn);
    }
    const label = rightOpen() ? 'Hide the community panel' : 'Show the community panel';
    rbtn.title = label;
    rbtn.setAttribute('aria-label', label);
    rbtn.setAttribute('aria-expanded', String(rightOpen()));
  }

  // When the menu element finishes setting itself up (it may do that on first hover), style it at once.
  customElements.whenDefined('left-nav-top-section').then(() => patchTopNav()).catch(() => {});
  document.addEventListener('pointerover', (e) => {
    if (e.target instanceof Element && e.target.closest('flex-left-nav-container')) patchTopNav();
  }, { capture: true, passive: true });

  window.addEventListener('resize', scheduleLayout);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { onPageChange(); scheduleLayout(); }
  });

  // ---------- watching for new posts, comments and players ----------
  function handle(el) {
    if (el.matches('shreddit-post')) {
      checkPost(el);
      fixImage(el);
    }
    else if (el.matches('shreddit-comment')) checkComment(el);
    else if (el.matches(PLAYERS)) hookPlayer(el);
    else if (/^REDDIT-SEARCH-/.test(el.tagName)) setTimeout(patchSearchBoxes, 50);
  }
  const SEL = `shreddit-post, shreddit-comment, ${PLAYERS}, reddit-search-large, reddit-search-small`;

  // A batch can contain a parent, many descendants and later edits to the
  // same post. Traverse only outer roots and handle each owner once.
  const LAYOUT = '#right-sidebar-container, flex-left-nav-container, #flex-nav-collapse-button';
  const WATCH = `${SEL}, ${MENU_ROOTS}, ${LAYOUT}, left-nav-top-section`;
  let roots = new Set(), owners = new Set();
  let batchTimer = 0, batchFrame = 0, work = null;

  function* matches(root) {
    if (root.matches(WATCH)) yield root;
    yield* root.querySelectorAll(WATCH);
  }

  function* scanBatch(added, changed) {
    const seen = new Set();
    for (const root of added) {
      yield;
      if (!root.isConnected) continue;
      let parent = root.parentElement;
      while (parent && !added.has(parent)) parent = parent.parentElement;
      if (parent) continue;
      // querySelectorAll returns a snapshot, so additions during a yield are
      // handled by the next batch rather than shifting this iterator.
      for (const el of matches(root)) {
        if (!el.isConnected || seen.has(el)) continue;
        seen.add(el);
        if (el.matches(LAYOUT)) scheduleLayout();
        else if (el.matches(MENU_ROOTS)) markMenusSoon();
        else if (el.matches('left-nav-top-section')) patchTopNav();
        else handle(el);
        yield;
      }
    }
    for (const el of changed) {
      if (el.isConnected && !seen.has(el)) handle(el);
      yield;
    }
  }

  function drain() {
    batchTimer = batchFrame = 0;
    if (!work) {
      work = scanBatch(roots, owners);
      roots = new Set();
      owners = new Set();
    }
    const end = performance.now() + 4;
    for (let i = 0; i < 120; i++) {
      if (work.next().done) {
        work = null;
        if (roots.size || owners.size) batchFrame = requestAnimationFrame(drain);
        return;
      }
      if (performance.now() >= end) break;
    }
    batchFrame = requestAnimationFrame(drain);
  }

  const observer = new MutationObserver((records) => {
    if (!on('enabled')) return;
    onPageChange();
    if ((sidebar && !sidebar.isConnected) || (nav && !nav.isConnected)) scheduleLayout();
    for (const r of records) {
      // A hidden tab can keep receiving mutations while its animation frames
      // are paused. Bound retained nodes and catch up once when visible.
      if (roots.has(document.body)) break;
      if (roots.size + owners.size >= 4096 || r.addedNodes.length >= 4096) {
        roots.clear();
        owners.clear();
        roots.add(document.body);
        break;
      }
      const target = r.target.nodeType === 1 ? r.target : r.target.parentElement;
      if (!target) continue;
      if (r.type === 'childList') {
        for (const n of r.addedNodes) if (n.nodeType === 1) roots.add(n);
        if (target.matches('flex-left-nav-container')) scheduleLayout();
        if (target.closest(MENU_ROOTS)) markMenusSoon();
      }
      // Reddit can populate titles, images and comment text after insertion.
      const owner = target.closest('shreddit-post, shreddit-comment');
      if (owner && (owner.matches('shreddit-post') || wordRe || on('collapseAutoMod'))) owners.add(owner);
    }
    if ((roots.size || owners.size) && !batchTimer && !batchFrame) {
      batchTimer = setTimeout(() => {
        batchTimer = 0;
        batchFrame = requestAnimationFrame(drain);
      }, 200);
    }
  });

  function stopWatching() {
    observer.disconnect();
    watchLayout(null, null);
    clearTimeout(menuTimer);
    clearTimeout(batchTimer);
    clearTimeout(foldTimer);
    cancelAnimationFrame(layoutFrame);
    cancelAnimationFrame(batchFrame);
    layoutFrame = batchFrame = batchTimer = 0;
    roots.clear();
    owners.clear();
    work = null;
  }

  function startWatching() {
    onPageChange();
    markMenus();
    scheduleLayout();
    buildWordRe();
    observer.observe(document.body, {
      childList: true, subtree: true, characterData: !!wordRe,
      attributeFilter: ['post-title', 'width', 'height', 'author'],
    });
    // Settings may have changed since the prior pass started. Replace pending
    // work with a fresh bounded scan rather than visiting everything twice.
    clearTimeout(batchTimer);
    cancelAnimationFrame(batchFrame);
    batchTimer = batchFrame = 0;
    roots.clear();
    owners.clear();
    roots.add(document.body);
    work = null;
    drain();
  }

  // ---------- start ----------
  const early = {};
  let listTimer = 0;
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    let redo = false, lists = false;
    for (const [k, change] of Object.entries(changes)) {
      if (!Object.hasOwn(MSR_DEFAULTS, k)) continue;
      const v = change.newValue ?? MSR_DEFAULTS[k];
      if (!loaded) { early[k] = v; continue; }
      if (S[k] === v) continue;
      S[k] = v;
      if (k.startsWith('blocked')) lists = true;
      else if (k !== 'lastSpeed' && k !== 'feedSort') redo = true;
    }
    // Save edits immediately in the popup, debounce only the page work.
    if (redo || lists) {
      clearTimeout(listTimer);
      if (redo) apply();
      else if (on('enabled')) listTimer = setTimeout(apply, 200);
    }
  });

  browser.storage.local.get(MSR_DEFAULTS).then((s) => {
    S = { ...S, ...s, ...early };
    loaded = true;
    if (mediaRedirect()) return;
    const to = sortedUrl(location.href);
    if (to && to !== location.href) { location.replace(to); return; }
    apply();
    if (!document.body) document.addEventListener('DOMContentLoaded', () => {
      if (on('enabled')) { patchSearchBoxes(); startWatching(); }
    }, { once: true });
  }).catch((err) => console.warn('More Settings for Reddit:', err));

  // The popup checks this tab is connected.
  browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'ping') { sendResponse(true); return false; }
    return false;
  });
})();
