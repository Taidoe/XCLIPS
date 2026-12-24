// XClip – refresh persistence.  window.XClipState
//   save(state)   state = { open:true, postId, handle?, seedId?, seedHandle?, index?, source?, time? }
//                 Merges into the saved state; writes sessionStorage + a "#xclip=…" URL hash.
//   update(patch) alias of save() for slide changes (cheap; call on every slide change).
//   clear()       XClip closed: drops the hash and the sessionStorage entry.
//   peek()        current saved state or null (no side effects).
//   restore(open) on page load: if this tab was showing XClip (reload, or the URL carries
//                 #xclip=…), calls open(state) once X's page is ready and returns the state.
// Why a hash: X's router (history v4) ignores hashes and replaceState() doesn't fire popstate, so
// X never re-renders or refetches; the hash isn't sent to the server either. X drops the hash on its
// own SPA navigations, so sessionStorage is the source of truth and the hash is re-applied.
(() => {
  'use strict';
  if (globalThis.XClipState) return;
  const KEY = 'xclip:state:v1';
  const HASH = 'xclip';
  const MAX_AGE = 6 * 60 * 60 * 1000; // a stale tab (> 6 h) shouldn't pop XClip open
  const log = (...a) => console.debug('[XClip State]', ...a);

  const enc = (s) => [
    `p=${s.postId}`,
    s.handle ? `h=${s.handle}` : '',
    s.seedId && s.seedId !== s.postId ? `s=${s.seedId}` : '',
    s.seedHandle && s.seedHandle !== s.handle ? `sh=${s.seedHandle}` : '',
    Number.isFinite(s.index) ? `i=${s.index}` : '',
    s.source ? `src=${encodeURIComponent(s.source)}` : '',
    Number.isFinite(s.time) && s.time > 0 ? `t=${Math.floor(s.time)}` : '',
  ].filter(Boolean).join('&');

  function parseHash(hash = location.hash) {
    const m = /(?:^#|&)xclip=([^&#]*)/.exec(hash || '');
    if (!m) return null;
    const q = new URLSearchParams(decodeURIComponent(m[1]).replace(/;/g, '&'));
    const postId = q.get('p');
    if (!/^\d{1,25}$/.test(postId || '')) return null;
    const num = (k) => (q.has(k) && /^\d+$/.test(q.get(k)) ? Number(q.get(k)) : undefined);
    const handle = /^[A-Za-z0-9_]{1,30}$/.test(q.get('h') || '') ? q.get('h') : undefined;
    const seedId = /^\d{1,25}$/.test(q.get('s') || '') ? q.get('s') : postId;
    const seedHandle = /^[A-Za-z0-9_]{1,30}$/.test(q.get('sh') || '') ? q.get('sh') : handle;
    return { open: true, postId, handle, seedId, seedHandle, index: num('i'), source: q.get('src') || undefined, time: num('t') };
  }

  function read() {
    try {
      const s = JSON.parse(sessionStorage.getItem(KEY) || 'null');
      if (!s || !s.open || !/^\d+$/.test(s.postId || '')) return null;
      if (Date.now() - (s.ts || 0) > MAX_AGE) return null;
      return s;
    } catch { return null; }
  }
  function write(s) {
    try { sessionStorage.setItem(KEY, JSON.stringify({ ...s, ts: Date.now() })); } catch {}
  }

  // Keep X's history.state (its router key) untouched; only the hash changes.
  function setHash(value) {
    const base = location.href.replace(/#.*$/, '');
    const keep = location.hash.replace(/^#/, '').split('&').filter((p) => p && !p.startsWith(`${HASH}=`)).join('&');
    const next = value ? `${base}#${keep ? keep + '&' : ''}${HASH}=${encodeURIComponent(value)}` : (keep ? `${base}#${keep}` : base);
    if (next !== location.href) history.replaceState(history.state, '', next);
  }

  let current = null;
  let keeper = null;
  function keepHash() {
    if (keeper) return;
    // X's own pushState() (e.g. it routes to a post under the overlay) drops our hash; put it back.
    keeper = setInterval(() => {
      if (!current) return;
      if (!parseHash()) setHash(enc(current));
    }, 1000);
    window.addEventListener('popstate', onPop);
  }
  function onPop() { if (current) setTimeout(() => current && !parseHash() && setHash(enc(current)), 0); }

  function save(patch = {}) {
    const next = { ...(current || read() || {}), ...patch, open: true };
    if (!next.postId) return null;
    next.postId = String(next.postId);
    if (!next.seedId) next.seedId = next.postId;
    current = next;
    write(next);
    setHash(enc(next));
    keepHash();
    return next;
  }

  function clear() {
    current = null;
    clearInterval(keeper);
    keeper = null;
    window.removeEventListener('popstate', onPop);
    try { sessionStorage.removeItem(KEY); } catch {}
    if (parseHash()) setHash('');
  }

  function navType() {
    try { return performance.getEntriesByType('navigation')[0]?.type || 'navigate'; } catch { return 'navigate'; }
  }

  // What should be reopened on this page load (or null).
  function pending() {
    const fromHash = parseHash();
    if (fromHash) return { ...(read() || {}), ...fromHash, via: 'hash' };
    const s = read();
    // Without the hash, only a reload / back-forward of the same tab restores it.
    if (s && (navType() === 'reload' || navType() === 'back_forward')) return { ...s, via: 'session' };
    return null;
  }

  async function waitForX(ms = 15000) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (document.querySelector('[data-testid="primaryColumn"], main[role="main"], main, #layers')) return true;
      await new Promise((r) => setTimeout(r, 150));
    }
    return false;
  }

  let restored = false;
  async function restore(open) {
    if (restored) return null;
    restored = true;
    const s = pending();
    if (!s) {
      // A different navigation in this tab: forget an old session.
      if (read() && navType() === 'navigate') try { sessionStorage.removeItem(KEY); } catch {}
      return null;
    }
    log('restoring XClip', s);
    current = { ...s };
    delete current.via;
    write(current);
    setHash(enc(current));
    keepHash();
    await waitForX();
    try { await open?.(s); } catch (e) { console.debug('[XClip State] open() failed', e); }
    return s;
  }

  globalThis.XClipState = { save, update: save, clear, peek: () => current || read(), restore, _parseHash: parseHash, _encode: enc };
})();
