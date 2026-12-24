// XClips Clean-Room Theme, Video Background & X Display Accent Manager
(() => {
  'use strict';

  const STORAGE_KEY = 'xcAppearancePrefs:v2';

  const ACCENTS = [
    { id: 'blue',   label: 'Blue',   hex: '#1d9bf0', rgb: [29, 155, 240] },
    { id: 'yellow', label: 'Yellow', hex: '#ffd400', rgb: [255, 212, 0] },
    { id: 'pink',   label: 'Pink',   hex: '#f91880', rgb: [249, 24, 128] },
    { id: 'purple', label: 'Purple', hex: '#7856ff', rgb: [120, 86, 255] },
    { id: 'orange', label: 'Orange', hex: '#ff7a00', rgb: [255, 122, 0] },
    { id: 'green',  label: 'Green',  hex: '#00ba7c', rgb: [0, 186, 124] },
  ];

  const TINT_PRESETS = ['#15202b', '#1b1429', '#102422', '#26171d', '#1c2430', '#231f16'];

  const DEFAULT_PREFS = {
    theme: 'night',      // 'system' | 'day' | 'night'
    stageBg: 'night',    // 'night' | 'day' | 'tint' | 'ambient'
    tintColor: '#15202b',
    accent: 'auto',      // 'auto' | 'blue' | 'yellow' | 'pink' | 'purple' | 'orange' | 'green'
  };

  let prefs = { ...DEFAULT_PREFS };
  const listeners = new Set();

  function parseRgbString(str) {
    const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(String(str || ''));
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  }

  function closestAccentByRgb(rgb) {
    if (!rgb) return null;
    let best = null;
    let bestDist = Infinity;
    for (const a of ACCENTS) {
      const dr = rgb[0] - a.rgb[0];
      const dg = rgb[1] - a.rgb[1];
      const db = rgb[2] - a.rgb[2];
      const d = dr * dr + dg * dg + db * db;
      if (d < bestDist) {
        bestDist = d;
        best = a;
      }
    }
    return bestDist <= 2800 ? best.id : null;
  }

  function detectXAccent() {
    try {
      const candidates = [
        document.querySelector('[data-testid="SideNav_NewTweet_Button"]'),
        document.querySelector('a[href="/compose/post"]'),
        document.querySelector('[data-testid="tweetButtonInline"]'),
        document.querySelector('[role="tab"][aria-selected="true"] div[style*="background"]'),
        document.querySelector('a[href*="/hashtag/"]'),
      ].filter(Boolean);

      for (const el of candidates) {
        const cs = getComputedStyle(el);
        const bgMatch = closestAccentByRgb(parseRgbString(cs.backgroundColor));
        if (bgMatch) return bgMatch;
        const fgMatch = closestAccentByRgb(parseRgbString(cs.color));
        if (fgMatch) return fgMatch;
      }

      const rootStyle = getComputedStyle(document.documentElement);
      for (const prop of ['--color-primary', '--x-accent', '--twitter-accent']) {
        const val = rootStyle.getPropertyValue(prop);
        const m = closestAccentByRgb(parseRgbString(val));
        if (m) return m;
      }
    } catch { /* ignore */ }
    return 'blue';
  }

  function detectSystemTheme() {
    try {
      const bg = getComputedStyle(document.body || document.documentElement).backgroundColor;
      const rgb = parseRgbString(bg);
      if (rgb) {
        const lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
        return lum > 0.65 ? 'day' : 'night';
      }
    } catch { /* ignore */ }
    try {
      return window.matchMedia('(prefers-color-scheme: light)').matches ? 'day' : 'night';
    } catch {
      return 'night';
    }
  }

  function resolvedTheme() {
    return prefs.theme === 'system' ? detectSystemTheme() : prefs.theme;
  }

  function resolvedAccent() {
    const id = prefs.accent === 'auto' ? detectXAccent() : prefs.accent;
    return ACCENTS.find((a) => a.id === id) || ACCENTS[0];
  }

  function hexToRgba(hex, alpha) {
    const clean = hex.replace('#', '');
    const n = parseInt(clean, 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + alpha + ')';
  }

  function normalizeHex(raw) {
    const s = String(raw || '').trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(s)) {
      return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase();
    }
    return '#15202b';
  }

  function hexToRgb(hex) {
    const n = parseInt(normalizeHex(hex).slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function hexToHsv(hex) {
    const [r0, g0, b0] = hexToRgb(hex);
    const r = r0 / 255, g = g0 / 255, b = b0 / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    if (d > 0) {
      if (max === r) h = 60 * (((g - b) / d) % 6);
      else if (max === g) h = 60 * ((b - r) / d + 2);
      else h = 60 * ((r - g) / d + 4);
      if (h < 0) h += 360;
    }
    return { h, s: max === 0 ? 0 : d / max, v: max };
  }

  function hsvToRgb(h, s, v) {
    const c = v * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = v - c;
    let r = 0, g = 0, b = 0;
    if (h < 60) [r, g, b] = [c, x, 0];
    else if (h < 120) [r, g, b] = [x, c, 0];
    else if (h < 180) [r, g, b] = [0, c, x];
    else if (h < 240) [r, g, b] = [0, x, c];
    else if (h < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
  }

  function hsvToHex(h, s, v) {
    const [r, g, b] = hsvToRgb(h, s, v);
    return '#' + [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('');
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          prefs = { ...DEFAULT_PREFS, ...parsed };
        }
      }
    } catch { /* ignore */ }
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        chrome.storage.local.get(STORAGE_KEY, (res) => {
          const saved = res && res[STORAGE_KEY];
          if (saved && typeof saved === 'object') {
            prefs = { ...DEFAULT_PREFS, ...saved };
            apply(document.getElementById('xc-root'));
          }
        });
      }
    } catch { /* ignore */ }
    return prefs;
  }

  function savePrefs() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        chrome.storage.local.set({ [STORAGE_KEY]: prefs });
      }
    } catch { /* ignore */ }
  }

  function apply(rootEl) {
    const theme = resolvedTheme();
    const accent = resolvedAccent();
    const docEl = document.documentElement;

    docEl.style.setProperty('--xc-accent', accent.hex);
    docEl.style.setProperty('--xc-accent-soft', hexToRgba(accent.hex, 0.16));
    docEl.style.setProperty('--xc-accent-hover', hexToRgba(accent.hex, 0.88));
    docEl.style.setProperty('--xc-accent-rgb', accent.rgb.join(', '));
    docEl.dataset.xcTheme = theme;
    docEl.dataset.xcAccent = accent.id;

    if (rootEl) {
      rootEl.dataset.theme = theme;
      rootEl.dataset.stageBg = prefs.stageBg;
      rootEl.dataset.accent = accent.id;
      rootEl.classList.toggle('xc-theme-day', theme === 'day');
      rootEl.classList.toggle('xc-theme-night', theme !== 'day');
      rootEl.classList.toggle('xc-stage-ambient', prefs.stageBg === 'ambient');
      rootEl.classList.toggle('xc-stage-day', prefs.stageBg === 'day');
      rootEl.classList.toggle('xc-stage-tint', prefs.stageBg === 'tint');
      const tintHex = normalizeHex(prefs.tintColor);
      rootEl.style.setProperty('--xc-tint-color', tintHex);
      const [tr, tg, tb] = hexToRgb(tintHex);
      const tintLum = (0.299 * tr + 0.587 * tg + 0.114 * tb) / 255;
      rootEl.classList.toggle('xc-stage-tint-light', prefs.stageBg === 'tint' && tintLum > 0.62);
      rootEl.style.setProperty('--xc-accent', accent.hex);
      rootEl.style.setProperty('--xc-accent-soft', hexToRgba(accent.hex, 0.16));
    }

    for (const fn of listeners) {
      try { fn({ prefs: { ...prefs }, theme, accent }); } catch { /* ignore */ }
    }
  }

  function update(patch, rootEl) {
    prefs = { ...prefs, ...patch };
    savePrefs();
    apply(rootEl || document.getElementById('xc-root'));
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function openAppearancePopover(rootEl, anchorEl) {
    const existing = rootEl.querySelector('.xc-appearance-pop');
    if (existing) {
      existing.remove();
      return null;
    }

    const pop = document.createElement('div');
    pop.className = 'xc-appearance-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Appearance');

    const head = document.createElement('div');
    head.className = 'xc-appearance-head';
    const title = document.createElement('span');
    title.className = 'xc-appearance-title';
    title.textContent = 'Appearance';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'xc-appearance-close';
    closeBtn.setAttribute('aria-label', 'Close Appearance');
    closeBtn.appendChild(globalThis.XC_ICONS.createIcon('close', 18));
    closeBtn.addEventListener('click', () => pop.remove());
    head.append(title, closeBtn);
    pop.appendChild(head);

    // 1. THEME section
    const themeSec = document.createElement('div');
    themeSec.className = 'xc-appearance-section';
    const themeLbl = document.createElement('div');
    themeLbl.className = 'xc-appearance-label';
    themeLbl.textContent = 'THEME';
    const themeSeg = document.createElement('div');
    themeSeg.className = 'xc-seg-bar xc-seg-3';

    const themeBtns = [];
    for (const opt of [
      { id: 'system', text: 'System' },
      { id: 'day', text: 'Day' },
      { id: 'night', text: 'Night' },
    ]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'xc-seg-btn';
      b.dataset.value = opt.id;
      b.textContent = opt.text;
      b.addEventListener('click', () => {
        update({ theme: opt.id }, rootEl);
        syncUi();
      });
      themeBtns.push(b);
      themeSeg.appendChild(b);
    }
    themeSec.append(themeLbl, themeSeg);
    pop.appendChild(themeSec);

    // 2. VIDEO BACKGROUND section (all 4 options on 1 row)
    const bgSec = document.createElement('div');
    bgSec.className = 'xc-appearance-section';
    const bgLbl = document.createElement('div');
    bgLbl.className = 'xc-appearance-label';
    bgLbl.textContent = 'VIDEO BACKGROUND';
    const bgSeg = document.createElement('div');
    bgSeg.className = 'xc-seg-bar xc-seg-4';

    const bgBtns = [];
    for (const opt of [
      { id: 'night', text: 'Night' },
      { id: 'day', text: 'Day' },
      { id: 'tint', text: 'Tint' },
      { id: 'ambient', text: 'Blur' },
    ]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'xc-seg-btn';
      b.dataset.value = opt.id;
      b.textContent = opt.text;
      b.addEventListener('click', () => {
        update({ stageBg: opt.id }, rootEl);
        syncUi();
      });
      bgBtns.push(b);
      bgSeg.appendChild(b);
    }
    bgSec.append(bgLbl, bgSeg);

    // Tint HSV color wheel + brightness slider (exact original xclip-feed-recover implementation)
    const tintRow = document.createElement('div');
    tintRow.className = 'xc-tint-panel';
    const SIZE = 148;
    const R = SIZE / 2;
    const hsv = hexToHsv(prefs.tintColor || '#15202b');
    if (hsv.v < 0.08) hsv.v = 0.08;
    const canvas = document.createElement('canvas');
    canvas.className = 'xc-color-wheel';
    canvas.width = SIZE;
    canvas.height = SIZE;
    const thumb = document.createElement('div');
    thumb.className = 'xc-wheel-thumb';
    const wheelWrap = document.createElement('div');
    wheelWrap.className = 'xc-wheel-wrap';
    wheelWrap.title = 'Drag to pick tint color';
    wheelWrap.append(canvas, thumb);

    const metaRow = document.createElement('div');
    metaRow.className = 'xc-tint-meta';
    const swatch = document.createElement('div');
    swatch.className = 'xc-tint-swatch';
    const hexLabel = document.createElement('span');
    hexLabel.className = 'xc-tint-hex';
    const valSlider = document.createElement('input');
    valSlider.className = 'xc-tint-val';
    valSlider.type = 'range';
    valSlider.min = '0.08';
    valSlider.max = '1';
    valSlider.step = '0.01';
    valSlider.value = hsv.v.toFixed(2);
    valSlider.setAttribute('aria-label', 'Tint brightness');
    metaRow.append(swatch, hexLabel, valSlider);
    tintRow.append(wheelWrap, metaRow);

    const drawWheel = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const px = Math.round(SIZE * dpr);
      if (canvas.width !== px || canvas.height !== px) {
        canvas.width = px;
        canvas.height = px;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const img = ctx.createImageData(px, px);
      const data = img.data;
      const rad = px / 2;
      for (let y = 0; y < px; y++) {
        const dy = y - rad;
        for (let x = 0; x < px; x++) {
          const dx = x - rad;
          const dist = Math.hypot(dx, dy);
          const idx = (y * px + x) * 4;
          if (dist <= rad) {
            const sat = Math.min(1, dist / rad);
            let hue = (Math.atan2(dy, dx) * 180) / Math.PI;
            if (hue < 0) hue += 360;
            const [r, g, b] = hsvToRgb(hue, sat, hsv.v);
            data[idx] = r;
            data[idx + 1] = g;
            data[idx + 2] = b;
            data[idx + 3] = dist > rad - 1 ? Math.round((rad - dist) * 255) : 255;
          } else {
            data[idx + 3] = 0;
          }
        }
      }
      ctx.putImageData(img, 0, 0);
    };

    const syncThumbAndColor = (commit) => {
      const angle = (hsv.h * Math.PI) / 180;
      const dist = hsv.s * (R - 2);
      const tx = R + Math.cos(angle) * dist;
      const ty = R + Math.sin(angle) * dist;
      const hex = hsvToHex(hsv.h, hsv.s, hsv.v);
      thumb.style.left = tx.toFixed(1) + 'px';
      thumb.style.top = ty.toFixed(1) + 'px';
      thumb.style.background = hex;
      swatch.style.background = hex;
      hexLabel.textContent = hex.toUpperCase();
      if (commit) update({ tintColor: hex, stageBg: 'tint' }, rootEl);
    };

    const pickAt = (clientX, clientY) => {
      const rect = wheelWrap.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = clientX - cx;
      const dy = clientY - cy;
      const maxR = rect.width / 2 || R;
      hsv.s = Math.min(1, Math.hypot(dx, dy) / maxR);
      let hue = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (hue < 0) hue += 360;
      hsv.h = hue;
      syncThumbAndColor(true);
    };

    let wheelDragging = false;
    wheelWrap.addEventListener('pointerdown', (e) => {
      if (e.button && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      wheelDragging = true;
      try { wheelWrap.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
      pickAt(e.clientX, e.clientY);
    });
    wheelWrap.addEventListener('pointermove', (e) => {
      if (!wheelDragging) return;
      e.preventDefault();
      pickAt(e.clientX, e.clientY);
    });
    const endWheelDrag = (e) => {
      if (!wheelDragging) return;
      wheelDragging = false;
      try { wheelWrap.releasePointerCapture?.(e.pointerId); } catch { /* ignore */ }
    };
    wheelWrap.addEventListener('pointerup', endWheelDrag);
    wheelWrap.addEventListener('pointercancel', endWheelDrag);

    valSlider.addEventListener('input', (e) => {
      e.stopPropagation();
      hsv.v = Math.max(0.08, Math.min(1, Number(valSlider.value) || 0.08));
      drawWheel();
      syncThumbAndColor(true);
    });

    drawWheel();
    syncThumbAndColor(false);
    bgSec.appendChild(tintRow);
    pop.appendChild(bgSec);

    // 3. COLOR (6-color X Display Accent picker)
    const colorSec = document.createElement('div');
    colorSec.className = 'xc-appearance-section';
    const colorLbl = document.createElement('div');
    colorLbl.className = 'xc-appearance-label';
    colorLbl.textContent = 'COLOR';
    const swatchRow = document.createElement('div');
    swatchRow.className = 'xc-color-row';

    const colorBtns = [];
    for (const a of ACCENTS) {
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = 'xc-color-swatch';
      sw.dataset.accent = a.id;
      sw.setAttribute('aria-label', a.label);
      sw.title = a.label;
      sw.style.background = a.hex;
      sw.addEventListener('click', () => {
        update({ accent: a.id }, rootEl);
        syncUi();
      });
      colorBtns.push(sw);
      swatchRow.appendChild(sw);
    }
    colorSec.append(colorLbl, swatchRow);
    pop.appendChild(colorSec);

    function syncUi() {
      const activeAccent = resolvedAccent().id;
      for (const b of themeBtns) b.classList.toggle('is-active', b.dataset.value === prefs.theme);
      for (const b of bgBtns) b.classList.toggle('is-active', b.dataset.value === prefs.stageBg);
      for (const b of colorBtns) {
        const on = b.dataset.accent === activeAccent;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      tintRow.hidden = prefs.stageBg !== 'tint';
    }

    syncUi();
    rootEl.appendChild(pop);

    // Anchor beside the top-right controls stack first, avoiding overlap with rail/controls/drawer
    const ownerDoc = pop.ownerDocument || document;
    const ownerWin = ownerDoc.defaultView || window;
    const vw = ownerWin.innerWidth;
    const vh = ownerWin.innerHeight;
    const pad = 12;
    const popRect = pop.getBoundingClientRect();
    const popW = popRect.width || 288;
    const popH = popRect.height || 240;

    const obstacles = [];
    for (const sel of ['.xc-action-rail', '.xc-top-right', '.xc-close-btn', '.xc-nav-arrows', '.xc-drawer']) {
      const node = rootEl.querySelector(sel);
      if (!node || node.hidden) continue;
      const r = node.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) obstacles.push(r);
    }

    const calcOverlap = (x, y) => {
      const r = x + popW;
      const b = y + popH;
      let total = 0;
      for (const ob of obstacles) {
        const dx = Math.max(0, Math.min(r, ob.right) - Math.max(x, ob.left));
        const dy = Math.max(0, Math.min(b, ob.bottom) - Math.max(y, ob.top));
        total += dx * dy;
      }
      return total;
    };

    const clampXY = (x, y) => [
      Math.max(pad, Math.min(x, vw - popW - pad)),
      Math.max(pad, Math.min(y, vh - popH - pad)),
    ];

    const topRightR = (rootEl.querySelector('.xc-top-right') || anchorEl)?.getBoundingClientRect();
    const chosen = topRightR
      ? clampXY(topRightR.left - popW - 12, topRightR.top)
      : clampXY(vw - popW - pad, 56);

    pop.style.left = Math.round(chosen[0]) + 'px';
    pop.style.top = Math.round(chosen[1]) + 'px';

    const onOutside = (e) => {
      if (!pop.isConnected) {
        ownerDoc.removeEventListener('pointerdown', onOutside, true);
        return;
      }
      if (pop.contains(e.target) || (anchorEl && anchorEl.contains(e.target))) return;
      pop.remove();
      ownerDoc.removeEventListener('pointerdown', onOutside, true);
    };
    setTimeout(() => ownerDoc.addEventListener('pointerdown', onOutside, true), 0);

    return pop;
  }

  loadPrefs();
  apply(null);

  globalThis.XC_THEME = {
    ACCENTS,
    getPrefs: () => ({ ...prefs }),
    resolvedTheme,
    resolvedAccent,
    apply,
    update,
    subscribe,
    openAppearancePopover,
    detectXAccent,
  };
})();
