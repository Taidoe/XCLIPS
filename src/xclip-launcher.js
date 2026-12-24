// XClip – floating launcher button above X's own floating Grok / Chat buttons.  window.XClipLauncher
//   init({ onOpen, tooltip = 'XClip', hiddenWhen, iconScale = 1 }) → controller   (idempotent)
//     iconScale     logo width relative to X's Grok glyph width (1 = same width)
//     onOpen()      called on click / Enter / Space
//     hiddenWhen()  optional; return true to hide (e.g. () => XC_PLAYER.isOpen())
//   refresh()      re-measure now (call after XClip closes)
//   setHidden(b)   force-hide / un-hide
//   destroy()
// Supports:
//   1. X's Dec 2026 x-web xds dock: [data-slot="xds-dock"] > [data-slot="xds-dock-window"] > [data-slot="xds-dock-launcher"]
//      Prepends our slot into the flex-col dock right above Grok and mirrors the window's 52x52 circular surface + ::after border.
//   2. Legacy X desktop: [data-testid="GrokDrawer"] > [data-testid="GrokDrawerHeader"] inside #layers.
//   3. Mobile / narrow viewport (< 1024px) where X hides its desktop dock: fixed bottom-right above --x-bottom-bar-clearance.
(() => {
  'use strict';
  if (globalThis.XClipLauncher) return;

  const LOGO_VIEWBOX = '0 0 100 100';
  const LOGO_PATH = 'M0.092 3.941L26.73 3.943L45.042 30.507L52.092 20.27L77.748 20.27L84.691 30.325L92.006 23.701L82.558 10.077L59.039 10.077L63.257 3.942L85.759 3.947L100 24.58L83.657 39.531L74.558 26.385L55.286 26.388L41.072 47.01L37.384 41.643L41.33 35.87L23.532 10.074L11.754 10.073L39.172 49.82L11.576 89.927L23.304 89.935L41.343 63.792L37.377 57.997L41.037 52.61L55.47 73.584L74.555 73.594L83.665 60.395L99.985 75.372L85.73 96.049L63.541 96.059L59.328 89.937L82.534 89.936L91.981 76.282L84.706 69.589L77.749 79.696L52.283 79.693L44.992 69.125L26.492 96.049L0 96.054L31.754 49.816Z M64.847 29.488L72.24 29.474L58.251 49.813L72.504 70.516L65.073 70.505L50.862 49.832Z';
  const HOVER_KEY = 'xclip:launcher:hover';

  const DEFAULTS = {
    // X dark theme, collapsed Grok button (bundle.GrokDrawer collapsedButton + theme):
    w: 55, h: 55, radius: '16px', bg: 'rgba(0, 0, 0, 0.65)', border: '1px solid rgb(75, 78, 82)',
    shadow: 'rgba(255, 255, 255, 0.2) 0px 0px 15px 0px, rgba(255, 255, 255, 0.15) 0px 0px 3px 1px',
    blur: 'blur(12px)', color: 'rgb(231, 233, 234)', icon: 32, gap: 12,
    // X Interactive styles for backgroundColor:transparent + color:primary
    hoverBg: 'rgba(29, 155, 240, 0.1)', pressBg: 'rgba(29, 155, 240, 0.2)', ring: 'rgb(142, 205, 248)',
  };

  const XDS_DEFAULTS = {
    w: 52, h: 52, radius: '26px', bg: 'rgb(0, 0, 0)', border: '1px solid rgba(255, 255, 255, 0.16)',
    shadow: 'rgba(255, 255, 255, 0.2) 0px 0px 15px 0px, rgba(255, 255, 255, 0.15) 0px 0px 3px 1px',
    blur: 'none', color: 'rgb(231, 233, 234)', icon: 24, gap: 12,
    hoverBg: 'rgba(231, 233, 234, 0.1)', pressBg: 'rgba(231, 233, 234, 0.2)', ring: 'rgb(142, 205, 248)',
  };

  const EXCLUDED_MOBILE_RE = /^\/(?:messages|i\/chat|i\/grok|i\/flow|i\/jf|logout|login|account\/access|account\/switch)(?:\/|$)/i;

  const CSS = `
.xclip-launcher-slot{position:absolute;right:0;bottom:0;width:var(--xcl-w,55px);height:var(--xcl-h,55px);pointer-events:none;z-index:1;box-sizing:border-box}
.xclip-launcher-slot.xclip-launcher-dock{position:relative;right:auto;bottom:auto;flex-shrink:0;pointer-events:auto}
.xclip-launcher-slot.xclip-launcher-mobile{position:fixed;right:max(16px,var(--safe-area-end,0px));bottom:calc(max(20px,var(--safe-area-bottom,0px)) + var(--x-bottom-bar-clearance,0px) + 64px);z-index:40;pointer-events:auto}
.xclip-launcher-slot[hidden]{display:none!important}
.xclip-launcher{all:unset;box-sizing:border-box;position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:auto;cursor:pointer;
  width:var(--xcl-w,55px);height:var(--xcl-h,55px);border-radius:var(--xcl-radius,16px);background-color:var(--xcl-bg,rgba(0,0,0,.65));
  border:var(--xcl-border,1px solid rgb(75,78,82));box-shadow:var(--xcl-shadow);-webkit-backdrop-filter:var(--xcl-blur,blur(12px));backdrop-filter:var(--xcl-blur,blur(12px));
  color:var(--xcl-color,rgb(231,233,234));transition-property:background-color,box-shadow;transition-duration:.2s;-webkit-tap-highlight-color:transparent;outline-style:none}
.xclip-launcher:hover{background-color:var(--xcl-hover-bg,rgba(29,155,240,.1))}
.xclip-launcher:active{background-color:var(--xcl-press-bg,rgba(29,155,240,.2))}
.xclip-launcher:focus-visible{background-color:transparent;box-shadow:0 0 0 2px var(--xcl-ring,rgb(142,205,248))}
.xclip-launcher svg{display:block;width:var(--xcl-icon-w,26px);height:auto;fill:currentColor;flex-shrink:0;pointer-events:none}
.xclip-launcher-tip{position:absolute;left:50%;bottom:calc(100% + 4px);transform:translateX(-50%);pointer-events:none;white-space:nowrap;box-sizing:border-box;
  min-height:20px;padding:4px 8px;border-radius:16px;background:rgba(70,70,70,.9);color:#fff;font:400 11px/12px TwitterChirp,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
  -webkit-font-smoothing:antialiased;opacity:0;visibility:hidden}
.xclip-launcher:hover+.xclip-launcher-tip,.xclip-launcher:focus-visible+.xclip-launcher-tip{visibility:visible;animation:xclipTipIn .15s ease-out both}
@keyframes xclipTipIn{0%{opacity:0;transform:translateX(-50%) scale(.95)}100%{opacity:1;transform:translateX(-50%) scale(1)}}
`;

  const visible = (n) => !!n && n.isConnected && n.getClientRects().length > 0;
  const rect = (n) => n.getBoundingClientRect();

  function injectStyle() {
    if (document.getElementById('xclip-launcher-style')) return;
    const st = document.createElement('style');
    st.id = 'xclip-launcher-style';
    st.textContent = CSS;
    (document.head || document.documentElement).append(st);
  }

  function findXdsDock() {
    const dock = [...document.querySelectorAll('[data-slot="xds-dock"]')].find(visible) || null;
    if (!dock) return null;
    const wins = [...dock.querySelectorAll('[data-slot="xds-dock-window"]')].filter(visible);
    if (!wins.length) return { dock, grokWin: null, grokBtn: null, grokExpanded: false, chatWin: null, chatBtn: null, anyWin: null, anyBtn: null, firstWin: null };
    let grokWin = null, grokBtn = null, grokExpanded = false;
    let chatWin = null, chatBtn = null;
    let anyWin = null, anyBtn = null;
    for (const w of wins) {
      const btn = w.querySelector('[data-slot="xds-dock-launcher"]');
      const panel = w.querySelector('[data-slot="xds-dock-panel"]');
      const label = (btn?.getAttribute('aria-label') || panel?.getAttribute('aria-label') || '').toLowerCase();
      const r = rect(w);
      const isOpen = w.hasAttribute('data-open') || r.height >= 100 || r.width >= 100;
      const collapsedBtn = !isOpen && visible(btn) ? btn : null;
      if (label.includes('grok')) {
        if (isOpen) grokExpanded = true;
        else if (collapsedBtn) { grokWin = w; grokBtn = collapsedBtn; }
      } else if (label.includes('chat')) {
        if (collapsedBtn) { chatWin = w; chatBtn = collapsedBtn; }
      }
      if (!anyWin && collapsedBtn) { anyWin = w; anyBtn = collapsedBtn; }
    }
    return { dock, grokWin, grokBtn, grokExpanded, chatWin, chatBtn, anyWin, anyBtn, firstWin: wins[0] };
  }

  // X's live collapsed buttons (null when X hides them).
  function findAnchors() {
    const xds = findXdsDock();
    if (xds && (xds.grokBtn || xds.chatBtn || xds.anyBtn || xds.grokExpanded)) {
      return { mode: 'xds', xds };
    }
    const grokRoot = [...document.querySelectorAll('[data-testid="GrokDrawer"]')].find(visible) || null;
    const grokBtn = grokRoot?.querySelector('[data-testid="GrokDrawerHeader"]');
    const grokCollapsed = !!grokBtn && visible(grokBtn) && rect(grokBtn).height < 100 && rect(grokBtn).width < 100;
    const chatRoot = [...document.querySelectorAll('[data-testid="chat-drawer-root"]')].find(visible) || null;
    const chatMain = chatRoot?.querySelector('[data-testid="chat-drawer-main"]') || null;
    const chatCollapsed = !!chatMain && visible(chatMain) && rect(chatMain).height < 100;
    if (grokRoot || chatRoot) {
      return { mode: 'legacy', grokRoot, grokBtn: grokCollapsed ? grokBtn : null, grokExpanded: !!grokRoot && !grokCollapsed, chatRoot, chatMain, chatCollapsed };
    }
    // Mobile / narrow view fallback when x-web hides the desktop dock (< 1024px).
    if (window.innerWidth < 1024 && !EXCLUDED_MOBILE_RE.test(location.pathname) &&
        document.querySelector('main, article') &&
        !document.querySelector('[data-slot="xds-dock-window"][data-open]')) {
      return { mode: 'mobile' };
    }
    return { mode: 'none' };
  }

  // The real round-square inside X's chat drawer (its own embed renders it).
  function chatButton(main) {
    let best = null;
    for (const n of [main, ...main.querySelectorAll('*')]) {
      const r = rect(n);
      if (r.width < 30 || r.width > 100 || Math.abs(r.width - r.height) > 2) continue;
      const cs = getComputedStyle(n);
      if (parseFloat(cs.borderTopWidth) > 0 || cs.boxShadow !== 'none') { best = n; break; }
    }
    return best || main;
  }

  // X's icons are fill:currentColor with color:text; read the colour the glyph is actually painted in.
  function iconColor(svg) {
    if (!svg) return '';
    const shape = svg.querySelector('path') || svg;
    for (const v of [getComputedStyle(shape).fill, getComputedStyle(svg).fill, getComputedStyle(svg).color]) {
      if (/^rgba?\(/.test(v || '') && !/,\s*0\)$/.test(v)) return v;
    }
    return '';
  }

  function readBorder(el) {
    const cs = getComputedStyle(el);
    if (parseFloat(cs.borderTopWidth) > 0) return `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`;
    try {
      const after = getComputedStyle(el, '::after');
      if (parseFloat(after.borderTopWidth) > 0 && after.borderTopStyle !== 'none') {
        return `${after.borderTopWidth} ${after.borderTopStyle} ${after.borderTopColor}`;
      }
    } catch {}
    return 'none';
  }

  class Launcher {
    constructor(opts) {
      this.opts = opts;
      this.forced = false;
      this.hover = this.loadHover();
      injectStyle();
      this.slot = document.createElement('div');
      this.slot.className = 'xclip-launcher-slot';
      this.slot.dataset.xclipLauncher = '1';
      this.slot.hidden = true;
      this.btn = document.createElement('button');
      this.btn.type = 'button';
      this.btn.className = 'xclip-launcher';
      this.btn.setAttribute('aria-label', opts.tooltip || 'XCLIPS');
      this.btn.dataset.testid = 'xclipLauncher';
      this.btn.innerHTML = `<svg viewBox="${LOGO_VIEWBOX}" aria-hidden="true"><path d="${LOGO_PATH}"/></svg>`;
      this.tip = document.createElement('div');
      this.tip.className = 'xclip-launcher-tip';
      this.tip.setAttribute('role', 'tooltip');
      this.tip.textContent = opts.tooltip || 'XCLIPS';
      this.slot.append(this.btn, this.tip);
      const stop = (e) => e.stopPropagation(); // keep X's React handlers (and its key shortcuts) out of it
      for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'touchstart', 'keydown', 'keyup']) this.btn.addEventListener(t, stop);
      this.btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        try { this.opts.onOpen?.(); } catch (err) { console.debug('[XClip Launcher] onOpen failed', err); }
      });

      this.schedule = this.schedule.bind(this);
      // Watch #layers (legacy X) or [data-slot="xds-dock"] (x-web) so we avoid full-page churn.
      this.mo = new MutationObserver((muts) => {
        if (!this.layers || !this.layers.isConnected) this.layers = document.getElementById('layers');
        if (!this.dock || !this.dock.isConnected) this.dock = document.querySelector('[data-slot="xds-dock"]');
        const root = this.dock || this.layers;
        if (!root || muts.some((m) => m.target === document.body || root.contains(m.target) || m.target.contains?.(root))) this.schedule();
      });
      this.mo.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'class', 'hidden', 'aria-hidden', 'data-open', 'data-closed'],
      });
      this.ro = new ResizeObserver(this.schedule);
      window.addEventListener('resize', this.schedule);
      document.addEventListener('fullscreenchange', this.schedule);
      this.place();
    }

    loadHover() {
      try { return JSON.parse(localStorage.getItem(HOVER_KEY) || 'null'); } catch { return null; }
    }
    // Learn X's real hover look the first time the user hovers X's own Grok button.
    watchNativeHover(nbtn) {
      if (!nbtn || nbtn.__xclipHoverWatch) return;
      nbtn.__xclipHoverWatch = true;
      nbtn.addEventListener('pointerenter', () => setTimeout(() => {
        if (!nbtn.matches(':hover')) return;
        const cs = getComputedStyle(nbtn);
        const h = { bg: cs.backgroundColor, shadow: cs.boxShadow };
        if (h.bg === this.base?.bg || h.bg === 'rgba(0, 0, 0, 0)') return;
        this.hover = h;
        try { localStorage.setItem(HOVER_KEY, JSON.stringify(h)); } catch {}
        this.applyVars();
      }, 260));
    }

    schedule() {
      if (this.raf) return;
      this.raf = requestAnimationFrame(() => { this.raf = 0; this.place(); });
    }

    hide() { if (!this.slot.hidden) this.slot.hidden = true; }

    iconScale() {
      return Number.isFinite(+this.opts.iconScale) && +this.opts.iconScale > 0 ? Math.min(+this.opts.iconScale, 2) : 1;
    }

    mirror(surfaceEl, iconEl = surfaceEl) {
      if (iconEl.matches(':hover') || iconEl.matches(':active') || iconEl.matches(':focus-visible')) return; // don't copy hover/press state
      const cs = getComputedStyle(surfaceEl);
      const r = rect(surfaceEl);
      const svg = iconEl.querySelector('svg');
      const svgW = svg ? Math.round(rect(svg).width * 100) / 100 : 0;
      const fallback = surfaceEl !== iconEl ? XDS_DEFAULTS : DEFAULTS;
      this.base = {
        w: r.width > 10 ? Math.round(r.width * 100) / 100 : fallback.w,
        h: r.height > 10 ? Math.round(r.height * 100) / 100 : fallback.h,
        radius: cs.borderTopLeftRadius || fallback.radius,
        bg: cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? cs.backgroundColor : fallback.bg,
        border: readBorder(surfaceEl),
        shadow: cs.boxShadow,
        blur: cs.backdropFilter && cs.backdropFilter !== 'none' ? cs.backdropFilter : (cs.webkitBackdropFilter || 'none'),
        color: iconColor(svg) || getComputedStyle(iconEl).color || cs.color,
        icon: (svgW > 4 ? svgW : fallback.icon) * this.iconScale(),
      };
    }

    applyVars(defaults = DEFAULTS) {
      const b = this.base || defaults;
      const s = this.slot.style;
      s.setProperty('--xcl-w', `${b.w}px`);
      s.setProperty('--xcl-h', `${b.h}px`);
      s.setProperty('--xcl-radius', b.radius);
      s.setProperty('--xcl-bg', b.bg);
      s.setProperty('--xcl-border', b.border);
      s.setProperty('--xcl-shadow', b.shadow);
      s.setProperty('--xcl-blur', b.blur);
      s.setProperty('--xcl-color', b.color);
      s.setProperty('--xcl-icon-w', `${b.icon}px`);
      s.setProperty('--xcl-hover-bg', this.hover?.bg || defaults.hoverBg);
      s.setProperty('--xcl-press-bg', defaults.pressBg);
    }

    place() {
      if (this.destroyed) return;
      const userHidden = this.forced || document.fullscreenElement || (() => { try { return !!this.opts.hiddenWhen?.(); } catch { return false; } })();
      const a = findAnchors();

      // Mode 1: New x-web xds-dock (flex column bottom-right)
      if (a.mode === 'xds') {
        const { dock, grokWin, grokBtn, grokExpanded, chatWin, chatBtn, anyWin, anyBtn, firstWin } = a.xds;
        const win = grokWin || (!grokExpanded ? (chatWin || anyWin) : null);
        const nbtn = grokWin ? grokBtn : (!grokExpanded ? (chatBtn || anyBtn) : null);
        if (!win || !nbtn) {
          this.hide();
          return;
        }
        this.slot.className = 'xclip-launcher-slot xclip-launcher-dock';
        this.slot.style.right = '';
        this.slot.style.bottom = '';
        if (this.slot.parentElement !== dock || this.slot.nextElementSibling !== firstWin) {
          dock.insertBefore(this.slot, firstWin || dock.firstChild);
          this.ro.disconnect();
          this.ro.observe(win);
          this.ro.observe(dock);
          this.watchNativeHover(grokBtn || nbtn);
          this.debug('attached to xds-dock');
        }
        this.mirror(win, nbtn);
        this.applyVars(XDS_DEFAULTS);
        if (userHidden) this.hide();
        else if (this.slot.hidden) this.slot.hidden = false;
        this.state = { host: 'xds-dock', size: [this.base?.w, this.base?.h] };
        return;
      }

      // Mode 2: Mobile / narrow viewport fallback (< 1024px)
      if (a.mode === 'mobile') {
        this.slot.className = 'xclip-launcher-slot xclip-launcher-mobile';
        this.slot.style.right = '';
        this.slot.style.bottom = '';
        if (this.slot.parentElement !== document.body) {
          document.body.append(this.slot);
          this.ro.disconnect();
          this.debug('attached to body (mobile)');
        }
        const dark = getComputedStyle(document.body).backgroundColor !== 'rgb(255, 255, 255)';
        this.base = dark ? { ...XDS_DEFAULTS } : {
          ...XDS_DEFAULTS,
          bg: 'rgb(255, 255, 255)',
          border: '1px solid rgba(15, 20, 25, 0.12)',
          shadow: 'rgba(101, 119, 134, 0.2) 0px 0px 15px 0px, rgba(101, 119, 134, 0.15) 0px 0px 3px 1px',
          color: 'rgb(15, 20, 25)',
        };
        this.base.icon = XDS_DEFAULTS.icon * this.iconScale();
        this.applyVars(XDS_DEFAULTS);
        if (userHidden) this.hide();
        else if (this.slot.hidden) this.slot.hidden = false;
        this.state = { host: 'mobile-fixed', size: [this.base.w, this.base.h] };
        return;
      }

      // Mode 3: Legacy X desktop (GrokDrawer / chat-drawer-root in #layers)
      let host = null;
      let nbtn = null;
      if (a.mode === 'legacy') {
        if (a.grokBtn) { host = a.grokRoot; nbtn = a.grokBtn; }
        else if (!a.grokExpanded && a.chatCollapsed) { host = a.chatRoot; nbtn = chatButton(a.chatMain); }
      }
      if (!host || !nbtn) {
        // X hid its floating buttons (Grok drawer open, /messages, /i/grok, logged out …) → so do we.
        if (this.slot.isConnected && !this.slot.hidden) this.debug('hidden (no native buttons)');
        this.hide();
        return;
      }
      this.slot.className = 'xclip-launcher-slot';
      if (this.slot.parentElement !== host) {
        host.append(this.slot);
        this.ro.disconnect();
        this.ro.observe(nbtn);
        this.ro.observe(host);
        this.watchNativeHover(a.grokBtn);
        this.debug('attached to', host.dataset.testid);
      }
      this.mirror(nbtn);
      this.applyVars(DEFAULTS);
      // Same spacing as X's own Grok → Chat stack; 12px when only one native button is showing.
      let gap = DEFAULTS.gap;
      if (a.grokBtn && a.chatCollapsed) {
        const g = rect(a.grokBtn);
        const c = rect(chatButton(a.chatMain));
        const d = c.top - g.bottom;
        if (d >= 4 && d <= 40) gap = d;
      }
      const hr = rect(host);
      const br = rect(nbtn);
      const right = Math.round((hr.right - br.right) * 100) / 100;
      const bottom = Math.round((hr.bottom - br.top + gap) * 100) / 100;
      const st = this.slot.style;
      if (st.right !== `${right}px`) st.right = `${right}px`;
      if (st.bottom !== `${bottom}px`) st.bottom = `${bottom}px`;
      if (userHidden) this.hide();
      else if (this.slot.hidden) this.slot.hidden = false;
      this.state = { host: host.dataset.testid, right, bottom, gap, size: [this.base?.w, this.base?.h] };
    }

    debug(...m) { console.debug('[XClip Launcher]', ...m); }

    destroy() {
      this.destroyed = true;
      this.mo.disconnect();
      this.ro.disconnect();
      window.removeEventListener('resize', this.schedule);
      document.removeEventListener('fullscreenchange', this.schedule);
      this.slot.remove();
    }
  }

  let instance = null;
  globalThis.XClipLauncher = {
    init(opts = {}) {
      if (instance) { Object.assign(instance.opts, opts); instance.schedule(); return this; }
      instance = new Launcher(opts);
      return this;
    },
    refresh() { instance?.place(); },
    setHidden(b) { if (instance) { instance.forced = !!b; instance.place(); } },
    destroy() { instance?.destroy(); instance = null; },
    get element() { return instance?.btn || null; },
    get state() { return instance?.state || null; },
  };
})();
