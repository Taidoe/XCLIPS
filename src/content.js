// XClips Clean-Room Content Script — v1.4.43
// Adds a "Related" button to every post that has a video, and opens the feed when it's clicked.
(() => {
  'use strict';

  const getPlayer = () => globalThis.XC_PLAYER;
  const ARTICLE_SEL = 'article[data-testid="tweet"], article';
  const VIDEO_SEL = [
    '[data-testid="videoPlayer"]',
    '[data-testid="videoComponent"]',
    'video',
    'img[src*="video_thumb"]',
    'img[src*="ext_tw_video_thumb"]',
    'img[src*="amplify_video_thumb"]',
    'img[src*="tweet_video_thumb"]',
  ].join(', ');
  const TWEET_URL_RE = /^\/([A-Za-z0-9_]{1,30})\/status\/(\d+)/;
  const EXACT_STATUS_RE = /^\/([A-Za-z0-9_]{1,30})\/status\/(\d+)\/?$/;

  function hrefPath(href) {
    if (!href) return '';
    if (href.startsWith('http://') || href.startsWith('https://')) {
      try { return new URL(href).pathname; } catch { return ''; }
    }
    return href.split('?')[0].split('#')[0];
  }

  // Works out which post an <article> is, reading it fresh each time because x.com recycles DOM.
  function readTweetRef(article) {
    const links = article.querySelectorAll('a[href*="/status/"]');
    // 1. Legacy X (and any post that wraps <time> inside the status permalink).
    for (const a of links) {
      if (a.closest('article') !== article) continue;
      if (!a.querySelector('time')) { continue; }
      const m = hrefPath(a.getAttribute('href')).match(TWEET_URL_RE);
      if (m) { return { handle: m[1], id: m[2] }; }
    }
    // 2. New x-web (Dec 2026): timestamp link has no <time> child, just <a href="/handle/status/ID">2h</a>.
    for (const a of links) {
      if (a.closest('article') !== article) continue;
      const m = hrefPath(a.getAttribute('href')).match(EXACT_STATUS_RE);
      if (m) { return { handle: m[1], id: m[2] }; }
    }
    // 3. The main/focal post on a /status/ page.
    const m = location.pathname.match(TWEET_URL_RE);
    if (m) {
      if (article.getAttribute('tabindex') === '-1') return { handle: m[1], id: m[2] };
      let hasOtherStatus = false;
      for (const a of links) {
        if (a.closest('article') !== article) continue;
        const lm = hrefPath(a.getAttribute('href')).match(TWEET_URL_RE);
        if (lm && lm[2] !== m[2]) { hasOtherStatus = true; break; }
      }
      if (!hasOtherStatus) return { handle: m[1], id: m[2] };
    }
    return null;
  }

  function findActionBar(article) {
    const groups = [...article.querySelectorAll('[role="group"]')].filter((g) => g.closest('article') === article);
    for (let i = groups.length - 1; i >= 0; i--) {
      if (groups[i].querySelector('button, a')) return groups[i];
    }
    if (groups.length) return groups[groups.length - 1];
    // x-web omits role="group" when the summary aria-label is absent; find the engagement button row.
    const engBtn = [...article.querySelectorAll('button[aria-label], a[aria-label]')].find((el) => {
      if (el.closest('article') !== article) return false;
      return /\b(reply|repost|retweet|like|bookmark|share)\b/i.test(el.getAttribute('aria-label') || '');
    });
    if (engBtn) {
      let cur = engBtn.parentElement;
      while (cur && cur !== article) {
        const cls = typeof cur.className === 'string' ? cur.className : '';
        if (cls.includes('justify-between') && cur.querySelectorAll('button, a').length >= 3) return cur;
        cur = cur.parentElement;
      }
    }
    return null;
  }

  function ownVideo(article) {
    for (const v of article.querySelectorAll(VIDEO_SEL)) {
      if (v.closest('article') === article) return v;
    }
    return null;
  }

  // Passive in-memory + sessionStorage pool of recently seen video posts for instant XClips open.
  const POOL_KEY = 'xcDomVideoPool:v1';
  const recentVideos = []; // [{ id, handle, domSeed, at }]
  const readPool = () => {
    try {
      const arr = JSON.parse(sessionStorage.getItem(POOL_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch { return []; }
  };
  const writePool = () => {
    try {
      const compact = recentVideos.slice(0, 20).map((v) => ({ id: v.id, handle: v.handle || '', at: v.at || Date.now() }));
      sessionStorage.setItem(POOL_KEY, JSON.stringify(compact));
    } catch { /* ignore */ }
  };

  function extractDomSeed(article, info) {
    if (!article || !info?.id) return null;
    try {
      const vidEl = article.querySelector('video');
      const rawSrc = vidEl?.currentSrc || vidEl?.getAttribute('src') || vidEl?.querySelector?.('source')?.getAttribute('src') || '';
      const playableUrl = /^https?:\/\//i.test(rawSrc) ? rawSrc : '';
      const thumbImg = article.querySelector('img[src*="video_thumb"], img[src*="ext_tw_video_thumb"], img[src*="amplify_video_thumb"], img[src*="tweet_video_thumb"]');
      const poster = vidEl?.getAttribute('poster') || thumbImg?.getAttribute('src') || '';
      const avatarImg = article.querySelector('[data-testid="Tweet-User-Avatar"] img, img[src*="profile_images"]');
      const nameEl = article.querySelector('[data-testid="User-Name"] span');
      const textEl = article.querySelector('[data-testid="tweetText"]');
      let ar = [9, 16];
      if (vidEl && vidEl.videoWidth > 0 && vidEl.videoHeight > 0) ar = [vidEl.videoWidth, vidEl.videoHeight];
      else if (vidEl) {
        const r = vidEl.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) ar = [Math.round(r.width), Math.round(r.height)];
      }
      if (!playableUrl) return null;
      return {
        id: String(info.id),
        screenName: info.handle || '',
        name: (nameEl?.textContent || info.handle || '').trim(),
        avatar: avatarImg?.getAttribute('src') || '',
        text: (textEl?.textContent || '').trim(),
        segments: null,
        likes: 0, retweets: 0, replies: 0, views: null,
        favorited: false, retweeted: false, bookmarked: false,
        _domSeed: true,
        video: {
          url: playableUrl,
          urls: [playableUrl],
          qualities: [0],
          poster,
          aspect: ar,
          isGif: false,
          mediaKey: '',
        },
      };
    } catch { return null; }
  }

  function rememberVideoPost(article, info) {
    if (!info?.id) return;
    const id = String(info.id);
    const idx = recentVideos.findIndex((v) => v.id === id);
    const domSeed = extractDomSeed(article, info);
    const entry = { id, handle: info.handle || '', domSeed, at: Date.now() };
    if (idx >= 0) recentVideos.splice(idx, 1);
    recentVideos.unshift(entry);
    if (recentVideos.length > 25) recentVideos.length = 25;
    writePool();
  }

  function findBestPageSeed() {
    const m = location.pathname.match(TWEET_URL_RE);
    if (m) {
      let matchedArticle = null;
      for (const a of document.querySelectorAll(ARTICLE_SEL)) {
        const pi = readTweetRef(a);
        if (pi && pi.id === m[2]) { matchedArticle = a; break; }
      }
      const ds = extractDomSeed(matchedArticle, { handle: m[1], id: m[2] }); return ds ? { handle: m[1], id: m[2], domSeed: ds } : { handle: m[1], id: m[2] };
    }
    const mid = window.innerHeight * 0.5;
    let bestVisible = null;
    let bestVisibleDist = Infinity;
    let bestAny = null;
    let bestAnyDist = Infinity;
    for (const article of document.querySelectorAll(ARTICLE_SEL)) {
      const video = ownVideo(article);
      if (!video) { continue; }
      const info = readTweetRef(article);
      if (!info) continue;
      const r = video.getBoundingClientRect();
      const dist = Math.abs((r.top + r.bottom) * 0.5 - mid);
      if (r.bottom >= 0 && r.top <= window.innerHeight) {
        if (dist < bestVisibleDist) { bestVisibleDist = dist; bestVisible = { article, info }; }
      }
      if (dist < bestAnyDist) { bestAnyDist = dist; bestAny = { article, info }; }
    }
    const chosen = bestVisible || bestAny;
    if (chosen) {
      const ds = extractDomSeed(chosen.article, chosen.info); return ds ? { handle: chosen.info.handle, id: chosen.info.id, domSeed: ds } : { handle: chosen.info.handle, id: chosen.info.id };
    }
    // Fallback to recently seen video post in this tab (if fresh within 15 min)
    const now = Date.now();
    const mem = recentVideos.find((v) => now - (v.at || 0) < 15 * 60 * 1000);
    if (mem) return mem.domSeed ? { handle: mem.handle || '', id: mem.id, domSeed: mem.domSeed, source: 'launcher' } : { handle: mem.handle || '', id: mem.id, source: 'launcher' };
    const stored = readPool().find((v) => v?.id && now - (v.at || 0) < 15 * 60 * 1000);
    if (stored) return { handle: stored.handle || '', id: String(stored.id), source: 'launcher' };
    return null;
  }

  // Option 5 "Minimal X-Clip Play Stack": monochrome outline stacked-play cards (exact SVG from the icon preview).
  const FEED_ICON_SVG = '<svg viewBox="0 0 24 24" width="18.75" height="18.75" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6.5" width="14.5" height="13.5" rx="2.5"/><path d="M7 3.75h11a2.5 2.5 0 0 1 2.5 2.5v10.25"/><polygon points="8.5,10.2 13.7,13.25 8.5,16.3" fill="currentColor" stroke="none"/></svg>';

  // Native X action-bar look (icon only, 34.75px circular hover). Injected here so it overrides player.css's old blue "Related" pill.
  const FEED_BTN_CSS = [
    '.xc-btn.xc-btn-icon{--xc-feed-ico:rgb(113,118,123);position:relative;display:inline-flex;align-items:center;justify-content:center;',
    'width:34.75px;height:34.75px;min-width:34.75px;margin:0;padding:0;gap:0;border:0;border-radius:9999px;background:transparent!important;',
    'color:var(--xc-feed-ico)!important;cursor:pointer;flex:none;align-self:center;outline:none;-webkit-tap-highlight-color:transparent;',
    'transition:background-color .2s,color .2s}',
    '.xc-btn.xc-btn-icon::before{content:"";position:absolute;left:50%;top:50%;width:34.75px;height:34.75px;margin:-17.375px 0 0 -17.375px;border-radius:9999px;',
    'background:transparent;transition:background-color .2s;pointer-events:none}',
    '.xc-btn.xc-btn-icon:hover::before,.xc-btn.xc-btn-icon:focus-visible::before{background:color-mix(in srgb, var(--xc-accent) 10%, transparent)}',
    '.xc-btn.xc-btn-icon:hover,.xc-btn.xc-btn-icon:focus-visible{color:var(--xc-accent)!important}',
    'html.xc-x-light .xc-btn.xc-btn-icon{--xc-feed-ico:rgb(83,100,113)}',
    '.xc-btn.xc-btn-icon svg,.xc-btn.xc-btn-overlay.xc-btn-icon svg{display:block;width:18.75px!important;height:18.75px!important;fill:none!important;',
    'stroke:currentColor;position:relative;z-index:1;pointer-events:none}',
    '.xc-btn.xc-btn-icon svg polygon{fill:currentColor!important;stroke:none!important}',
    '.xc-btn.xc-btn-overlay.xc-btn-icon{width:34px;height:34px;min-width:34px;padding:0;color:#fff!important}',
    '.xc-btn.xc-btn-overlay.xc-btn-icon::before{display:none}',
    '.xc-btn.xc-btn-overlay.xc-btn-icon:hover{color:#fff!important}',
  ].join('');
  let feedBtnStyleDone = false;
  function ensureFeedBtnStyle() {
    if (feedBtnStyleDone && document.getElementById('xc-feed-btn-style')) return;
    feedBtnStyleDone = true;
    if (!document.getElementById('xc-feed-btn-style')) {
      const st = document.createElement('style');
      st.id = 'xc-feed-btn-style';
      st.textContent = FEED_BTN_CSS;
      (document.head || document.documentElement).append(st);
    }
    syncXTheme();
    try {
      const mo = new MutationObserver(syncXTheme);
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
      if (document.body) mo.observe(document.body, { attributes: true, attributeFilter: ['style', 'class'] });
    } catch { /* ignore */ }
  }
  // X paints the page background per theme: white = Light, black / rgb(21,32,43) = Lights out / Dim.
  function syncXTheme() {
    try {
      const bgs = [document.body, document.documentElement].filter(Boolean).map((el) => getComputedStyle(el).backgroundColor);
      let light = false;
      for (const bg of bgs) {
        const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
        if (!m || (m[4] !== undefined && parseFloat(m[4]) === 0)) continue;
        light = (0.2126 * +m[1] + 0.7152 * +m[2] + 0.0722 * +m[3]) > 150;
        break;
      }
      document.documentElement.classList.toggle('xc-x-light', light);
      for (const btn of document.querySelectorAll('.xc-btn.xc-btn-icon:not(.xc-btn-overlay)')) {
        const bar = btn.closest('[role="group"]') || btn.parentElement?.parentElement;
        const c = sampleActionBarColor(bar);
        if (c) btn.style.setProperty('--xc-feed-ico', c);
      }
    } catch { /* ignore */ }
  }

  function sampleActionBarColor(bar) {
    if (!bar) return '';
    try {
      const nativeBtns = [...bar.querySelectorAll('button, a')].filter((el) => !el.classList.contains('xc-btn') && !el.closest('.xc-btn-wrap'));
      // Prefer Bookmark or Share button (right side of action bar, exact neighbors of our icon)
      const preferred = nativeBtns.find((el) => /(bookmark|share)/i.test(el.getAttribute('aria-label') || '') || /bookmark|share/i.test(el.getAttribute('data-testid') || ''));
      const candidates = preferred ? [preferred, ...nativeBtns] : nativeBtns;
      for (const el of candidates) {
        if (el.matches?.(':hover')) continue;
        const svg = el.querySelector('svg');
        const target = svg || el;
        const cs = getComputedStyle(target);
        const raw = (svg && cs.fill && cs.fill !== 'none' && cs.fill !== 'rgba(0, 0, 0, 0)' && !cs.fill.startsWith('url('))
          ? cs.fill
          : cs.color;
        if (raw && raw !== 'rgba(0, 0, 0, 0)' && raw !== 'transparent') return raw;
      }
    } catch { /* ignore */ }
    return '';
  }

  function createFeedTrigger(article, overlay) {
    ensureFeedBtnStyle();
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = (overlay ? 'xc-btn xc-btn-overlay' : 'xc-btn') + ' xc-btn-icon';
    btn.title = 'Open in XClips';
    btn.setAttribute('aria-label', 'Open in XClips');
    btn.innerHTML = FEED_ICON_SVG; // constant icon markup
    btn.addEventListener('pointerenter', () => {
      const info = readTweetRef(article);
      if (info?.id) {
        try { globalThis.XClipFeed?.prewarm?.(info); } catch { /* ignore */ }
      }
    }, { passive: true });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const info = readTweetRef(article);
      if (info) {
        const ds = extractDomSeed(article, info);
        getPlayer().open(ds ? { ...info, domSeed: ds } : info);
      }
      else getPlayer().toast('Couldn\u2019t tell which post this is. Open the post and try again.', true);
    });
    return btn;
  }

  function removeRelatedButtons(article) {
    for (const wrap of article.querySelectorAll('.xc-btn-wrap')) {
      if (wrap.closest('article') === article) wrap.remove();
    }
    for (const btn of article.querySelectorAll('.xc-btn')) {
      if (btn.closest('article') === article) btn.remove();
    }
  }

  function hasReplyingToHeader(article) {
    // Native X reply indicator ("Replying to @user") sits above tweetText inside the reply article.
    for (const el of article.querySelectorAll('div, span')) {
      if (el.closest('article') !== article) continue;
      if (el.closest('[data-testid="tweetText"]')) continue;
      if (el.childElementCount > 4) continue;
      const t = (el.textContent || '').trim();
      if (t.length >= 12 && t.length <= 160 && /^Replying to\s+@/i.test(t)) return true;
    }
    return false;
  }

  function isCommentOrReplyArticle(article, info) {
    if (!article) return true;
    // Never inject "Related" anywhere inside XClips overlay/comments.
    if (article.closest('#xc-root, .xc-comments')) return true;
    // On any /<user>/status/<id> page (including /photo/1, /video/1), only the focal post gets Related;
    // every reply/comment below (or parent context tweet above) has a different status ID.
    const pageMatch = location.pathname.match(TWEET_URL_RE);
    if (pageMatch) {
      const pageStatusId = pageMatch[2];
      if (info?.id && String(info.id) !== String(pageStatusId)) return true;
      if (article.getAttribute('tabindex') !== '-1') {
        const focal = document.querySelector('article[data-testid="tweet"][tabindex="-1"], article[tabindex="-1"]');
        if (focal && focal !== article) return true;
      }
    }
    if (article.closest('[aria-label*="Replies" i], [data-testid="reply-thread"]')) return true;
    if (hasReplyingToHeader(article)) return true;
    return false;
  }

  function attachToArticle(article) {
    if (!article || article.closest('#xc-root')) return;
    const info = readTweetRef(article);
    if (isCommentOrReplyArticle(article, info)) {
      removeRelatedButtons(article);
      return;
    }
    const video = ownVideo(article);
    if (!video) return;
    if (!info) return;
    rememberVideoPost(article, info);
    if ([...article.querySelectorAll('.xc-btn')].some((b) => b.closest('article') === article)) return;
    const bar = findActionBar(article);
    if (bar) {
      const wrap = document.createElement('div');
      wrap.className = 'xc-btn-wrap';
      const feedBtn = createFeedTrigger(article, false);
      wrap.append(feedBtn);
      const sampledIco = sampleActionBarColor(bar);
      if (sampledIco) feedBtn.style.setProperty('--xc-feed-ico', sampledIco);
      bar.append(wrap);
      return;
    }
    const host = video.closest('[data-testid="videoComponent"]') || video.parentElement;
    if (host) {
      if (getComputedStyle(host).position === 'static') { host.style.position = 'relative'; }
      host.append(createFeedTrigger(article, true));
    }
  }

  // ---------- Universal Discord-style Favorite Star on EVERY posted GIF (native X + XClips) ----------
  const UGIF_STAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
  const UGIF_SAVED_KEY = 'xclips_saved_gifs_v1';

  // Fallback saved-GIF store if content.js is ever loaded without composer.js.
  function gifLooseKeys(g) {
    const out = new Set();
    if (!g || typeof g !== 'object') return out;
    const urls = [g.id, g.url, g.mp4Url, g.thumbUrl, g.stillUrl, g.original?.url, g.original?.still, g.preview?.url, g.preview?.still];
    for (const t of g.thumbs || []) { if (typeof t === 'string') urls.push(t); else if (t) urls.push(t.url, t.still); }
    for (let u of urls) {
      if (!u || typeof u !== 'string') continue;
      u = u.replace(/^gif_/, '').split('#')[0].split('?')[0];
      const tw = u.match(/(?:\/tweet_video(?:_thumb)?\/|^x_gif_)([^/?#]+?)(?:\.[a-z0-9]+)?$/i);
      if (tw) { out.add('tw:' + tw[1]); continue; }
      const tn = u.match(/tenor\.com\/([^/?#]+)/i);
      if (tn) { out.add('tn:' + tn[1].replace(/AAAA[A-Za-z0-9]$/, '')); continue; }
      if (/^https?:/i.test(u)) out.add('u:' + u.replace(/^https?:\/\//i, '').toLowerCase());
    }
    return out;
  }
  function sameGifLoose(a, b) {
    const ka = gifLooseKeys(a);
    for (const k of gifLooseKeys(b)) if (ka.has(k)) return true;
    return false;
  }
  function fallbackSavedStore() {
    const read = () => {
      try {
        const raw = localStorage.getItem(UGIF_SAVED_KEY);
        const arr = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? arr : [];
      } catch { return []; }
    };
    const write = (list) => {
      try { localStorage.setItem(UGIF_SAVED_KEY, JSON.stringify(list)); } catch { /* ignore */ }
      try { chrome?.storage?.local?.set?.({ [UGIF_SAVED_KEY]: list }); } catch { /* ignore */ }
      try { window.dispatchEvent(new CustomEvent('xclips:saved-gifs-changed', { detail: { count: list.length } })); } catch { /* ignore */ }
    };
    return {
      getAll: () => read(),
      isSaved: (g) => {
        const id = String(g?.id || g?.original?.url || g?.url || '');
        return !!id && read().some((x) => x && (x.id === id || sameGifLoose(x, g)));
      },
      toggle: (g) => {
        const list = read();
        const id = String(g?.id || g?.original?.url || g?.url || '');
        if (!id) return false;
        const idx = list.findIndex((x) => x && (x.id === id || sameGifLoose(x, g)));
        let saved;
        if (idx >= 0) {
          for (let i = list.length - 1; i >= 0; i--) if (list[i] && (list[i].id === id || sameGifLoose(list[i], g))) list.splice(i, 1);
          saved = false;
        }
        else { list.unshift({ ...g, id, savedAt: Date.now() }); saved = true; }
        write(list);
        return saved;
      },
      sync: (cb) => {
        try {
          chrome?.storage?.local?.get?.(UGIF_SAVED_KEY, (res) => {
            if (Array.isArray(res?.[UGIF_SAVED_KEY])) cb?.(res[UGIF_SAVED_KEY]);
          });
        } catch { /* ignore */ }
      },
    };
  }
  const savedGifStore = () => globalThis.XClipSavedGifs || fallbackSavedStore();

  function canonicalGifId(url, poster) {
    const mVid = String(url || '').match(/\/tweet_video\/([^/?#]+?)(?:\.[a-z0-9]+)?(?:[?#]|$)/i);
    if (mVid) return 'x_gif_' + mVid[1];
    const mThumb = String(poster || '').match(/\/tweet_video_thumb\/([^/?#]+?)(?:\.[a-z0-9]+)?(?:[?#]|$)/i);
    if (mThumb) return 'x_gif_' + mThumb[1];
    const clean = String(url || poster || '').split('#')[0].split('?')[0];
    return clean ? 'gif_' + clean : '';
  }

  function containerHasGifBadge(root) {
    if (!root) return false;
    if (root.querySelector('.xc-media-badge, .xc-badge')) {
      for (const b of root.querySelectorAll('.xc-media-badge, .xc-badge')) {
        if ((b.textContent || '').trim().toUpperCase() === 'GIF') return true;
      }
    }
    for (const el of root.querySelectorAll('span, div')) {
      if (el.childElementCount > 0) continue;
      if ((el.textContent || '').trim() === 'GIF') return true;
    }
    const al = root.getAttribute?.('aria-label') || '';
    if (/\bGIF\b/i.test(al)) return true;
    return false;
  }

  function isPostedGifVideo(video) {
    if (!video || video.closest('.xcc-gif, .xcc-gif-cell, .xcc-media-item, .xcc-emoji')) return false;
    const src = video.currentSrc || video.getAttribute('src') || video.querySelector('source')?.getAttribute('src') || '';
    const poster = video.getAttribute('poster') || '';
    if (/\/tweet_video\//i.test(src) || /\/tweet_video_thumb\//i.test(poster)) return true;
    const al = video.getAttribute('aria-label') || '';
    if (/\bGIF\b/i.test(al)) return true;
    const host = video.closest('.xc-media-item, [data-testid="videoPlayer"], [data-testid="videoComponent"], [data-testid="tweetPhoto"]');
    if (host && containerHasGifBadge(host)) return true;
    return false;
  }

  function isPostedGifImg(img) {
    if (!img || img.closest('.xcc-gif, .xcc-gif-cell, .xcc-media-item, .xcc-emoji, [data-testid="Tweet-User-Avatar"]')) return false;
    const src = img.currentSrc || img.getAttribute('src') || '';
    if (!src) return false;
    const matchesGifHost = /(?:media|c)\.tenor\.com|giphy\.com|\.gif(?:[?#]|$)/i.test(src);
    if (!matchesGifHost) return false;
    const w = img.naturalWidth || img.clientWidth || 0;
    const h = img.naturalHeight || img.clientHeight || 0;
    if ((w > 0 && w < 60) || (h > 0 && h < 40)) return false;
    return true;
  }

  function extractGifRecord(mediaEl, host) {
    const isVid = mediaEl.tagName === 'VIDEO';
    const rawUrl = isVid
      ? (mediaEl.currentSrc || mediaEl.getAttribute('src') || mediaEl.querySelector('source')?.getAttribute('src') || '')
      : (mediaEl.currentSrc || mediaEl.getAttribute('src') || '');
    const poster = isVid
      ? (mediaEl.getAttribute('poster') || host.querySelector('img[src*="tweet_video_thumb"]')?.getAttribute('src') || '')
      : rawUrl;
    const url = rawUrl || poster;
    if (!url) return null;
    const id = canonicalGifId(rawUrl, poster);
    if (!id) return null;
    const rect = mediaEl.getBoundingClientRect();
    const width = Math.max(1, Math.round((isVid ? mediaEl.videoWidth : mediaEl.naturalWidth) || rect.width || 240));
    const height = Math.max(1, Math.round((isVid ? mediaEl.videoHeight : mediaEl.naturalHeight) || rect.height || 180));
    const rawAlt = (mediaEl.getAttribute('aria-label') || mediaEl.getAttribute('alt') || '').trim();
    const title = (rawAlt && !/^embedded video$/i.test(rawAlt)) ? rawAlt : 'GIF';
    const still = poster || url;
    return {
      id,
      title,
      altText: title,
      url,
      mp4Url: isVid ? rawUrl : '',
      thumbUrl: url,
      stillUrl: still,
      width,
      height,
      original: { url, still, width, height },
      preview: { url, still, width, height },
      thumbs: [{ url, still, width, height }],
      foundMediaOrigin: { id, provider: 'x' },
      provider: { name: 'x', displayName: 'X' },
    };
  }

  function applyStarState(btn, saved) {
    const tip = saved ? 'Remove from Favorites' : 'Add to Favorites';
    btn.classList.toggle('xcc-saved', !!saved);
    btn.setAttribute('aria-pressed', String(!!saved));
    btn.setAttribute('aria-label', tip);
    btn.setAttribute('data-tip', tip);
    btn.title = tip;
  }

  function ensureGifStar(host, record) {
    if (!host || !record?.id) return;
    host.classList.add('xcc-ugif-host');
    let btn = null;
    for (const child of host.children) {
      if (child.classList?.contains('xcc-ugif-star')) { btn = child; break; }
    }
    const storeApi = savedGifStore();
    // v1.4.64: tiles inside the native "Saved" tab come from the saved list, so they are always saved.
    const inSavedPane = !!host.closest?.('.xcc-xgif-saved-pane');
    const saved = inSavedPane || storeApi.isSaved(record);
    if (btn) {
      btn._xclipGif = record;
      btn.dataset.gifId = record.id;
      applyStarState(btn, saved);
      return;
    }
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'xcc-ugif-star';
    btn.dataset.gifId = record.id;
    btn._xclipGif = record;
    btn.innerHTML = UGIF_STAR_SVG;
    applyStarState(btn, saved);
    const blockNav = (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    };
    btn.addEventListener('pointerdown', blockNav, true);
    btn.addEventListener('mousedown', blockNav, true);
    btn.addEventListener('click', (e) => {
      blockNav(e);
      const rec = btn._xclipGif;
      if (!rec) return;
      const api = savedGifStore();
      let nowSaved;
      if (btn.closest('.xcc-xgif-saved-pane')) {
        // Saved tab: clicking the star always removes this GIF (and any duplicate copies).
        if (api.remove) api.remove(rec);
        else if (api.isSaved(rec)) api.toggle(rec);
        nowSaved = false;
        btn.closest('.xcc-xgif-saved-tile')?.remove();
      } else if (!api.isSaved(rec)) {
        nowSaved = api.toggle(rec);
      } else {
        // Already saved (maybe stored under another id/URL form): unsave, never add a duplicate.
        if (api.remove) api.remove(rec); else api.toggle(rec);
        nowSaved = false;
      }
      applyStarState(btn, nowSaved);
      syncAllUniversalGifStars();
    }, true);
    host.append(btn);
  }

  function syncAllUniversalGifStars() {
    const storeApi = savedGifStore();
    for (const btn of document.querySelectorAll('.xcc-ugif-star')) {
      if (btn.closest('.xcc-xgif-saved-pane')) { applyStarState(btn, true); continue; }
      const rec = btn._xclipGif || (btn.dataset.gifId ? { id: btn.dataset.gifId } : null);
      if (!rec) continue;
      applyStarState(btn, storeApi.isSaved(rec));
    }
  }

  function scanPostedGifs() {
    const handledHosts = new Set();
    for (const v of document.querySelectorAll('video')) {
      if (!isPostedGifVideo(v)) continue;
      const host = v.closest('.xc-media-item')
        || v.closest('[data-testid="videoPlayer"]')
        || v.closest('[data-testid="videoComponent"]')
        || v.closest('[data-testid="tweetPhoto"]')
        || v.parentElement;
      if (!host || handledHosts.has(host)) continue;
      const rec = extractGifRecord(v, host);
      if (!rec) continue;
      handledHosts.add(host);
      ensureGifStar(host, rec);
    }
    for (const img of document.querySelectorAll('img[src]')) {
      if (!isPostedGifImg(img)) continue;
      const host = img.closest('.xc-media-item, [data-testid="tweetPhoto"]') || img.parentElement;
      if (!host || handledHosts.has(host) || host.querySelector('video')) continue;
      const rec = extractGifRecord(img, host);
      if (!rec) continue;
      handledHosts.add(host);
      ensureGifStar(host, rec);
    }
  }

  // ---------- Native X GIF Picker: "Search GIFs | Saved" tab + Favorite stars ----------
  let lastNativeComposerRoot = null;
  function recordNativeComposer(target) {
    if (!target || !target.closest || target.closest('#xc-root, .xcc-gif-layer')) return;
    const composer = target.closest('[data-testid="tweetTextarea_0_label"], [data-testid="toolBar"], form')
      || target.closest('div:has([data-testid="tweetTextarea_0"])');
    if (composer) lastNativeComposerRoot = composer;
  }
  document.addEventListener('focusin', (e) => recordNativeComposer(e.target), true);
  document.addEventListener('pointerdown', (e) => recordNativeComposer(e.target), true);

  function isLightBackground(el) {
    let cur = el;
    while (cur && cur !== document.documentElement) {
      const bg = getComputedStyle(cur).backgroundColor;
      const m = bg && bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      if (m && (m[4] === undefined || parseFloat(m[4]) > 0.2)) {
        const lum = (Number(m[1]) * 299 + Number(m[2]) * 587 + Number(m[3]) * 114) / 1000;
        return lum > 150;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function findNativeGifInput(dialog) {
    return dialog.querySelector(
      '[data-testid="gifSearchInput"], input[placeholder*="Search for GIFs" i], input[aria-label*="Search for GIFs" i], input[placeholder*="Search GIFs" i]'
    );
  }

  function findNativeComposerFileInput() {
    const roots = [];
    if (lastNativeComposerRoot && lastNativeComposerRoot.isConnected) {
      roots.push(lastNativeComposerRoot);
      if (lastNativeComposerRoot.parentElement) roots.push(lastNativeComposerRoot.parentElement);
      if (lastNativeComposerRoot.parentElement?.parentElement) roots.push(lastNativeComposerRoot.parentElement.parentElement);
    }
    roots.push(document);
    for (const r of roots) {
      const inputs = r.querySelectorAll('input[type="file"][data-testid="fileInput"], input[type="file"][accept*="image/gif"], input[type="file"][accept*="image/*"]');
      for (const inp of inputs) {
        if (inp.closest('#xc-root, .xcc-gif-layer')) continue;
        return inp;
      }
    }
    return null;
  }

  function findNativeComposerTextarea() {
    const roots = [];
    if (lastNativeComposerRoot && lastNativeComposerRoot.isConnected) roots.push(lastNativeComposerRoot);
    roots.push(document);
    for (const r of roots) {
      const ed = r.querySelector('[data-testid="tweetTextarea_0"][contenteditable="true"], [data-testid="tweetTextarea_0"]');
      if (ed && !ed.closest('#xc-root, .xcc-gif-layer')) return ed;
    }
    return null;
  }

  async function attachSavedGifToNativeComposer(gif, dialog, statusEl) {
    const mediaUrl = gif.original?.url || gif.url || gif.mp4Url || gif.thumbUrl || gif.stillUrl || '';
    if (!mediaUrl) return false;
    if (statusEl) { statusEl.hidden = false; statusEl.textContent = 'Attaching GIF...'; }
    try {
      let blob = null;
      const tryUrls = [mediaUrl, gif.thumbUrl, gif.stillUrl].filter((u, i, a) => u && a.indexOf(u) === i);
      for (const u of tryUrls) {
        try {
          const resp = await fetch(u, { credentials: 'omit' });
          if (resp.ok) { blob = await resp.blob(); break; }
        } catch { /* try next URL */ }
      }
      if (!blob) throw new Error('Could not load GIF');
      const isVid = /video\//i.test(blob.type) || /\.(mp4|webm|m4v)(?:[?#]|$)/i.test(mediaUrl) || /\/tweet_video\//i.test(mediaUrl);
      const mime = blob.type && (blob.type.startsWith('image/') || blob.type.startsWith('video/'))
        ? blob.type
        : (isVid ? 'video/mp4' : 'image/gif');
      const ext = mime === 'video/mp4' ? 'mp4' : mime === 'video/webm' ? 'webm' : mime === 'image/png' ? 'png' : mime === 'image/jpeg' ? 'jpg' : 'gif';
      const file = new File([blob], 'xclip-saved.' + ext, { type: mime });
      const dt = new DataTransfer();
      dt.items.add(file);

      let attached = false;
      const fileInput = findNativeComposerFileInput();
      if (fileInput) {
        try {
          Object.defineProperty(fileInput, 'files', { value: dt.files, configurable: true });
        } catch {
          try { fileInput.files = dt.files; } catch { /* ignore */ }
        }
        fileInput.dispatchEvent(new Event('input', { bubbles: true }));
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
        attached = true;
      } else {
        const ta = findNativeComposerTextarea();
        if (ta) {
          ta.focus();
          const pasteEvt = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt });
          ta.dispatchEvent(pasteEvt);
          attached = true;
        }
      }

      if (attached && dialog && dialog.isConnected) {
        const closeBtn = dialog.querySelector('[data-testid="app-bar-close"], button[aria-label="Close"], button[aria-label="Back"]');
        if (closeBtn) closeBtn.click();
        else dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      }
      if (statusEl) statusEl.hidden = true;
      return attached;
    } catch {
      if (statusEl) {
        statusEl.hidden = false;
        statusEl.textContent = 'Could not attach GIF — try another saved GIF.';
      }
      return false;
    }
  }

  function renderNativeSavedGrid(pane, dialog) {
    const grid = pane.querySelector('.xcc-xgif-saved-grid');
    const searchInput = pane.querySelector('.xcc-xgif-saved-input');
    const statusEl = pane.querySelector('.xcc-xgif-status');
    if (!grid) return;
    const all = savedGifStore().getAll?.() || [];
    const q = (searchInput?.value || '').trim().toLowerCase();
    const list = q
      ? all.filter((g) => String(g.title || g.altText || '').toLowerCase().includes(q))
      : all;
    grid?.replaceChildren();
    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'xcc-xgif-saved-empty';
      empty.textContent = all.length
        ? 'No saved GIFs match your search.'
        : 'No saved GIFs yet. Click the ★ star on any GIF to save it here.';
      grid.append(empty);
      return;
    }
    const frag = document.createDocumentFragment();
    for (const gif of list) {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'xcc-xgif-saved-tile xcc-ugif-host';
      tile.dataset.gifId = gif.id;
      tile.setAttribute('aria-label', gif.title || gif.altText || 'Saved GIF');
      const mediaUrl = gif.preview?.url || gif.original?.url || gif.url || gif.mp4Url || gif.thumbUrl || '';
      const stillUrl = gif.stillUrl || gif.original?.still || gif.preview?.still || '';
      const isVid = /\.(mp4|webm|m4v)(?:[?#]|$)/i.test(mediaUrl) || /\/tweet_video\//i.test(mediaUrl);
      if (isVid) {
        const v = document.createElement('video');
        v.src = mediaUrl;
        if (stillUrl && stillUrl !== mediaUrl) v.poster = stillUrl;
        v.autoplay = true; v.loop = true; v.muted = true; v.playsInline = true;
        tile.append(v);
      } else {
        const img = document.createElement('img');
        img.src = mediaUrl || stillUrl;
        img.alt = gif.title || gif.altText || 'GIF';
        img.loading = 'lazy';
        tile.append(img);
      }
      tile.addEventListener('click', (e) => {
        if (e.target.closest?.('.xcc-ugif-star')) return;
        e.preventDefault();
        e.stopPropagation();
        attachSavedGifToNativeComposer(gif, dialog, statusEl);
      });
      ensureGifStar(tile, gif);
      frag.append(tile);
    }
    grid.append(frag);
  }

  function scanNativeGifDialogResults(dialog) {
    const candidates = dialog.querySelectorAll('[data-testid="gifSearchGifImage"], button img, [role="button"] img, button video, [role="button"] video');
    const seen = new Set();
    for (const el of candidates) {
      if (el.closest('.xcc-xgif-saved-pane, .xcc-xgif-tabs')) continue;
      const media = (el.tagName === 'IMG' || el.tagName === 'VIDEO') ? el : el.querySelector('video, img');
      if (!media) continue;
      const src = media.currentSrc || media.getAttribute('src') || media.querySelector?.('source')?.getAttribute('src') || '';
      if (!src) continue;
      if (!/(?:tenor\.com|giphy\.com|twimg\.com\/tweet_video|media\.tenor\.com|\.(?:gif|mp4|webp)(?:[?#]|$))/i.test(src)) continue;
      const host = media.closest('[data-testid="gifSearchGifImage"], button, [role="button"]') || media.parentElement;
      if (!host || seen.has(host) || host.closest('.xcc-xgif-saved-pane, .xcc-xgif-tabs')) continue;
      const rect = host.getBoundingClientRect();
      if ((rect.width > 0 && rect.width < 48) || (rect.height > 0 && rect.height < 48)) continue;
      const rec = extractGifRecord(media, host);
      if (!rec) continue;
      seen.add(host);
      ensureGifStar(host, rec);
    }
  }

  function childOf(container, el) {
    let cur = el;
    while (cur && cur.parentElement && cur.parentElement !== container) cur = cur.parentElement;
    return cur && cur.parentElement === container ? cur : null;
  }

  function findNativeGifTitle(dialog, searchInput) {
    const cands = dialog.querySelectorAll('h1, h2, h3, [role="heading"], span, div');
    for (const el of cands) {
      if (el === searchInput || el.contains(searchInput) || el.closest('label, button, [role="button"]')) continue;
      if ((el.textContent || '').trim() !== 'Search GIFs') continue;
      // deepest element holding exactly the title text
      if ([...el.children].some((c) => (c.textContent || '').trim() === 'Search GIFs')) continue;
      const r = el.getBoundingClientRect();
      const ir = searchInput.getBoundingClientRect();
      if (r.height > 0 && ir.height > 0 && r.bottom > ir.top + 2) continue; // must sit above the input
      return el;
    }
    return null;
  }

  function enhanceNativeGifDialog(dialog) {
    if (!dialog || dialog.closest('#xc-root, .xcc-gif-layer')) return;
    const searchInput = findNativeGifInput(dialog);
    if (!searchInput) return;

    if (!dialog.dataset.xclipGifEnhanced) {
      dialog.dataset.xclipGifEnhanced = '1';
      const light = isLightBackground(dialog);

      let headerEl = searchInput.parentElement;
      while (headerEl && headerEl.parentElement && headerEl.parentElement !== dialog) {
        const parent = headerEl.parentElement;
        if (parent.children.length >= 2 && parent.contains(searchInput)) {
          const hasSiblingContent = [...parent.children].some((ch) => ch !== headerEl && ch.offsetHeight >= 80);
          if (hasSiblingContent) break;
        }
        headerEl = parent;
      }
      const container = headerEl?.parentElement || dialog;

      // v1.4.64: put "| Saved" inline in the native top header row beside X's own "Search GIFs" title
      // (like XClips' GIF modal), instead of a separate tab strip under the search input.
      const titleEl = findNativeGifTitle(dialog, searchInput);
      const tabs = document.createElement('div');
      tabs.className = 'xcc-xgif-tabs' + (titleEl ? ' xcc-xgif-inline' : '') + (light ? ' xcc-xgif-light' : '');
      tabs.setAttribute('role', 'tablist');

      let tabSearch;
      if (titleEl) {
        tabSearch = titleEl;
        titleEl.classList.add('xcc-xgif-native-title', 'xcc-on');
        titleEl.dataset.xgifTab = 'search';
        titleEl.setAttribute('role', 'tab');
        titleEl.setAttribute('aria-selected', 'true');
        try {
          const cs = getComputedStyle(titleEl);
          tabs.style.fontSize = cs.fontSize;
          tabs.style.lineHeight = cs.lineHeight;
        } catch { /* ignore */ }
      } else {
        tabSearch = document.createElement('button');
        tabSearch.type = 'button';
        tabSearch.className = 'xcc-xgif-tab xcc-on';
        tabSearch.dataset.xgifTab = 'search';
        tabSearch.setAttribute('role', 'tab');
        tabSearch.setAttribute('aria-selected', 'true');
        tabSearch.textContent = 'Search GIFs';
      }

      const sep = document.createElement('span');
      sep.className = 'xcc-xgif-sep';
      sep.setAttribute('aria-hidden', 'true');
      sep.textContent = '|';

      const tabSaved = document.createElement('button');
      tabSaved.type = 'button';
      tabSaved.className = 'xcc-xgif-tab';
      tabSaved.dataset.xgifTab = 'saved';
      tabSaved.setAttribute('role', 'tab');
      tabSaved.setAttribute('aria-selected', 'false');
      tabSaved.textContent = 'Saved';

      if (titleEl) tabs.append(sep, tabSaved);
      else tabs.append(tabSearch, sep, tabSaved);

      const savedPane = document.createElement('div');
      savedPane.className = 'xcc-xgif-saved-pane' + (light ? ' xcc-xgif-light' : '');
      savedPane.hidden = true;
      savedPane.innerHTML =
        '<div class="xcc-xgif-saved-bar"><input type="text" class="xcc-xgif-saved-input" placeholder="Search saved GIFs..." aria-label="Search saved GIFs" autocomplete="off"></div>'
        + '<div class="xcc-xgif-status" hidden></div>'
        + '<div class="xcc-xgif-saved-grid"></div>';

      const savedSearchInput = savedPane.querySelector('.xcc-xgif-saved-input');
      savedSearchInput.addEventListener('input', () => renderNativeSavedGrid(savedPane, dialog));
      savedSearchInput.addEventListener('keydown', (e) => e.stopPropagation());

      // Native pieces to hide while the Saved tab is open: the search input block and everything below it,
      // but never the header row that holds the title.
      const titleRow = titleEl ? childOf(container, titleEl) : null;
      const nativeHide = [];
      if (titleEl) {
        titleEl.insertAdjacentElement('afterend', tabs);
        const titleDirectParent = titleEl.parentElement;
        if (titleDirectParent && titleDirectParent !== container) {
          titleDirectParent.classList.add('xcc-xgif-titlerow');
        } else if (titleRow && titleRow !== titleEl) {
          titleRow.classList.add('xcc-xgif-titlerow');
        }
        const inputBlock = childOf(container, searchInput);
        for (const child of container.children) {
          if (child === titleRow || child === savedPane || child === tabs) continue;
          if (child.contains(titleEl)) continue;
          nativeHide.push(child);
        }
        // Input lives inside the sticky header wrapper alongside the title row (x-web Tailwind modal): hide just the input's own block.
        if (inputBlock && inputBlock.contains(titleEl)) {
          let ib = searchInput.parentElement;
          while (ib && ib.parentElement && !ib.parentElement.contains(titleEl)) ib = ib.parentElement;
          if (ib && !ib.contains(titleEl)) nativeHide.push(ib);
        }
        const anchor = inputBlock && inputBlock.parentElement === container ? inputBlock : headerEl;
        if (anchor && anchor.parentElement === container) anchor.insertAdjacentElement('afterend', savedPane);
        else container.append(savedPane);
      } else if (headerEl && headerEl.parentElement === container) {
        // No native title found: fall back to a tab strip placed ABOVE the search input block.
        headerEl.insertAdjacentElement('beforebegin', tabs);
        headerEl.insertAdjacentElement('afterend', savedPane);
      } else {
        dialog.prepend(tabs);
        tabs.insertAdjacentElement('afterend', savedPane);
      }

      const setActiveTab = (mode) => {
        const isSaved = mode === 'saved';
        tabSearch.classList.toggle('xcc-on', !isSaved);
        tabSearch.setAttribute('aria-selected', String(!isSaved));
        tabSaved.classList.toggle('xcc-on', isSaved);
        tabSaved.setAttribute('aria-selected', String(isSaved));
        savedPane.hidden = !isSaved;
        if (titleEl) {
          for (const child of nativeHide) child.classList.toggle('xcc-xgif-native-hidden', isSaved);
        } else {
          for (const child of container.children) {
            if (child === headerEl || child === tabs || child === savedPane) continue;
            child.classList.toggle('xcc-xgif-native-hidden', isSaved);
          }
          if (headerEl && headerEl !== container && !headerEl.contains(tabs)) headerEl.classList.toggle('xcc-xgif-native-hidden', isSaved);
        }
        if (isSaved) {
          renderNativeSavedGrid(savedPane, dialog);
          savedSearchInput.focus();
        }
      };

      tabSearch.addEventListener('click', (e) => { if (titleEl) e.stopPropagation(); else e.preventDefault(); e.stopPropagation(); setActiveTab('search'); });
      if (titleEl) titleEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActiveTab('search'); } });
      if (titleEl && !titleEl.hasAttribute('tabindex')) titleEl.setAttribute('tabindex', '0');
      tabSaved.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); setActiveTab('saved'); });
      dialog._xclipRefreshSaved = () => {
        if (!savedPane.hidden) renderNativeSavedGrid(savedPane, dialog);
        else {
          const cnt = (savedGifStore().getAll?.() || []).length;
          if (typeof countSpan !== 'undefined' && countSpan) countSpan.textContent = cnt ? ('(' + cnt + ')') : '';
        }
      };
    }

    scanNativeGifDialogResults(dialog);
  }

  function scanNativeGifDialogs() {
    for (const dlg of document.querySelectorAll('[role="dialog"]')) {
      if (dlg.closest('#xc-root, .xcc-gif-layer')) continue;
      enhanceNativeGifDialog(dlg);
    }
  }

  function refreshOpenNativeGifDialogs() {
    for (const dlg of document.querySelectorAll('[role="dialog"][data-xclip-gif-enhanced="1"]')) {
      try { dlg._xclipRefreshSaved?.(); } catch { /* ignore */ }
    }
  }

  window.addEventListener('xclips:saved-gifs-changed', () => {
    syncAllUniversalGifStars();
    refreshOpenNativeGifDialogs();
  });
  try {
    savedGifStore().sync?.(() => {
      syncAllUniversalGifStars();
      refreshOpenNativeGifDialogs();
    });
  } catch { /* ignore */ }

  function scan() {
    for (const article of document.querySelectorAll(ARTICLE_SEL)) attachToArticle(article);
    scanPostedGifs();
    scanNativeGifDialogs();
  }

  let rafId = 0;
  let timerId = 0;
  function scheduleScan() {
    if (rafId || timerId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      timerId = setTimeout(() => {
        timerId = 0;
        scan();
      }, 120);
    });
  }

  const observer = new MutationObserver((records) => {
    if (records.every((r) => r.target && r.target.closest && r.target.closest('.xcc-composer'))) return;
    scheduleScan();
  });
  observer.observe(document.body, { subtree: true, childList: true });
  scan();

  // Hovering the floating XClip launcher pre-warms API + first video batch before click.
  let lastPrewarmAt = 0;
  document.addEventListener('pointerenter', (e) => {
    const target = e.target;
    if (!target || !target.closest) return;
    if (!target.closest('#xclip-launcher, .xclip-launcher, [data-xclip-launcher]')) return;
    if (getPlayer()?.isOpen?.()) return;
    const now = Date.now();
    if (now - lastPrewarmAt < 4000) return;
    lastPrewarmAt = now;
    const best = findBestPageSeed();
    try { globalThis.XClipFeed?.prewarm?.(best || null); } catch { /* ignore */ }
  }, true);

  // Toolbar icon / Alt+Shift+V: open the feed from the post in the address bar,
  // or from the video post closest to the middle of the screen (with off-center & passive pool fallback).
  function launchFromViewport() {
    if (getPlayer().isOpen()) return;
    const best = findBestPageSeed();
    if (best) getPlayer().open(best);
    else getPlayer().open({ id: '', handle: '', source: 'launcher' });
  }

  // Refresh persistence: a reload (or a #xclip=… link) reopens XClip on the same post.
  globalThis.XClipState?.restore(async (s) => {
    if (!getPlayer().isOpen()) getPlayer().open({ id: s.postId, handle: s.handle || '', source: 'restore' });
  });

  // Floating XClip button above X's own Grok button (bottom-right).
  globalThis.XClipLauncher?.init({
    onOpen: () => {
      if (getPlayer().isOpen()) return;
      const s = globalThis.XClipState?.peek();
      if (s?.postId) getPlayer().open({ id: s.postId, handle: s.handle || '', source: 'launcher' });
      else launchFromViewport();
    },
    hiddenWhen: () => getPlayer().isOpen(),
    tooltip: 'XCLIPS',
  });

  // Perf: get XClip's API (page shell, signer, GraphQL ops) ready once the tab is idle and visible,
  // so the first open doesn't wait on it.
  function warmApi() {
    if (document.visibilityState !== 'visible') {
      document.addEventListener('visibilitychange', warmApi, { once: true });
      return;
    }
    const run = () => { try { globalThis.XC_API?.warm?.(); } catch { /* ignore */ } };
    if (globalThis.requestIdleCallback) requestIdleCallback(run, { timeout: 3000 });
    else setTimeout(run, 1500);
  }
  warmApi();

  // Passive XChat encrypted group name & avatar cache (e.g. "Build & Bot Ambassadors")
  const XCHAT_GROUP_CACHE_KEY = 'xc_xchat_group_cache';
  const XCHAT_GROUP_SEL = '[data-testid^="dm-conversation-item-g"], [data-testid^="dm-conversation-item-"][data-testid*="g"]';
  let xchatScanTimer = 0;

  function rasterizeGroupAvatar(img) {
    if (!img) return '';
    const src = String(img.getAttribute('src') || img.currentSrc || '').trim();
    if (!src) return '';
    if (src.startsWith('data:image/')) return src;
    try {
      const nw = img.naturalWidth || img.width || 0;
      const nh = img.naturalHeight || img.height || 0;
      if (nw > 0 && nh > 0) {
        const size = 72;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const side = Math.min(nw, nh);
          const sx = Math.max(0, (nw - side) / 2);
          const sy = Math.max(0, (nh - side) / 2);
          ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
          try {
            const webp = canvas.toDataURL('image/webp', 0.82);
            if (webp && webp.startsWith('data:image/webp')) return webp;
          } catch { /* fallback to png */ }
          const png = canvas.toDataURL('image/png');
          if (png && png.startsWith('data:image/')) return png;
        }
      }
    } catch { /* tainted canvas -> fallback below */ }
    if (/^https?:\/\//i.test(src) && !/\/encrypted|e2ee/i.test(src)) return src;
    return '';
  }

  const XCHAT_NAME_SKIP = /^(pinned|you|draft|typing…?|typing\.\.\.|muted|photo|video|gif|sent|seen|delivered|attachment|voice message|active now)$/i;
  function plausibleGroupName(txt) {
    const t = String(txt || '').trim();
    if (!t || t.length < 2 || t.length > 90) return false;
    if (t.startsWith('@')) return false;
    if (/^\d+[smhdw]$|^yesterday$|^today$|^now$|^\d+$/i.test(t)) return false;
    if (/^\d{1,2}:\d{2}(\s?[ap]m)?$/i.test(t)) return false;
    if (XCHAT_NAME_SKIP.test(t)) return false;
    if (/^[A-Za-z0-9+\/_=-]{24,}$/.test(t) && !/\s/.test(t)) return false;
    return true;
  }

  function extractXChatGroupName(row) {
    if (!row) return '';
    // v1.4.58: prefer explicit labels, then any leaf text (span / div / p), skipping badges & previews.
    for (const attr of ['aria-label', 'title']) {
      const v = String(row.getAttribute?.(attr) || '').trim();
      if (plausibleGroupName(v) && !/,/.test(v)) return v;
    }
    const candidates = row.querySelectorAll('span, div, p, h1, h2, h3, strong, b, [dir="auto"], [dir="ltr"], [dir="rtl"]');
    for (const el of candidates) {
      if (el.childElementCount > 0) continue;
      const txt = String(el.textContent || '').trim();
      if (!plausibleGroupName(txt)) continue;
      // Skip the message preview line (usually the second line, often prefixed with "You:").
      if (/^you:\s/i.test(txt)) continue;
      return txt;
    }
    const desc = String(row.getAttribute?.('aria-description') || '').split(/[,.]\s|\n/)[0].trim();
    if (plausibleGroupName(desc)) return desc;
    return '';
  }

  // v1.4.58: blob:/undecodable avatars -> fetch the bytes and store a data: URL so Share can show them later.
  const xchatAvatarData = new Map(); // src -> dataURL (or '' while pending/failed)
  const xchatAvatarPending = new Set();
  function blobAvatarDataUrl(img) {
    const src = String(img?.getAttribute?.('src') || img?.currentSrc || '').trim();
    if (!/^(blob:|https?:)/i.test(src)) return '';
    if (xchatAvatarData.get(src)) return xchatAvatarData.get(src);
    if (!xchatAvatarPending.has(src) && typeof fetch === 'function') {
      xchatAvatarPending.add(src);
      fetch(src).then((r) => r.blob()).then((b) => new Promise((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(String(fr.result || ''));
        fr.onerror = rej;
        fr.readAsDataURL(b);
      })).then((d) => {
        if (d.startsWith('data:image/')) { xchatAvatarData.set(src, d); scheduleXChatGroupScan(); }
      }).catch(() => { /* ignore */ });
    }
    return '';
  }

  function readXChatGroupCacheLocal() {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (val) => {
        if (settled) return;
        settled = true;
        resolve(val && typeof val === 'object' ? val : {});
      };
      try {
        const st = globalThis.chrome?.storage?.local;
        if (!st?.get) return finish({});
        const ret = st.get(XCHAT_GROUP_CACHE_KEY, (res) => finish(res && res[XCHAT_GROUP_CACHE_KEY]));
        if (ret && typeof ret.then === 'function') {
          ret.then((res) => finish(res && res[XCHAT_GROUP_CACHE_KEY]), () => finish({}));
        }
        setTimeout(() => finish({}), 500);
      } catch { finish({}); }
    });
  }

  function writeXChatGroupCacheLocal(map) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => { if (!settled) { settled = true; resolve(); } };
      try {
        const st = globalThis.chrome?.storage?.local;
        if (!st?.set) return finish();
        const ret = st.set({ [XCHAT_GROUP_CACHE_KEY]: map }, finish);
        if (ret && typeof ret.then === 'function') ret.then(finish, finish);
        setTimeout(finish, 500);
      } catch { finish(); }
    });
  }

  // v1.4.59: X Chat (x-web) renders its inbox inside an OPEN shadow root, so document.querySelectorAll
  // never saw the rows and nothing was ever cached. Search the document and every open shadow root.
  const xchatObservedRoots = new WeakSet();
  let xchatObs = null;
  function xchatAllRoots() {
    const roots = [document];
    const walk = (root) => {
      let all;
      try { all = root.querySelectorAll('*'); } catch { return; }
      for (const el of all) {
        if (el.shadowRoot && !roots.includes(el.shadowRoot)) { roots.push(el.shadowRoot); walk(el.shadowRoot); }
      }
    };
    walk(document);
    return roots;
  }
  function xchatGroupRows() {
    const out = [];
    for (const root of xchatAllRoots()) {
      try { for (const row of root.querySelectorAll(XCHAT_GROUP_SEL)) out.push(row); } catch { /* ignore */ }
    }
    return out;
  }
  function observeXChatRoots() {
    if (!xchatObs) return;
    for (const root of xchatAllRoots()) {
      if (root === document || xchatObservedRoots.has(root)) continue;
      xchatObservedRoots.add(root);
      try { xchatObs.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['src', 'data-testid', 'aria-description'] }); } catch { /* ignore */ }
    }
  }

  async function scanXChatGroupRows() {
    observeXChatRoots();
    const rows = xchatGroupRows();
    if (!rows.length) return {};
    const updates = {};
    const now = Date.now();
    for (const row of rows) {
      const tid = String(row.getAttribute('data-testid') || '');
      const m = tid.match(/^dm-conversation-item-(g?\d+)$/i);
      if (m && !/^g/i.test(m[1])) m[1] = 'g' + m[1];
      if (!m) continue;
      const gId = m[1];
      const bareId = gId.replace(/^g/i, '');
      const name = extractXChatGroupName(row);
      const img = row.querySelector('img[src]');
      if (img && !img.complete && !img.dataset.xcGroupHooked) {
        img.dataset.xcGroupHooked = '1';
        img.addEventListener('load', () => scheduleXChatGroupScan(), { once: true });
      }
      let avatar = '';
      // An avatar problem must never block saving the group name.
      try {
        avatar = rasterizeGroupAvatar(img);
        if (!avatar && img) avatar = blobAvatarDataUrl(img);
      } catch { avatar = ''; }
      // Member handles visible in the row ("@benln and @bergamota_mb") -> secondary match key.
      const handles = [...new Set((String(row.textContent || '').match(/@[A-Za-z0-9_]{1,20}/g) || []).map((h) => h.slice(1).toLowerCase()))].sort();
      if (!name && !avatar) continue;
      const entry = { name, avatar, updatedAt: now, handles };
      if (handles.length >= 1) updates['m:' + handles.join(',')] = entry;
      updates[gId] = entry;
      if (bareId && bareId !== gId) updates[bareId] = entry;
    }
    const keys = Object.keys(updates);
    if (!keys.length) return updates;
    const prev = await readXChatGroupCacheLocal();
    let changed = false;
    for (const k of keys) {
      const u = updates[k];
      const cur = prev[k] || {};
      const nextName = u.name || cur.name || '';
      const nextAvatar = u.avatar || cur.avatar || '';
      const nextHandles = (u.handles && u.handles.length) ? u.handles : (cur.handles || []);
      if (cur.name !== nextName || cur.avatar !== nextAvatar || JSON.stringify(cur.handles || []) !== JSON.stringify(nextHandles)) {
        prev[k] = { name: nextName, avatar: nextAvatar, updatedAt: u.updatedAt, handles: nextHandles };
        changed = true;
      }
    }
    if (changed) await writeXChatGroupCacheLocal(prev);
    return prev;
  }

  function scheduleXChatGroupScan() {
    if (xchatScanTimer) return;
    xchatScanTimer = setTimeout(() => {
      xchatScanTimer = 0;
      scanXChatGroupRows().catch(() => {});
    }, 250);
  }

  function initXChatGroupObserver() {
    try {
      xchatObs = new MutationObserver(() => { observeXChatRoots(); scheduleXChatGroupScan(); });
      if (document.body) xchatObs.observe(document.body, { childList: true, subtree: true });
      observeXChatRoots();
      scanXChatGroupRows().catch(() => {});
      // SPA navigation (X Chat is often reached from another x.com page without a reload).
      const onNav = () => { observeXChatRoots(); scheduleXChatGroupScan(); };
      window.addEventListener('popstate', onNav);
      for (const fn of ['pushState', 'replaceState']) {
        try {
          const orig = history[fn];
          if (typeof orig !== 'function' || orig.__xcXChat) continue;
          const wrapped = function (...args) { const r = orig.apply(this, args); try { onNav(); } catch { /* ignore */ } return r; };
          wrapped.__xcXChat = true;
          history[fn] = wrapped;
        } catch { /* ignore */ }
      }
      // Periodic safety net: catches anything observers miss (late shadow roots, lazy images, virtual lists).
      setInterval(() => {
        try {
          observeXChatRoots();
          if (location.pathname.startsWith('/i/chat') || xchatGroupRows().length) scanXChatGroupRows().catch(() => {});
        } catch { /* ignore */ }
      }, 2000);
    } catch { /* ignore */ }
  }
  initXChatGroupObserver();
  globalThis.__XC_SCAN_XCHAT_GROUPS = scanXChatGroupRows;

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'xc-open-from-page') launchFromViewport();
  });
})();
