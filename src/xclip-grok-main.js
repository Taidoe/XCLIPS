// XClip – Grok bridge, MAIN world half.
// Runs in x.com's own JS world (manifest: "world": "MAIN") so it can reach React's internals.
// It answers requests from xclip-grok.js (isolated world) sent as DOM CustomEvents.
//
// What X itself does when you click a post's Grok icon ("Explain this post"), traced from
// X's web bundle (ondemand.GrokHookContainer / loader.Grok, module 896510 "useGrokDrawer"):
//   Tweet._renderGrokButton → onPress → this._openGrok({
//       text: "https://x.com" + tweet.permalink, analysisEntityId: tweet.id_str, autoSubmit: true,
//       source: isFocal ? "post_analysis_details_page" : "post_analysis_timeline",
//       promptMetadata: { promptSource: "GROK_ANALYZE", action: "INPUT", properties: { element: "BUTTON" } } })
//   Every mounted Tweet gets `_openGrok` from a tiny child (<GrokHookContainer onOpenGrokUpdate>) that
//   calls the useGrokDrawer() hook; openGrok() then dispatches redux
//   `rweb/grokDrawer/SET_DRAWER_VISIBILITY {visibility:"expanded"}` (collapsing the Chat drawer first),
//   starts a new conversation and auto-submits the post URL (or, on narrow windows / /messages,
//   pushes /i/grok instead).
// So the exact native call is available on ANY mounted post: we call that same `_openGrok` with
// OUR post's id/permalink. Nothing is re-created; X's own drawer opens with the post attached.
(() => {
  'use strict';
  if (window.__xclipGrokMain) return;
  window.__xclipGrokMain = true;

  const TAG = '[XClip Grok]';
  const REQ = 'xclip:grok-request';
  const RES = 'xclip:grok-result';
  const log = (...a) => console.debug(TAG, ...a);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const NOOP_SRC = /^async\s*\(\s*\)\s*=>\s*\{\s*\}$/;
  const GROK_STREAM_EV = 'xclip:grok-stream';
  const GROK_URL_RE = /(?:\/i\/api\/2\/grok\/|add_response|grok_conversation|GrokConversation|GrokShare|grok\.com\/rest\/app-chat)/i;

  // v1.4.56: Tap X's native Grok fetch streams (clone-only, non-invasive) so Document PiP
  // receives live thinking + markdown response chunks without touching X's own reader.
  if (typeof window.fetch === 'function' && !window.fetch.__xclipGrokWrapped) {
    const origFetch = window.fetch.bind(window);
    const emitStream = (detail) => {
      try { document.dispatchEvent(new CustomEvent(GROK_STREAM_EV, { detail: JSON.stringify(detail) })); } catch { /* ignore */ }
    };
    const parseGrokChunkObj = (obj, acc) => {
      if (!obj || typeof obj !== 'object') return;
      const r = obj.result || obj.data || obj;
      const msg = r?.message ?? r?.response?.message ?? r?.modelResponse?.message ?? r?.delta?.text ?? obj.message ?? obj.token;
      const isThinking = Boolean(r?.isThinking ?? r?.thinking ?? obj.isThinking ?? (typeof r?.thinking_trace === 'string' && r.thinking_trace));
      if (typeof r?.thinking_trace === 'string' && r.thinking_trace) {
        acc.thinking += r.thinking_trace;
      }
      if (typeof msg === 'string' && msg) {
        if (isThinking) acc.thinking += msg;
        else acc.text += msg;
      } else if (typeof r?.response?.text === 'string' && r.response.text && !acc.text) {
        acc.text = r.response.text;
      }
    };
    const wrappedFetch = function xclipFetch(input, init) {
      const p = origFetch(input, init);
      try {
        const url = typeof input === 'string' ? input : (input?.url || '');
        if (url && GROK_URL_RE.test(url)) {
          p.then((res) => {
            if (!res || !res.ok || !res.body) return;
            const clone = res.clone();
            const reader = clone.body.getReader();
            const dec = new TextDecoder();
            const acc = { text: '', thinking: '' };
            let buf = '';
            emitStream({ text: '', thinking: '', started: true, done: false });
            (async () => {
              try {
                while (true) {
                  const { value, done } = await reader.read();
                  if (done) break;
                  buf += dec.decode(value, { stream: true });
                  const lines = buf.split(/\r?\n/);
                  buf = lines.pop() || '';
                  let changed = false;
                  for (const line of lines) {
                    const clean = line.trim().replace(/^data:\s*/, '');
                    if (!clean || clean === '[DONE]') continue;
                    try {
                      const prevLen = acc.text.length + acc.thinking.length;
                      parseGrokChunkObj(JSON.parse(clean), acc);
                      if (acc.text.length + acc.thinking.length !== prevLen) changed = true;
                    } catch { /* ignore partial/non-JSON */ }
                  }
                  if (changed) emitStream({ text: acc.text, thinking: acc.thinking, done: false });
                }
                if (buf.trim()) {
                  try { parseGrokChunkObj(JSON.parse(buf.trim().replace(/^data:\s*/, '')), acc); } catch { /* ignore */ }
                }
                emitStream({ text: acc.text, thinking: acc.thinking, done: true });
              } catch { /* ignore stream clone error */ }
            })();
          }).catch(() => {});
        }
      } catch { /* ignore */ }
      return p;
    };
    wrappedFetch.__xclipGrokWrapped = true;
    try { window.fetch = wrappedFetch; } catch { /* ignore */ }
  }

  function fiberOf(el) {
    if (!el) return null;
    for (const k in el) {
      if (k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')) return el[k];
    }
    return null;
  }
  const isReal = (fn) => typeof fn === 'function' && !NOOP_SRC.test(Function.prototype.toString.call(fn));

  // Walk up from a DOM node to X's classic <Tweet> class component (has _openGrok + _renderGrokButton).
  function tweetInstanceFrom(el) {
    let f = fiberOf(el);
    for (let i = 0; f && i < 250; i++, f = f.return) {
      const sn = f.stateNode;
      if (sn && typeof sn._renderGrokButton === 'function' && 'props' in sn) return sn;
    }
    return null;
  }
  // Newer relay-based post component: <GrokAnalyzeButton analyzePost={fn} tweet=…>.
  function analyzePostFrom(el) {
    let f = fiberOf(el);
    for (let i = 0; f && i < 250; i++, f = f.return) {
      const p = f.memoizedProps;
      if (p && typeof p.analyzePost === 'function') return p.analyzePost;
    }
    // The button lives under the article, not above it: search the article's subtree too.
    for (const b of el.querySelectorAll?.('button[aria-label],[role="button"][aria-label]') || []) {
      let g = fiberOf(b);
      for (let i = 0; g && i < 12; i++, g = g.return) {
        const p = g.memoizedProps;
        if (p && typeof p.analyzePost === 'function') return p.analyzePost;
      }
    }
    return null;
  }

  const inOverlay = (el) => !!el.closest?.('.xc-root, [data-xclip-root]');
  function articles() {
    return [...document.querySelectorAll('article[data-testid="tweet"], article[role="article"], [data-testid="tweet"]')]
      .filter((a) => !inOverlay(a));
  }
  function articleFor(id) {
    return articles().find((a) => [...a.querySelectorAll(`a[href*="/status/${id}"]`)]
      .some((l) => l.querySelector('time') && /\/status\/(\d+)/.exec(l.getAttribute('href'))?.[1] === id)) || null;
  }

  function findHook(id) {
    const own = articleFor(id);
    const list = own ? [own, ...articles().filter((a) => a !== own)] : articles();
    for (const a of list) {
      const inst = tweetInstanceFrom(a);
      if (inst && isReal(inst._openGrok)) return { kind: 'tweet._openGrok', inst, own: a === own };
    }
    for (const a of list) {
      const fn = analyzePostFrom(a);
      if (fn) return { kind: 'analyzePost', fn, own: a === own };
    }
    return null;
  }

  function storeFrom(inst) {
    try { return inst?.context?.store || null; } catch { return null; }
  }
  function drawerState(store) {
    try { return store?.getState?.()?.grokDrawer?.drawerVisibility || null; } catch { return null; }
  }
  function drawerEl() {
    const root = [...document.querySelectorAll('[data-testid="GrokDrawer"]')].find((n) => n.getClientRects().length);
    if (!root) return null;
    // Collapsed = just the ~50px round-square button; expanded = the tall chat panel.
    return root.getBoundingClientRect().height > 120 ? root : null;
  }

  const sheets = () => new Set(document.querySelectorAll('[data-testid="sheetDialog"], #layers [role="dialog"]'));
  async function waitOpen(store, ms, before = sheets()) {
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      const st = drawerState(store);
      if (st === 'expanded' || drawerEl()) return { opened: 'drawer', state: st || 'expanded' };
      if (location.pathname.startsWith('/i/grok') && !location.pathname.startsWith('/i/grok/feed')) return { opened: 'route', state: st };
      // X may first show its own Grok account-link sheet ("link_account"); that's still X's flow.
      if ([...sheets()].some((n) => !before.has(n))) return { opened: 'dialog', state: st };
      await sleep(80);
    }
    return null;
  }

  function routeTo(path) {
    if (location.pathname === path) return false;
    history.pushState(history.state, '', path);
    window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
    return true;
  }

  function clickLikeUser(btn) {
    const o = { bubbles: true, cancelable: true, composed: true, view: window, button: 0 };
    btn.dispatchEvent(new PointerEvent('pointerdown', { ...o, pointerType: 'mouse', isPrimary: true }));
    btn.dispatchEvent(new MouseEvent('mousedown', o));
    btn.dispatchEvent(new PointerEvent('pointerup', { ...o, pointerType: 'mouse', isPrimary: true }));
    btn.dispatchEvent(new MouseEvent('mouseup', o));
    btn.dispatchEvent(new MouseEvent('click', o));
  }


  // ---- X's Dec 2026 x-web app: Grok lives in the xds dock, not the legacy redux GrokDrawer ----
  // x-web mounts a Grok provider that puts the post-analysis function into React context
  // (grok-analyze-post-context). X's own "Explain this post" button calls
  //   analyzePost(postUrl, { onWindowOpen() {...} })
  // which expands the dock window (value "grok") and sends the post URL to Grok.
  const xwebDock = () => [...document.querySelectorAll('[data-slot="xds-dock"]')].find((d) => d.querySelector('[data-slot="xds-dock-window"]')) || null;
  function xwebGrokWindow() {
    const dock = xwebDock();
    if (!dock) return null;
    const wins = [...dock.querySelectorAll('[data-slot="xds-dock-window"]')];
    return wins.find((w) => {
      const l = ((w.querySelector('[data-slot="xds-dock-launcher"]')?.getAttribute('aria-label') || '') + ' ' +
        (w.querySelector('[data-slot="xds-dock-panel"]')?.getAttribute('aria-label') || '')).toLowerCase();
      return l.includes('grok');
    }) || null;
  }
  const xwebGrokOpen = () => { const w = xwebGrokWindow(); return !!w && w.hasAttribute('data-open'); };
  function srcOf(fn) { try { return Function.prototype.toString.call(fn); } catch { return ''; } }
  const isAnalyzeFn = (fn) => typeof fn === 'function' && /linkQuery/.test(srcOf(fn)) && /cachingMode/.test(srcOf(fn));
  const isSummarizeFn = (fn) => typeof fn === 'function' && srcOf(fn).includes('@' + '$' + '{') && !/linkQuery/.test(srcOf(fn));

  // Walk every fiber reachable from the mounted app (bounded) and look at provider values.
  function findContextFns() {
    const out = { analyze: null, summarize: null };
    let f = null;
    for (const el of [document.getElementById('react-root'), document.body, ...document.querySelectorAll('[data-slot="xds-dock"], main, article')]) {
      if (el && (f = fiberOf(el))) break;
    }
    if (!f) return out;
    while (f.return) f = f.return;
    const stack = [f];
    let seen = 0;
    while (stack.length && seen < 80000) {
      const n = stack.pop();
      seen++;
      const p = n.memoizedProps;
      const v = p && typeof p === 'object' ? p.value : undefined;
      if (typeof v === 'function') {
        if (!out.analyze && isAnalyzeFn(v)) out.analyze = v;
        else if (!out.summarize && isSummarizeFn(v)) out.summarize = v;
        if (out.analyze && out.summarize) break;
      }
      if (n.sibling) stack.push(n.sibling);
      if (n.child) stack.push(n.child);
    }
    log('x-web grok context scan', { seen, analyze: !!out.analyze, summarize: !!out.summarize });
    return out;
  }
  let ctxCache = null;
  function ctxFns() {
    if (ctxCache?.analyze) return ctxCache;
    ctxCache = findContextFns();
    return ctxCache;
  }
  async function waitXwebOpen(ms) {
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      if (xwebGrokOpen()) return true;
      await sleep(80);
    }
    return xwebGrokOpen();
  }
  function setNativeValue(el, value) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const set = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (set) set.call(el, value); else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  // Fallback: expand X's Grok dock window and ask it through its own composer.
  async function xwebAskViaUi(text, steps) {
    const w = xwebGrokWindow();
    if (!w) { steps.push('xweb-no-grok-window'); return false; }
    if (!w.hasAttribute('data-open')) {
      const btn = w.querySelector('[data-slot="xds-dock-launcher"]');
      if (!btn) { steps.push('xweb-no-launcher'); return false; }
      clickLikeUser(btn);
      steps.push('xweb-launcher-click');
      if (!(await waitXwebOpen(4000))) { steps.push('xweb-launcher-no-open'); return false; }
    }
    const win = xwebGrokWindow() || w;
    const t0 = performance.now();
    let box = null;
    while (!box && performance.now() - t0 < 5000) {
      box = [...win.querySelectorAll('textarea, [contenteditable="true"]')].find((n) => n.getClientRects().length) || null;
      if (!box) await sleep(100);
    }
    if (!box) { steps.push('xweb-no-composer'); return false; }
    box.focus();
    if (box.isContentEditable) {
      document.execCommand('selectAll', false, null);
      document.execCommand('insertText', false, text);
    } else setNativeValue(box, text);
    await sleep(150);
    const form = box.closest('form');
    const scope = form || win;
    const send = [...scope.querySelectorAll('button')].find((b) => b.type === 'submit' || /^(send|submit)/i.test(b.getAttribute('aria-label') || ''));
    if (send && !send.disabled && send.getAttribute('aria-disabled') !== 'true') { clickLikeUser(send); steps.push('xweb-send-click'); return true; }
    const ko = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
    box.dispatchEvent(new KeyboardEvent('keydown', ko));
    box.dispatchEvent(new KeyboardEvent('keyup', ko));
    steps.push('xweb-enter');
    return true;
  }
  async function xwebExplain({ id, handle, text, summaryHandle }) {
    const steps = [];
    if (!xwebDock()) return { ok: false, error: 'no-xweb-dock', steps };
    const url = 'https://x.com/' + (handle || 'i') + '/status/' + id;
    const fns = ctxFns();
    let called = false;
    try {
      if (summaryHandle && fns.summarize) { fns.summarize(summaryHandle, { onWindowOpen() {} }); steps.push('xweb-summarize-context'); called = true; }
      else if (fns.analyze && !summaryHandle) { fns.analyze(url, { onWindowOpen() {} }); steps.push('xweb-analyze-context'); called = true; }
    } catch (e) { steps.push('xweb-context-threw:' + (e?.message || e)); }
    if (called) {
      if (await waitXwebOpen(5000)) return { ok: true, mechanism: steps[steps.length - 1], opened: 'drawer', url, steps };
      steps.push('xweb-context-no-open');
    }
    const prompt = summaryHandle ? (text || ('Summarize @' + summaryHandle)) : url;
    const ok = await xwebAskViaUi(prompt, steps);
    if (ok && (await waitXwebOpen(2000))) return { ok: true, mechanism: 'xweb-ui', opened: 'drawer', url, steps };
    return { ok: false, error: 'xweb-grok-did-not-open', url, steps };
  }
  function xwebClose() {
    const w = xwebGrokWindow();
    if (!w || !w.hasAttribute('data-open')) return false;
    const c = [...w.querySelectorAll('button[aria-label]')].find((b) => /^collapse/i.test(b.getAttribute('aria-label') || ''));
    if (c) { clickLikeUser(c); return true; }
    return false;
  }

  // allowRoute defaults to false since 1.4.21: routing the page away under XClip is never done implicitly.
  let reqText = '', reqSummary = '';
  async function explain({ id, handle, focal, allowRoute = false, timeout = 6000, text = '', summaryHandle = '' }) {
    reqText = text; reqSummary = summaryHandle;
    if (xwebDock() && !findHook(String(id || ''))) {
      // x-web has no Tweet._openGrok / analyzePost prop hooks: drive X's dock Grok directly.
      return { ...(await xwebExplain({ id: String(id || ''), handle, text, summaryHandle })), navigated: false };
    }
    id = String(id || '');
    if (!/^\d+$/.test(id)) return { ok: false, error: 'bad-id' };
    const permalink = `/${handle || 'i'}/status/${id}`;
    const url = `https://x.com${permalink}`;
    const steps = [];
    let hook = findHook(id);
    let navigated = false;
    if (!hook && allowRoute && handle) {
      // No post is mounted on the page under XClip → let X's router show this post, then use it.
      navigated = routeTo(permalink);
      steps.push(navigated ? 'routed-to-post' : 'already-on-post');
      const t0 = performance.now();
      let seen = 0; // post rendered but no React hook (other build): fall back to its button after 1 s
      while (!hook && performance.now() - t0 < timeout) {
        await sleep(150); hook = findHook(id);
        if (!hook && articleFor(id)) {
          if (!navigated) break; // the post was already there: nothing new will mount
          seen = seen || performance.now(); if (performance.now() - seen > 1000) break;
        }
      }
    }
    if (hook?.kind === 'tweet._openGrok') {
      const store = storeFrom(hook.inst);
      const before = sheets();
      log('calling X\'s Tweet._openGrok', { id, url, ownPostMounted: hook.own, drawerBefore: drawerState(store) });
      try {
        await hook.inst._openGrok({
          text: url,
          analysisEntityId: id,
          autoSubmit: true,
          source: focal ? 'post_analysis_details_page' : 'post_analysis_timeline',
          promptMetadata: { promptSource: 'GROK_ANALYZE', action: 'INPUT', properties: { element: 'BUTTON' } },
        });
      } catch (e) {
        log('openGrok threw', e);
        steps.push('openGrok-threw:' + (e?.message || e));
      }
      const res = await waitOpen(store, 4000, before);
      if (res) return { ok: true, mechanism: 'tweet._openGrok', navigated, url, ...res, steps };
      steps.push('openGrok-no-drawer');
    } else if (hook?.kind === 'analyzePost') {
      log('calling X\'s analyzePost', { id, url });
      try { hook.fn(url, { onWindowOpen() {} }); } catch (e) { steps.push('analyzePost-threw:' + (e?.message || e)); }
      const res = await waitOpen(null, 4000);
      if (res) return { ok: true, mechanism: 'analyzePost', navigated, url, ...res, steps };
      steps.push('analyzePost-no-drawer');
    } else {
      steps.push('no-mounted-post');
    }
    // Last resort: X's own button for this post, if it is on the page.
    const art = articleFor(id);
    const btn = art && [...art.querySelectorAll('button[aria-label]')].find((b) => /explain this post|grok/i.test(b.getAttribute('aria-label')));
    if (btn) {
      log('clicking X\'s own Grok button', btn.getAttribute('aria-label'));
      clickLikeUser(btn);
      await sleep(150);
      const entry = [...document.querySelectorAll('[role="menuitem"]')].find((n) => /explain this post/i.test(n.textContent || ''));
      if (entry) clickLikeUser(entry);
      const res = await waitOpen(null, 4000);
      if (res) return { ok: true, mechanism: 'native-button-click', navigated, url, ...res, steps };
      steps.push('button-click-no-drawer');
    }
    if (xwebDock()) {
      const xr = await xwebExplain({ id, handle, text: reqText, summaryHandle: reqSummary });
      xr.steps = [...steps, ...(xr.steps || [])];
      if (xr.ok) return { ...xr, navigated };
      steps = xr.steps;
    }
    log('failed', steps);
    return { ok: false, error: 'drawer-did-not-open', navigated, url, steps };
  }

  function status() {
    const hook = findHook('0');
    const inst = hook?.inst;
    return {
      hook: hook?.kind || null,
      drawer: drawerState(storeFrom(inst)) || (drawerEl() ? 'expanded' : null),
      collapsedButton: !!document.querySelector('[data-testid="GrokDrawerHeader"]'),
      path: location.pathname,
    };
  }

  function closeDrawer() {
    const hook = findHook('0');
    const store = storeFrom(hook?.inst);
    if (!store) return false;
    try { store.dispatch({ type: 'rweb/grokDrawer/SET_DRAWER_VISIBILITY', payload: { visibility: 'collapsed' } }); return true; } catch { return false; }
  }


  // v1.4.55: Read-only lookup for decrypted X Chat / DM group names & avatars from X's live React/Redux store.
  function convKeyOfMain(id) {
    const s = String(id || '').trim();
    if (!s) return '';
    return s.replace(/^g(?=d)/i, '').replace(/:/g, '-');
  }
  function isEncTitleMain(v) {
    const s = String(v || '').trim();
    if (!s || s === 'Group chat') return true;
    if (s.length >= 24 && !/s/.test(s) && /^[A-Za-z0-9+/=_-]+$/.test(s)) return true;
    return false;
  }
  function isEncPicMain(url) {
    const u = String(url || '').trim();
    if (!u) return true;
    return /\/xchat_media\//.test(u) && !/\/xchat_media\/[^/]+\/public\//.test(u);
  }
  function findReduxStoresMain() {
    const stores = [];
    const seen = new Set();
    const addStore = (st) => {
      if (st && typeof st.getState === 'function' && !seen.has(st)) { seen.add(st); stores.push(st); }
    };
    try {
      const hook = findHook('0');
      if (hook?.inst) addStore(storeFrom(hook.inst));
    } catch { /* ignore */ }
    try {
      const root = document.getElementById('react-root') || document.body;
      let start = null;
      for (const k in root) {
        if (k.startsWith('__reactContainer$') || k.startsWith('__reactFiber$')) { start = root[k]; break; }
      }
      if (!start && root?.firstElementChild) start = fiberOf(root.firstElementChild);
      const q = start ? [start] : [];
      let steps = 0;
      while (q.length && steps++ < 500 && stores.length < 3) {
        const f = q.shift();
        if (!f) continue;
        addStore(f.memoizedProps?.store);
        addStore(f.stateNode?.store);
        addStore(f.memoizedProps?.value?.store);
        if (f.child) q.push(f.child);
        if (f.sibling) q.push(f.sibling);
      }
    } catch { /* ignore */ }
    return stores;
  }
  function readGroupMetaFromPage(convIds) {
    const out = new Map();
    if (!Array.isArray(convIds) || !convIds.length) return [];
    const wanted = new Set();
    for (const id of convIds) {
      const s = String(id || '').trim();
      if (!s) continue;
      wanted.add(s);
      const k = convKeyOfMain(s);
      if (k) wanted.add(k);
    }
    const inspectObj = (obj, fallbackKey) => {
      if (!obj || typeof obj !== 'object') return;
      const rawId = obj.conversation_id || obj.conversationId || obj.group_id || obj.groupId || obj.id || fallbackKey || '';
      const cid = String(rawId || '').trim();
      if (!cid) return;
      const k = convKeyOfMain(cid);
      const matched = wanted.has(cid) ? cid : (wanted.has(k) ? k : '');
      if (!matched) return;
      const meta = obj.group_metadata || obj.groupMetadata || obj.metadata || obj;
      const nameCands = [
        obj.decrypted_name, obj.decryptedName, obj.plaintext_name, obj.plaintextName,
        meta?.decrypted_name, meta?.decryptedName, meta?.group_invite_details?.group_name,
        obj.group_name, obj.groupName, meta?.group_name, meta?.groupName,
        obj.display_name, obj.displayName, obj.title, obj.name,
      ];
      let name = '';
      for (const c of nameCands) {
        const s = String(c || '').trim();
        if (!s || isEncTitleMain(s) || s.length > 120) continue;
        name = s;
        break;
      }
      const picCands = [
        meta?.group_invite_details?.group_avatar_url,
        obj.decrypted_avatar_url, obj.group_avatar_url, obj.groupAvatarUrl,
        meta?.group_avatar_url, meta?.groupAvatarUrl, obj.avatar_image_https, obj.avatarUrl,
        obj.avatar?.image_url, meta?.avatar?.image_url,
      ];
      let avatar = '';
      for (const a of picCands) {
        const s = String(a || '').trim();
        if (!s || isEncPicMain(s)) continue;
        if (/^https?:\/\//i.test(s) || s.startsWith('blob:') || s.startsWith('data:image/')) { avatar = s; break; }
      }
      if (name || avatar) {
        const prev = out.get(matched) || {};
        out.set(matched, { id: matched, name: prev.name || name, avatar: prev.avatar || avatar });
      }
    };
    const walkRoot = (rootVal) => {
      if (!rootVal || typeof rootVal !== 'object') return;
      const visited = new WeakSet();
      const stack = [[rootVal, '']];
      let steps = 0;
      while (stack.length && steps++ < 1200) {
        const [cur, keyHint] = stack.pop();
        if (!cur || typeof cur !== 'object' || visited.has(cur)) continue;
        visited.add(cur);
        if (Array.isArray(cur)) {
          for (let i = 0; i < Math.min(cur.length, 120); i++) {
            if (cur[i] && typeof cur[i] === 'object') stack.push([cur[i], '']);
          }
        } else {
          inspectObj(cur, keyHint);
          const keys = Object.keys(cur);
          for (let i = 0; i < Math.min(keys.length, 100); i++) {
            const k = keys[i];
            const v = cur[k];
            if (v && typeof v === 'object') stack.push([v, k]);
          }
        }
      }
    };
    const roots = [];
    try { if (window.__INITIAL_STATE__) roots.push(window.__INITIAL_STATE__); } catch { /* ignore */ }
    for (const st of findReduxStoresMain()) {
      try {
        const s = st.getState();
        if (!s || typeof s !== 'object') continue;
        const slices = [
          s.entities?.conversations, s.entities?.dm, s.entities?.chats,
          s.dm, s.chat, s.xchat, s.conversations, s.inbox,
        ].filter(Boolean);
        for (const sl of slices) roots.push(sl);
      } catch { /* ignore */ }
    }
    for (const r of roots) walkRoot(r);
    // Also check mounted Chat/DM dock conversation rows in DOM
    try {
      const chatRows = document.querySelectorAll('[data-testid="conversation"], [data-slot="xds-dock-window"] a[href*="/chat/"], [data-slot="xds-dock-window"] a[href*="/messages/"], a[href*="/i/chat/"]');
      for (const rowEl of chatRows) {
        const href = rowEl.getAttribute?.('href') || rowEl.querySelector?.('a[href*="/messages/"], a[href*="/chat/"]')?.getAttribute?.('href') || '';
        const mId = /(?:messages|chat)\/([A-Za-z0-9_-]+)/.exec(href)?.[1] || '';
        const cid = mId || '';
        const k = convKeyOfMain(cid);
        const matched = (cid && wanted.has(cid)) ? cid : ((k && wanted.has(k)) ? k : '');
        if (!matched) continue;
        const txt = String(rowEl.querySelector?.('[dir="ltr"], [dir="auto"], span')?.textContent || '').trim();
        const imgSrc = rowEl.querySelector?.('img')?.getAttribute?.('src') || '';
        const name = (txt && !isEncTitleMain(txt) && txt.length <= 120) ? txt : '';
        const avatar = (imgSrc && !isEncPicMain(imgSrc) && (/^https?:\/\//i.test(imgSrc) || imgSrc.startsWith('data:image/'))) ? imgSrc : '';
        if (name || avatar) {
          const prev = out.get(matched) || {};
          out.set(matched, { id: matched, name: prev.name || name, avatar: prev.avatar || avatar });
        }
      }
    } catch { /* ignore */ }
    return Array.from(out.values());
  }

  document.addEventListener(REQ, async (ev) => {
    let req;
    try { req = JSON.parse(ev.detail); } catch { return; }
    if (!req || !req.reqId) return;
    let out;
    try {
      if (req.op === 'explain') out = await explain(req);
      else if (req.op === 'status') out = { ok: true, ...status() };
      else if (req.op === 'close') out = { ok: xwebDock() ? xwebClose() : closeDrawer() };
      else if (req.op === 'xwebState') out = { ok: true, dock: !!xwebDock(), open: xwebGrokOpen() };
      else if (req.op === 'groupMeta') out = { ok: true, entries: readGroupMetaFromPage(req.convIds || []) };
      else out = { ok: false, error: 'unknown-op' };
    } catch (e) {
      out = { ok: false, error: String(e?.message || e) };
    }
    document.dispatchEvent(new CustomEvent(RES, { detail: JSON.stringify({ reqId: req.reqId, ...out }) }));
  });
  log('main-world bridge ready');
})();
