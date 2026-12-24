// XClip – Grok hook, isolated (content-script) half.  window.XClipGrok
//   explain(tweetId, tweetEl?, opts?) → Promise<{ok, mechanism, opened, …}>
//     Opens X's NATIVE floating Grok drawer with this post attached, exactly like X's own
//     "Explain this post" button, and lifts the drawer above the XClip overlay while it's open.
//     opts: { handle, focal, allowRoute=false, timeout }  (allowRoute must be opted into; it navigates the page)
//   isOpen()            → true while X's Grok drawer is expanded (and lifted)
//   ownsEvent(e)        → true if a key/mouse event belongs to the Grok drawer (player should ignore it)
//   close()             → collapse X's drawer (same redux action as X's own collapse)
//   status()            → Promise<{hook, drawer, collapsedButton, path}> for debugging
//   createView(opts)    → in-panel Grok chat (1.4.22): XClip renders the conversation in place of the
//                         comments panel and talks to X's Grok API via xclip-grok-chat.js (never leaves XClip).
// explain() needs src/xclip-grok-main.js running in the MAIN world (see README-integration.md). Since
// 1.4.21 the player no longer calls explain(); it never routes away from the current page either.
(() => {
  'use strict';
  if (globalThis.XClipGrok) return;
  const TAG = '[XClip Grok]';
  const REQ = 'xclip:grok-request';
  const RES = 'xclip:grok-result';
  const LIFT_Z = '2147483600';
  const log = (...a) => console.debug(TAG, ...a);
  const warn = (...a) => console.debug(TAG, ...a);

  let seq = 0;
  const pending = new Map();
  document.addEventListener(RES, (ev) => {
    let msg;
    try { msg = JSON.parse(ev.detail); } catch { return; }
    const p = pending.get(msg?.reqId);
    if (!p) return;
    pending.delete(msg.reqId);
    clearTimeout(p.timer);
    p.resolve(msg);
  });
  function call(op, args = {}, ms = 15000) {
    return new Promise((resolve) => {
      const reqId = `xg${Date.now().toString(36)}${++seq}`;
      const timer = setTimeout(() => {
        pending.delete(reqId);
        resolve({ ok: false, error: 'main-world-bridge-timeout (is xclip-grok-main.js loaded with "world":"MAIN"?)' });
      }, ms);
      pending.set(reqId, { resolve, timer });
      document.dispatchEvent(new CustomEvent(REQ, { detail: JSON.stringify({ reqId, op, ...args }) }));
    });
  }

  // ---- lifting X's drawer above the overlay ----
  const lifted = []; // [{el, z, prio}]
  let watch = null;

  function drawerRoot() {
    const root = [...document.querySelectorAll('[data-testid="GrokDrawer"]')].find((n) => n.getClientRects().length);
    return root && root.getBoundingClientRect().height > 120 ? root : null;
  }
  function liftEl(el) {
    if (lifted.some((l) => l.el === el)) return;
    lifted.push({ el, z: el.style.getPropertyValue('z-index'), prio: el.style.getPropertyPriority('z-index') });
    el.style.setProperty('z-index', LIFT_Z, 'important');
    el.dataset.xclipLifted = '1';
  }
  function unlift() {
    while (lifted.length) {
      const { el, z, prio } = lifted.pop();
      if (z) el.style.setProperty('z-index', z, prio); else el.style.removeProperty('z-index');
      delete el.dataset.xclipLifted;
    }
  }
  // X renders drawers into #layers (a positioned stacking context next to the app). Lifting a
  // node INSIDE #layers can't beat an overlay outside it, so we lift #layers itself plus any
  // ancestor that forms its own stacking context; layers inside keep X's own order.
  function lift(root) {
    const anchor = root.closest('#layers') || (() => {
      let top = null;
      for (let n = root; n && n !== document.body; n = n.parentElement) if (getComputedStyle(n).position === 'fixed') top = n;
      return top || root;
    })();
    liftEl(anchor);
    for (let n = anchor.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.position !== 'static' && cs.zIndex !== 'auto') liftEl(n);
    }
    return anchor;
  }
  function startWatch() {
    clearInterval(watch);
    let missing = 0;
    watch = setInterval(() => {
      const root = drawerRoot();
      if (root) { missing = 0; if (!lifted.length || !lifted[0].el.isConnected || !lifted[0].el.contains(root)) { unlift(); lift(root); } return; }
      if (++missing < 3) return; // drawer re-mounting between collapsed/expanded
      clearInterval(watch);
      watch = null;
      unlift();
      log('drawer closed – overlay order restored');
      document.dispatchEvent(new CustomEvent('xclip:grok-closed'));
    }, 300);
  }
  async function waitDrawer(ms) {
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      const r = drawerRoot();
      if (r) return r;
      await new Promise((res) => setTimeout(res, 60));
    }
    return null;
  }

  function handleFrom(tweetEl, id) {
    if (!tweetEl) return '';
    for (const a of tweetEl.querySelectorAll?.(`a[href*="/status/${id}"]`) || []) {
      const m = /^\/([A-Za-z0-9_]{1,30})\/status\/(\d+)/.exec(a.getAttribute('href') || '');
      if (m && m[2] === id) return m[1];
    }
    return tweetEl.dataset?.handle || tweetEl.dataset?.screenName || '';
  }

  async function explain(tweetId, tweetEl, opts = {}) {
    const id = String(tweetId || '');
    const handle = opts.handle || handleFrom(tweetEl, id);
    log('explain', { id, handle });
    if (document.fullscreenElement) {
      // A fullscreen element hides everything else on the page, including X's drawer.
      try { await document.exitFullscreen(); log('left fullscreen so the drawer can show'); } catch {}
    }
    const res = await call('explain', { id, handle, focal: !!opts.focal, allowRoute: opts.allowRoute === true, timeout: opts.timeout || 6000 });
    if (!res.ok) {
      warn('could not open X\'s Grok drawer', res);
      return res;
    }
    if (res.opened === 'drawer') {
      const root = await waitDrawer(2500);
      if (root) {
        unlift();
        const anchor = lift(root);
        startWatch();
        log('drawer open via', res.mechanism, '– lifted', anchor.id ? '#' + anchor.id : anchor.tagName);
        return { ...res, lifted: true };
      }
      warn('redux says expanded but no drawer in the DOM yet', res);
      return { ...res, lifted: false };
    }
    if (res.opened === 'dialog') {
      const dlg = document.querySelector('#layers');
      if (dlg) { unlift(); liftEl(dlg); startWatchDialog(); }
      log('X showed its own Grok sheet first (account link) – lifted #layers');
      return { ...res, lifted: !!dlg };
    }
    // opened === 'route': X decided to show Grok as a page (/i/grok); the overlay is covering it.
    log('X opened Grok as a page (/i/grok); the player should step aside');
    return res;
  }
  function startWatchDialog() {
    clearInterval(watch);
    watch = setInterval(() => {
      if (drawerRoot()) { unlift(); lift(drawerRoot()); startWatch(); return; }
      if (!document.querySelector('[data-testid="sheetDialog"], #layers [role="dialog"]')) { clearInterval(watch); watch = null; unlift(); }
    }, 300);
  }

  function ownsEvent(e) {
    const t = e?.target;
    if (!(t instanceof Node) || !lifted.length) return false;
    return lifted.some(({ el }) => el.contains(t)) && !t.closest?.('.xc-root');
  }


  // ---- In-panel Grok chat (1.4.22) ----
  // 1.4.21 framed x.com/i/grok, but X's logged-in page refuses to render in a frame (blocked-frame page),
  // so XClip now renders the conversation itself and talks to X's Grok API (xclip-grok-chat.js).
  // Nothing of X's page is touched or lifted, and XClip never navigates.
  function grokUrl(id, conversationId) {
    const u = new URL('/i/grok', location.origin);
    if (conversationId) u.searchParams.set('conversation', String(conversationId));
    else if (id) u.searchParams.set('analysisEntityId', String(id));
    return u.href;
  }
  const SVG = (d, cls = '') => '<svg viewBox="0 0 24 24" aria-hidden="true"' + (cls ? ' class="' + cls + '"' : '') + '><g><path d="' + d + '"></path></g></svg>';
    const P_VERIFIED = 'M20.396 11c-.018-.646-.215-1.275-.57-1.816-.354-.54-.852-.972-1.438-1.246.223-.607.27-1.264.14-1.897-.131-.634-.437-1.218-.882-1.687-.47-.445-1.053-.75-1.687-.882-.633-.13-1.29-.083-1.897.14-.273-.587-.704-1.086-1.245-1.44S11.647 1.62 11 1.604c-.646.017-1.273.213-1.813.568s-.969.854-1.24 1.44c-.608-.223-1.267-.272-1.902-.14-.635.13-1.22.436-1.69.882-.445.47-.749 1.055-.878 1.688-.13.633-.08 1.29.144 1.896-.587.274-1.087.705-1.443 1.245-.356.54-.555 1.17-.574 1.817.02.647.218 1.276.574 1.817.356.54.856.972 1.443 1.245-.224.606-.274 1.263-.144 1.896.13.634.433 1.218.877 1.688.47.443 1.054.747 1.687.878.633.132 1.29.084 1.897-.136.274.586.705 1.084 1.246 1.439.54.354 1.17.551 1.816.569.647-.016 1.276-.213 1.817-.567s.972-.854 1.245-1.44c.604.239 1.266.296 1.903.164.636-.132 1.22-.447 1.68-.907.46-.46.776-1.044.908-1.681s.075-1.299-.165-1.903c.586-.274 1.084-.705 1.439-1.246.354-.54.551-1.17.569-1.816zM9.662 14.85l-3.429-3.428 1.293-1.302 2.072 2.072 4.4-4.794 1.347 1.246z';
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function shortDate(s) {
    const d = new Date(s);
    if (!s || isNaN(d)) return '';
    const now = new Date();
    return MONTHS[d.getMonth()] + ' ' + d.getDate() + (d.getFullYear() === now.getFullYear() ? '' : ', ' + d.getFullYear());
  }

  // Minimal markdown → DOM (no innerHTML of model text): paragraphs, #-headings, -/*/1. lists,
  // **bold**, *italic*, `code`, [text](url), bare URLs, @handles.
  function mdInline(text, into) {
    const re = /(\*\*([^*]+)\*\*)|(\*([^*\s][^*]*)\*)|(`([^`]+)`)|(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))|(https?:\/\/[^\s<>()]+[^\s<>().,!?;:'"])|((^|[^\w])@([A-Za-z0-9_]{1,15}))/g;
    let last = 0, m;
    const link = (href, label) => { const a = document.createElement('a'); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = label; return a; };
    while ((m = re.exec(text))) {
      if (m.index > last) into.append(text.slice(last, m.index));
      if (m[1]) { const b = document.createElement('strong'); mdInline(m[2], b); into.append(b); }
      else if (m[3]) { const i = document.createElement('em'); mdInline(m[4], i); into.append(i); }
      else if (m[5]) { const c = document.createElement('code'); c.textContent = m[6]; into.append(c); }
      else if (m[7]) into.append(link(m[9], m[8]));
      else if (m[10]) into.append(link(m[10], m[10].replace(/^https?:\/\/(www\.)?/, '')));
      else if (m[11]) { into.append(m[12]); into.append(link('https://x.com/' + m[13], '@' + m[13])); }
      last = re.lastIndex;
    }
    if (last < text.length) into.append(text.slice(last));
  }
  function renderMarkdown(src, box) {
    box?.replaceChildren();
    const lines = String(src || '').replace(/\r/g, '').split('\n');
    let para = [], list = null;
    const flushPara = () => { if (!para.length) return; const p = document.createElement('p'); mdInline(para.join(' '), p); box.append(p); para = []; };
    const flushList = () => { if (list) { box.append(list); list = null; } };
    for (const raw of lines) {
      const line = raw.trimEnd();
      let m;
      if (!line.trim()) { flushPara(); flushList(); continue; }
      if ((m = /^\s*(#{1,4})\s+(.*)$/.exec(line))) { flushPara(); flushList(); const h = document.createElement('h' + Math.min(6, m[1].length + 2)); mdInline(m[2], h); box.append(h); continue; }
      if ((m = /^\s*([-*•]|\d+[.)])\s+(.*)$/.exec(line))) {
        flushPara();
        const ordered = /\d/.test(m[1]);
        if (!list || (list.tagName === 'OL') !== ordered) { flushList(); list = document.createElement(ordered ? 'ol' : 'ul'); }
        const li = document.createElement('li'); mdInline(m[2], li); list.append(li);
        continue;
      }
      if (/^\s*(---|\*\*\*)\s*$/.test(line)) { flushPara(); flushList(); box.append(document.createElement('hr')); continue; }
      flushList();
      para.push(line.trim());
    }
    flushPara(); flushList();
  }

  // What the user sees about a failure, by GrokError.kind.
  function friendly(err) {
    const k = err?.kind;
    if (k === 'auth') return 'Grok isn’t available for this account here (X said ' + (err.status || 'no') + '). If you haven’t used Grok on X yet, open it in X once to set it up.';
    if (k === 'rate') return err.message && !/^HTTP/.test(err.message) ? err.message : 'You’ve reached Grok’s limit for now. Try again later.';
    if (k === 'changed') return 'X changed how Grok works, so XClip couldn’t ask it here' + (err.status ? ' (HTTP ' + err.status + ')' : '') + '.';
    if (k === 'network') return 'Couldn’t reach Grok. Check your connection and try again.';
    if (k === 'empty') return 'Grok didn’t send an answer.';
    return 'Grok ran into a problem' + (err?.status ? ' (HTTP ' + err.status + ')' : '') + '.';
  }

  // X's own icons, copied path-for-path from X's live bundles (see KNOWLEDGE.md §14 for the chunk of each).
  const XI = {"chevDownMd":{"vb":"0 0 24 24","svg":"<path d=\"M19.41 10 12 17.41 4.59 10 6 8.59l6 6 6-6z\"/>"},
    "plus":{"vb":"0 0 24 24","svg":"<path d=\"M13 4v7h7v2h-7v7h-2v-7H4v-2h7V4z\"/>"},
    "send":{"vb":"0 0 24 24","svg":"<path d=\"m11 7.41-5 5L4.59 11 12 3.59 19.41 11 18 12.41l-5-5V20h-2z\"/>"},
    "stop":{"vb":"0 0 24 24","svg":"<path d=\"M5 7c0-1.1.9-2 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z\"/>"},
    "chevDownSm":{"vb":"0 0 24 24","svg":"<path d=\"M17.91 11 12 16.91 6.09 11 7.5 9.59l4.5 4.5 4.5-4.5z\"/>"},
    "rocket":{"vb":"0 0 24 24","svg":"<path fill-rule=\"evenodd\" d=\"M21 5.61a10 10 0 0 1-3 7.14v4a4 4 0 0 1-1.17 2.84l-4.27 4.26-1.93-5.81-4.67-4.67-5.81-1.93 4.27-4.27A4 4 0 0 1 7.24 6h4.01a10 10 0 0 1 7.14-3H21zM12.65 17.8l.79 2.36 1.98-1.98a2 2 0 0 0 .58-1.41v-2.12zM18.4 5a8 8 0 0 0-5.82 2.52L7.9 12.48l3.63 3.63 4.97-4.67A8 8 0 0 0 19 5.6V5zM7.24 8a2 2 0 0 0-1.41.59l-1.98 1.97 2.36.79L9.36 8z\" clip-rule=\"evenodd\"/><path d=\"M5.47 16.24v.02l-.02.06a13 13 0 0 0-.21 1.1q-.12.67-.2 1.53a19 19 0 0 0 2.64-.4l.06-.02h.01l.5 1.94H8.2l-.07.03a15 15 0 0 1-1.22.24c-.78.13-1.84.26-2.92.26H3v-1a18 18 0 0 1 .52-4.21v-.03z\"/>"},
    "lightning":{"vb":"0 0 24 24","svg":"<path d=\"M11.54 2.33c1.3-1.68 3.98-.44 3.54 1.64L14.23 8h4.73a2 2 0 0 1 1.58 3.22l-8.08 10.45c-1.3 1.68-3.98.44-3.54-1.64L9.77 16H5.04a2 2 0 0 1-1.58-3.22zM5.04 14h7.2l-1.36 6.44L18.96 10h-7.2l1.36-6.44z\"/>"},
    "bulb":{"vb":"0 0 24 24","svg":"<path d=\"M14 17.5q0-.26.04-.5H9.96q.04.24.04.5v2c0 .28.22.5.5.5h3a.5.5 0 0 0 .5-.5zM18 9a4.5 4.5 0 0 0-1.68-3.67A7 7 0 0 0 12 4c-1.76 0-3.27.49-4.32 1.33A4.5 4.5 0 0 0 6 9c0 2.04 1.01 4.2 2.57 5.58q.23.2.43.44V15h2v-4h2v4h2v.02q.2-.24.43-.44A7.8 7.8 0 0 0 18 9m2 0a9.8 9.8 0 0 1-3.24 7.08c-.5.44-.76.95-.76 1.42v2a2.5 2.5 0 0 1-2.5 2.5h-3A2.5 2.5 0 0 1 8 19.5v-2c0-.47-.26-.98-.76-1.42A9.8 9.8 0 0 1 4 9a6.5 6.5 0 0 1 2.42-5.23A9 9 0 0 1 12 2c2.1 0 4.1.58 5.58 1.77A6.5 6.5 0 0 1 20 9\"/>"},
    "check":{"vb":"0 0 24 24","svg":"<path d=\"M19.4 6.32 9.64 18.95 4.1 14.1l1.32-1.5 3.95 3.46L17.82 5.1z\"/>"},
    "upload":{"vb":"0 0 24 24","svg":"<path d=\"M18 17h3v2h-3v3h-2v-3h-3v-2h3v-3h2z\"/><path fill-rule=\"evenodd\" d=\"M15.5 2.5q1.02-.01 1.72.04c.48.04.94.12 1.37.34.66.34 1.2.87 1.53 1.53.22.43.3.89.34 1.37q.05.7.04 1.72V11h-2V7.5c0-.72 0-1.2-.03-1.56a2 2 0 0 0-.13-.62 1.5 1.5 0 0 0-.66-.66c-.1-.05-.26-.1-.62-.13-.37-.03-.84-.03-1.56-.03H12a1 1 0 0 0-1 1v1A3.5 3.5 0 0 1 7.5 10H7c-.83 0-1.5.67-1.5 1.5v5c0 .72 0 1.2.03 1.56s.08.52.13.62q.23.43.66.66c.1.05.26.1.62.13.37.03.84.03 1.56.03H10v2H8.5q-1.03.01-1.72-.04a4 4 0 0 1-1.37-.34 3.5 3.5 0 0 1-1.53-1.53 4 4 0 0 1-.34-1.37q-.05-.7-.04-1.72V10A7.5 7.5 0 0 1 11 2.5zM9.07 4.85A5.5 5.5 0 0 0 5.8 8.2 4 4 0 0 1 7 8h.5C8.33 8 9 7.33 9 6.5v-1a3 3 0 0 1 .07-.65\" clip-rule=\"evenodd\"/>"},
    "skills":{"vb":"0 0 24 24","svg":"<path fill-rule=\"evenodd\" d=\"M13 1.94c.18 3.02 1.04 5.16 2.47 6.59s3.57 2.3 6.59 2.47v2c-3.02.18-5.16 1.04-6.59 2.47s-2.3 3.57-2.47 6.59h-2c-.18-3.02-1.04-5.16-2.47-6.59S4.96 13.17 1.94 13v-2c3.02-.18 5.16-1.04 6.59-2.47s2.3-3.57 2.47-6.59zM12 6.8a10 10 0 0 1-2.06 3.14A10 10 0 0 1 6.8 12a10 10 0 0 1 3.14 2.06A10 10 0 0 1 12 17.2a10 10 0 0 1 2.06-3.14A10 10 0 0 1 17.2 12a10 10 0 0 1-3.14-2.06A10 10 0 0 1 12 6.8\" clip-rule=\"evenodd\"/><path d=\"M5 .95c.12 1.23.36 1.89.76 2.29s1.06.64 2.29.76v1c-1.23.12-1.89.36-2.29.76S5.12 6.82 5 8.05H4c-.12-1.23-.36-1.89-.76-2.29S2.18 5.12.95 5V4c1.23-.12 1.89-.36 2.29-.76S3.88 2.18 4 .95z\"/>"},
    "chevRightSm":{"vb":"0 0 24 24","svg":"<path d=\"M15.91 12 10 17.91 8.59 16.5l4.5-4.5-4.5-4.5L10 6.09z\"/>"},
    "connectors":{"vb":"0 0 24 24","svg":"<path fill-rule=\"evenodd\" d=\"M15 13a4 4 0 0 1 3.87 3H21v2h-2.13a4 4 0 0 1-7.74 0H3v-2h8.13A4 4 0 0 1 15 13m0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4M9 3a4 4 0 0 1 3.87 3H21v2h-8.13a4 4 0 0 1-7.74 0H3V6h2.13A4 4 0 0 1 9 3m0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4\" clip-rule=\"evenodd\"/>"},
    "arrowDown":{"vb":"0 0 24 24","svg":"<path d=\"M11 4h2v12.59l5-5L19.41 13 12 20.41 4.59 13 6 11.59l5 5z\"/>"},
    "search":{"vb":"0 0 24 24","svg":"<path fill-rule=\"evenodd\" d=\"M10.75 1.75a9 9 0 0 1 7.03 14.62l4.43 4.42-1.42 1.42-4.42-4.43a9 9 0 1 1-5.62-16.03m0 2a7 7 0 1 0 0 14 7 7 0 0 0 0-14\" clip-rule=\"evenodd\"/>"},
    "history":{"vb":"0 0 24 24","svg":"<path d=\"M12 4C9.25 4 6.83 5.39 5.38 7.5H8v2H2v-6h2V6c1.82-2.43 4.73-4 8-4 5.52 0 10 4.48 10 10s-4.48 10-10 10c-4.76 0-8.74-3.33-9.75-7.78l1.95-.44C5.01 17.34 8.19 20 12 20c4.42 0 8-3.58 8-8s-3.58-8-8-8zm-1 4h2v3.59l3.21 3.2-1.42 1.42-3.79-3.8V8z\"/>"},
    "openConv":{"vb":"0 0 24 24","svg":"<path d=\"M3 3h8v2H6.414l5.543 5.54-1.414 1.42L5 6.41V11H3V3zm16.5 5H14V6h5.5C20.881 6 22 7.12 22 8.5v11c0 1.38-1.119 2.5-2.5 2.5h-11C7.119 22 6 20.88 6 19.5V14h2v5.5c0 .28.224.5.5.5h11c.276 0 .5-.22.5-.5v-11c0-.28-.224-.5-.5-.5z\"/>"},
    "chevDown":{"vb":"0 0 24 24","svg":"<path d=\"M3.543 8.96l1.414-1.42L12 14.59l7.043-7.05 1.414 1.42L12 17.41 3.543 8.96z\"/>"},
    "chevUp":{"vb":"0 0 24 24","svg":"<path d=\"M12 6.59l8.457 8.45-1.414 1.42L12 9.41l-7.043 7.05-1.414-1.42L12 6.59z\"/>"},
    "compose":{"vb":"0 0 24 24","svg":"<g fill=\"transparent\" stroke=\"currentColor\" stroke-linejoin=\"round\" stroke-width=\"2\"><path d=\"M11 4H7.2c-1.12 0-1.68 0-2.108.218-.376.192-.682.498-.874.874C4 5.52 4 6.08 4 7.2v9.6c0 1.12 0 1.68.218 2.108.192.376.498.682.874.874C5.52 20 6.08 20 7.2 20h9.6c1.12 0 1.68 0 2.108-.218.376-.192.682-.498.874-.874C20 18.48 20 17.92 20 16.8V13\" stroke-linecap=\"round\"/><path d=\"M9 15v-2.586c0-.265.105-.52.293-.707l8.043-8.043c.78-.78 2.047-.78 2.828 0l.172.172c.78.78.78 2.047 0 2.828l-8.043 8.043c-.188.188-.442.293-.707.293H9z\" stroke-linecap=\"square\"/></g>"},
    "ghost":{"vb":"0 0 20 20","svg":"<mask id=\"{ID}-a\" fill=\"currentColor\"><ellipse cx=\"8.334\" cy=\"8.541\" rx=\"1.042\" ry=\"1.458\"/></mask><ellipse cx=\"8.334\" cy=\"8.541\" fill=\"currentColor\" rx=\"1.042\" ry=\"1.458\"/><path d=\"M9.375 8.541H8.042c0 .157-.047.244-.056.257-.003.004.016-.026.074-.06.062-.037.157-.071.274-.071v2.666c.83 0 1.455-.473 1.82-.986.369-.514.554-1.157.554-1.806H9.375zM8.334 10V8.667c.116 0 .211.034.273.071.058.034.078.064.075.06-.01-.013-.057-.1-.057-.257H5.959c0 .649.186 1.292.553 1.806.366.513.992.986 1.822.986V10zM7.292 8.54h1.333c0-.157.047-.243.057-.256.003-.004-.017.026-.075.06-.062.036-.157.071-.273.071V5.75c-.83 0-1.456.473-1.822.985-.367.515-.553 1.158-.553 1.806h1.333zm1.042-1.458v1.333c-.117 0-.212-.035-.274-.071-.058-.034-.077-.064-.074-.06.009.013.056.1.056.256h2.666c0-.648-.185-1.29-.553-1.806-.366-.512-.991-.985-1.821-.985v1.333z\" fill=\"currentColor\" mask=\"url(#{ID}-a)\"/><mask id=\"{ID}-b\" fill=\"currentColor\"><ellipse cx=\"11.667\" cy=\"8.541\" rx=\"1.042\" ry=\"1.458\"/></mask><ellipse cx=\"11.667\" cy=\"8.541\" fill=\"currentColor\" rx=\"1.042\" ry=\"1.458\"/><path d=\"M12.708 8.541h-1.333c0 .157-.047.244-.056.257-.003.004.016-.026.074-.06.062-.037.157-.071.274-.071v2.666c.83 0 1.455-.473 1.82-.986.369-.514.554-1.157.554-1.806h-1.333zM11.667 10V8.667c.116 0 .211.034.273.071.058.034.078.064.075.06-.01-.013-.057-.1-.057-.257H9.292c0 .649.186 1.292.553 1.806.366.513.992.986 1.822.986V10zm-1.042-1.46h1.333c0-.157.047-.243.057-.256.003-.004-.017.026-.075.06-.062.036-.157.071-.273.071V5.75c-.83 0-1.456.473-1.822.985-.367.515-.553 1.158-.553 1.806h1.333zm1.042-1.458v1.333c-.117 0-.212-.035-.274-.071-.058-.034-.077-.064-.075-.06.01.013.057.1.057.256h2.666c0-.648-.185-1.29-.553-1.806-.366-.512-.992-.985-1.821-.985v1.333z\" fill=\"currentColor\" mask=\"url(#{ID}-b)\"/><path d=\"M10 3.333c-6.667 0-3.27 5.601-7.5 7.5 0 1.374 1.17 1.25 1.608 2.308.367.886-.545 2.658-.775 3.525h3.334L10 17.5l3.333-.834h3.334c-.315-1.066-.993-2.38-.771-3.521.227-1.172 1.604-.86 1.604-2.312-4.23-1.899-.833-7.5-7.5-7.5z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.333\"/>"}};

  // Status labels X's Grok shows for tool steps (x-web/rweb chunk "shared~bundle.GrokXWeb~bundle.GrokXWebRuntime").
  const TOOL_LABELS = {
    xThreadFetch: ['Reading thread', 'postId'], xSearch: ['Searching X for “<q>”', 'query'], xUserSearch: ['Searching X for “<q>”', 'query'],
    webSearch: ['Searching web for “<q>”', 'query'], openPage: ['Opening page', 'url'], browsePage: ['Opening page', 'url'],
    imageSearch: ['Searching images for “<q>”', 'imageDescription'], viewXVideo: ['View X Video', ''], viewImage: ['View Image', ''],
  };
  let iconSeq = 0;
  function xi(name, cls = '') {
    const ic = XI[name];
    if (!ic) return '';
    const id = 'xg' + (++iconSeq);
    return '<svg viewBox="' + ic.vb + '" aria-hidden="true" class="xc-xi' + (cls ? ' ' + cls : '') + '">' + ic.svg.split('{ID}').join(id) + '</svg>';
  }
  function toolStatus(r) {
    // add_response tool cards: {toolUsageCard:{toolUsageCardId, <toolName>:{args:{…}}}} (shape varies; read defensively)
    const card = r?.toolUsageCard || r?.toolUsageCards?.[0] || null;
    if (!card || typeof card !== 'object') return null;
    for (const [k, v] of Object.entries(card)) {
      if (k === 'toolUsageCardId' || !v || typeof v !== 'object') continue;
      const lab = TOOL_LABELS[k];
      const args = v.args || v;
      const q = lab && lab[1] ? args?.[lab[1]] : '';
      if (lab) {
        if (lab[0].includes('<q>')) return q ? { text: lab[0].split('“<q>”')[0], query: '“' + q + '”' } : { text: lab[0].split(' for ')[0] };
        return { text: lab[0], query: q ? String(q) : '' };
      }
      return { text: 'Using ' + k.replace(/([a-z])([A-Z])/g, '$1 $2') };
    }
    return null;
  }
  const MODES = [
    { id: 'auto', title: 'Auto', icon: 'rocket' },
    { id: 'fast', title: 'Fast', icon: 'lightning' },
    { id: 'expert', title: 'Expert', icon: 'bulb' },
  ];
  const CONNECTORS_URL = 'https://grok.com/skills-and-connectors?tab=connectors';
  const SKILLS_URL = 'https://grok.com/skills';

  function createView({ backIcon = '', onBack, onClose, client, maxSessions = 20 } = {}) {
    const chat = () => client || globalThis.XClipGrokChat;
    const mk = (tag, cls, attrs = {}) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      return n;
    };
    const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
    const el = mk('div', 'xc-grok', { 'data-testid': 'xclipGrokPanel' });
    el.hidden = true;

    // ---- top bar: XClip back arrow (left) + X's drawer controls (right): History · Private · Open conversation · New chat · Collapse
    const head = mk('div', 'xc-grok-head');
    const hbtn = (cls, label, iconHtml, testid) => {
      const b = mk('button', 'xc-grok-hbtn ' + cls, { type: 'button', 'aria-label': label, title: label, 'data-testid': testid });
      b.innerHTML = iconHtml;
      return b;
    };
    const back = hbtn('xc-grok-back', 'Back to replies', backIcon, 'xclipGrokBack');
    const histBtn = hbtn('xc-grok-hist', 'History', xi('history'), 'xclipGrokHistory');
    const privBtn = hbtn('xc-grok-priv', 'Private', xi('ghost'), 'xclipGrokPrivate');
    privBtn.setAttribute('aria-pressed', 'false');
    const openBtn = hbtn('xc-grok-openconv', 'Open conversation', xi('openConv'), 'xclipGrokExpand');
    const newBtn = hbtn('xc-grok-new', 'New chat', xi('compose', 'xc-xi-stroke'), 'xclipGrokNewChat');
    const colBtn = hbtn('xc-grok-collapse', 'Collapse', xi('chevDown'), 'xclipGrokCollapse');
    const right = mk('div', 'xc-grok-hright');
    right.append(histBtn, privBtn, openBtn, newBtn);
    head.append(back, mk('div', 'xc-grok-hspacer'), right);

    const body = mk('div', 'xc-grok-body');
    const logBox = mk('div', 'xc-grok-log', { role: 'log', 'aria-live': 'polite', 'data-testid': 'xclipGrokLog' });
    const scrollBtn = mk('button', 'xc-grok-scrolldown', { type: 'button', 'aria-label': 'Scroll to bottom', 'data-testid': 'xclipGrokScrollDown' });
    scrollBtn.innerHTML = xi('arrowDown');
    scrollBtn.hidden = true;

    // ---- composer (X's: rounded box, "Ask anything", + menu left, model picker + send right)
    const form = mk('form', 'xc-grok-form');
    const box = mk('div', 'xc-grok-box');
    const top = mk('div', 'xc-grok-boxtop');
    const chips = mk('div', 'xc-grok-chips');
    chips.hidden = true;
    const input = mk('textarea', 'xc-grok-input', { rows: '1', placeholder: 'Ask anything', 'aria-label': 'Ask anything', 'data-testid': 'xclipGrokInput' });
    top.append(chips, input);
    const row = mk('div', 'xc-grok-row');
    const fileIn = mk('input', 'xc-grok-file', { type: 'file', multiple: '', tabindex: '-1', 'aria-hidden': 'true', accept: 'image/*,application/pdf,text/*,.csv,.json,.md,.doc,.docx,.xls,.xlsx,.ppt,.pptx' });
    const plusBtn = mk('button', 'xc-grok-btn xc-grok-ghost xc-grok-plus', { type: 'button', 'aria-label': 'Add files and connectors', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'data-testid': 'xclipGrokPlus' });
    plusBtn.innerHTML = xi('plus');
    const rgroup = mk('div', 'xc-grok-rgroup');
    const modeBtn = mk('button', 'xc-grok-btn xc-grok-ghost xc-grok-mode', { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'data-testid': 'xclipGrokModel' });
    const modeLabel = mk('span', 'xc-grok-mode-label');
    modeBtn.append(modeLabel);
    modeBtn.insertAdjacentHTML('beforeend', xi('chevDownMd', 'xc-grok-mode-chev'));
    const sendBtn = mk('button', 'xc-grok-btn xc-grok-send', { type: 'submit', 'aria-label': 'Send', 'data-testid': 'xclipGrokSend' });
    rgroup.append(modeBtn, sendBtn);
    row.append(fileIn, plusBtn, rgroup);
    box.append(top, row);
    form.append(box);

    // ---- "+" menu (X: Upload a file / ─ / Skills › / Manage connectors on grok.com)
    const menuItem = (iconName, label, testid, trailing = '') => {
      const it = mk('button', 'xc-grok-mi', { type: 'button', role: 'menuitem', 'data-testid': testid });
      it.innerHTML = '<span class="xc-grok-mi-ic">' + xi(iconName) + '</span><span class="xc-grok-mi-tx"></span>' + trailing;
      it.querySelector('.xc-grok-mi-tx').textContent = label;
      return it;
    };
    const plusMenu = mk('div', 'xc-grok-menu xc-grok-plusmenu', { role: 'menu', 'data-testid': 'xclipGrokPlusMenu' });
    plusMenu.hidden = true;
    const miUpload = menuItem('upload', 'Upload a file', 'xclipGrokUpload');
    const miSkills = menuItem('skills', 'Skills', 'xclipGrokSkills', '<span class="xc-grok-mi-trail">' + xi('chevRightSm') + '</span>');
    miSkills.setAttribute('aria-haspopup', 'menu');
    const miConn = menuItem('connectors', 'Manage connectors on grok.com', 'xclipGrokConnectors');
    const plusList = mk('div', 'xc-grok-menu-list');
    plusList.append(miUpload, mk('div', 'xc-grok-sep', { role: 'separator' }), miSkills, miConn);
    plusMenu.append(plusList);
    const skillsMenu = mk('div', 'xc-grok-menu xc-grok-skillsmenu', { role: 'menu', 'data-testid': 'xclipGrokSkillsMenu' });
    skillsMenu.hidden = true;
    const skillsList = mk('div', 'xc-grok-menu-list');
    const skillsNote = mk('div', 'xc-grok-menu-note'); skillsNote.textContent = 'Skills';
    const miBrowseSkills = menuItem('skills', 'Browse skills on grok.com', 'xclipGrokSkillsBrowse');
    skillsList.append(skillsNote, miBrowseSkills);
    skillsMenu.append(skillsList);

    // ---- model menu (X: Auto 🚀 / Fast ⚡ / Expert 💡, check on the selected one)
    const modeMenu = mk('div', 'xc-grok-menu xc-grok-modemenu', { role: 'menu', 'data-testid': 'xclipGrokModelMenu' });
    modeMenu.hidden = true;
    const modeList = mk('div', 'xc-grok-menu-list');
    const modeItems = MODES.map((m) => {
      const it = menuItem(m.icon, m.title, 'xclipGrokMode-' + m.id, '<span class="xc-grok-mi-check">' + xi('check') + '</span>');
      it.setAttribute('role', 'menuitemradio');
      it.dataset.mode = m.id;
      modeList.append(it);
      return it;
    });
    modeMenu.append(modeList);

    // ---- history overlay
    const histPanel = mk('div', 'xc-grok-histpanel', { 'data-testid': 'xclipGrokHistoryPanel' });
    histPanel.hidden = true;
    const histHead = mk('div', 'xc-grok-histhead');
    const histTitle = mk('div', 'xc-grok-histtitle'); histTitle.textContent = 'History';
    const histClose = hbtn('xc-grok-histclose', 'Close', xi('chevUp'), 'xclipGrokHistoryClose');
    histHead.append(histTitle, mk('div', 'xc-grok-hspacer'), histClose);
    const histList = mk('div', 'xc-grok-histlist', { role: 'list' });
    histPanel.append(histHead, histList);

    form.prepend(scrollBtn);
    body.append(logBox, form, plusMenu, skillsMenu, modeMenu, histPanel);
    el.append(head, body);
    logBox.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });

    const sessions = new Map(); // key (post id, or "c:<conversation>") -> session
    let cur = null;
    let mode = 'auto';
    let isPrivate = false;
    let pending = []; // uploaded attachments waiting for the next message

    const setMode = (id) => {
      mode = MODES.some((m) => m.id === id) ? id : 'auto';
      modeLabel.textContent = MODES.find((m) => m.id === mode).title;
      for (const it of modeItems) { const on = it.dataset.mode === mode; it.setAttribute('aria-checked', on ? 'true' : 'false'); it.classList.toggle('xc-on', on); }
    };
    setMode('auto');

    const setBusy = (s) => {
      const busy = !!s?.busy;
      el.dataset.state = s ? (s.busy ? 'streaming' : s.error ? 'error' : 'ready') : 'idle';
      sendBtn.innerHTML = xi(busy ? 'stop' : 'send');
      sendBtn.setAttribute('aria-label', busy ? 'Stop' : 'Send');
      sendBtn.classList.toggle('xc-grok-stop', busy);
      sendBtn.disabled = !busy && !input.value.trim() && !pending.length;
      const locked = !!(s && (s.conv || s.busy || s.box.querySelector('.xc-grok-bot')));
      privBtn.disabled = locked;
      openBtn.hidden = !(s && s.conv);
    };
    const nearBottom = () => logBox.scrollHeight - logBox.scrollTop - logBox.clientHeight < 80;
    const updScroll = () => { scrollBtn.hidden = nearBottom(); };
    const scrollEnd = (s, force) => { if (s === cur && (force || nearBottom() || s.busy)) { logBox.scrollTop = logBox.scrollHeight; } updScroll(); };
    logBox.addEventListener('scroll', updScroll, { passive: true });
    scrollBtn.addEventListener('click', (e) => { stop(e); logBox.scrollTop = logBox.scrollHeight; updScroll(); });

    function postCard(item) {
      const card = mk('div', 'xc-grok-post', { 'data-testid': 'xclipGrokPost' });
      const av = mk('div', 'xc-grok-post-av');
      if (item.avatar) { const img = mk('img', '', { alt: '', src: item.avatar }); av.append(img); }
      const name = mk('span', 'xc-grok-post-name'); name.textContent = item.name || item.screenName || '';
      const meta = mk('div', 'xc-grok-post-meta');
      meta.append(name);
      if (item.verified || item.blueVerified || item.verifiedType) {
        const v = mk('span', 'xc-grok-post-badge' + (item.verifiedType === 'Business' ? ' xc-gold' : item.verifiedType === 'Government' ? ' xc-grey' : ''));
        v.innerHTML = SVG(P_VERIFIED); meta.append(v);
      }
      const h = mk('span', 'xc-grok-post-handle'); h.textContent = item.screenName ? '@' + item.screenName : '';
      const dt = shortDate(item.createdAt);
      const d = mk('span', 'xc-grok-post-date'); d.textContent = dt ? '·\u00a0' + dt : '';
      meta.append(h, d);
      const rowEl = mk('div', 'xc-grok-post-row'); rowEl.append(av, meta);
      const txt = mk('div', 'xc-grok-post-text'); txt.textContent = item.text || '';
      card.append(rowEl, txt);
      return card;
    }

    function newSession(item, { key, conv = null } = {}) {
      const s = { key: key || String(item?.id || ''), postId: String(item?.id || ''), item, conv, box: mk('div', 'xc-grok-thread'), busy: false, error: null, ctrl: null, last: null };
      if (item) {
        const u = mk('div', 'xc-grok-msg xc-grok-user');
        u.append(postCard(item));
        s.box.append(u);
      }
      return s;
    }
    function remember(s) {
      sessions.delete(s.key); sessions.set(s.key, s);
      while (sessions.size > maxSessions) { const [k, old] = sessions.entries().next().value; old.ctrl?.abort(); sessions.delete(k); }
    }
    function showSession(s) {
      cur = s;
      logBox?.replaceChildren(s.box);
      setBusy(s);
      scrollEnd(s, true);
    }

    function botBubble(s, status) {
      const m = mk('div', 'xc-grok-msg xc-grok-bot');
      const st = mk('div', 'xc-grok-status', { 'data-testid': 'xclipGrokThinking', 'aria-label': 'Grok is working' });
      st.innerHTML = '<span class="xc-grok-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="xc-grok-st-tx"></span><span class="xc-grok-st-q"></span>';
      const md = mk('div', 'xc-grok-md');
      m.append(st, md);
      s.box.append(m);
      const set = (t) => { st.querySelector('.xc-grok-st-tx').textContent = t?.text || 'Thinking'; st.querySelector('.xc-grok-st-q').textContent = t?.query ? ' ' + t.query : ''; };
      set(status);
      return { m, think: st, md, set };
    }

    function showError(s, err, retry) {
      s.error = err;
      const eb = mk('div', 'xc-grok-error', { role: 'alert', 'data-testid': 'xclipGrokError' });
      const t = mk('div', 'xc-grok-error-text'); t.textContent = friendly(err);
      const btns = mk('div', 'xc-grok-error-btns');
      const again = mk('button', 'xc-pill xc-grok-retry', { type: 'button' }); again.textContent = 'Try again';
      again.addEventListener('click', (e) => { e.stopPropagation(); eb.remove(); s.error = null; retry(); });
      const open = mk('button', 'xc-pill xc-grok-open', { type: 'button' }); open.textContent = 'Open in X';
      open.addEventListener('click', (e) => { e.stopPropagation(); window.open(grokUrl(s.postId, s.conv), '_blank', 'noopener'); });
      btns.append(again, open);
      eb.append(t, btns);
      s.box.append(eb);
      if (s === cur) setBusy(s);
      scrollEnd(s, true);
    }

    function userBubble(s, text) {
      const u = mk('div', 'xc-grok-msg xc-grok-user');
      const bubble = mk('div', 'xc-grok-bubble'); bubble.textContent = text;
      u.append(bubble); s.box.append(u);
    }

    async function ask(s, text, { explain = false, files = [] } = {}) {
      if (s.busy) return;
      const C = chat();
      if (!C) { showError(s, { kind: 'changed', message: 'XClip’s Grok client didn’t load' }, () => ask(s, text, { explain, files })); return; }
      s.busy = true; s.error = null; s.last = { text, explain, files };
      s.ctrl = new AbortController();
      if (s === cur) setBusy(s);
      if (!explain) userBubble(s, text + (files.length ? (text ? '\n' : '') + files.map((f) => '📎 ' + f.fileName).join('\n') : ''));
      const bot = botBubble(s, explain && s.postId ? { text: 'Reading thread', query: s.postId } : null);
      scrollEnd(s, true);
      let answer = '', limiter = null, raf = 0;
      const paint = () => { raf = 0; renderMarkdown(answer, bot.md); scrollEnd(s); };
      const t0 = performance.now();
      const reasoning = mode === 'expert';
      if (mode === 'fast') log('panel: model "Fast" → X’s default non-reasoning request (same as Auto; X’s classic API has no separate fast flag)');
      if (reasoning) log('panel: model "Expert" → isReasoning:true');
      if (isPrivate) log('panel: Private chat is ON – not wired: X’s add_response API has no known private/temporary flag, so this chat is saved like any other');
      try {
        if (!s.conv) {
          log('panel: creating a Grok conversation for', s.postId ? 'post ' + s.postId : 'a new chat');
          s.conv = await C.createConversation({ signal: s.ctrl.signal });
          if (s === cur) setBusy(s);
        }
        log('panel: asking Grok', explain ? '(explain this post)' : '(follow-up)', { conversation: s.conv, chars: text.length, mode, files: files.length });
        const opts = {
          conversationId: s.conv,
          message: text,
          signal: s.ctrl.signal,
          promptMetadata: explain ? { promptSource: 'GROK_ANALYZE', action: 'INPUT', properties: { element: 'BUTTON' } } : { promptSource: 'NATURAL', action: 'INPUT' },
          onLine: (o) => {
            if (o?.conversationId && !s.conv) s.conv = String(o.conversationId);
            if (o?.error) throw Object.assign(new Error(o.error.message || 'Grok error'), { kind: 'server', status: o.error.code });
            const r = o?.result;
            if (!r) return;
            if (r.responseType === 'limiter' || r.upsell) { limiter = r.upsell || { message: r.message }; return; }
            const ts = toolStatus(r);
            if (ts && !answer) bot.set(ts);
            if (r.isThinking || r.messageTag === 'thinking' || (r.sender && r.sender !== 'ASSISTANT' && r.sender !== 2)) return;
            if (typeof r.message === 'string' && r.message) {
              if (!answer) log('panel: first answer text after', Math.round(performance.now() - t0), 'ms');
              answer += r.message;
              bot.think.hidden = true;
              if (!raf) raf = requestAnimationFrame(paint);
            }
          },
        };
        if (reasoning) opts.reasoning = true;
        if (files.length) opts.fileAttachments = files.map((f) => f.mediaId);
        await C.send(opts);
        if (raf) { cancelAnimationFrame(raf); paint(); }
        bot.think.hidden = true;
        if (!answer && limiter) {
          bot.m.remove();
          warn('panel: Grok limit reached', limiter);
          showError(s, { kind: 'rate', message: [limiter.title, limiter.message].filter(Boolean).join(' – ') }, () => ask(s, text, { explain, files }));
        } else if (!answer) {
          bot.m.remove();
          showError(s, { kind: 'empty' }, () => ask(s, text, { explain, files }));
        } else {
          log('panel: answer done in', Math.round(performance.now() - t0), 'ms', { chars: answer.length });
        }
      } catch (e) {
        if (raf) { cancelAnimationFrame(raf); paint(); }
        bot.think.hidden = true;
        if (e?.kind === 'aborted' || e?.name === 'AbortError') {
          log('panel: stopped by the user');
          if (!answer) bot.m.remove();
        } else {
          // v1.4.68: handled error (shown to the user in the panel); debug level + readable text instead of [object Object].
          log('panel: Grok request failed', [e?.kind, e?.status, e?.endpoint, e?.message || (typeof e === 'string' ? e : '')].filter((x) => x != null && x !== '').join(' | ') || String(e));
          if (!answer) bot.m.remove();
          if (e?.kind === 'changed' && /CreateGrokConversation/.test(e?.endpoint || '')) s.conv = null;
          showError(s, e, () => ask(s, text, { explain, files }));
        }
      } finally {
        s.busy = false; s.ctrl = null;
        if (s === cur) { setBusy(s); }
      }
    }

    // ---- menus
    const menus = [plusMenu, skillsMenu, modeMenu];
    const closeMenus = () => {
      for (const m of menus) m.hidden = true;
      plusBtn.setAttribute('aria-expanded', 'false'); modeBtn.setAttribute('aria-expanded', 'false');
      plusBtn.classList.remove('xc-open'); modeBtn.classList.remove('xc-open');
    };
    const placeMenu = (menu, anchor, align) => {
      const b = body.getBoundingClientRect();
      const a = anchor.getBoundingClientRect();
      menu.style.bottom = (b.bottom - a.top + 8) + 'px';
      if (align === 'end') { menu.style.right = (b.right - a.right) + 'px'; menu.style.left = 'auto'; } else { menu.style.left = (a.left - b.left) + 'px'; menu.style.right = 'auto'; }
    };
    const toggleMenu = (menu, btn, align) => {
      const open = menu.hidden;
      closeMenus();
      if (!open) return;
      menu.hidden = false; placeMenu(menu, btn, align);
      btn.setAttribute('aria-expanded', 'true'); btn.classList.add('xc-open');
    };
    plusBtn.addEventListener('click', (e) => { stop(e); toggleMenu(plusMenu, plusBtn, 'start'); });
    modeBtn.addEventListener('click', (e) => { stop(e); toggleMenu(modeMenu, modeBtn, 'end'); });
    for (const it of modeItems) it.addEventListener('click', (e) => { stop(e); setMode(it.dataset.mode); log('panel: model set to', it.dataset.mode); closeMenus(); input.focus(); });
    const openSkills = () => {
      if (!skillsMenu.hidden) return;
      skillsMenu.hidden = false;
      const b = body.getBoundingClientRect(); const a = miSkills.getBoundingClientRect(); const pm = plusMenu.getBoundingClientRect();
      skillsMenu.style.left = (pm.right - b.left + 4) + 'px'; skillsMenu.style.right = 'auto';
      skillsMenu.style.bottom = Math.max(4, b.bottom - a.bottom - 4) + 'px';
      // No room beside the + menu (the panel is narrow): open it above the + menu instead, never over it.
      if (skillsMenu.getBoundingClientRect().right > b.right) { skillsMenu.style.left = 'auto'; skillsMenu.style.right = '12px'; skillsMenu.style.bottom = (b.bottom - pm.top + 4) + 'px'; }
      log('panel: Skills – not wired: X lists skills from grok.com (/rest/skills, needs X’s grok.com sign-in token); showing the link to grok.com instead');
    };
    miSkills.addEventListener('mouseenter', openSkills);
    miSkills.addEventListener('click', (e) => { stop(e); openSkills(); });
    miUpload.addEventListener('mouseenter', () => { skillsMenu.hidden = true; });
    miConn.addEventListener('mouseenter', () => { skillsMenu.hidden = true; });
    miBrowseSkills.addEventListener('click', (e) => { stop(e); closeMenus(); window.open(SKILLS_URL, '_blank', 'noopener'); });
    miConn.addEventListener('click', (e) => { stop(e); closeMenus(); window.open(CONNECTORS_URL, '_blank', 'noopener'); });
    miUpload.addEventListener('click', (e) => { stop(e); closeMenus(); fileIn.click(); });
    el.addEventListener('click', (e) => { if (!e.target.closest('.xc-grok-menu')) closeMenus(); });

    const renderChips = () => {
      chips?.replaceChildren();
      chips.hidden = !pending.length;
      for (const f of pending) {
        const c = mk('span', 'xc-grok-chip', { 'data-testid': 'xclipGrokChip' });
        const t = mk('span', 'xc-grok-chip-tx'); t.textContent = f.fileName + (f.uploading ? ' …' : '');
        const x = mk('button', 'xc-grok-chip-x', { type: 'button', 'aria-label': 'Remove' }); x.textContent = '×';
        x.addEventListener('click', (e) => { stop(e); pending = pending.filter((p) => p !== f); renderChips(); setBusy(cur); });
        c.append(t, x); chips.append(c);
      }
      setBusy(cur);
    };
    fileIn.addEventListener('change', async () => {
      const files = [...(fileIn.files || [])]; fileIn.value = '';
      const C = chat();
      for (const file of files) {
        const f = { fileName: file.name, uploading: true };
        pending.push(f); renderChips();
        try {
          if (!C?.uploadAttachment) throw new Error('upload not available');
          Object.assign(f, await C.uploadAttachment(file), { uploading: false });
          log('panel: attached', f.fileName, f.mediaId);
        } catch (err) {
          warn('panel: upload failed', file.name, err?.message || err);
          pending = pending.filter((p) => p !== f);
          if (cur) showError(cur, { kind: err?.kind || 'server', status: err?.status, message: err?.message }, () => {});
        }
        renderChips();
      }
    });

    // ---- top bar actions
    back.addEventListener('click', (e) => { stop(e); onBack?.(); });
    colBtn.addEventListener('click', (e) => { stop(e); onBack?.(); });
    privBtn.addEventListener('click', (e) => {
      stop(e);
      if (privBtn.disabled) return;
      isPrivate = !isPrivate;
      privBtn.setAttribute('aria-pressed', isPrivate ? 'true' : 'false');
      privBtn.innerHTML = xi('ghost');
      privBtn.classList.toggle('xc-on', isPrivate);
      log('panel: Private', isPrivate ? 'on' : 'off', '– UI only (not wired to X: no known private flag in add_response)');
    });
    openBtn.addEventListener('click', (e) => { stop(e); if (cur?.conv) window.open(grokUrl(cur.postId, cur.conv), '_blank', 'noopener'); });
    newBtn.addEventListener('click', (e) => {
      stop(e);
      if (!cur) return;
      cur.ctrl?.abort();
      const s = newSession(cur.item, { key: cur.key });
      s.fresh = true;
      remember(s); showSession(s);
      isPrivate = false; privBtn.setAttribute('aria-pressed', 'false'); privBtn.classList.remove('xc-on');
      log('panel: new chat about post', s.postId || '(none)');
      input.focus();
    });
    async function openHistory() {
      histPanel.hidden = false;
      histList?.replaceChildren(Object.assign(mk('div', 'xc-grok-histmsg'), { textContent: 'Loading…' }));
      const C = chat();
      try {
        if (!C?.history) throw new Error('history not available');
        const { items } = await C.history();
        histList?.replaceChildren();
        if (!items.length) histList.append(Object.assign(mk('div', 'xc-grok-histmsg'), { textContent: 'No chats yet' }));
        for (const it of items) {
          const b = mk('button', 'xc-grok-histitem', { type: 'button', role: 'listitem', 'data-testid': 'xclipGrokHistoryItem' });
          const t = mk('span', 'xc-grok-histitem-t'); t.textContent = it.title || 'Untitled chat';
          const d = mk('span', 'xc-grok-histitem-d'); d.textContent = it.createdAt ? shortDate(new Date(it.createdAt).toISOString()) : '';
          b.append(t, d);
          b.addEventListener('click', (e) => { stop(e); loadConversation(it); });
          histList.append(b);
        }
      } catch (err) {
        warn('panel: history failed', err?.message || err);
        histList?.replaceChildren(Object.assign(mk('div', 'xc-grok-histmsg'), { textContent: 'Couldn’t load your Grok history.' }));
      }
    }
    async function loadConversation(it) {
      histPanel.hidden = true;
      const key = 'c:' + it.id;
      let s = sessions.get(key);
      if (!s) {
        s = newSession(null, { key, conv: it.id });
        s.postId = cur?.postId || '';
        const C = chat();
        try {
          const items = await C.conversationItems(it.id);
          for (const m of items) {
            if (m.sender === 'User') userBubble(s, m.message);
            else { const b = botBubble(s); b.think.hidden = true; renderMarkdown(m.message, b.md); }
          }
        } catch (err) {
          warn('panel: loading conversation failed', it.id, err?.message || err);
          showError(s, err, () => loadConversation(it));
        }
      }
      remember(s); showSession(s);
      log('panel: opened history conversation', it.id);
    }
    histBtn.addEventListener('click', (e) => { stop(e); if (histPanel.hidden) openHistory(); else histPanel.hidden = true; });
    histClose.addEventListener('click', (e) => { stop(e); histPanel.hidden = true; });

    form.addEventListener('submit', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (!cur) return;
      if (cur.busy) { cur.ctrl?.abort(); return; }
      const text = input.value.trim();
      const files = pending.filter((f) => f.mediaId);
      if (!text && !files.length) return;
      if (pending.some((f) => f.uploading)) return;
      input.value = ''; pending = []; renderChips(); fit();
      ask(cur, text, { files });
    });
    const fit = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 5 * 22) + 'px'; if (cur) setBusy(cur); };
    input.addEventListener('input', fit);
    input.addEventListener('keydown', (e) => {
      e.stopPropagation(); // x.com's own shortcuts never see keys typed here
      if (e.key === 'Escape' && menus.some((m) => !m.hidden)) { e.preventDefault(); closeMenus(); return; }
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
    });
    for (const t of ['keyup', 'keypress']) input.addEventListener(t, (e) => e.stopPropagation());

    return {
      el,
      get shown() { return !el.hidden; },
      get postId() { return cur?.postId || ''; },
      get state() { return el.dataset.state || 'idle'; },
      get conversationId() { return cur?.conv || null; },
      get mode() { return mode; },
      get isPrivate() { return isPrivate; },
      sessionCount: () => sessions.size,
      menusOpen: () => menus.some((m) => !m.hidden) || !histPanel.hidden,
      closeMenus: () => { closeMenus(); histPanel.hidden = true; },
      show(item) {
        const id = String(item?.id || '');
        if (!/^\d+$/.test(id)) { warn('panel: bad post id', id); return false; }
        el.hidden = false;
        let s = sessions.get(id);
        const fresh = !s;
        if (fresh) s = newSession(item);
        remember(s);
        showSession(s);
        if (fresh) {
          const url = 'https://x.com/' + (item.screenName || 'i') + '/status/' + id;
          ask(s, url, { explain: true });
        } else {
          log('panel: showing the cached Grok conversation for', id, { conversation: s.conv, busy: s.busy });
        }
        return true;
      },
      hide() { closeMenus(); histPanel.hidden = true; el.hidden = true; },
      focusInput() { input.focus(); },
      destroy() {
        for (const s of sessions.values()) s.ctrl?.abort();
        sessions.clear();
        cur = null;
        el.remove();
      },
    };
  }


  // ---- 1.4.51: dock X's own (x-web) Grok drawer into the comments panel ----
  // XClip's own chat used /2/grok/add_response.json, which X retired (HTTP 404). X's native Grok
  // dock window still works, so we open it through the MAIN-world bridge and lay it exactly over
  // the comments panel, lifted into the browser top layer (popover) so no ancestor stacking
  // context (and never X's whole app) has to be raised.
  function createDockedView({ host, onBack } = {}) {
    const el = document.createElement('div');
    el.className = 'xc-grok xc-grok-native';
    el.dataset.testid = 'xclipGrokNativePanel';
    el.style.cssText = 'position:relative;flex:1 1 auto;min-height:0;display:flex;flex-flow:column nowrap;';
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'xc-grok-native-back';
    back.setAttribute('aria-label', 'Back to replies');
    back.title = 'Back to replies';
    back.dataset.testid = 'xclipGrokBack';
    back.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M7.414 13l5.043 5.04-1.414 1.42L3.586 12l7.457-7.46 1.414 1.42L7.414 11H21v2H7.414z"></path></svg><span>Replies</span>';
    back.style.cssText = 'display:flex;align-items:center;gap:8px;align-self:flex-start;margin:10px 12px;padding:6px 12px 6px 8px;border:0;border-radius:999px;background:transparent;color:inherit;font:inherit;cursor:pointer;';
    const msg = document.createElement('div');
    msg.className = 'xc-grok-native-msg';
    msg.style.cssText = 'padding:16px;opacity:.8;font-size:14px;line-height:1.4;';
    el.append(back, msg);
    back.addEventListener('click', (e) => { e.stopPropagation(); onBack?.(); });

    let win = null, saved = null, ro = null, watch = null, seqN = 0, active = false, popoverUsed = false;

    // v1.4.51: back arrow at the top-left of the docked X Grok window (returns to Replies).
    // It is its own popover so it sits in the browser top layer, above the docked window.
    const floatBack = document.createElement('button');
    floatBack.type = 'button';
    floatBack.className = 'xc-grok-dock-back';
    floatBack.setAttribute('aria-label', 'Back to replies');
    floatBack.title = 'Back to replies';
    floatBack.dataset.testid = 'xclipGrokDockBack';
    floatBack.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M7.414 13l5.043 5.04-1.414 1.42L3.586 12l7.457-7.46 1.414 1.42L7.414 11H21v2H7.414z"></path></svg>';
    floatBack.style.cssText = 'position:fixed;inset:auto;margin:0;width:36px;height:36px;padding:0;border:0;border-radius:50%;' +
      'display:none;align-items:center;justify-content:center;background:transparent;color:#eff3f4;cursor:pointer;z-index:2147483646;';
    floatBack.addEventListener('mouseenter', () => { floatBack.style.background = floatBack.dataset.day === '1' ? 'rgba(15,20,25,0.1)' : 'rgba(239,243,244,0.1)'; });
    floatBack.addEventListener('mouseleave', () => { floatBack.style.background = 'transparent'; });
    floatBack.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); onBack?.(); });
    floatBack.addEventListener('pointerdown', (e) => { e.stopPropagation(); });
    let floatShown = false;
    function placeFloatBack() {
      if (!floatShown) return;
      const a = asideOf();
      if (!a) return;
      const r = a.getBoundingClientRect();
      // X's dock header row is ~53px tall with its icon buttons vertically centred; left inset 8px like X's own top bar.
      // v1.4.53 fix: the arrow follows XClips' own Day/Night choice (the dock body now does too).
      const day = currentXClipTheme() === 'day';
      floatBack.dataset.day = day ? '1' : '0';
      floatBack.style.color = day ? '#0f1419' : '#eff3f4';
      floatBack.style.left = Math.round(r.left + 8) + 'px';
      floatBack.style.top = Math.round(r.top + (53 - 36) / 2) + 'px';
    }
    function showFloatBack() {
      const hostRoot = asideOf()?.closest?.('.xc-root') || document.getElementById('xc-root') || document.body;
      if (!floatBack.isConnected || floatBack.ownerDocument !== hostRoot.ownerDocument) hostRoot.appendChild(floatBack);
      floatBack.style.display = 'flex';
      try {
        if (typeof floatBack.showPopover === 'function') {
          if (!floatBack.hasAttribute('popover')) floatBack.setAttribute('popover', 'manual');
          // re-show so it is the last (topmost) entry of the top layer, above the docked window
          if (floatBack.matches(':popover-open')) floatBack.hidePopover();
          floatBack.showPopover();
        }
      } catch (e) { /* stays a plain fixed button */ }
      floatShown = true;
      placeFloatBack();
    }
    function hideFloatBack() {
      floatShown = false;
      try { if (floatBack.matches?.(':popover-open')) floatBack.hidePopover(); } catch (e) { /* ignore */ }
      floatBack.style.display = 'none';
      floatBack.remove();
    }
    const asideOf = () => host?.closest?.('.xc-drawer, aside, [class*="drawer"]') || host?.parentElement || host;
    const grokWindow = () => {
      const dock = [...document.querySelectorAll('[data-slot="xds-dock"]')].find((d) => d.querySelector('[data-slot="xds-dock-window"]'));
      if (!dock) return null;
      return [...dock.querySelectorAll('[data-slot="xds-dock-window"]')].find((w) => {
        const l = ((w.querySelector('[data-slot="xds-dock-launcher"]')?.getAttribute('aria-label') || '') + ' ' +
          (w.querySelector('[data-slot="xds-dock-panel"]')?.getAttribute('aria-label') || '')).toLowerCase();
        return l.includes('grok');
      }) || null;
    };
    const PROPS = ['position', 'top', 'left', 'right', 'bottom', 'width', 'height', 'min-height', 'max-height', 'max-width', 'margin', 'z-index', 'border-radius', 'inset'];
    function currentXClipTheme() {
      const localRoot = asideOf()?.closest?.('.xc-root');
      const localTheme = localRoot?.dataset?.theme || localRoot?.dataset?.xcTheme;
      const t = localTheme || globalThis.XC_THEME?.resolvedTheme?.() || document.documentElement.dataset.xcTheme || 'night';
      return t === 'day' ? 'day' : 'night';
    }
    // v1.4.53 fix: X's docked Grok drawer follows X's site theme. When XClips' Day/Night choice
    // differs from X's, the whole docked window is colour-inverted (see xc-player.css
    // [data-xclip-invert]); when they match, nothing is applied and it stays fully native.
    function opaqueLuma(el) {
      if (!el) return null;
      try {
        const m = getComputedStyle(el).backgroundColor.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
        if (m && (m[4] === undefined || parseFloat(m[4]) > 0.2)) {
          return +m[1] * 0.299 + +m[2] * 0.587 + +m[3] * 0.114;
        }
      } catch (e) { /* ignore */ }
      return null;
    }
    function isDrawerNativeDark(w) {
      // Measure the Grok drawer's own native rendered background (temporarily without our invert)
      if (w) {
        const hadInv = w.hasAttribute('data-xclip-invert');
        if (hadInv) w.removeAttribute('data-xclip-invert');
        try {
          const panel = w.querySelector('[data-slot="xds-dock-panel"]');
          const candidates = [panel, w];
          if (panel) {
            for (const c of panel.querySelectorAll('div, section, main')) {
              candidates.push(c);
              if (candidates.length > 24) break;
            }
          }
          for (const el of candidates) {
            const l = opaqueLuma(el);
            if (l !== null) return l < 128;
          }
        } finally {
          if (hadInv) w.setAttribute('data-xclip-invert', '1');
        }
      }
      try {
        const dt = (document.documentElement.getAttribute('data-theme') || '').toLowerCase();
        if (dt === 'light') return false;
        if (dt === 'dark' || dt === 'dim') return true;
      } catch (e) { /* ignore */ }
      for (const n of [document.body, document.documentElement]) {
        const l = opaqueLuma(n);
        if (l !== null) return l < 128;
      }
      return false;
    }
    function applyDockedTheme(w) {
      if (!w) return;
      const t = currentXClipTheme();
      const nativeDark = isDrawerNativeDark(w);
      w.dataset.xclipTheme = t;
      const wantDark = t !== 'day';
      const mismatch = wantDark !== nativeDark;
      if (mismatch) w.dataset.xclipInvert = '1'; else delete w.dataset.xclipInvert;
      // Keep color-scheme aligned with the drawer's native theme so X's light-dark() tokens
      // never half-flip against the invert filter.
      w.style.removeProperty('color-scheme');
      if (floatBack) {
        floatBack.dataset.xclipTheme = t;
        floatBack.dataset.day = t === 'day' ? '1' : '0';
        floatBack.style.color = t === 'day' ? '#0f1419' : '#eff3f4';
      }
    }
    const unsubTheme = globalThis.XC_THEME?.subscribe?.(() => {
      if (win && active) applyDockedTheme(win);
    }) || null;
    function place() {
      if (!win || !active) return;
      const a = asideOf();
      if (!a) return;
      const r = a.getBoundingClientRect();
      const set = (k, v) => win.style.setProperty(k, v, 'important');
      set('position', 'fixed'); set('top', r.top + 'px'); set('left', r.left + 'px');
      set('right', 'auto'); set('bottom', 'auto');
      set('width', r.width + 'px'); set('height', r.height + 'px');
      set('box-sizing', 'border-box'); set('min-height', '0'); set('max-height', 'none'); set('max-width', 'none'); set('margin', '0');
      set('z-index', LIFT_Z);
      const panel = win.querySelector('[data-slot="xds-dock-panel"]');
      if (panel) { panel.style.setProperty('width', '100%', 'important'); panel.style.setProperty('height', '100%', 'important'); }
      hideNativeCollapse(win);
    }
    function findNativeCollapse(w) {
      if (!w) return null;
      const byAttr = w.querySelector(
        '[data-slot="xds-dock-collapse"], [data-testid="GrokDrawerCollapse"], button[aria-label*="Collapse" i], button[aria-label*="Minimize" i], button[title*="Collapse" i]'
      );
      if (byAttr && !byAttr.classList.contains('xc-grok-dock-back')) return byAttr;
      const wr = w.getBoundingClientRect();
      if (!wr.width) return null;
      // Fallback: rightmost circular/chevron button in the top ~64px header bar
      let best = null;
      let bestRight = -Infinity;
      for (const b of w.querySelectorAll('button')) {
        if (b.classList.contains('xc-grok-dock-back')) continue;
        const br = b.getBoundingClientRect();
        if (br.width < 16 || br.width > 56 || br.height < 16 || br.height > 56) continue;
        if (br.top < wr.top - 4 || br.top > wr.top + 60) continue;
        if (br.right > bestRight && br.right >= wr.right - 72) {
          bestRight = br.right;
          best = b;
        }
      }
      return best;
    }
    function hideNativeCollapse(w) {
      if (!w || !saved) return;
      const btn = findNativeCollapse(w);
      if (!btn) return;
      if (!saved.hiddenCollapse) saved.hiddenCollapse = [];
      if (!saved.hiddenCollapse.some((x) => x.el === btn)) {
        saved.hiddenCollapse.push({
          el: btn,
          display: btn.style.getPropertyValue('display'),
          priority: btn.style.getPropertyPriority('display'),
        });
      }
      btn.style.setProperty('display', 'none', 'important');
    }
    // v1.4.58: X's Grok (Base UI) menus / submenus are portalled to <body> (div.z-50). The docked Grok
    // window lives in the browser top layer (popover), which paints above every z-index, so those menus
    // would stay hidden behind it. While such a menu is open, move it into the top layer too (as the last
    // popover, so it paints above the docked window and its back arrow). Neutralise the UA [popover]
    // centring (inset:0 / margin:auto) only where Base UI did not set that side inline.
    const promotedMenus = new Map(); // wrapper -> { popoverAttr, styles: [[prop, value, prio]] }
    let menuObs = null, menuTick = 0;
    const MENU_SEL = '[role="menu"], [role="listbox"], [role="dialog"][data-side]';
    function grokMenuWrappers() {
      const out = [];
      for (const m of document.querySelectorAll(MENU_SEL)) {
        if (m.closest('.xc-root, .xcp-root, #xc-root, [data-slot="xds-dock-window"]')) continue;
        if (win && win.contains(m)) continue;
        let w = m;
        while (w.parentElement && w.parentElement !== document.body) w = w.parentElement;
        if (w.parentElement !== document.body || w.id === 'xc-root' || w.id === 'react-root') continue;
        if (w.classList?.contains('xc-grok-dock-back')) continue;
        if (!w.getClientRects().length) continue;
        if (!out.includes(w)) out.push(w);
      }
      return out;
    }
    function promoteMenu(w) {
      if (promotedMenus.has(w) || typeof w.showPopover !== 'function') return;
      const rec = { popoverAttr: w.getAttribute('popover'), styles: [] };
      const save = (prop) => rec.styles.push([prop, w.style.getPropertyValue(prop), w.style.getPropertyPriority(prop)]);
      try {
        const hadInline = { top: !!w.style.top, left: !!w.style.left, right: !!w.style.right, bottom: !!w.style.bottom };
        const cs = getComputedStyle(w);
        const before = w.getBoundingClientRect();
        save('margin'); save('inset'); save('top'); save('left'); save('right'); save('bottom'); save('overflow');
        if (rec.popoverAttr === null) w.setAttribute('popover', 'manual');
        w.showPopover();
        w.style.setProperty('margin', '0', 'important');
        // v1.4.59: Base UI's portal wrapper is 0x0 once it is a popover (its positioner child is absolutely
        // positioned), and the UA popover style overflow:auto then clips the menu away. Keep it unclipped.
        w.style.setProperty('overflow', 'visible', 'important');
        // Keep Base UI's own placement: pin the sides it positioned from.
        if (!hadInline.top && !hadInline.bottom) {
          if (cs.bottom !== 'auto' && cs.top === 'auto') w.style.setProperty('bottom', cs.bottom, 'important');
          else w.style.setProperty('top', Math.round(before.top) + 'px', 'important');
        }
        if (!hadInline.left && !hadInline.right) {
          if (cs.right !== 'auto' && cs.left === 'auto') w.style.setProperty('right', cs.right, 'important');
          else w.style.setProperty('left', Math.round(before.left) + 'px', 'important');
        }
        if (!hadInline.top && hadInline.bottom) w.style.setProperty('top', 'auto', 'important');
        if (!hadInline.left && hadInline.right) w.style.setProperty('left', 'auto', 'important');
        promotedMenus.set(w, rec);
      } catch (e) { /* leave native */ }
    }
    function restoreMenu(w) {
      const rec = promotedMenus.get(w);
      if (!rec) return;
      promotedMenus.delete(w);
      try { if (w.matches(':popover-open')) w.hidePopover(); } catch (e) { /* ignore */ }
      if (rec.popoverAttr === null) w.removeAttribute('popover'); else w.setAttribute('popover', rec.popoverAttr);
      for (const [k, v, p] of rec.styles) { if (v) w.style.setProperty(k, v, p); else w.style.removeProperty(k); }
    }
    function syncMenus() {
      if (!active) return;
      const open = grokMenuWrappers();
      for (const w of open) {
        if (!promotedMenus.has(w)) promoteMenu(w);
        else { try { if (!w.matches(':popover-open')) { w.showPopover(); } } catch (e) { /* ignore */ } }
      }
      for (const w of [...promotedMenus.keys()]) if (!open.includes(w) || !w.isConnected) restoreMenu(w);
    }
    function scheduleMenuSync() {
      if (menuTick) return;
      menuTick = setTimeout(() => { menuTick = 0; syncMenus(); }, 0);
    }
    function startMenuWatch() {
      if (menuObs) return;
      menuObs = new MutationObserver(scheduleMenuSync);
      menuObs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-expanded', 'data-open', 'hidden', 'style'] });
      document.addEventListener('click', scheduleMenuSync, true);
      document.addEventListener('keydown', scheduleMenuSync, true);
    }
    function stopMenuWatch() {
      if (menuObs) { menuObs.disconnect(); menuObs = null; }
      document.removeEventListener('click', scheduleMenuSync, true);
      document.removeEventListener('keydown', scheduleMenuSync, true);
      clearTimeout(menuTick); menuTick = 0;
      for (const w of [...promotedMenus.keys()]) restoreMenu(w);
    }

    function attach(w) {
      if (win === w && saved) { place(); return; }
      detach();
      win = w;
      saved = PROPS.concat(['box-sizing']).map((k) => [k, w.style.getPropertyValue(k), w.style.getPropertyPriority(k)]);
      saved.panel = w.querySelector('[data-slot="xds-dock-panel"]');
      if (saved.panel) saved.panelStyle = ['width', 'height'].map((k) => [k, saved.panel.style.getPropertyValue(k), saved.panel.style.getPropertyPriority(k)]);
      saved.popover = w.getAttribute('popover');
      try {
        if (typeof w.showPopover === 'function') {
          if (saved.popover === null) w.setAttribute('popover', 'manual');
          if (!w.matches(':popover-open')) w.showPopover();
          popoverUsed = w.matches(':popover-open');
        }
      } catch (e) { popoverUsed = false; }
      if (!popoverUsed) {
        // Fallback without top layer: raise the dock column only (it holds just the dock windows).
        const dock = w.closest('[data-slot="xds-dock"]');
        if (dock) liftEl(dock);
      }
      w.dataset.xclipDocked = '1';
      startMenuWatch(); scheduleMenuSync();
      saved.colorScheme = [w.style.getPropertyValue('color-scheme'), w.style.getPropertyPriority('color-scheme')];
      applyDockedTheme(w);
      place();
      showFloatBack();
      msg.hidden = true;
      back.hidden = true; // X's own Grok header (Collapse) is visible; Esc / Collapse returns to replies
      ro = new ResizeObserver(place);
      ro.observe(asideOf());
      window.addEventListener('resize', place);
    }
    function detach() {
      if (ro) { ro.disconnect(); ro = null; }
      stopMenuWatch();
      window.removeEventListener('resize', place);
      hideFloatBack();
      if (win && saved) {
        for (const [k, v, p] of saved) { if (v) win.style.setProperty(k, v, p); else win.style.removeProperty(k); }
        if (saved.panel && saved.panelStyle) for (const [k, v, p] of saved.panelStyle) { if (v) saved.panel.style.setProperty(k, v, p); else saved.panel.style.removeProperty(k); }
        if (saved.hiddenCollapse) {
          for (const h of saved.hiddenCollapse) {
            if (!h.el) continue;
            if (h.display) h.el.style.setProperty('display', h.display, h.priority);
            else h.el.style.removeProperty('display');
          }
        }
        if (popoverUsed) { try { if (win.matches(':popover-open')) win.hidePopover(); } catch {} }
        if (saved.popover === null) win.removeAttribute('popover');
        delete win.dataset.xclipDocked;
        delete win.dataset.xclipTheme;
        delete win.dataset.xclipInvert;
        if (saved.colorScheme && saved.colorScheme[0]) win.style.setProperty('color-scheme', saved.colorScheme[0], saved.colorScheme[1]); else win.style.removeProperty('color-scheme');
      }
      if (!popoverUsed) unlift();
      win = null; saved = null; popoverUsed = false;
    }
    function stopWatch() { clearInterval(watch); watch = null; }
    function startWatch(my) {
      stopWatch();
      let seenOpen = false, missing = 0;
      watch = setInterval(() => {
        if (my !== seqN || !active) { stopWatch(); return; }
        const w = grokWindow();
        const open = !!w && w.hasAttribute('data-open');
        if (open) {
          seenOpen = true; missing = 0;
          if (w !== win || !win.isConnected) attach(w); else { applyDockedTheme(w); place(); placeFloatBack(); }
          return;
        }
        if (!seenOpen) return;
        if (++missing < 2) return;
        // User collapsed X's Grok (its own Collapse button): go back to the replies.
        stopWatch();
        detach();
        onBack?.();
      }, 250);
    }
    async function show(item) {
      const id = String(item?.id || '');
      if (!/^\d+$/.test(id)) { warn('native panel: bad post id', id); return false; }
      const my = ++seqN;
      active = true;
      el.hidden = false;
      back.hidden = false;
      msg.hidden = false;
      msg.textContent = 'Opening Grok…';
      const text = String(item?.text || '');
      const sm = /^Summarize @([A-Za-z0-9_]{1,20})$/.exec(text.trim());
      const res = await call('explain', { id, handle: sm ? '' : (item?.screenName || ''), text, summaryHandle: sm ? sm[1] : '', allowRoute: false, timeout: 6000 }, 20000);
      if (my !== seqN || !active) return false;
      log('native panel: explain result', res);
      const t0 = performance.now();
      let w = grokWindow();
      while (!(w && w.hasAttribute('data-open')) && performance.now() - t0 < 3000) {
        await new Promise((r) => setTimeout(r, 100));
        w = grokWindow();
      }
      if (my !== seqN || !active) return false;
      if (w && w.hasAttribute('data-open')) {
        attach(w);
        startWatch(my);
        return true;
      }
      msg.textContent = "Couldn't open X's Grok here. Try again, or use Grok on x.com.";
      return false;
    }
    function hide() {
      if (!active && !win) return;
      active = false;
      seqN++;
      stopWatch();
      const wasOpen = !!win;
      detach();
      if (wasOpen) call('close');
      el.hidden = true;
    }
    return {
      el,
      native: true,
      get shown() { return active; },
      menusOpen: () => false,
      closeMenus: () => {},
      show,
      hide,
      destroy() { try { unsubTheme?.(); } catch {} hide(); hideFloatBack(); el.remove(); },
    };
  }
  const hasXwebDock = () => !!document.querySelector('[data-slot="xds-dock"] [data-slot="xds-dock-window"]');

  // PiP Grok bridge: uses X's native Grok dock on the main tab via the exact same MAIN-world
  // bridge as createDockedView (zero retired add_response.json 404s) while rendering a cleanly
  // styled .xc-grok view inside Document PiP with live mirrored output and prompt forwarding.
  function createPipBridgeView({ backIcon = '', onBack } = {}) {
    const el = document.createElement('div');
    el.className = 'xc-grok xc-grok-pip-bridge';
    el.dataset.testid = 'xclipGrokPipBridge';

    const head = document.createElement('div');
    head.className = 'xc-grok-head';
    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'xc-grok-hbtn xc-grok-back';
    backBtn.setAttribute('aria-label', 'Back to replies');
    backBtn.title = 'Back to replies';
    backBtn.innerHTML = backIcon || '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M7.414 13l5.043 5.04-1.414 1.42L3.586 12l7.457-7.46 1.414 1.42L7.414 11H21v2H7.414z"></path></svg>';
    const spacer = document.createElement('div');
    spacer.className = 'xc-grok-hspacer';
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'xc-grok-hbtn';
    openBtn.setAttribute('aria-label', 'Open in X');
    openBtn.title = 'Open Grok in X';
    openBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M14 3h7v7h-2V6.41l-9.29 9.3-1.42-1.42 9.3-9.29H14V3zM5 5h6v2H7v10h10v-4h2v6H5V5z"></path></svg>';
    head.append(backBtn, spacer, openBtn);

    const body = document.createElement('div');
    body.className = 'xc-grok-body';
    const logEl = document.createElement('div');
    logEl.className = 'xc-grok-log';
    const thread = document.createElement('div');
    thread.className = 'xc-grok-thread';
    logEl.appendChild(thread);
    body.appendChild(logEl);

    const form = document.createElement('form');
    form.className = 'xc-grok-form';
    const box = document.createElement('div');
    box.className = 'xc-grok-box';
    const boxTop = document.createElement('div');
    boxTop.className = 'xc-grok-boxtop';
    const input = document.createElement('textarea');
    input.className = 'xc-grok-input';
    input.rows = 1;
    input.placeholder = 'Ask Grok a follow-up…';
    boxTop.appendChild(input);
    const row = document.createElement('div');
    row.className = 'xc-grok-row';
    const rgroup = document.createElement('div');
    rgroup.className = 'xc-grok-rgroup';
    const sendBtn = document.createElement('button');
    sendBtn.type = 'submit';
    sendBtn.className = 'xc-grok-btn xc-grok-send';
    sendBtn.setAttribute('aria-label', 'Send');
    sendBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 4l-7 7 1.41 1.41L11 7.83V20h2V7.83l4.59 4.58L19 11z"></path></svg>';
    rgroup.appendChild(sendBtn);
    row.appendChild(rgroup);
    box.append(boxTop, row);
    form.appendChild(box);
    el.append(head, body, form);
    // ===== v1.4.58: PiP Grok parity with X's native Grok drawer =====
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const mkEl = (tag, cls, attrs = {}) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      return n;
    };
    const visibleN = (n) => !!n && n.getClientRects().length > 0;
    input.placeholder = 'Ask anything';
    input.setAttribute('aria-label', 'Ask anything');
    // header right buttons: Search chats, Private, Open conversation, New chat
    const mkH = (cls, label, icon, testid, extra = '') => {
      const b = mkEl('button', 'xc-grok-hbtn ' + cls, { type: 'button', 'aria-label': label, title: label, 'data-testid': testid });
      b.innerHTML = xi(icon, extra);
      return b;
    };
    const histBtn = mkH('xc-grok-hist', 'Search chats', 'search', 'xclipGrokHistory');
    const privBtn = mkH('xc-grok-priv', 'Private', 'ghost', 'xclipGrokPrivate');
    privBtn.setAttribute('aria-pressed', 'false');
    const openConvBtn = mkH('xc-grok-openconv', 'Open conversation', 'openConv', 'xclipGrokExpand');
    const newBtn = mkH('xc-grok-new', 'New chat', 'compose', 'xclipGrokNewChat', 'xc-xi-stroke');
    const hright = mkEl('div', 'xc-grok-hright');
    hright.append(histBtn, privBtn, openConvBtn, newBtn);
    openBtn.remove();
    head.appendChild(hright);

    // composer row: + (left), model picker + send/stop (right)
    const fileIn = mkEl('input', 'xc-grok-file', { type: 'file', multiple: '', tabindex: '-1', 'aria-hidden': 'true' });
    const plusBtn = mkEl('button', 'xc-grok-btn xc-grok-ghost xc-grok-plus', { type: 'button', 'aria-label': 'Add files, skills, and connectors', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'data-testid': 'xclipGrokPlus' });
    plusBtn.innerHTML = xi('plus');
    const modeBtn = mkEl('button', 'xc-grok-btn xc-grok-ghost xc-grok-mode', { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'data-testid': 'xclipGrokModel' });
    const modeLabel = mkEl('span', 'xc-grok-mode-label');
    modeBtn.append(modeLabel);
    modeBtn.insertAdjacentHTML('beforeend', xi('chevDownMd', 'xc-grok-mode-chev'));
    let mode = 'expert';
    const setModeLabel = (id) => {
      const m = MODES.find((x) => x.id === id) || MODES.find((x) => x.title.toLowerCase() === String(id).toLowerCase());
      if (m) mode = m.id;
      modeLabel.textContent = (m ? m.title : String(id || 'Expert'));
    };
    setModeLabel('expert');
    rgroup.prepend(modeBtn);
    row.prepend(fileIn, plusBtn);

    const mkMI = (icon, label, testid, trailing = '') => {
      const it = mkEl('button', 'xc-grok-mi', { type: 'button', role: 'menuitem', 'data-testid': testid });
      it.innerHTML = '<span class="xc-grok-mi-ic">' + (icon ? xi(icon) : '') + '</span><span class="xc-grok-mi-tx"></span>' + trailing;
      it.querySelector('.xc-grok-mi-tx').textContent = label;
      return it;
    };
    const plusMenu = mkEl('div', 'xc-grok-menu xc-grok-plusmenu', { role: 'menu', 'aria-label': 'Add files, skills, and connectors', 'data-testid': 'xclipGrokPlusMenu' });
    plusMenu.hidden = true;
    const miUpload = mkMI('upload', 'Upload a file', 'xclipGrokUpload');
    const miSkills = mkMI('skills', 'Skills', 'xclipGrokSkills', '<span class="xc-grok-mi-trail">' + xi('chevRightSm') + '</span>');
    miSkills.setAttribute('aria-haspopup', 'menu');
    const miConn = mkMI('connectors', 'Manage connectors on grok.com', 'xclipGrokConnectors');
    const plusSep = mkEl('div', 'xc-grok-sep', { role: 'separator' });
    const plusList = mkEl('div', 'xc-grok-menu-list');
    plusList.append(miUpload, plusSep, miSkills, miConn);
    plusMenu.append(plusList);
    const skillsMenu = mkEl('div', 'xc-grok-menu xc-grok-skillsmenu', { role: 'menu', 'aria-label': 'Skills', 'data-testid': 'xclipGrokSkillsMenu' });
    skillsMenu.hidden = true;
    const skillsList = mkEl('div', 'xc-grok-menu-list');
    skillsMenu.append(skillsList);
    const modeMenu = mkEl('div', 'xc-grok-menu xc-grok-modemenu', { role: 'menu', 'aria-label': 'Select a model', 'data-testid': 'xclipGrokModelMenu' });
    modeMenu.hidden = true;
    const modeList = mkEl('div', 'xc-grok-menu-list');
    modeMenu.append(modeList);
    body.append(plusMenu, skillsMenu, modeMenu);
    const menus = [plusMenu, skillsMenu, modeMenu];
    const closeMenus = () => {
      for (const m of menus) m.hidden = true;
      plusBtn.setAttribute('aria-expanded', 'false');
      modeBtn.setAttribute('aria-expanded', 'false');
    };
    const placeMenu = (menu, anchor, align) => {
      const b = body.getBoundingClientRect();
      const a = anchor.getBoundingClientRect();
      menu.style.position = 'absolute';
      menu.style.bottom = Math.max(4, b.bottom - a.top + 8) + 'px';
      menu.style.top = 'auto';
      if (align === 'end') { menu.style.right = Math.max(4, b.right - a.right) + 'px'; menu.style.left = 'auto'; }
      else { menu.style.left = Math.max(4, a.left - b.left) + 'px'; menu.style.right = 'auto'; }
    };

    // ---- native dock helpers (main tab) ----
    const nativeBtn = (sels) => {
      const w = findDockWin();
      if (!w) return null;
      for (const s of sels) { const b = w.querySelector(s); if (b) return b; }
      return null;
    };
    const nativePlus = () => nativeBtn(['button[aria-label="Add files, skills, and connectors"]', 'button[aria-label^="Add files"]']);
    const nativeMode = () => nativeBtn(['button[aria-label^="Select a model"]', 'button[aria-haspopup="menu"][aria-label*="model" i]']);
    const nativeMenus = () => [...document.querySelectorAll('body [role="menu"], body [role="listbox"]')]
      .filter((m) => !m.closest('.xc-root, .xcp-root, #xc-root') && visibleN(m));
    const closeNativeMenus = () => {
      for (const b of [nativePlus(), nativeMode()]) {
        if (b && b.getAttribute('aria-expanded') === 'true') { try { b.click(); } catch { /* ignore */ } }
      }
      if (nativeMenus().length) {
        try { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); } catch { /* ignore */ }
      }
    };
    const menuItemsOf = (m) => [...m.querySelectorAll('[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"]')];
    const itemText = (it) => String(it.textContent || '').replace(/\\s+/g, ' ').trim();
    async function openNativeMenu(btn, labelRe) {
      if (!btn) return null;
      let list = nativeMenus();
      let hit = list.find((m) => labelRe.test(m.getAttribute('aria-label') || '')) || null;
      if (!hit && btn.getAttribute('aria-expanded') !== 'true') {
        try { btn.click(); } catch { /* ignore */ }
        for (let i = 0; i < 12 && !hit; i++) {
          await sleep(60);
          list = nativeMenus();
          hit = list.find((m) => labelRe.test(m.getAttribute('aria-label') || '')) || (list.length === 1 ? list[0] : null);
        }
      }
      return hit;
    }
    const syncModeFromNative = () => {
      const nb = nativeMode();
      const t = String(nb?.textContent || '').trim();
      const m = MODES.find((x) => t.toLowerCase().startsWith(x.title.toLowerCase()));
      if (m) setModeLabel(m.id);
    };

    // send / stop state
    let streaming = false;
    let streamWatch = null;
    const nativeStop = () => nativeBtn(['button[aria-label^="Stop" i]', 'button[aria-label*="Stop generating" i]']);
    const syncSend = () => {
      const hasText = Boolean(input.value.trim());
      sendBtn.classList.toggle('xc-grok-stop', streaming);
      sendBtn.classList.toggle('is-ready', !streaming && hasText);
      sendBtn.classList.toggle('is-idle', !streaming && !hasText);
      sendBtn.innerHTML = xi(streaming ? 'stop' : 'send');
      sendBtn.setAttribute('aria-label', streaming ? 'Stop' : 'Send');
      sendBtn.type = streaming ? 'button' : 'submit';
      sendBtn.disabled = !streaming && !hasText;
    };
    const setStreaming = (on) => {
      streaming = Boolean(on);
      syncSend();
      if (streaming && !streamWatch) {
        let quiet = 0;
        let last = lastSnapshot;
        streamWatch = setInterval(() => {
          if (!streaming || !active) { clearInterval(streamWatch); streamWatch = null; return; }
          if (nativeStop()) { quiet = 0; last = lastSnapshot; return; }
          if (lastSnapshot !== last) { last = lastSnapshot; quiet = 0; return; }
          if (++quiet >= 5) { setStreaming(false); clearInterval(streamWatch); streamWatch = null; }
        }, 500);
      }
    };
    const stopStreaming = () => {
      const sb = nativeStop();
      if (sb) { try { sb.click(); } catch { /* ignore */ } }
      setStreaming(false);
    };
    input.addEventListener('input', syncSend);
    sendBtn.addEventListener('click', (e) => {
      if (streaming) { e.preventDefault(); e.stopPropagation(); stopStreaming(); }
    });
    syncSend();

    // header actions -> native Grok
    histBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = nativeBtn(['button[aria-label="Search chats"]', 'button[aria-label*="History" i]', 'button[aria-label*="Search chats" i]']);
      if (b) { try { b.click(); } catch { /* ignore */ } }
      try { window.open('https://x.com/i/grok', '_blank', 'noopener'); } catch { /* ignore */ }
    });
    privBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = nativeBtn(['button[aria-label="Private"]', 'button[aria-label*="Private" i]']);
      if (b) { try { b.click(); } catch { /* ignore */ } }
      const on = privBtn.getAttribute('aria-pressed') !== 'true';
      privBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      privBtn.classList.toggle('xc-on', on);
    });
    openConvBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const a = nativeBtn(['a[aria-label="Open conversation"]', 'a[href*="/i/grok/c/"]']);
      const href = a?.href || (currentItem ? grokUrl(currentItem) : 'https://x.com/i/grok');
      try { window.open(href, '_blank', 'noopener'); } catch { /* ignore */ }
    });
    newBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const a = nativeBtn(['a[aria-label="New chat"]', 'button[aria-label="New chat"]', 'a[href="/i/grok"]']);
      if (a && a.tagName === 'BUTTON') { try { a.click(); } catch { /* ignore */ } }
      thread.innerHTML = '';
      lastSnapshot = '';
      input.value = '';
      setStreaming(false);
      syncSend();
      input.focus();
    });

    // + menu
    plusBtn.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const wasOpen = !plusMenu.hidden;
      closeMenus();
      if (wasOpen) { closeNativeMenus(); return; }
      plusMenu.hidden = false;
      placeMenu(plusMenu, plusBtn, 'start');
      plusBtn.setAttribute('aria-expanded', 'true');
    });
    miUpload.addEventListener('click', async (e) => {
      e.preventDefault(); e.stopPropagation();
      closeMenus();
      const nm = await openNativeMenu(nativePlus(), /Add files/i);
      const up = nm && menuItemsOf(nm).find((it) => /upload/i.test(itemText(it)));
      if (up) { try { up.click(); return; } catch { /* ignore */ } }
      const w = findDockWin();
      const fi = w?.querySelector('input[type="file"]') || document.querySelector('[data-slot="xds-dock"] input[type="file"]');
      if (fi) { try { fi.click(); return; } catch { /* ignore */ } }
      fileIn.click();
    });
    const DEFAULT_SKILLS = ['docx', 'pdf', 'pptx', 'skill-creator', 'xlsx'];
    const renderSkills = (names) => {
      skillsList?.replaceChildren();
      for (const n of names) {
        const it = mkMI('skills', n, 'xclipGrokSkill-' + n.replace(/[^a-z0-9]+/gi, '-'));
        it.addEventListener('click', async (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          closeMenus();
          const target = nativeMenus().flatMap(menuItemsOf).find((x) => itemText(x).toLowerCase() === n.toLowerCase());
          if (target) { try { target.click(); } catch { /* ignore */ } }
          else { input.value = (input.value ? input.value + ' ' : '') + n + ' '; syncSend(); input.focus(); }
          closeNativeMenus();
        });
        skillsList.appendChild(it);
      }
      const manage = mkMI('connectors', 'Manage skills on grok.com', 'xclipGrokSkillsManage');
      manage.addEventListener('click', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        closeMenus(); closeNativeMenus();
        try { window.open(SKILLS_URL, '_blank', 'noopener'); } catch { /* ignore */ }
      });
      skillsList.appendChild(manage);
    };
    const openSkills = async () => {
      if (plusMenu.hidden) return;
      skillsMenu.hidden = false;
      let names = DEFAULT_SKILLS;
      const nm = await openNativeMenu(nativePlus(), /Add files/i);
      const sk = nm && menuItemsOf(nm).find((it) => /^skills/i.test(itemText(it)));
      if (sk) {
        const before = new Set(nativeMenus());
        try {
          sk.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
          sk.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
          sk.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        } catch { /* ignore */ }
        await sleep(180);
        const sub = nativeMenus().find((m) => !before.has(m));
        if (sub) {
          const got = menuItemsOf(sub).map(itemText).filter((t) => t && !/manage skills/i.test(t));
          if (got.length) names = got;
        }
      }
      if (skillsMenu.hidden) return;
      renderSkills(names);
      const b = body.getBoundingClientRect();
      const pm = plusMenu.getBoundingClientRect();
      const a = miSkills.getBoundingClientRect();
      skillsMenu.style.position = 'absolute';
      skillsMenu.style.top = 'auto';
      skillsMenu.style.left = (pm.right - b.left + 4) + 'px';
      skillsMenu.style.right = 'auto';
      skillsMenu.style.bottom = Math.max(4, b.bottom - a.bottom - 4) + 'px';
      if (skillsMenu.getBoundingClientRect().right > b.right - 4) {
        skillsMenu.style.left = 'auto';
        skillsMenu.style.right = '8px';
        skillsMenu.style.bottom = (b.bottom - pm.top + 4) + 'px';
      }
    };
    miSkills.addEventListener('mouseenter', () => { openSkills(); });
    miSkills.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openSkills(); });
    miUpload.addEventListener('mouseenter', () => { skillsMenu.hidden = true; });
    miConn.addEventListener('mouseenter', () => { skillsMenu.hidden = true; });
    miConn.addEventListener('click', async (e) => {
      e.preventDefault(); e.stopPropagation();
      closeMenus(); closeNativeMenus();
      try { window.open(CONNECTORS_URL, '_blank', 'noopener'); } catch { /* ignore */ }
    });

    // model menu
    modeBtn.addEventListener('click', async (e) => {
      e.preventDefault(); e.stopPropagation();
      const wasOpen = !modeMenu.hidden;
      closeMenus();
      if (wasOpen) { closeNativeMenus(); return; }
      syncModeFromNative();
      modeList?.replaceChildren();
      const nm = await openNativeMenu(nativeMode(), /Select a model/i);
      const nativeItems = nm ? menuItemsOf(nm) : [];
      const entries = nativeItems.length
        ? nativeItems.map((it) => ({ text: itemText(it), checked: it.getAttribute('aria-checked') === 'true', node: it }))
        : MODES.map((m) => ({ text: m.title, checked: m.id === mode, node: null }));
      for (const en of entries) {
        const mm = MODES.find((m) => en.text.toLowerCase().startsWith(m.title.toLowerCase()));
        const it = mkMI(mm ? mm.icon : 'bulb', en.text, 'xclipGrokMode-' + (mm ? mm.id : en.text), '<span class="xc-grok-mi-check">' + xi('check') + '</span>');
        it.setAttribute('role', 'menuitemradio');
        it.setAttribute('aria-checked', en.checked ? 'true' : 'false');
        it.classList.toggle('xc-on', en.checked);
        it.addEventListener('click', (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          if (en.node) { try { en.node.click(); } catch { /* ignore */ } }
          if (mm) setModeLabel(mm.id); else modeLabel.textContent = en.text;
          closeMenus();
          setTimeout(() => { closeNativeMenus(); syncModeFromNative(); }, 120);
          input.focus();
        });
        modeList.appendChild(it);
      }
      modeMenu.hidden = false;
      placeMenu(modeMenu, modeBtn, 'end');
      modeBtn.setAttribute('aria-expanded', 'true');
    });
    el.addEventListener('pointerdown', (e) => {
      if (!e.target.closest('.xc-grok-menu, .xc-grok-plus, .xc-grok-mode')) { closeMenus(); }
    });
    // ===== end v1.4.58 PiP Grok parity =====


    let active = false, seqN = 0, pollId = null, currentItem = null, lastSnapshot = '', gotStreamText = false;
    const findDockWin = () => {
      const dock = [...document.querySelectorAll('[data-slot="xds-dock"]')].find((d) => d.querySelector('[data-slot="xds-dock-window"]'));
      if (dock) {
        const w = [...dock.querySelectorAll('[data-slot="xds-dock-window"]')].find((win) => {
          const l = ((win.querySelector('[data-slot="xds-dock-launcher"]')?.getAttribute('aria-label') || '') + ' ' +
            (win.querySelector('[data-slot="xds-dock-panel"]')?.getAttribute('aria-label') || '')).toLowerCase();
          return l.includes('grok');
        });
        if (w) return w;
      }
      const classic = [...document.querySelectorAll('[data-testid="GrokDrawer"], [data-testid*="grokDrawer" i], [aria-label*="Grok" i][role="dialog"], [aria-label*="Grok" i][role="region"]')]
        .find((n) => !n.closest?.('.xc-root, .xcp-root, [data-xclip-root]') && n.getClientRects().length);
      return classic || null;
    };

    const statusRow = document.createElement('div');
    statusRow.className = 'xc-grok-status';
    statusRow.innerHTML = '<span class="xc-grok-dots"><i></i><i></i><i></i></span><span class="xc-grok-status-lbl">Asking Grok…</span>';
    const statusLbl = statusRow.querySelector('.xc-grok-status-lbl');
    const respMd = document.createElement('div');
    respMd.className = 'xc-grok-md';

    const SKIP_TAGS = new Set(['TEXTAREA', 'INPUT', 'BUTTON', 'NAV', 'HEADER', 'FORM', 'SCRIPT', 'STYLE', 'SVG', 'NOSCRIPT']);
    const extractDockText = (w) => {
      if (!w) return '';
      const panel = w.querySelector('[data-slot="xds-dock-panel"]') || w;
      // Prefer live DOM traversal (cloneNode().innerText returns "" on detached nodes in Chromium).
      const parts = [];
      const walk = (node) => {
        if (!node) return;
        if (node.nodeType === 3) {
          const t = String(node.nodeValue || '').trim();
          if (t) parts.push(t);
          return;
        }
        if (node.nodeType !== 1) return;
        if (SKIP_TAGS.has(node.tagName)) return;
        if (node.getAttribute?.('role') === 'textbox' || node.getAttribute?.('aria-hidden') === 'true') return;
        if (node.hidden) return;
        const isBlock = /^(P|DIV|LI|H[1-6]|BLOCKQUOTE|PRE|TR|BR|SECTION|ARTICLE)$/.test(node.tagName);
        if (isBlock && parts.length && parts[parts.length - 1] !== '\n') parts.push('\n');
        for (const ch of node.childNodes) walk(ch);
        if (isBlock && parts.length && parts[parts.length - 1] !== '\n') parts.push('\n');
      };
      walk(panel);
      const raw = parts.join(' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      // Strip common Grok drawer chrome & echoed post URL
      const postUrlStr = currentItem?.id ? ('https://x.com/' + (currentItem.screenName || 'i') + '/status/' + currentItem.id) : '';
      const cleaned = raw
        .split('\n')
        .filter((line) => {
          const l = line.trim();
          if (!l) return true;
          if (postUrlStr && l === postUrlStr) return false;
          if (/^(Grok|Ask anything|Ask Grok|Explain this post|Auto|Fast|Expert|DeepSearch|Think|New chat|History|Collapse|Close)$/i.test(l)) return false;
          return true;
        })
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      return cleaned;
    };

    const applyMirroredText = (txt, thinking = '') => {
      if (txt && txt !== lastSnapshot) {
        lastSnapshot = txt;
        statusRow.hidden = true;
        renderMarkdown(txt, respMd);
        logEl.scrollTop = logEl.scrollHeight;
      } else if (!lastSnapshot && thinking) {
        statusRow.hidden = false;
        if (statusLbl) statusLbl.textContent = 'Thinking…';
      }
    };

    const onGrokStream = (ev) => {
      if (!active) return;
      let d = ev?.detail;
      if (typeof d === 'string') { try { d = JSON.parse(d); } catch { return; } }
      if (!d || typeof d !== 'object') return;
      const txt = String(d.text || '').trim();
      const thinking = String(d.thinking || '').trim();
      if (txt) {
        gotStreamText = true;
        applyMirroredText(txt, thinking);
      } else if (thinking) {
        applyMirroredText('', thinking);
      }
    };
    document.addEventListener('xclip:grok-stream', onGrokStream);

    const stopPoll = () => { if (pollId) { clearInterval(pollId); pollId = null; } };
    const startPoll = (my) => {
      stopPoll();
      pollId = setInterval(() => {
        if (my !== seqN || !active) { stopPoll(); return; }
        if (gotStreamText) return;
        const w = findDockWin();
        if (!w) return;
        if (w.matches?.('[data-slot="xds-dock-window"]') && !w.hasAttribute('data-open')) return;
        const txt = extractDockText(w);
        if (txt) applyMirroredText(txt);
      }, 300);
    };

    backBtn.addEventListener('click', (e) => { e.stopPropagation(); onBack?.(); });
    openBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const u = currentItem ? grokUrl(currentItem) : 'https://x.com/i/grok';
      try { window.open(u, '_blank', 'noopener'); } catch { /* ignore */ }
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        form.requestSubmit();
      }
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = input.value.trim();
      if (!q) return;
      setStreaming(true);
      input.value = '';
      const userRow = document.createElement('div');
      userRow.className = 'xc-grok-msg xc-grok-user';
      const bub = document.createElement('div');
      bub.className = 'xc-grok-bubble';
      bub.textContent = q;
      userRow.appendChild(bub);
      thread.appendChild(userRow);
      logEl.scrollTop = logEl.scrollHeight;
      const w = findDockWin();
      if (w) {
        const ta = w.querySelector('textarea, [contenteditable="true"], [role="textbox"]');
        if (ta) {
          if (ta.tagName === 'TEXTAREA' || ta.tagName === 'INPUT') {
            const desc = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value') || Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
            if (desc?.set) desc.set.call(ta, q); else ta.value = q;
            ta.dispatchEvent(new Event('input', { bubbles: true }));
          } else {
            ta.textContent = q;
            ta.dispatchEvent(new Event('input', { bubbles: true }));
          }
          setTimeout(() => {
            const sb = w.querySelector('button[type="submit"], button[aria-label*="Send" i], button[aria-label*="Ask" i]');
            if (sb && !sb.disabled) sb.click();
            else ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
          }, 60);
        }
      }
    });

    async function show(item) {
      const id = String(item?.id || '');
      currentItem = item || null;
      const my = ++seqN;
      active = true;
      lastSnapshot = '';
      gotStreamText = false;
      if (statusLbl) statusLbl.textContent = 'Asking Grok…';
      el.hidden = false;
      thread.innerHTML = '';

      if (item?.screenName || item?.text) {
        const postRow = document.createElement('div');
        postRow.className = 'xc-grok-msg xc-grok-user';
        const post = document.createElement('div');
        post.className = 'xc-grok-post';
        const meta = document.createElement('div');
        meta.className = 'xc-grok-post-meta';
        if (item.screenName) {
          const hd = document.createElement('span');
          hd.className = 'xc-grok-post-handle';
          hd.textContent = '@' + String(item.screenName).replace(/^@/, '');
          meta.appendChild(hd);
        }
        const tx = document.createElement('div');
        tx.className = 'xc-grok-post-text';
        tx.textContent = String(item.text || '');
        post.append(meta, tx);
        postRow.appendChild(post);
        thread.appendChild(postRow);
      }

      const botRow = document.createElement('div');
      botRow.className = 'xc-grok-msg xc-grok-bot';
      statusRow.hidden = false;
      respMd.innerHTML = '';
      botRow.append(statusRow, respMd);
      thread.appendChild(botRow);

      if (!/^\d+$/.test(id)) return false;
      const text = String(item?.text || '');
      const sm = /^Summarize @([A-Za-z0-9_]{1,20})$/.exec(text.trim());
      await call('explain', { id, handle: sm ? '' : (item?.screenName || ''), text, summaryHandle: sm ? sm[1] : '', allowRoute: false, timeout: 6000 }, 20000);
      if (my !== seqN || !active) return false;
      startPoll(my);
      return true;
    }

    function hide() {
      if (!active) return;
      active = false;
      seqN++;
      stopPoll();
      call('close');
      el.hidden = true;
    }

    return {
      el,
      native: true,
      get shown() { return active; },
      menusOpen: () => false,
      closeMenus: () => {},
      setBackLabel(label) {
        const lbl = String(label || 'Back');
        backBtn.setAttribute('aria-label', lbl);
        backBtn.title = lbl;
      },
      show,
      hide,
      destroy() { document.removeEventListener('xclip:grok-stream', onGrokStream); hide(); el.remove(); },
    };
  }

  globalThis.XClipGrok = {
    explain,
    createView,
    createDockedView,
    createPipBridgeView,
    hasXwebDock,
    grokUrl,
    _renderMarkdown: renderMarkdown,
    isOpen: () => !!watch && !!drawerRoot(),
    ownsEvent,
    close: () => call('close'),
    status: () => call('status'),
    _unlift: unlift,
  };
})();
