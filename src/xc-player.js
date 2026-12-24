// XClips Clean-Room Full-Screen Video Feed Player
(() => {
  'use strict';

  // X's report page (report_story) answers HTTP 400 unless the URL carries source=reporttweet and
  // the reported user's id; /i/report/status/<id> redirects to /home when opened in a new tab.
  function reportPostUrl(tweetId, userId) {
    const q = new URLSearchParams({ source: 'reporttweet', reported_tweet_id: String(tweetId || '') });
    if (userId) q.set('reported_user_id', String(userId));
    q.set('client_location', 'tweet');
    q.set('initiated_in_app', '1');
    return 'https://x.com/i/safety/report_story?' + q.toString();
  }

  // X's native "Report Broadcast" opens the same status report flow with is_media=true.
  function reportBroadcastUrl(tweetId, userId) {
    const q = new URLSearchParams({ source: 'reporttweet', reported_tweet_id: String(tweetId || '') });
    if (userId) q.set('reported_user_id', String(userId));
    q.set('is_media', 'true');
    q.set('is_promoted', 'false');
    q.set('client_location', 'tweet');
    q.set('initiated_in_app', '1');
    return 'https://x.com/i/safety/report_story?' + q.toString();
  }


  const SPEED_MIN = 0.25;
  const SPEED_MAX = 2.0;
  const PREFS_KEY = 'xcPlayerPrefs:v2';

  function loadPlayerPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
      return {
        volume: typeof p.volume === 'number' ? Math.max(0, Math.min(1, p.volume)) : 1,
        muted: Boolean(p.muted),
        speed: typeof p.speed === 'number' ? Math.max(SPEED_MIN, Math.min(SPEED_MAX, p.speed)) : 1,
        autoplay: Boolean(p.autoplay),
        captions: Boolean(p.captions),
        quality: typeof p.quality === 'number' && p.quality >= 0 ? p.quality : 0,
      };
    } catch {
      return { volume: 1, muted: false, speed: 1, autoplay: false, captions: false, quality: 0 };
    }
  }

  function savePlayerPrefs(p) {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch { /* ignore */ }
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const s = Math.floor(sec);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }

  function formatSpeed(rate) {
    const rounded = Math.round(rate * 100) / 100;
    return (Number.isInteger(rounded) ? String(rounded) : String(rounded).replace(/0$/, '')) + 'x';
  }

  function variantLabel(variant, idx) {
    const url = String(variant?.url || '');
    const m = /[?&/](\d{3,4})x(\d{3,4})/.exec(url) || /(\d{3,4})p/.exec(url);
    if (m) {
      const h = m[2] ? Math.min(Number(m[1]), Number(m[2])) : Number(m[1]);
      if (h >= 1000) return '1080p';
      if (h >= 700) return '720p';
      if (h >= 460) return '480p';
      if (h >= 300) return '360p';
    }
    const br = Number(variant?.bitrate || 0);
    if (br >= 1800000) return '1080p';
    if (br >= 700000) return '720p';
    if (br >= 300000) return '480p';
    return idx === 0 ? 'HD' : 'SD';
  }

  function variantHeight(variant, idx) {
    if (typeof variant?.quality === 'number' && variant.quality > 0) return variant.quality;
    if (typeof variant?.height === 'number' && typeof variant?.width === 'number' && variant.height > 0 && variant.width > 0) {
      return Math.min(variant.width, variant.height);
    }
    const url = String(variant?.url || '');
    const m = /[?&/](\d{3,4})x(\d{3,4})/.exec(url) || /(\d{3,4})p/.exec(url);
    if (m) return m[2] ? Math.min(Number(m[1]), Number(m[2])) : Number(m[1]);
    const lbl = variantLabel(variant, idx);
    const n = parseInt(lbl, 10);
    return Number.isFinite(n) ? n : 0;
  }

  function pickVariantForQuality(variants, prefQ) {
    if (!Array.isArray(variants) || !variants.length) return { variant: null, idx: 0 };
    if (!prefQ || prefQ <= 0) return { variant: variants[0], idx: 0 };
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < variants.length; i++) {
      const h = variantHeight(variants[i], i);
      if (!h) continue;
      const diff = Math.abs(h - prefQ);
      if (diff < bestDiff) { bestDiff = diff; bestIdx = i; }
    }
    return { variant: variants[bestIdx], idx: bestIdx };
  }

  // X's API items (XC_API.tweet / feeds) and the page seed from content.js carry the author at the
  // top level (name / screenName / avatar / userId) and the video nested as
  //   video: { src, variants: [{ url, bitrate, ... }], poster, width, height, durationMs }   (API)
  //   video: { url, urls: [...], qualities: [...], poster, aspect }                          (page seed)
  // Flatten both (plus an already-flat item) into the shape the player renders.
  // v1.4.59b: every LIVE item must carry the real broadcast id (used by api.x.com/live-chat).
  function deriveLiveBroadcastId(raw) {
    if (!raw || typeof raw !== 'object') return '';
    const direct = String(raw.broadcastId || raw._liveMeta?.broadcastId || raw.broadcast_id || '').trim();
    if (direct) return direct;
    for (const u of [raw.shareUrl, raw.permalink, raw.url, raw.video?.url]) {
      const m = String(u || '').match(/\/i\/(?:broadcasts|live_video)\/([A-Za-z0-9]+)/);
      if (m) return m[1];
    }
    const id = String(raw.id || '');
    if (id.startsWith('live:')) return id.slice(5);
    return '';
  }

  function normalizeItem(raw) {
    if (!raw) return null;
    const vid = raw.video && typeof raw.video === 'object' && !(raw.video instanceof HTMLElement) ? raw.video : null;
    if (raw.isGif || vid?.isGif || raw.mediaType === 'animated_gif') return null;
    const asVariant = (v, i, quals) => (typeof v === 'string' ? { url: v, bitrate: 0 } : v);
    let variants = [];
    if (Array.isArray(raw.variants) && raw.variants.length) {
      variants = raw.variants.map(asVariant).filter((v) => v && v.url);
    }
    if (!variants.length && vid && Array.isArray(vid.variants) && vid.variants.length) {
      variants = vid.variants.map(asVariant).filter((v) => v && v.url);
    }
    if (!variants.length && vid && Array.isArray(vid.urls) && vid.urls.length) {
      variants = vid.urls.filter(Boolean).map((url, i) => ({ url, bitrate: 0, quality: vid.qualities?.[i] || 0 }));
    }
    const url = raw.url || vid?.src || vid?.url || variants[0]?.url || '';
    if (!variants.length && url) variants = [{ url, bitrate: 1500000 }];
    const aspect = Array.isArray(raw.aspectRatio) && raw.aspectRatio.length === 2
      ? raw.aspectRatio
      : (Array.isArray(vid?.aspect) && vid.aspect.length === 2
        ? vid.aspect
        : (vid?.width && vid?.height ? [vid.width, vid.height] : [9, 16]));
    const u = raw.user && typeof raw.user === 'object' ? raw.user : {};
    return {
      id: String(raw.id || ''),
      text: raw.text || '',
      createdAt: raw.createdAt || '',
      likes: Number(raw.likes || 0),
      replies: Number(raw.replies || 0),
      retweets: Number(raw.retweets || 0),
      quotes: Number(raw.quotes || 0),
      views: Number(raw.views || 0),
      liked: Boolean(raw.liked ?? raw.favorited),
      retweeted: Boolean(raw.retweeted),
      bookmarked: Boolean(raw.bookmarked),
      poster: raw.poster || vid?.poster || '',
      durationMs: Number(raw.durationMs || vid?.durationMs || 0),
      aspectRatio: aspect,
      isGif: Boolean(raw.isGif ?? vid?.isGif),
      isLive: Boolean(raw.isLive ?? vid?.isLive),
      broadcastId: deriveLiveBroadcastId(raw),
      tweetId: String(raw.tweetId || ''),
      liveState: String(raw.liveState || ''),
      watching: Number(raw.watching || 0) || 0,
      watched: Number(raw.watched || 0) || 0,
      mediaKey: raw.mediaKey || vid?.mediaKey || '',
      chatToken: String(raw.chatToken || ''),
      sessionId: String(raw.sessionId || ''),
      shareUrl: String(raw.shareUrl || ''),
      chatPermissionType: String(raw.chatPermissionType || ''),
      variants,
      url: url || variants[0]?.url || '',
      user: {
        id: String(u.id || raw.userId || ''),
        name: u.name || raw.name || u.screenName || raw.screenName || 'Creator',
        screenName: u.screenName || raw.screenName || raw.handle || '',
        avatar: u.avatar || raw.avatar || '',
        bio: u.bio || u.description || raw.bio || '',
        banner: u.banner || u.profile_banner_url || raw.banner || '',
        followers: Number(u.followers ?? u.followersCount ?? raw.followers ?? raw.followersCount ?? 0) || 0,
        followingCount: Number(u.followingCount ?? u.friendsCount ?? raw.followingCount ?? raw.friendsCount ?? 0) || 0,
        statsLoaded: Boolean(
          u.statsLoaded || raw.statsLoaded ||
          Number(u.followers ?? u.followersCount ?? raw.followers ?? raw.followersCount ?? 0) > 0 ||
          Number(u.followingCount ?? u.friendsCount ?? raw.followingCount ?? raw.friendsCount ?? 0) > 0
        ),
        protected: Boolean(u.protected ?? raw.protected),
        following: Boolean(u.following ?? raw.following),
        followedBy: Boolean(u.followedBy ?? raw.followedBy),
        blueVerified: Boolean(u.blueVerified ?? raw.blueVerified),
        verifiedType: u.verifiedType || raw.verifiedType || null,
        affiliateBadge: u.affiliateBadge || raw.affiliateBadge || '',
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Vertical Bare Slider (shared by Volume and Speed controls)
  // ---------------------------------------------------------------------------
  function buildHoverSlider({ min, max, step, getValue, onChange, ariaLabel }) {
    const pop = document.createElement('div');
    pop.className = 'xc-vslider-pop';
    pop.setAttribute('role', 'slider');
    pop.setAttribute('aria-label', ariaLabel);
    pop.setAttribute('aria-valuemin', String(min));
    pop.setAttribute('aria-valuemax', String(max));

    const track = document.createElement('div');
    track.className = 'xc-vslider-track';

    const fill = document.createElement('div');
    fill.className = 'xc-vslider-fill';

    const thumb = document.createElement('div');
    thumb.className = 'xc-vslider-thumb';

    track.append(fill, thumb);
    pop.appendChild(track);

    function render(val) {
      const pct = Math.max(0, Math.min(1, (val - min) / (max - min)));
      fill.style.height = (pct * 100).toFixed(2) + '%';
      thumb.style.bottom = (pct * 100).toFixed(2) + '%';
      pop.setAttribute('aria-valuenow', String(val));
    }

    function applyFromClientY(clientY) {
      const r = track.getBoundingClientRect();
      if (r.height <= 0) return;
      const ratio = Math.max(0, Math.min(1, (r.bottom - clientY) / r.height));
      let next = min + ratio * (max - min);
      if (step) next = Math.round(next / step) * step;
      next = Math.max(min, Math.min(max, next));
      render(next);
      onChange(next);
    }

    let dragging = false;
    pop.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dragging = true;
      pop.setPointerCapture(e.pointerId);
      applyFromClientY(e.clientY);
    });
    pop.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      applyFromClientY(e.clientY);
    });
    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      try { pop.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    pop.addEventListener('pointerup', endDrag);
    pop.addEventListener('pointercancel', endDrag);

    render(getValue());
    return { el: pop, sync: () => render(getValue()), isDragging: () => dragging };
  }

  function wireHoverZone(hostEl, sliderObj) {
    let hideTimer = 0;
    const show = () => {
      clearTimeout(hideTimer);
      sliderObj.sync();
      hostEl.classList.add('is-slider-open');
    };
    const scheduleHide = () => {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        if (!sliderObj.isDragging()) hostEl.classList.remove('is-slider-open');
      }, 140);
    };
    hostEl.addEventListener('pointerenter', show);
    hostEl.addEventListener('pointerleave', scheduleHide);
    sliderObj.el.addEventListener('pointerenter', show);
    sliderObj.el.addEventListener('pointerleave', scheduleHide);
  }

  // ---------------------------------------------------------------------------
  // Main Player Controller
  // ---------------------------------------------------------------------------
  let rootEl = null;
  let drawer = null;
  let items = [];
  let activeIndex = 0;
  let feedSource = null;
  let loadingMore = false;
  let commentsOpen = true;
  let liveMode = false;
  let savedRegularState = null;
  let activeHls = null;
  let liveLoadSeq = 0;
  let liveSkipStreak = 0;

  function isHlsUrl(url) {
    return /\.m3u8(\?|$)/i.test(String(url || ''));
  }

  const warmLivePool = new Map();
  let activeLiveUrl = '';
  let videoSwapHook = null; // (newVideoEl) => void, installed by buildShell (v1.4.66 zero-teardown promotion)

  // v1.4.66: warm <video> elements live in a hidden holder so the browser keeps decoding them.
  // Document that currently hosts the visible player <video> (PiP document while Document PiP is open).
  function playbackDocument() {
    try {
      if (pipWin && !pipWin.closed && pipWin.document) return pipWin.document;
    } catch { /* ignore */ }
    return document;
  }
  const warmLiveHolders = new WeakMap();
  function getWarmLiveHolder(doc = document) {
    let h = warmLiveHolders.get(doc);
    if (h && h.isConnected) return h;
    h = doc.createElement('div');
    h.id = 'xc-live-warm-holder';
    h.setAttribute('aria-hidden', 'true');
    // v1.4.67: keep the holder ON screen (tiny, near-transparent). Chromium marks offscreen/occluded
    // videos as hidden and stops decoding them, which left promoted streams frozen on their first frame.
    h.style.cssText = 'position:fixed;left:0;top:0;width:4px;height:4px;overflow:hidden;opacity:0.02;pointer-events:none;z-index:0;';
    (doc.body || doc.documentElement).appendChild(h);
    warmLiveHolders.set(doc, h);
    return h;
  }

  // Moving a <video> across documents resets its decoder (readyState -> 0 for a few hundred ms),
  // so warm videos are pre-moved into the target document ahead of any switch, then re-kicked.
  function migrateWarmLivePool(doc) {
    if (!doc) return;
    for (const entry of warmLivePool.values()) {
      const v = entry?.video;
      if (!v || v.ownerDocument === doc) continue;
      try {
        doc.adoptNode(v);
        getWarmLiveHolder(doc).appendChild(v);
        const rekick = () => {
          if (entry.video !== v) return;
          v.muted = true;
          if (v.paused) { try { v.play().catch(() => {}); } catch { /* ignore */ } }
        };
        v.addEventListener('loadeddata', rekick, { once: true });
        v.addEventListener('canplay', rekick, { once: true });
        setTimeout(rekick, 250);
        setTimeout(rekick, 900);
      } catch { /* ignore */ }
    }
  }

  function releaseWarmLiveEntry(entry) {
    if (!entry) return;
    try { clearInterval(entry.keepAlive); } catch { /* ignore */ }
    try { entry.hls?.stopLoad?.(); } catch { /* ignore */ }
    try { entry.hls?.detachMedia?.(); } catch { /* ignore */ }
    try { entry.hls?.destroy?.(); } catch { /* ignore */ }
    try { entry.video?.pause?.(); entry.video?.removeAttribute?.('src'); entry.video?.load?.(); } catch { /* ignore */ }
    try { entry.video?.remove?.(); } catch { /* ignore */ }
  }

  function clearWarmLivePool() {
    for (const entry of warmLivePool.values()) releaseWarmLiveEntry(entry);
    warmLivePool.clear();
    dropWarmLiveHolders();
  }

  // XCL-37: remove the hidden warm holder(s) so no background live <video> survives outside LIVE mode.
  function dropWarmLiveHolders() {
    const docs = [document];
    try { if (pipWin && !pipWin.closed && pipWin.document) docs.push(pipWin.document); } catch { /* ignore */ }
    for (const d of docs) {
      try {
        d.querySelectorAll('#xc-live-warm-holder').forEach((h) => {
          h.querySelectorAll('video').forEach((v) => { try { v.pause(); v.removeAttribute('src'); v.load(); } catch { /* ignore */ } });
          h.remove();
        });
      } catch { /* ignore */ }
    }
  }

  // XCL-37: background live decoding is only allowed while XClips is open AND LIVE mode is active.
  function liveWarmAllowed() {
    return Boolean(liveMode && rootEl && rootEl.isConnected);
  }

  // XCL-37: a standby warm HLS instance that becomes the active player gets full quality + a comfortable buffer.
  function promoteStandbyHlsConfig(hls) {
    if (!hls) return;
    try { hls.autoLevelCapping = -1; } catch { /* ignore */ }
    try { if (hls.autoLevelEnabled) { hls.nextLevel = -1; } } catch { /* ignore */ }
    // Use the hls.js setter so the standby player-size cap (4px holder -> lowest rung) is actually lifted.
    try { if (hls.capLevelToPlayerSize) hls.capLevelToPlayerSize = false; } catch { /* ignore */ }
    try {
      const c = hls.config;
      if (c) {
        c.capLevelToPlayerSize = false;
        c.maxBufferLength = 15;
        c.maxMaxBufferLength = 30;
        c.backBufferLength = 15;
        c.liveSyncDurationCount = 3;
        c.liveMaxLatencyDurationCount = 8;
      }
    } catch { /* ignore */ }
  }

  function pruneWarmLivePool(keepUrls) {
    for (const [u, entry] of warmLivePool.entries()) {
      if (!keepUrls.has(u)) {
        releaseWarmLiveEntry(entry);
        warmLivePool.delete(u);
      }
    }
  }

  function createLowLatencyHls(HlsCtor, opts = {}) {
    // XCL-37: smooth, skip-free settings (no low-latency chasing / aggressive live-edge jumps).
    // Standby (background warm) streams stay on the lowest rendition with a tiny buffer.
    if (opts.standby) {
      return new HlsCtor({
        lowLatencyMode: false,
        enableWorker: true,
        backBufferLength: 2,
        maxBufferLength: 4,
        maxMaxBufferLength: 6,
        liveSyncDurationCount: 3,
        liveMaxLatencyDurationCount: 8,
        startPosition: -1,
        startFragPrefetch: false,
        startLevel: 0,
        autoLevelCapping: 0,
        capLevelToPlayerSize: true,
        maxBufferHole: 0.5,
      });
    }
    return new HlsCtor({
      lowLatencyMode: false,
      enableWorker: true,
      backBufferLength: 15,
      maxBufferLength: 15,
      maxMaxBufferLength: 30,
      liveSyncDurationCount: 3,
      liveMaxLatencyDurationCount: 8,
      startPosition: -1,
      startFragPrefetch: true,
      abrEwmaDefaultEstimate: 2500000,
      // v1.4.67: cold live loads start on the lowest rung (smallest first segment -> first frame fast),
      // then ABR ramps up right after playback starts.
      startLevel: 0,
      maxBufferHole: 0.5,
    });
  }

  function warmLiveStream(item) {
    // XCL-37: never create background HLS <video> decoders unless XClips is open and LIVE mode is active.
    if (!liveWarmAllowed()) return;
    if (!document.body) return;
    const url = item?.url || item?.variants?.[0]?.url || '';
    if (!url || !isHlsUrl(url) || warmLivePool.has(url)) return;
    if (activeLiveUrl && activeLiveUrl === url) return;
    // XCL-37: at most 1 standby stream decoding in the background.
    if (warmLivePool.size >= 1) return;
    const HlsCtor = globalThis.Hls;
    if (!HlsCtor || typeof HlsCtor.isSupported !== 'function' || !HlsCtor.isSupported()) return;
    try {
      const warmDoc = playbackDocument();
      const v = warmDoc.createElement('video');
      v.muted = true;
      v.defaultMuted = true;
      v.playsInline = true;
      v.autoplay = true;
      v.preload = 'auto';
      v.className = 'xc-video xc-live-warm-video';
      v.setAttribute('muted', '');
      v.setAttribute('playsinline', '');
      try { getWarmLiveHolder(warmDoc).appendChild(v); } catch { /* ignore */ }
      const hls = createLowLatencyHls(HlsCtor, { standby: true });
      const entry = { hls, video: v, url, manifestParsed: false, keepAlive: 0, lastT: -1, lastAdvanceAt: 0, misses: 0 };
      // Record that the warm element is genuinely decoding/advancing (currentTime moving while not paused).
      const noteAdvance = () => {
        if (warmLivePool.get(url) !== entry) return;
        const t = v.currentTime;
        if (!v.paused && v.readyState >= 2 && t !== entry.lastT) {
          if (entry.lastT >= 0) entry.lastAdvanceAt = performance.now();
          entry.lastT = t;
        }
      };
      v.addEventListener('timeupdate', noteAdvance);
      entry.noteAdvance = noteAdvance;
      const kick = () => {
        if (warmLivePool.get(url) !== entry) return;
        if (v.paused) { try { v.play().catch(() => {}); } catch { /* ignore */ } }
      };
      hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
        entry.manifestParsed = true;
        kick();
      });
      v.addEventListener('loadeddata', kick);
      v.addEventListener('canplay', kick);
      // Keep the warm element decoding at the live edge (muted) so promotion shows a current frame instantly.
      entry.keepAlive = setInterval(() => {
        if (warmLivePool.get(url) !== entry) return;
        kick();
        noteAdvance();
        try {
          if (v.seekable && v.seekable.length && !v.paused) {
            const end = v.seekable.end(v.seekable.length - 1);
            if (end - v.currentTime > 12) v.currentTime = Math.max(v.seekable.start(0), end - 1);
          }
        } catch { /* ignore */ }
      }, 1500);
      hls.on(HlsCtor.Events.ERROR, (_ev, data) => {
        if (data?.fatal && warmLivePool.get(url) === entry) {
          releaseWarmLiveEntry(entry);
          warmLivePool.delete(url);
        }
      });
      warmLivePool.set(url, entry);
      hls.loadSource(url);
      hls.attachMedia(v);
    } catch { /* ignore */ }
  }

  function destroyHls() {
    if (activeHls) {
      try { activeHls.stopLoad(); } catch { /* ignore */ }
      try { activeHls.detachMedia(); } catch { /* ignore */ }
      try { activeHls.destroy(); } catch { /* ignore */ }
      activeHls = null;
    }
  }

  function skipFailedLive(expectedGen) {
    if (!liveMode || renderGen !== expectedGen) return;
    if (liveSkipStreak >= 6) {
      showToast('Live stream unavailable');
      return;
    }
    liveSkipStreak += 1;
    if (activeIndex + 1 < items.length) {
      goTo(activeIndex + 1);
    } else if (feedSource && !feedSource.exhausted) {
      fetchMoreItems().then(() => {
        if (liveMode && renderGen === expectedGen && activeIndex + 1 < items.length) {
          goTo(activeIndex + 1);
        }
      });
    }
  }

  function getSeekRange(videoEl, isLive) {
    if (!videoEl) return null;
    if (isLive) {
      try {
        if (videoEl.seekable && videoEl.seekable.length > 0) {
          const start = videoEl.seekable.start(0);
          const end = videoEl.seekable.end(videoEl.seekable.length - 1);
          if (Number.isFinite(start) && Number.isFinite(end) && end > start + 0.5) {
            return { start, end, live: true };
          }
        }
      } catch { /* ignore */ }
      return null;
    }
    const dur = videoEl.duration;
    if (Number.isFinite(dur) && dur > 0) return { start: 0, end: dur, live: false };
    return null;
  }

  function formatBehindLive(behindSec) {
    const b = Math.max(0, Number(behindSec) || 0);
    if (b <= 4) return 'LIVE';
    return '-' + formatTime(b);
  }

  let liveUserBehind = false;

  function setLiveBehindUi(behind) {
    liveUserBehind = Boolean(behind);
    if (ui?.liveBadge) {
      ui.liveBadge.classList.toggle('is-behind-live', liveUserBehind);
      ui.liveBadge.title = liveUserBehind ? 'Jump to live' : 'Live';
    }
    const pipBadge = pipWin && !pipWin.closed ? pipWin.document?.querySelector?.('.xcp-live-badge') : null;
    if (pipBadge) {
      pipBadge.classList.toggle('is-behind-live', liveUserBehind);
      pipBadge.title = liveUserBehind ? 'Jump to live' : 'Live';
    }
  }

  function jumpToLiveEdge(videoEl) {
    setLiveBehindUi(false);
    const range = getSeekRange(videoEl, true);
    try {
      const syncPos = activeHls && typeof activeHls.liveSyncPosition === 'number' && Number.isFinite(activeHls.liveSyncPosition)
        ? activeHls.liveSyncPosition
        : null;
      if (range) {
        const target = syncPos != null ? Math.max(range.start, Math.min(range.end, syncPos)) : Math.max(range.start, range.end - 0.5);
        videoEl.currentTime = target;
      } else if (syncPos != null) {
        videoEl.currentTime = syncPos;
      }
      if (videoEl.paused) videoEl.play().catch(() => {});
    } catch { /* ignore */ }
  }

  function formatStartedAgo(startedAtMs) {
    const ms = Number(startedAtMs || 0);
    if (!Number.isFinite(ms) || ms <= 0) return '';
    const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (diffSec < 60) return 'Started just now';
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return 'Started ' + mins + (mins === 1 ? ' minute ago' : ' minutes ago');
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return 'Started ' + hrs + (hrs === 1 ? ' hour ago' : ' hours ago');
    const days = Math.floor(hrs / 24);
    return 'Started ' + days + (days === 1 ? ' day ago' : ' days ago');
  }

  let videoSwitchCleanup = null;
  function clearVideoSwitchListeners() {
    if (videoSwitchCleanup) {
      try { videoSwitchCleanup(); } catch { /* ignore */ }
      videoSwitchCleanup = null;
    }
  }
  function hideVideoForSwitch(videoEl) {
    if (!videoEl) return;
    clearVideoSwitchListeners();
    videoEl.classList.add('xc-vid-switching');
  }

  // v1.4.66: full-bleed poster layer directly behind the <video>. When the video is hidden
  // (.xc-vid-switching) during a cold live load, the user sees the stream thumbnail, never a blank void.
  let livePosterEl = null;
  function ensureLivePoster(videoEl) {
    if (!videoEl || !videoEl.parentElement) return null;
    const doc = videoEl.ownerDocument;
    if (!livePosterEl) {
      livePosterEl = doc.createElement('img');
      livePosterEl.className = 'xc-live-poster';
      livePosterEl.alt = '';
      livePosterEl.setAttribute('aria-hidden', 'true');
      livePosterEl.draggable = false;
    }
    if (livePosterEl.ownerDocument !== doc) livePosterEl = doc.adoptNode(livePosterEl);
    if (livePosterEl.parentElement !== videoEl.parentElement || livePosterEl.nextSibling !== videoEl) {
      videoEl.parentElement.insertBefore(livePosterEl, videoEl);
    }
    return livePosterEl;
  }
  function setLivePoster(videoEl, item) {
    const url = item?.isLive ? (item.poster || item.thumbnailUrl || item.media?.[0]?.poster || '') : '';
    const el = ensureLivePoster(videoEl);
    if (!el) return;
    if (url) {
      if (el.getAttribute('src') !== url) el.setAttribute('src', url);
      el.classList.add('is-on');
    } else {
      el.classList.remove('is-on');
    }
  }
  function clearLivePoster() {
    if (livePosterEl) livePosterEl.classList.remove('is-on');
  }

  function warmEntryReady(entry) {
    const v = entry?.video;
    // v1.4.67: require HAVE_FUTURE_DATA and active (unmuted-later) playback so the promoted element is
    // already moving; a readyState 2 / paused warm element sat frozen for 1-2 s after promotion.
    return Boolean(v && entry.hls && v.readyState >= 3 && v.videoWidth > 0 && !v.paused);
  }

  // v1.4.67: a warm <video> whose HLS hit a fatal error is never promotable.
  function warmEntryUsable(entry) {
    return Boolean(entry && entry.video && entry.hls && !entry.failed);
  }

  // Promote a not-yet-decoded warm element once it has a frame, as long as the user is still on this item.
  function promoteWarmWhenReady(url, seq, expectedGen) {
    const started = performance.now();
    const coldFallback = () => {
      if (seq !== liveLoadSeq || (expectedGen !== undefined && renderGen !== expectedGen)) return;
      // Drop the unusable warm entry so attachMediaSource takes the normal (cold) path.
      const e = warmLivePool.get(url);
      if (e && !warmEntryReady(e)) { releaseWarmLiveEntry(e); warmLivePool.delete(url); }
      if (ui?.video) attachMediaSource(ui.video, url, expectedGen);
    };
    const tick = () => {
      if (seq !== liveLoadSeq || (expectedGen !== undefined && renderGen !== expectedGen)) return;
      const entry = warmLivePool.get(url);
      const cur = ui?.video;
      if (!cur || !cur.parentElement) return;
      if (!entry || !warmEntryUsable(entry)) { coldFallback(); return; }
      if (warmEntryReady(entry) && entry.video !== cur && entry.video.ownerDocument === cur.ownerDocument) {
        destroyHls();
        warmLivePool.delete(url);
        activeHls = entry.hls;
        promoteStandbyHlsConfig(activeHls);
        activeLiveUrl = url;
        const promoted = promoteWarmLiveVideo(cur, entry);
        bindActiveLiveHlsHandlers(activeHls, promoted, seq, expectedGen, url, true);
        liveSkipStreak = 0;
        applyLiveQualityPref(activeHls);
        setLiveBehindUi(false);
        promoted.play().catch(() => {});
        scheduleWarmHealthWatch(promoted, seq);
        return;
      }
      if (performance.now() - started < 6000) setTimeout(tick, 60);
      else coldFallback();
    };
    setTimeout(tick, 60);
  }

  // v1.4.67: after a switch, make sure the active live <video> actually starts advancing; nudge play()
  // and, if it stays frozen with data available, re-kick playback at the live edge.
  function scheduleWarmHealthWatch(videoEl, seq) {
    const t0 = performance.now();
    const start = videoEl.currentTime;
    let nudged = false;
    const check = () => {
      if (seq !== liveLoadSeq || ui?.video !== videoEl) return;
      if (videoEl.currentTime - start > 0.15 && !videoEl.paused) return;
      if (videoEl.paused && !videoEl.ended) { try { videoEl.play().catch(() => {}); } catch { /* ignore */ } }
      if (!nudged && performance.now() - t0 > 700 && videoEl.readyState >= 2 && activeHls) {
        nudged = true;
        try {
          const sync = activeHls.liveSyncPosition;
          if (typeof sync === 'number' && Number.isFinite(sync) && Math.abs(sync - videoEl.currentTime) > 1.5) videoEl.currentTime = sync;
        } catch { /* ignore */ }
        try { videoEl.play().catch(() => {}); } catch { /* ignore */ }
      }
      if (performance.now() - t0 < 4000) setTimeout(check, 150);
    };
    setTimeout(check, 150);
  }

  // v1.4.66: promote an already-decoded warm <video> into the active slot with ZERO MediaSource teardown.
  function promoteWarmLiveVideo(currentEl, entry) {
    const warm = entry.video;
    try { clearInterval(entry.keepAlive); } catch { /* ignore */ }
    const doc = currentEl.ownerDocument;
    if (warm.ownerDocument !== doc) doc.adoptNode(warm);
    // Carry over the visible element's presentation (classes, inline PiP sizing, attributes)
    const cls = currentEl.className.split(/\s+/).filter((c) => c && c !== 'xc-vid-switching' && c !== 'xc-live-warm-video');
    warm.className = cls.join(' ') || 'xc-video';
    warm.style.cssText = currentEl.style.cssText || '';
    for (const attr of ['poster']) {
      if (currentEl.hasAttribute(attr)) warm.setAttribute(attr, currentEl.getAttribute(attr));
    }
    warm.removeAttribute('autoplay');
    warm.playsInline = true;
    warm.loop = false;
    warm.playbackRate = 1;
    warm.volume = prefs.volume;
    warm.muted = prefs.muted;
    currentEl.parentElement.insertBefore(warm, currentEl);
    if (videoSwapHook) videoSwapHook(warm);
    try { currentEl.pause(); } catch { /* ignore */ }
    try { currentEl.remove(); } catch { /* ignore */ }
    try { currentEl.removeAttribute('src'); currentEl.srcObject = null; } catch { /* ignore */ }
    clearVideoSwitchListeners();
    warm.classList.remove('xc-vid-switching');
    const syncAspect = () => { if (warm.videoWidth > 0 && warm.videoHeight > 0) applyAspectRatio(warm.videoWidth, warm.videoHeight); };
    syncAspect();
    try { warm.play().catch(() => {}); } catch { /* ignore */ }
    return warm;
  }
  function armVideoReveal(videoEl, seq) {
    if (!videoEl) return;
    clearVideoSwitchListeners();
    const reveal = () => {
      if (seq !== liveLoadSeq) return;
      if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
        videoEl.classList.remove('xc-vid-switching');
        clearVideoSwitchListeners();
      }
    };
    const onFallbackReveal = () => {
      if (seq !== liveLoadSeq) return;
      if (videoEl.readyState >= 2) {
        videoEl.classList.remove('xc-vid-switching');
        clearVideoSwitchListeners();
      }
    };
    videoEl.addEventListener('loadeddata', reveal);
    videoEl.addEventListener('playing', onFallbackReveal);
    videoEl.addEventListener('canplay', reveal);
    videoEl.addEventListener('timeupdate', reveal);
    videoSwitchCleanup = () => {
      videoEl.removeEventListener('loadeddata', reveal);
      videoEl.removeEventListener('playing', onFallbackReveal);
      videoEl.removeEventListener('canplay', reveal);
      videoEl.removeEventListener('timeupdate', reveal);
    };
    // Safety: already decoded (e.g. cached) -> reveal right away.
    if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) reveal();
    // Safety timeout: never leave the poster/hidden state stuck if events were missed.
    const guardSeq = seq;
    setTimeout(() => {
      if (guardSeq === liveLoadSeq && videoEl.readyState >= 2) {
        videoEl.classList.remove('xc-vid-switching');
      }
    }, 1200);
  }

  function applyLiveQualityPref(hls) {
    if (!hls || !(prefs.liveQuality > 0) || !Array.isArray(hls.levels) || !hls.levels.length) return;
    let bestIdx = -1;
    let bestH = -1;
    hls.levels.forEach((lv, i) => {
      const h = Number(lv?.height || 0);
      if (h > 0 && h <= prefs.liveQuality && h > bestH) { bestH = h; bestIdx = i; }
    });
    if (bestIdx >= 0) {
      hls.currentLevel = bestIdx;
      hls.nextLevel = bestIdx;
      hls.loadLevel = bestIdx;
      if (ui?.qualityLbl) ui.qualityLbl.textContent = bestH + 'p';
    }
  }

  // Error recovery for a promoted (zero-teardown) warm HLS instance.
  function bindActiveLiveHlsHandlers(hls, videoEl, seq, expectedGen) {
    const HlsCtor = globalThis.Hls;
    if (!hls || !HlsCtor) return;
    let recoveredNetwork = false;
    let recoveredMedia = false;
    hls.on(HlsCtor.Events.ERROR, (_ev, data) => {
      if (!data || !data.fatal || activeHls !== hls || seq !== liveLoadSeq) return;
      if (data.type === HlsCtor.ErrorTypes.NETWORK_ERROR && !recoveredNetwork) {
        recoveredNetwork = true;
        try { hls.startLoad(); return; } catch { /* fall through */ }
      }
      if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR && !recoveredMedia) {
        recoveredMedia = true;
        try { hls.recoverMediaError(); return; } catch { /* fall through */ }
      }
      destroyHls();
      if (liveMode && renderGen === expectedGen) skipFailedLive(expectedGen);
    });
  }

  function attachMediaSource(videoEl, url, expectedGen) {
    const seq = ++liveLoadSeq;
    setLiveBehindUi(false);
    // v1.4.66: already-decoded warm live <video> -> promote it directly (no detachMedia/attachMedia).
    try { console.debug('[XCDBG] attach', url.slice(-60), 'swapHook', Boolean(videoSwapHook), 'pool', JSON.stringify([...warmLivePool.entries()].map(([u,e]) => [u.slice(-40), e.video?.readyState, e.video?.videoWidth, e.video?.ownerDocument === videoEl?.ownerDocument, warmEntryReady(e)]))); } catch (err) { console.debug('[XCDBG] err', String(err)); }
    if (videoEl && url && isHlsUrl(url) && videoSwapHook) {
      const readyWarm = warmLivePool.get(url);
      if (readyWarm && warmEntryReady(readyWarm) && readyWarm.video !== videoEl && videoEl.parentElement
          && readyWarm.video.ownerDocument === videoEl.ownerDocument) {
        destroyHls();
        warmLivePool.delete(url);
        activeHls = readyWarm.hls;
        promoteStandbyHlsConfig(activeHls);
        activeLiveUrl = url;
        const promoted = promoteWarmLiveVideo(videoEl, readyWarm);
        bindActiveLiveHlsHandlers(activeHls, promoted, seq, expectedGen, url, true);
        liveSkipStreak = 0;
        applyLiveQualityPref(activeHls);
        // v1.4.67: only seek a promoted element that is genuinely far behind AND paused/stalled; seeking a
        // decoding warm element resets its decoder and froze the picture for ~0.5-1 s.
        if (promoted.paused && typeof activeHls.liveSyncPosition === 'number' && Number.isFinite(activeHls.liveSyncPosition)
            && activeHls.liveSyncPosition - promoted.currentTime > 12) {
          try { promoted.currentTime = activeHls.liveSyncPosition; } catch { /* ignore */ }
        }
        setLiveBehindUi(false);
        promoted.play().catch(() => {});
        scheduleWarmHealthWatch(promoted, seq);
        return seq;
      }
      // v1.4.67: warm element exists but has not decoded a frame yet -> keep it attached to its own
      // element (no MediaSource teardown) and promote it the moment it is ready, instead of a cold reload.
      if (readyWarm && warmEntryUsable(readyWarm) && readyWarm.video !== videoEl && videoEl.parentElement) {
        if (readyWarm.video.ownerDocument !== videoEl.ownerDocument) {
          try { migrateWarmLivePool(videoEl.ownerDocument); } catch { /* ignore */ }
        }
        if (readyWarm.video.ownerDocument === videoEl.ownerDocument) {
          destroyHls();
          try { readyWarm.video.play().catch(() => {}); } catch { /* ignore */ }
          hideVideoForSwitch(videoEl);
          try { videoEl.pause(); } catch { /* ignore */ }
          setLivePoster(videoEl, items[activeIndex]);
          promoteWarmWhenReady(url, seq, expectedGen);
          return seq;
        }
      }
    }
    destroyHls();
    activeLiveUrl = isHlsUrl(url) ? url : '';
    if (!videoEl) return seq;
    hideVideoForSwitch(videoEl);
    try { videoEl.pause(); } catch { /* ignore */ }
    videoEl.removeAttribute('src');
    try { videoEl.load(); } catch { /* ignore */ }
    if (!url) {
      return seq;
    }
    armVideoReveal(videoEl, seq);
    if (isHlsUrl(url)) {
      const HlsCtor = globalThis.Hls;
      if (HlsCtor && typeof HlsCtor.isSupported === 'function' && HlsCtor.isSupported()) {
        const warm = warmLivePool.get(url);
        let hls;
        let wasPrewarmed = false;
        if (warm && warm.hls) {
          warmLivePool.delete(url);
          hls = warm.hls;
          promoteStandbyHlsConfig(hls);
          wasPrewarmed = Boolean(warm.manifestParsed);
          try { hls.detachMedia(); } catch { /* ignore */ }
          try { clearInterval(warm.keepAlive); } catch { /* ignore */ }
          try { warm.video?.pause?.(); warm.video?.removeAttribute?.('src'); warm.video?.load?.(); warm.video?.remove?.(); } catch { /* ignore */ }
        } else {
          hls = createLowLatencyHls(HlsCtor, { standby: false });
        }
        activeHls = hls;
        let recoveredNetwork = false;
        let recoveredMedia = false;
        const onReadyToPlay = () => {
          if (activeHls !== hls || seq !== liveLoadSeq || (expectedGen !== undefined && renderGen !== expectedGen)) return;
          liveSkipStreak = 0;
          if (prefs.liveQuality > 0 && Array.isArray(hls.levels) && hls.levels.length) {
            let bestIdx = -1;
            let bestH = -1;
            hls.levels.forEach((lv, i) => {
              const h = Number(lv?.height || 0);
              if (h > 0 && h <= prefs.liveQuality && h > bestH) { bestH = h; bestIdx = i; }
            });
            if (bestIdx >= 0) {
              hls.currentLevel = bestIdx;
              hls.nextLevel = bestIdx;
              hls.loadLevel = bestIdx;
              if (ui?.qualityLbl) ui.qualityLbl.textContent = bestH + 'p';
            }
          }
          // v1.4.67: hls.js already starts a live stream at the live edge; forcing a seek here reset the
          // decoder and kept cold streams frozen for seconds. Only seek if clearly far away from live.
          if (typeof hls.liveSyncPosition === 'number' && Number.isFinite(hls.liveSyncPosition)
              && Math.abs(hls.liveSyncPosition - videoEl.currentTime) > 12) {
            try { videoEl.currentTime = hls.liveSyncPosition; } catch { /* ignore */ }
          }
          setLiveBehindUi(false);
          videoEl.play().catch(() => {});
        };
        hls.on(HlsCtor.Events.MANIFEST_PARSED, onReadyToPlay);
        hls.on(HlsCtor.Events.ERROR, (_ev, data) => {
          if (!data || !data.fatal || activeHls !== hls || seq !== liveLoadSeq) return;
          if (data.type === HlsCtor.ErrorTypes.NETWORK_ERROR && !recoveredNetwork) {
            recoveredNetwork = true;
            try { hls.startLoad(); return; } catch { /* fall through */ }
          }
          if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR && !recoveredMedia) {
            recoveredMedia = true;
            try { hls.recoverMediaError(); return; } catch { /* fall through */ }
          }
          destroyHls();
          if (liveMode && renderGen === expectedGen) skipFailedLive(expectedGen);
        });
        if (wasPrewarmed) {
          hls.attachMedia(videoEl);
          try { hls.startLoad(-1); } catch { /* ignore */ }
          onReadyToPlay();
        } else {
          if (!warm) hls.loadSource(url);
          hls.attachMedia(videoEl);
        }
        return seq;
      }
      if (typeof videoEl.canPlayType === 'function' && videoEl.canPlayType('application/vnd.apple.mpegurl')) {
        videoEl.src = url;
        return seq;
      }
    }
    videoEl.src = url;
    return seq;
  }

  function resolveLiveStreamUrl(item) {
    if (!item || !item.isLive) return Promise.resolve(item);
    if (item.url || item._liveDead) return Promise.resolve(item);
    if (item._liveUrlPromise) return item._liveUrlPromise;
    const api = globalThis.XC_API;
    if (!item.mediaKey || !api?.liveStreamStatus) return Promise.resolve(item);
    item._liveUrlPromise = api.liveStreamStatus(item.mediaKey).then((st) => {
      if (st?.chatToken) item.chatToken = st.chatToken;
      if (st?.sessionId) item.sessionId = st.sessionId;
      if (st?.shareUrl) item.shareUrl = st.shareUrl;
      if (!item.broadcastId) {
        const bid = deriveLiveBroadcastId({ shareUrl: st?.shareUrl, id: item.id });
        if (bid) item.broadcastId = bid;
      }
      if (item.broadcastId && !item._liveMeta?.broadcastId) item._liveMeta = { ...(item._liveMeta || {}), broadcastId: item.broadcastId };
      if (st?.chatPermissionType) item.chatPermissionType = st.chatPermissionType;
      if (st?.hlsUrl && !st.ended) {
        item.url = st.hlsUrl;
        item.variants = [{ url: st.hlsUrl, bitrate: 0, isHls: true }];
      } else {
        item._liveDead = true;
      }
      item._liveResolved = true;
      item._liveUrlPromise = null;
      return item;
    }).catch(() => {
      item._liveDead = true;
      item._liveUrlPromise = null;
      return item;
    });
    return item._liveUrlPromise;
  }

  function resolveLiveMetadata(item) {
    if (!item || !item.isLive || item.tweetId || item._tweetChecked) return Promise.resolve(item);
    if (item._liveMetaPromise) return item._liveMetaPromise;
    const api = globalThis.XC_API;
    if (!item.broadcastId || !api?.broadcastInfo) {
      item._tweetChecked = true;
      return Promise.resolve(item);
    }
    item._liveMetaPromise = api.broadcastInfo(item.broadcastId).then((info) => {
      item._tweetChecked = true;
      item._liveMetaPromise = null;
      if (!info) return item;
      if (info.state && info.state !== 'Running') {
        item.liveState = info.state;
        item._liveDead = true;
      }
      if (info.watching > 0) item.watching = info.watching;
      if (info.startedAtMs > 0 && !item.startedAtMs) {
        item.startedAtMs = info.startedAtMs;
        if (items[activeIndex] === item) {
          if (ui?.liveStartedEl) {
            const st = formatStartedAgo(item.startedAtMs);
            ui.liveStartedEl.textContent = st;
            ui.liveStartedEl.hidden = !st;
          }
          pipSyncFn?.();
        }
      }
      if (!item.broadcastId && info.broadcastId) item.broadcastId = String(info.broadcastId);
      if (info.tweetId) {
        item.tweetId = info.tweetId;
        item.id = info.tweetId;
      }
      if (info.post) {
        if (typeof info.post.likes === 'number') item.likes = info.post.likes;
        if (typeof info.post.replies === 'number') item.replies = info.post.replies;
        if (typeof info.post.retweets === 'number') item.retweets = info.post.retweets;
        if (typeof info.post.quotes === 'number') item.quotes = info.post.quotes;
        if (typeof info.post.favorited === 'boolean') item.liked = info.post.favorited;
        if (typeof info.post.retweeted === 'boolean') item.retweeted = info.post.retweeted;
        if (typeof info.post.bookmarked === 'boolean') item.bookmarked = info.post.bookmarked;
      }
      return item;
    }).catch(() => {
      item._tweetChecked = true;
      item._liveMetaPromise = null;
      return item;
    });
    return item._liveMetaPromise;
  }

  function resolveLiveItem(item, { eagerTweet = true } = {}) {
    if (!item || !item.isLive) return Promise.resolve(item);
    const pUrl = resolveLiveStreamUrl(item);
    if (!eagerTweet) return pUrl;
    return Promise.all([pUrl, resolveLiveMetadata(item)]).then(() => item);
  }

  function prefetchUpcomingLiveStreams(centerIdx) {
    if (!liveMode || !items.length) return;
    decodeNeighborPosters(centerIdx);
    const keepUrls = new Set();
    const maxPre = Math.min(items.length - 1, centerIdx + 4);
    // XCL-37: drop stale standby streams BEFORE warming the new next one (pool holds at most 1).
    {
      const nxt = items[centerIdx + 1];
      if (nxt?.isLive && nxt.url) pruneWarmLivePool(new Set([nxt.url]));
      else if (!(nxt?.isLive && !nxt.url && !nxt._liveDead)) pruneWarmLivePool(new Set());
    }
    for (let i = centerIdx + 1; i <= maxPre; i++) {
      const nextIt = items[i];
      if (!nextIt?.isLive) continue;
      const shouldWarmHls = i === centerIdx + 1; // XCL-37: decode at most 1 stream ahead
      if (nextIt.url) {
        if (shouldWarmHls) {
          keepUrls.add(nextIt.url);
          warmLiveStream(nextIt);
        }
      } else if (!shouldWarmHls) {
        resolveLiveStreamUrl(nextIt).catch(() => {});
      } else {
        resolveLiveStreamUrl(nextIt).then(() => {
          if (!liveMode || !rootEl?.isConnected) return;
          if (shouldWarmHls && nextIt.url && !nextIt._liveDead && i === activeIndex + 1) {
            warmLiveStream(nextIt);
          }
        }).catch(() => {});
      }
      if (i <= centerIdx + 2) {
        resolveLiveMetadata(nextIt).catch(() => {});
        if (nextIt.broadcastId) globalThis.XC_API?.prefetchLiveChatReplay?.(nextIt.broadcastId);
      }
    }
    // v1.4.67: upcoming items whose HLS URL is still being resolved are not in keepUrls yet; pruning now
    // destroyed warm streams that were about to be used (they then loaded cold). Keep unresolved ones.
    for (let i = centerIdx + 1; i <= Math.min(items.length - 1, centerIdx + 4); i++) {
      const it = items[i];
      if (it?.isLive && !it.url && !it._liveDead) {
        for (const u of warmLivePool.keys()) keepUrls.add(u);
        break;
      }
    }
    pruneWarmLivePool(keepUrls);
  }

  function updateLiveBadgeUi(item) {
    if (!ui?.liveBadge) return;
    const isLive = Boolean(item?.isLive);
    ui.liveBadge.hidden = !isLive;
    if (!isLive) setLiveBehindUi(false);
    if (isLive && ui.liveViewers) {
      const fmt = globalThis.XC_COMMENTS?.formatCount;
      const n = Number(item.watching || 0);
      ui.liveViewers.textContent = n > 0 ? (fmt ? fmt(n) : String(n)) : '';
      ui.liveViewers.hidden = !(n > 0);
    }
    if (ui.scrubWrap) ui.scrubWrap.classList.toggle('is-live', isLive);
  }

  function syncLiveButtonUi() {
    if (!ui?.liveBtn) return;
    ui.liveBtn.classList.toggle('is-live-active', liveMode);
    ui.liveBtn.setAttribute('aria-pressed', liveMode ? 'true' : 'false');
    const lbl = liveMode ? 'Exit Live feed' : 'Live streams';
    ui.liveBtn.title = lbl;
    ui.liveBtn.setAttribute('aria-label', lbl);
  }

  const LIVE_PREFETCH_TTL_MS = 90000;
  // v1.4.68: pre-resolve HLS URLs for the first 5 live streams in parallel and pre-warm the first 4
  // (stream #0 included, so the first LIVE stream is already decoding when LIVE is clicked).
  function primeLiveStreams(list) {
    const top = (list || []).slice(0, 5);
    top.forEach((it, idx) => {
      if (idx < 3 && it.broadcastId) {
        try { globalThis.XC_API?.prefetchLiveChatReplay?.(it.broadcastId); } catch { /* ignore */ }
      }
      resolveLiveStreamUrl(it).then(() => {
        // XCL-37: metadata only here (list / HLS URL resolution). Background decoding happens only
        // for the next stream while LIVE mode is active (prefetchUpcomingLiveStreams).
        if (it._liveDead || !it.url) return;
        if (liveWarmAllowed() && idx === activeIndex + 1 && rootEl) prefetchUpcomingLiveStreams(activeIndex);
      }).catch(() => {});
    });
    try {
      top.forEach((it) => {
        const u = it?.user;
        const sn = String(u?.screenName || '').replace(/^@/, '');
        if (!sn) return;
        globalThis.XC_COMMENTS?.seedProfileCache?.(u);
        const key = sn.toLowerCase();
        if (globalThis.XC_COMMENTS?.getCachedProfile?.(key)?._full) return;
        if (profileFullRequested.has(key)) return;
        profileFullRequested.set(key, Date.now());
        Promise.resolve(globalThis.XC_COMMENTS?.prefetchProfile?.(sn)).then((p) => { if (p) mergeProfileIntoUser(u, p); }).catch(() => {});
      });
    } catch { /* ignore */ }
  }
  let prefetchedLiveState = null; // { feedSource, items, fetchedAt }
  let prefetchedLivePromise = null;
  let livePrefetchTimer = 0;

  // v1.4.68: remember the last prefetched LIVE list (with resolved HLS URLs) for this tab session, so a fresh
  // page load can start warming those streams within ~100 ms instead of waiting for the live searches.
  const LIVE_SESSION_KEY = 'xcLivePrefetch:v1';
  const LIVE_SESSION_TTL_MS = 10 * 60 * 1000;
  let liveSessionRestored = false;
  let liveSessionRefreshing = false;
  function saveLiveSession(list) {
    try {
      const slim = (list || []).filter((it) => it && it.isLive && it.url && !it._liveDead).slice(0, 8)
        .map((it) => { const c = { ...it }; delete c._liveUrlPromise; delete c._liveMetaPromise; delete c.raw; return c; });
      if (slim.length) sessionStorage.setItem(LIVE_SESSION_KEY, JSON.stringify({ ts: Date.now(), items: slim }));
    } catch { /* ignore */ }
  }
  function restoreLiveSession() {
    if (liveSessionRestored || liveMode || prefetchedLiveState) return;
    liveSessionRestored = true;
    try {
      const rec = JSON.parse(sessionStorage.getItem(LIVE_SESSION_KEY) || 'null');
      if (!rec || !Array.isArray(rec.items) || !rec.items.length || Date.now() - rec.ts > LIVE_SESSION_TTL_MS) return;
      const createLiveFeed = globalThis.XClipFeed?.createLiveFeed;
      if (!createLiveFeed) return;
      const restored = rec.items.map((it) => ({ ...it })).
        filter((it) => it && it.isLive && it.url && !notInterestedIds.has(String(it.id)));
      if (!restored.length) return;
      prefetchedLiveState = { feedSource: createLiveFeed(), items: restored, fetchedAt: Date.now(), fromSession: true };
      // XCL-37: restored session list is metadata only; no background decoding before LIVE mode.
      restored.slice(0, 5).forEach((it) => {
        // Re-check that the cached stream is still live; drop ended ones.
        const mk = it.mediaKey;
        if (!mk || !globalThis.XC_API?.liveStreamStatus) return;
        globalThis.XC_API.liveStreamStatus(mk).then((st) => {
          if (st?.hlsUrl && !st.ended) {
            if (st.hlsUrl !== it.url) { it.url = st.hlsUrl; it.variants = [{ url: st.hlsUrl, bitrate: 0, isHls: true }]; }
          } else {
            it._liveDead = true;
            if (prefetchedLiveState?.fromSession) prefetchedLiveState.items = prefetchedLiveState.items.filter((x) => !x._liveDead);
          }
        }).catch(() => {});
      });
      primeLiveStreams(restored);
    } catch { /* ignore */ }
  }

  function prefetchLiveFeedInBackground() {
    // v1.4.68: may run before XClips is opened (page load) so LIVE streams are already warmed when it opens.
    if (liveMode) return Promise.resolve(null);
    restoreLiveSession();
    if (prefetchedLiveState && (Date.now() - prefetchedLiveState.fetchedAt) < LIVE_PREFETCH_TTL_MS && prefetchedLiveState.items.length) {
      if (prefetchedLiveState.fromSession && !prefetchedLivePromise && !liveSessionRefreshing) {
        // Refresh the list in the background for the next LIVE session; the restored list is used right away.
        liveSessionRefreshing = true;
        prefetchedLiveState.fromSession = 'refreshing';
        setTimeout(() => { if (!liveMode) { const keep = prefetchedLiveState; prefetchedLiveState = null; Promise.resolve(prefetchLiveFeedInBackground()).finally(() => { if (!prefetchedLiveState && keep && !liveMode) prefetchedLiveState = keep; liveSessionRefreshing = false; }); } else liveSessionRefreshing = false; }, 4000);
      }
      return Promise.resolve(prefetchedLiveState);
    }
    if (prefetchedLivePromise) return prefetchedLivePromise;
    const createLiveFeed = globalThis.XClipFeed?.createLiveFeed;
    if (!createLiveFeed) return Promise.resolve(null);
    const partialRaw = [];
    const fs = createLiveFeed({ onPartial: (r) => {
      try {
        const n = normalizeItem(r);
        if (n && n.isLive && !notInterestedIds.has(String(n.id))) partialRaw.push(n);
      } catch { /* ignore */ }
    } });
    // Warm the first streams as soon as the first live source answers (before the list is final).
    const partialTimer = setInterval(() => {
      if (!partialRaw.length) return;
      clearInterval(partialTimer);
      primeLiveStreams(partialRaw);
    }, 30);
    setTimeout(() => clearInterval(partialTimer), 15000);
    prefetchedLivePromise = (async () => {
      try {
        const batch = await fs.next();
        const rawList = Array.isArray(batch?.items) ? batch.items : (Array.isArray(batch) ? batch : []);
        const normItems = [];
        const seenKeys = new Set();
        for (const r of rawList) {
          const n = normalizeItem(r);
          if (!n || !n.isLive) continue;
          const k = String(n.broadcastId || n.mediaKey || n.id || '');
          if (!k || seenKeys.has(k) || notInterestedIds.has(String(n.id))) continue;
          seenKeys.add(k);
          normItems.push(n);
        }
        if (!normItems.length) {
          try { fs.close?.(); } catch { /* ignore */ }
          return null;
        }
        const state = { feedSource: fs, items: normItems, fetchedAt: Date.now() };
        // Fresh list wins unless the user already entered LIVE mode with the restored list.
        if (!liveMode) {
          if (prefetchedLiveState?.fromSession && prefetchedLiveState.feedSource !== fs) { try { prefetchedLiveState.feedSource?.close?.(); } catch { /* ignore */ } }
          prefetchedLiveState = state;
        }
        setTimeout(() => saveLiveSession(state.items), 2500);
        primeLiveStreams(normItems);
        return state;
      } catch {
        try { fs.close?.(); } catch { /* ignore */ }
        return null;
      } finally {
        prefetchedLivePromise = null;
      }
    })();
    return prefetchedLivePromise;
  }

  function scheduleLivePrefetch(delayMs = 0) {
    clearTimeout(livePrefetchTimer);
    livePrefetchTimer = setTimeout(() => {
      livePrefetchTimer = 0;
      if (!liveMode) prefetchLiveFeedInBackground();
    }, delayMs);
  }

  async function toggleLiveMode() {
    if (!rootEl || !rootEl.isConnected || !ui) return;
    if (liveMode) {
      destroyHls();
      try { drawer?.disconnectLiveChat?.(); } catch { /* ignore */ }
      // Cache current live queue for instant re-entry within 60s instead of discarding it
      if (items.length && feedSource) {
        prefetchedLiveState = { feedSource, items: items.slice(), fetchedAt: Date.now() };
      } else {
        try { feedSource?.close?.(); } catch { /* ignore */ }
      }
      liveMode = false;
      liveSkipStreak = 0;
      clearWarmLivePool();
      syncLiveButtonUi();
      syncSpeedUi();
      if (savedRegularState) {
        items = savedRegularState.items || [];
        activeIndex = Math.max(0, Math.min(savedRegularState.activeIndex || 0, Math.max(0, items.length - 1)));
        feedSource = savedRegularState.feedSource || null;
        savedRegularState = null;
      }
      if (items.length) {
        renderCurrentItem();
      } else {
        updateLiveBadgeUi(null);
        pipSyncFn?.();
      }
      return;
    }

    const createLiveFeed = globalThis.XClipFeed?.createLiveFeed;
    if (!createLiveFeed) {
      showToast('Live feed unavailable');
      return;
    }
    savedRegularState = { items, activeIndex, feedSource };
    liveMode = true;
    liveSkipStreak = 0;
    syncLiveButtonUi();
    destroyHls();

    // Instant 0ms path: reuse silently prefetched live queue + already pre-warmed HLS stream!
    let ready = (prefetchedLiveState && (Date.now() - prefetchedLiveState.fetchedAt) < LIVE_PREFETCH_TTL_MS && prefetchedLiveState.items.length)
      ? prefetchedLiveState
      : null;
    if (!ready && prefetchedLivePromise) {
      ready = await prefetchedLivePromise;
    }
    if (!liveMode) return;

    if (ready && ready.items.length) {
      prefetchedLiveState = null;
      items = ready.items;
      feedSource = ready.feedSource;
      activeIndex = 0;
      syncSpeedUi();
      renderCurrentItem();
      pipSyncFn?.();
      return;
    }

    clearWarmPool();
    items = [];
    activeIndex = 0;
    feedSource = createLiveFeed();
    await fetchMoreItems();
    if (!liveMode) return;
    primeLiveStreams(items);
    if (!items.length) {
      liveMode = false;
      syncLiveButtonUi();
      try { feedSource?.close?.(); } catch { /* ignore */ }
      if (savedRegularState) {
        items = savedRegularState.items || [];
        activeIndex = savedRegularState.activeIndex || 0;
        feedSource = savedRegularState.feedSource || null;
        savedRegularState = null;
      }
      showToast('No live streams available right now');
      if (items.length) renderCurrentItem();
      return;
    }
    syncSpeedUi();
    renderCurrentItem();
    pipSyncFn?.();
  }
  let prefs = loadPlayerPrefs();
  let keyListener = null;
  let wheelLock = 0;
  let seenTimer = 0;
  const notInterestedIds = new Set();
  const offlineIds = new Set();
  const OFFLINE_KEY = 'xcOfflineIds:v1';
  try {
    const rawOff = JSON.parse(localStorage.getItem(OFFLINE_KEY) || '[]');
    if (Array.isArray(rawOff)) rawOff.forEach((id) => offlineIds.add(String(id)));
  } catch { /* ignore */ }
  function persistOfflineIds() {
    try { localStorage.setItem(OFFLINE_KEY, JSON.stringify([...offlineIds].slice(-200))); } catch { /* ignore */ }
  }
  function hasItem(candidate) {
    if (!candidate) return false;
    const cid = String(candidate.id || '');
    if (!cid) return false;
    if (notInterestedIds.has(cid)) return true;
    const cBid = String(candidate.broadcastId || '').trim();
    const cMk = String(candidate.mediaKey || '').trim();
    const cTid = String(candidate.tweetId || '').trim();
    const cUid = candidate.isLive ? String(candidate.user?.id || candidate.userId || '').trim() : '';
    const cHandle = candidate.isLive ? String(candidate.user?.screenName || candidate.screenName || '').trim().toLowerCase() : '';
    return items.some((x) => {
      if (String(x.id) === cid) return true;
      if (candidate.isLive && x.isLive) {
        if (cBid && String(x.broadcastId || '').trim() === cBid) return true;
        if (cMk && String(x.mediaKey || '').trim() === cMk) return true;
        if (cTid && String(x.tweetId || '').trim() === cTid) return true;
        if (cUid && String(x.user?.id || x.userId || '').trim() === cUid) return true;
        if (cHandle && String(x.user?.screenName || x.screenName || '').trim().toLowerCase() === cHandle) return true;
      }
      return false;
    });
  }
  function applyCaptions(v) {
    if (!v || !v.textTracks) return;
    const mode = prefs.captions ? 'showing' : 'hidden';
    for (let i = 0; i < v.textTracks.length; i++) {
      try { v.textTracks[i].mode = mode; } catch { /* ignore */ }
    }
  }

  // Preload / prefetch / rapid-skip engine (v1.4.49)
  let renderGen = 0;
  let prefetchTimer1 = 0;
  let prefetchTimer2 = 0;
  let activeVariantIdx = 0;
  const warmVideos = new Map();
  const decodedPosters = new Map();

  function isVideoHealthy(v) {
    if (!v) return false;
    if (v.readyState >= 3) return true;
    try {
      if (v.buffered && v.buffered.length > 0 && v.buffered.end(0) - v.currentTime >= 1.5) return true;
    } catch { /* ignore */ }
    return false;
  }

  function releaseWarmVideo(v) {
    if (!v) return;
    try { v.pause(); v.removeAttribute('src'); v.load(); } catch { /* ignore */ }
  }

  function clearWarmPool() {
    for (const v of warmVideos.values()) releaseWarmVideo(v);
    warmVideos.clear();
    clearWarmLivePool();
  }

  function decodeNeighborPosters(center) {
    const start = Math.max(0, center - 1);
    const end = Math.min(items.length - 1, center + 4);
    for (let j = start; j <= end; j++) {
      const url = items[j]?.poster;
      if (!url || decodedPosters.has(url)) continue;
      const img = new Image();
      img.decoding = 'async';
      try { img.fetchPriority = j - center <= 1 ? 'high' : 'low'; } catch { /* ignore */ }
      img.src = url;
      decodedPosters.set(url, img);
      if (typeof img.decode === 'function') img.decode().catch(() => {});
      if (decodedPosters.size > 24) decodedPosters.delete(decodedPosters.keys().next().value);
    }
  }

  function syncWarmPool(center) {
    if (!rootEl || !rootEl.isConnected) return;
    const healthy = isVideoHealthy(ui?.video);
    const keepIds = new Set();
    const targets = [
      { idx: center + 1, mode: healthy ? 'auto' : 'metadata' },
      { idx: center - 1, mode: 'metadata' },
      { idx: center + 2, mode: healthy ? 'auto' : null },
    ];
    for (const t of targets) {
      const it = items[t.idx];
      const vUrl = it?.variants?.[0]?.url || it?.url || '';
      if (!it || !it.id || !vUrl || !t.mode) continue;
      const key = String(it.id);
      keepIds.add(key);
      let wv = warmVideos.get(key);
      if (!wv) {
        wv = document.createElement('video');
        wv.muted = true;
        wv.playsInline = true;
        wv.preload = t.mode;
        wv.src = vUrl;
        warmVideos.set(key, wv);
      } else if (t.mode === 'auto' && wv.preload !== 'auto') {
        wv.preload = 'auto';
      }
    }
    for (const [id, wv] of warmVideos.entries()) {
      if (!keepIds.has(id)) {
        releaseWarmVideo(wv);
        warmVideos.delete(id);
      }
    }
    decodeNeighborPosters(center);
  }

  function scheduleNeighborPrefetch(center, gen) {
    clearTimeout(prefetchTimer1);
    clearTimeout(prefetchTimer2);
    const sort = drawer?.getSort?.() || 'Relevance';
    // Immediately prefetch current + next 2 videos for instant replies on advance
    if (items[center]?.id) drawer?.prefetchReplies?.(items[center].id, sort)?.catch?.(() => {});
    if (items[center + 1]?.id) drawer?.prefetchReplies?.(items[center + 1].id, sort)?.catch?.(() => {});
    if (items[center + 2]?.id) drawer?.prefetchReplies?.(items[center + 2].id, sort)?.catch?.(() => {});
    prefetchTimer1 = setTimeout(() => {
      if (!rootEl || !rootEl.isConnected || gen !== renderGen || activeIndex !== center) return;
      if (items[center - 1]?.id) drawer?.prefetchReplies?.(items[center - 1].id, sort)?.catch?.(() => {});
      const cur = items[center];
      if (cur && commentsOpen) {
        const altSort = sort === 'Recency' ? 'Relevance' : 'Recency';
        drawer?.prefetchReplies?.(cur.id, altSort)?.catch?.(() => {});
        drawer?.prefetchQuotes?.(cur.id)?.catch?.(() => {});
      }
    }, 120);
  }

  function nudgeVolume(delta) {
    const base = prefs.muted ? 0 : prefs.volume;
    const next = Math.max(0, Math.min(1, Math.round((base + delta) * 100) / 100));
    prefs.volume = next;
    prefs.muted = next === 0;
    if (ui?.video) {
      ui.video.volume = next;
      ui.video.muted = prefs.muted;
    }
    savePlayerPrefs(prefs);
    syncVolumeUi();
    // v1.4.58: no bottom "Volume X%" toast; the volume rail button already shows the percentage.
  }

  function isCurrentlyLive() {
    return Boolean(liveMode || items[activeIndex]?.isLive);
  }

  function nudgeSpeed(delta) {
    if (isCurrentlyLive()) return;
    const next = Math.max(SPEED_MIN, Math.min(SPEED_MAX, Math.round((prefs.speed + delta) * 100) / 100));
    prefs.speed = next;
    if (ui?.video) ui.video.playbackRate = next;
    savePlayerPrefs(prefs);
    syncSpeedUi();
  }
  let ambientRaf = 0;
  let toastTimer = 0;

  // DOM refs for current session
  let ui = null;

  let pipToastEl = null;
  let activeToastEl = null;
  function showToast(msg) {
    if (!ui?.toast) return;
    clearTimeout(toastTimer);
    // v1.4.66: while Document PiP is open, show the blue pill INSIDE the PiP window.
    let target = ui.toast;
    if (pipWin && !pipWin.closed && pipWin.document) {
      const pdoc = pipWin.document;
      // v1.4.67: mount inside the PiP video stage so the pill is centered on the video, not the whole PiP (chat beside it).
      const host = pdoc.querySelector('.xcp-stage') || pdoc.querySelector('.xcp-root') || pdoc.body;
      if (!pipToastEl || pipToastEl.ownerDocument !== pdoc || !pipToastEl.isConnected) {
        pipToastEl = pdoc.createElement('div');
        pipToastEl.className = 'xc-toast xcp-toast';
        pipToastEl.setAttribute('role', 'status');
      }
      if (pipToastEl.parentElement !== host) host.appendChild(pipToastEl);
      target = pipToastEl;
    }
    if (activeToastEl && activeToastEl !== target) activeToastEl.classList.remove('is-visible');
    ui.toast.classList.remove('is-visible');
    if (pipToastEl && pipToastEl !== target) pipToastEl.classList.remove('is-visible');
    activeToastEl = target;
    target.textContent = String(msg || '');
    // v1.4.67: center the pill on the video card itself (the stage column reserves room for the right rail).
    try {
      const host = target.parentElement;
      const vid = host?.querySelector?.('.xc-card video.xc-video:not(.xc-live-warm-video), .xcp-stage video.xc-video, video.xc-video');
      const cardEl = vid?.closest?.('.xc-card') || vid;
      if (host && cardEl && (host.classList.contains('xc-stage-wrap') || host.classList.contains('xcp-stage'))) {
        const hr = host.getBoundingClientRect();
        const cr = cardEl.getBoundingClientRect();
        if (cr.width > 0 && hr.width > 0) target.style.left = Math.round(cr.left + cr.width / 2 - hr.left) + 'px';
        else target.style.left = '';
      } else {
        target.style.left = '';
      }
    } catch { /* ignore */ }
    target.classList.add('is-visible');
    toastTimer = setTimeout(() => { activeToastEl?.classList.remove('is-visible'); }, 2200);
  }

  function closeAllMenus() {
    if (!rootEl) return;
    rootEl.querySelectorAll('.xc-menu-pop, .xc-appearance-pop').forEach((n) => n.remove());
  }

  function showConfirmDialog({ title, message, confirmText = 'Confirm', danger = false }) {
    return new Promise((resolve) => {
      const bd = document.createElement('div');
      bd.className = 'xc-confirm-backdrop';
      const dlg = document.createElement('div');
      dlg.className = 'xc-confirm-dialog';
      dlg.setAttribute('role', 'alertdialog');
      const h = document.createElement('h3');
      h.className = 'xc-confirm-title';
      h.textContent = title;
      const p = document.createElement('p');
      p.className = 'xc-confirm-msg';
      p.textContent = message;
      const btns = document.createElement('div');
      btns.className = 'xc-confirm-actions';
      const okBtn = document.createElement('button');
      okBtn.type = 'button';
      okBtn.className = 'xc-confirm-btn ' + (danger ? 'is-danger' : 'is-primary');
      okBtn.textContent = confirmText;
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'xc-confirm-btn is-cancel';
      cancelBtn.textContent = 'Cancel';
      const done = (ans) => { bd.remove(); resolve(ans); };
      okBtn.addEventListener('click', () => done(true));
      cancelBtn.addEventListener('click', () => done(false));
      bd.addEventListener('click', (e) => { if (e.target === bd) done(false); });
      btns.append(okBtn, cancelBtn);
      dlg.append(h, p, btns);
      bd.appendChild(dlg);
      (rootEl || document.body).appendChild(bd);
    });
  }

  async function downloadActiveVideo() {
    const it = items[activeIndex];
    if (isCurrentlyLive() || it?.isLive) return;
    const src = ui?.video?.currentSrc || it?.variants?.[0]?.url || it?.url || '';
    if (!src) { showToast('No video source available'); return; }
    const filename = 'xclip-' + (it?.user?.screenName || 'video') + '-' + (it?.id || Date.now()) + '.mp4';
    // v1.4.68: let the browser download manager stream the MP4 straight to disk (starts immediately)
    // instead of fetching the whole file into a Blob first.
    try {
      if (/^https?:/i.test(src) && globalThis.chrome?.runtime?.sendMessage) {
        const t0 = performance.now();
        const res = await new Promise((resolve) => {
          try {
            chrome.runtime.sendMessage({ type: 'xc-download-video', url: src, filename }, (r) => {
              if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
              else resolve(r || { ok: false });
            });
          } catch (e) { resolve({ ok: false, error: String(e?.message || e) }); }
        });
        if (res?.ok) {
          try { console.debug('[XClips] download started via downloads API in', Math.round(performance.now() - t0), 'ms'); } catch { /* ignore */ }
          showToast('Download started');
          return;
        }
      }
    } catch { /* fall back to Blob download */ }
    showToast('Downloading video...');
    try {
      const resp = await fetch(src);
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
      showToast('Download started');
    } catch {
      window.open(src, '_blank', 'noopener');
    }
  }

  function toggleOfflineActiveVideo() {
    const it = items[activeIndex];
    if (!it?.id) return;
    const key = String(it.id);
    if (offlineIds.has(key)) {
      offlineIds.delete(key);
      persistOfflineIds();
      showToast('Removed from Offline');
    } else {
      offlineIds.add(key);
      persistOfflineIds();
      showToast('Saved for Offline');
    }
  }

  function markNotInterested() {
    const it = items[activeIndex];
    if (!it?.id) return;
    notInterestedIds.add(String(it.id));
    items.splice(activeIndex, 1);
    if (!items.length) {
      fetchMoreItems().then(() => { if (items.length) renderCurrentItem(); });
      return;
    }
    if (activeIndex >= items.length) activeIndex = items.length - 1;
    renderCurrentItem();
  }

  function openTopMoreMenu(anchorEl) {
    const existing = rootEl.querySelector('.xc-top-more-pop');
    if (existing) { existing.remove(); return; }
    closeAllMenus();

    const it = items[activeIndex];
    const isOff = Boolean(it?.id && offlineIds.has(String(it.id)));
    const pop = document.createElement('div');
    pop.className = 'xc-menu-pop xc-top-more-pop';
    pop.setAttribute('role', 'menu');

    // 1. Captions toggle row
    const capRow = document.createElement('button');
    capRow.type = 'button';
    capRow.className = 'xc-menu-item xc-top-more-toggle';
    capRow.setAttribute('role', 'menuitemcheckbox');
    capRow.setAttribute('aria-checked', String(Boolean(prefs.captions)));
    const capLeft = document.createElement('span');
    capLeft.className = 'xc-top-more-left';
    capLeft.append(globalThis.XC_ICONS.createIcon('captions', 18), Object.assign(document.createElement('span'), { textContent: 'Captions' }));
    const sw = document.createElement('span');
    sw.className = 'xc-switch' + (prefs.captions ? ' is-on' : '');
    sw.appendChild(Object.assign(document.createElement('span'), { className: 'xc-switch-knob' }));
    capRow.append(capLeft, sw);
    capRow.addEventListener('click', (e) => {
      e.stopPropagation();
      prefs.captions = !prefs.captions;
      savePlayerPrefs(prefs);
      applyCaptions(ui?.video);
      capRow.setAttribute('aria-checked', String(prefs.captions));
      sw.classList.toggle('is-on', prefs.captions);
    });
    pop.appendChild(capRow);

    const addItem = (iconName, label, fn, opts = {}) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'xc-menu-item' + (opts.disabled ? ' is-disabled' : '');
      b.setAttribute('role', 'menuitem');
      if (opts.testid) b.dataset.testid = opts.testid;
      if (opts.title) b.title = opts.title;
      if (opts.disabled) {
        b.disabled = true;
        b.setAttribute('aria-disabled', 'true');
        b.style.opacity = '0.4';
        b.style.pointerEvents = 'none';
      }
      b.append(globalThis.XC_ICONS.createIcon(iconName, 18), Object.assign(document.createElement('span'), { textContent: label }));
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        if (opts.disabled) return;
        pop.remove();
        fn();
      });
      pop.appendChild(b);
    };

    const dlDisabled = isCurrentlyLive();
    addItem('download', 'Download video', () => downloadActiveVideo(), {
      disabled: dlDisabled,
      title: dlDisabled ? 'Unavailable during livestreams' : '',
      testid: 'xclipMenuDownloadVideo',
    });
    addItem(isOff ? 'offlineOn' : 'offline', isOff ? 'Saved offline' : 'Add to Offline', () => toggleOfflineActiveVideo());
    addItem('notInterested', 'Not interested in this', () => markNotInterested());
    addItem('palette', 'Appearance', () => globalThis.XC_THEME?.openAppearancePopover(rootEl, anchorEl));

    rootEl.appendChild(pop);
    const ownerDoc = pop.ownerDocument || document;
    const ownerWin = ownerDoc.defaultView || window;
    const ar = anchorEl.getBoundingClientRect();
    const pr = pop.getBoundingClientRect();
    const left = Math.max(10, Math.min(ar.left - pr.width - 8, ownerWin.innerWidth - pr.width - 10));
    const top = Math.max(10, Math.min(ar.top, ownerWin.innerHeight - pr.height - 10));
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';

    const onDown = (e) => {
      if (!pop.isConnected) { ownerDoc.removeEventListener('pointerdown', onDown, true); return; }
      if (pop.contains(e.target) || anchorEl.contains(e.target)) return;
      pop.remove();
      ownerDoc.removeEventListener('pointerdown', onDown, true);
    };
    setTimeout(() => ownerDoc.addEventListener('pointerdown', onDown, true), 0);
  }

  // v1.4.58: while Grok is open on the main XClips player, pause the video and hold Auto-Next.
  let mainGrokHeld = false;
  let mainGrokWasPlaying = false;
  function mainVideoEl() { return ui?.video || rootEl?.querySelector('video') || null; }
  function onMainGrokVisibility(shown) {
    if (isPipActive()) return; // PiP has its own pause-on-panel behaviour
    const v = mainVideoEl();
    if (shown) {
      if (isCurrentlyLive()) return; // v1.4.59: never auto-pause a livestream when opening Grok
      if (mainGrokHeld) return;
      mainGrokHeld = true;
      mainGrokWasPlaying = Boolean(v && !v.paused && !v.ended);
      try { v?.pause(); } catch { /* ignore */ }
      return;
    }
    if (!mainGrokHeld) return;
    mainGrokHeld = false;
    const resume = mainGrokWasPlaying;
    mainGrokWasPlaying = false;
    if (resume && v && v.paused) { try { v.play()?.catch?.(() => {}); } catch { /* ignore */ } }
  }

  let pipQuoteCloseCb = null;
  async function openQuoteModal(targetItem, targetHost = null, opts = {}) {
    if (!targetItem?.id) return;
    if (targetItem.isLive && (!targetItem.tweetId || String(targetItem.id).startsWith('live:'))) {
      try { await resolveLiveItem(targetItem, { eagerTweet: true }); } catch { /* ignore */ }
      if (!targetItem.tweetId && String(targetItem.id).startsWith('live:')) {
        showToast('This livestream has no post to quote');
        try { opts?.onClose?.(); } catch { /* ignore */ }
        return;
      }
    }
    closeAllMenus();
    const host = targetHost || (isPipActive() && pipRootEl && pipRootEl.isConnected ? pipRootEl : rootEl);
    if (!host) return;
    const hostDoc = host.ownerDocument || document;
    host.querySelectorAll('.xc-quote-backdrop, .xcc-modal-layer').forEach((n) => n.remove());
    const handle = targetItem.user?.screenName || targetItem.screenName || 'i';
    if (globalThis.XClipComposer?.open) {
      try {
        if (globalThis.XC_API) {
          globalThis.XClipComposer.configure({ sign: globalThis.XC_API.sign, shellHtml: globalThis.XC_API.shellHtml });
        }
        const cachedViewer = globalThis.XClipComposer.api?.cachedViewer || null;
        globalThis.XClipComposer.open({
          mode: 'quote',
          container: host,
          layer: host,
          autofocus: true,
          ...(cachedViewer ? { viewer: cachedViewer } : {}),
          tweet: {
            id: targetItem.id,
            screenName: handle,
            name: targetItem.user?.name || targetItem.name || handle,
            avatar: targetItem.user?.avatar || targetItem.avatar || '',
            text: targetItem.text || '',
            createdAt: targetItem.createdAt || '',
            verified: Boolean(targetItem.user?.blueVerified || targetItem.blueVerified),
            verifiedType: targetItem.user?.verifiedType || targetItem.verifiedType || null,
          },
          onPosted: () => {
            try { opts?.onClose?.(); } catch { /* ignore */ }
            try { pipQuoteCloseCb?.(); } catch { /* ignore */ }
          },
          onSent: () => {
            try { opts?.onClose?.(); } catch { /* ignore */ }
            try { pipQuoteCloseCb?.(); } catch { /* ignore */ }
          },
          onClose: () => {
            host?.querySelectorAll('.xc-quote-backdrop').forEach((n) => n.remove());
            try { opts?.onClose?.(); } catch { /* ignore */ }
            try { pipQuoteCloseCb?.(); } catch { /* ignore */ }
          },
        });
        return;
      } catch { /* fallback below */ }
    }

    const bd = hostDoc.createElement('div');
    bd.className = 'xc-confirm-backdrop xc-quote-backdrop';
    const modal = document.createElement('div');
    modal.className = 'xc-quote-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-label', 'Quote post');

    const head = document.createElement('div');
    head.className = 'xc-quote-head';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'xc-drawer-close';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.appendChild(globalThis.XC_ICONS.createIcon('close', 18));
    const title = document.createElement('span');
    title.className = 'xc-quote-title';
    title.textContent = 'Quote post';
    head.append(title, closeBtn);

    const body = document.createElement('div');
    body.className = 'xc-quote-body';
    modal.append(head, body);
    bd.appendChild(modal);
    host.appendChild(bd);

    const tearDown = () => {
      hostDoc.removeEventListener('keydown', onEsc, true);
      bd.remove();
    };
    const onEsc = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); tearDown(); }
    };
    hostDoc.addEventListener('keydown', onEsc, true);
    closeBtn.addEventListener('click', tearDown);
    bd.addEventListener('click', (e) => { if (e.target === bd) tearDown(); });

    const form = document.createElement('form');
    form.className = 'xc-quote-fallback';
    const ta = document.createElement('textarea');
    ta.className = 'xc-quote-textarea';
    ta.placeholder = 'Add a comment...';
    ta.rows = 3;
    const sub = document.createElement('button');
    sub.type = 'submit';
    sub.className = 'xc-confirm-btn is-primary';
    sub.textContent = 'Post';
    form.append(ta, sub);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const txt = ta.value.trim();
      if (!txt) return;
      sub.disabled = true;
      try {
        await globalThis.XC_API?.createQuote?.(targetItem.id, txt, handle);
        tearDown();
      } catch {
        sub.disabled = false;
      }
    });
    body.appendChild(form);
    setTimeout(() => ta.focus(), 20);
  }

  function openRepostMenu(anchorEl, item, onToggleRepost) {
    const existing = rootEl.querySelector('.xc-repost-pop');
    if (existing) { existing.remove(); return; }
    closeAllMenus();

    const pop = document.createElement('div');
    pop.className = 'xc-menu-pop xc-repost-pop';
    pop.setAttribute('role', 'menu');

    const b1 = document.createElement('button');
    b1.type = 'button';
    b1.className = 'xc-menu-item';
    b1.setAttribute('role', 'menuitem');
    b1.append(globalThis.XC_ICONS.createIcon('repost', 18), Object.assign(document.createElement('span'), { textContent: item.retweeted ? 'Undo repost' : 'Repost' }));
    b1.addEventListener('click', () => { pop.remove(); onToggleRepost(); });

    const b2 = document.createElement('button');
    b2.type = 'button';
    b2.className = 'xc-menu-item';
    b2.setAttribute('role', 'menuitem');
    b2.append(globalThis.XC_ICONS.createIcon('quote', 18), Object.assign(document.createElement('span'), { textContent: 'Quote' }));
    b2.addEventListener('click', () => { pop.remove(); openQuoteModal(item); });

    pop.append(b1, b2);
    rootEl.appendChild(pop);

    const ar = anchorEl.getBoundingClientRect();
    const ownerDoc = pop.ownerDocument || document;
    const ownerWin = ownerDoc.defaultView || window;
    const pr = pop.getBoundingClientRect();
    let left = ar.left - pr.width - 8;
    if (left < 8) left = ar.right + 8;
    left = Math.max(8, Math.min(left, ownerWin.innerWidth - pr.width - 8));
    let top = ar.top;
    if (top + pr.height > ownerWin.innerHeight - 8) top = Math.max(8, ar.bottom - pr.height);
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';

    const onDown = (e) => {
      if (!pop.isConnected) { ownerDoc.removeEventListener('pointerdown', onDown, true); return; }
      if (pop.contains(e.target) || anchorEl.contains(e.target)) return;
      pop.remove();
      ownerDoc.removeEventListener('pointerdown', onDown, true);
    };
    setTimeout(() => ownerDoc.addEventListener('pointerdown', onDown, true), 0);
  }

  // ---------------------------------------------------------------------------
  // "Embed this post" dialog (opened by "Embed post" in every ··· menu)
  // ---------------------------------------------------------------------------
  const EMBED_LANGS = [
    ['', 'Automatic'], ['en', 'English'], ['ar', 'العربية'], ['bn', 'বাংলা'], ['cs', 'Čeština'],
    ['da', 'Dansk'], ['de', 'Deutsch'], ['el', 'Ελληνικά'], ['es', 'Español'], ['fa', 'فارسی'],
    ['fi', 'Suomi'], ['fil', 'Filipino'], ['fr', 'Français'], ['he', 'עברית'], ['hi', 'हिन्दी'],
    ['hu', 'Magyar'], ['id', 'Bahasa Indonesia'], ['it', 'Italiano'], ['ja', '日本語'], ['ko', '한국어'],
    ['msa', 'Bahasa Melayu'], ['nl', 'Nederlands'], ['no', 'Norsk'], ['pl', 'Polski'], ['pt', 'Português'],
    ['ro', 'Română'], ['ru', 'Русский'], ['sv', 'Svenska'], ['th', 'ภาษาไทย'], ['tr', 'Türkçe'],
    ['uk', 'Українська'], ['ur', 'اردو'], ['vi', 'Tiếng Việt'], ['zh-cn', '简体中文'], ['zh-tw', '繁體中文'],
  ];

  function embedEscapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function embedDateLabel(createdAt, lang) {
    const ts = Date.parse(createdAt || '');
    if (!Number.isFinite(ts)) return '';
    try {
      return new Date(ts).toLocaleDateString(lang && lang !== 'msa' ? lang : 'en', { year: 'numeric', month: 'long', day: 'numeric' });
    } catch {
      return new Date(ts).toLocaleDateString('en', { year: 'numeric', month: 'long', day: 'numeric' });
    }
  }

  // Same shape X's oEmbed endpoint returns, used when the network request fails.
  function buildFallbackEmbedCode(post, theme, lang, embedType = 'post') {
    const isVideo = embedType === 'video';
    const cls = isVideo ? 'twitter-video' : 'twitter-tweet';
    const statusAttr = isVideo ? ' data-status="hidden"' : '';
    const attrs = statusAttr + (theme === 'dark' ? ' data-theme="dark"' : '') + (lang ? ' data-lang="' + embedEscapeHtml(lang) + '"' : '');
    const text = embedEscapeHtml(post.text || '').replace(/\n/g, '<br>');
    const date = embedEscapeHtml(embedDateLabel(post.createdAt, lang));
    return '<blockquote class="' + cls + '"' + attrs + '><p lang="en" dir="ltr">' + text + '</p>&mdash; '
      + embedEscapeHtml(post.name) + ' (@' + embedEscapeHtml(post.handle) + ') <a href="' + embedEscapeHtml(post.url)
      + '?ref_src=twsrc%5Etfw">' + date + '</a></blockquote>\n<script async src="https://platform.x.com/widgets.js" charset="utf-8"><\/script>\n';
  }

  function fetchEmbedCode(post, theme, lang, embedType = 'post') {
    const isVideo = embedType === 'video';
    const q = new URLSearchParams({ url: post.url });
    if (isVideo) q.set('widget_type', 'video');
    if (theme === 'dark') q.set('theme', 'dark');
    if (lang) q.set('lang', lang);
    const oembed = 'https://publish.x.com/oembed?' + q.toString();
    const fallback = () => buildFallbackEmbedCode(post, theme, lang, embedType);
    const expectedCls = isVideo ? 'twitter-video' : 'twitter-tweet';
    return new Promise((resolve) => {
      let done = false;
      const finish = (html) => { if (!done) { done = true; resolve(html && html.includes(expectedCls) ? html : fallback()); } };
      setTimeout(() => finish(''), 8000);
      try {
        if (globalThis.chrome?.runtime?.sendMessage && chrome.runtime.id) {
          chrome.runtime.sendMessage({ type: 'xc-oembed-fetch', url: oembed }, (resp) => {
            if (chrome.runtime.lastError) { finish(''); return; }
            finish(resp?.ok && resp.data?.html ? String(resp.data.html) : '');
          });
          return;
        }
      } catch { /* fall through */ }
      try {
        fetch(oembed).then((r) => (r.ok ? r.json() : null)).then((d) => finish(d?.html ? String(d.html) : '')).catch(() => finish(''));
      } catch { finish(''); }
    });
  }

  function normalizeEmbedPost(src) {
    const s = src || {};
    const u = s.user && typeof s.user === 'object' ? s.user : {};
    const handle = String(u.screenName || s.screenName || s.handle || 'i').replace(/^@/, '');
    const id = String(s.id || s.tweetId || '');
    const media = [];
    if (s.poster) media.push({ type: s.isLive ? 'live' : 'video', src: s.poster });
    else if (Array.isArray(s.media)) {
      for (const m of s.media) {
        const srcUrl = m?.poster || m?.thumb || m?.url || m?.src || '';
        if (srcUrl) media.push({ type: m.type === 'photo' ? 'photo' : 'video', src: srcUrl });
      }
    }
    if (!media.length && s.isLive) media.push({ type: 'live', src: '' });
    const viewers = Number(s.watching || 0) || Number(s.watched || 0) || 0;
    return {
      id,
      handle,
      name: String(u.name || s.name || handle),
      avatar: String(u.avatar || s.avatar || ''),
      verified: Boolean(u.blueVerified || s.blueVerified || s.verified || (u.verifiedType && u.verifiedType !== 'None')),
      verifiedType: u.verifiedType || s.verifiedType || null,
      following: Boolean(u.following || s.following),
      text: String(s.text || ''),
      createdAt: s.createdAt || '',
      likes: Number(s.likes || 0) || 0,
      isLive: Boolean(s.isLive),
      hasVideo: Boolean(s.isLive || s.video || s.poster || s.url || media.some((m) => m.type !== 'photo')),
      viewers,
      media: media.slice(0, 4),
      url: 'https://x.com/' + handle + '/status/' + id,
    };
  }

  let embedLayerRef = null;

  function closeEmbedModal() {
    if (embedLayerRef) {
      try { embedLayerRef._xcCleanup?.(); } catch { /* ignore */ }
      embedLayerRef.remove();
      embedLayerRef = null;
    }
  }

  function openEmbedModal(src, anchorEl) {
    closeEmbedModal();
    const post = normalizeEmbedPost(src);
    const host = (anchorEl?.isConnected && anchorEl.closest?.('.xc-root'))
      || (isPipActive() && pipRootEl && pipRootEl.isConnected && anchorEl?.ownerDocument === pipRootEl.ownerDocument ? pipRootEl : null)
      || rootEl;
    if (!host) return null;
    const doc = host.ownerDocument || document;
    const win = doc.defaultView || window;
    const mk = (tag, cls, text) => {
      const n = doc.createElement(tag);
      if (cls) n.className = cls;
      if (text !== undefined) n.textContent = text;
      return n;
    };
    const icon = (name, size) => {
      const i = globalThis.XC_ICONS.createIcon(name, size);
      return doc !== document ? doc.importNode(i, true) : i;
    };

    const isDayNow = Boolean(host.classList.contains('xc-theme-day') || host.classList.contains('is-day') || doc.body?.classList?.contains('is-day'));
    const layer = mk('div', 'xc-embed-layer' + (isDayNow ? ' is-day' : ''));
    layer.dataset.testid = 'xclipEmbedModal';
    const dlg = mk('div', 'xc-embed-dialog');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', 'Embed this post');

    const head = mk('div', 'xc-embed-head');
    const title = mk('h2', 'xc-embed-title', 'Embed this post');
    const closeBtn = mk('button', 'xc-embed-close');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.appendChild(icon('close', 20));
    head.append(title, closeBtn);

    const body = mk('div', 'xc-embed-body');
    const left = mk('div', 'xc-embed-preview-col');
    const right = mk('div', 'xc-embed-options-col');

    // ---- Left: live preview card ----
    const card = mk('div', 'xc-embed-card');
    card.dataset.theme = 'light';
    const cardTop = mk('div', 'xc-emb-top');
    const av = mk('img', 'xc-emb-avatar');
    av.alt = '';
    av.referrerPolicy = 'no-referrer';
    if (post.avatar) av.src = post.avatar;
    const who = mk('div', 'xc-emb-who');
    const nameRow = mk('div', 'xc-emb-name-row');
    nameRow.appendChild(mk('span', 'xc-emb-name', post.name));
    if (post.verified) {
      try {
        const vb = globalThis.XC_ICONS.createVerifiedBadge(post.verifiedType || 'Blue', 16);
        nameRow.appendChild(doc !== document ? doc.importNode(vb, true) : vb);
      } catch { /* ignore */ }
    }
    const subRow = mk('div', 'xc-emb-sub-row');
    subRow.append(mk('span', 'xc-emb-handle', '@' + post.handle), mk('span', 'xc-emb-dot', '·'),
      mk('span', 'xc-emb-follow', post.following ? 'Following' : 'Follow'));
    who.append(nameRow, subRow);
    const xlogo = mk('span', 'xc-emb-xlogo');
    xlogo.appendChild(icon('xLogo', 20));
    cardTop.append(av, who, xlogo);
    card.appendChild(cardTop);

    if (post.text) {
      const txtEl = mk('div', 'xc-emb-text');
      try {
        const rich = globalThis.XC_COMMENTS?.buildRichText?.(post.text);
        if (rich) txtEl.appendChild(doc !== document ? doc.importNode(rich, true) : rich);
        else txtEl.textContent = post.text;
      } catch { txtEl.textContent = post.text; }
      card.appendChild(txtEl);
    }

    if (post.media.length) {
      const mediaWrap = mk('div', 'xc-emb-media' + (post.media.length > 1 ? ' is-grid' : ''));
      post.media.forEach((m, idx) => {
        const cell = mk('div', 'xc-emb-media-cell');
        if (m.src) {
          const img = mk('img', 'xc-emb-media-img');
          img.alt = '';
          img.referrerPolicy = 'no-referrer';
          img.src = m.src;
          cell.appendChild(img);
        }
        if (m.type !== 'photo') {
          const play = mk('div', 'xc-emb-play');
          play.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path fill="#fff" d="M8 5.5v13l10.5-6.5z"/></svg>';
          cell.appendChild(play);
          if (idx === 0) {
            const pill = mk('div', 'xc-emb-watch', 'Watch on X');
            cell.appendChild(pill);
          }
          if (post.isLive && idx === 0) {
            const lb = mk('div', 'xc-emb-live');
            lb.append(mk('span', 'xc-emb-live-word', 'LIVE'));
            if (post.viewers > 0) {
              const fc = globalThis.XC_COMMENTS?.formatCount?.(post.viewers) || String(post.viewers);
              lb.appendChild(mk('span', 'xc-emb-live-viewers', fc + ' viewers'));
            }
            cell.appendChild(lb);
          }
        }
        mediaWrap.appendChild(cell);
      });
      card.appendChild(mediaWrap);
    }

    const ts = Date.parse(post.createdAt || '');
    let timeTxt = '';
    if (Number.isFinite(ts)) {
      const d = new Date(ts);
      timeTxt = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) + ' · '
        + d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    }
    if (timeTxt) card.appendChild(mk('div', 'xc-emb-time', timeTxt));

    const actions = mk('div', 'xc-emb-actions');
    const likeA = mk('span', 'xc-emb-act xc-emb-like');
    likeA.append(icon('heartSolid', 18), mk('span', '', globalThis.XC_COMMENTS?.formatCount?.(post.likes) || (post.likes ? String(post.likes) : '')));
    const replyA = mk('span', 'xc-emb-act xc-emb-reply');
    replyA.append(icon('comment', 18), mk('span', '', 'Reply'));
    const copyA = mk('span', 'xc-emb-act xc-emb-copylink');
    copyA.append(icon('link', 18), mk('span', '', 'Copy link'));
    actions.append(likeA, replyA, copyA);
    card.appendChild(actions);
    const readMore = mk('a', 'xc-emb-readmore', 'Read more on X');
    readMore.href = post.url;
    readMore.target = '_blank';
    readMore.rel = 'noopener noreferrer';
    card.appendChild(readMore);
    left.appendChild(card);

    // ---- Right: options ----
    let embedType = 'post';
    let theme = 'light';
    let lang = '';
    let codeText = buildFallbackEmbedCode(post, theme, lang, embedType);
    let reqSeq = 0;

    let typeLbl = null;
    let typeSeg = null;
    let postTypeBtn = null;
    let videoTypeBtn = null;
    if (post.hasVideo) {
      typeLbl = mk('div', 'xc-embed-label', 'Embed');
      typeSeg = mk('div', 'xc-embed-seg');
      typeSeg.setAttribute('role', 'radiogroup');
      typeSeg.dataset.testid = 'xclipEmbedType';
      postTypeBtn = mk('button', 'xc-embed-seg-btn is-active', 'Post');
      videoTypeBtn = mk('button', 'xc-embed-seg-btn', 'Video');
      for (const b of [postTypeBtn, videoTypeBtn]) { b.type = 'button'; b.setAttribute('role', 'radio'); }
      postTypeBtn.setAttribute('aria-checked', 'true');
      videoTypeBtn.setAttribute('aria-checked', 'false');
      typeSeg.append(postTypeBtn, videoTypeBtn);
    }

    const themeLbl = mk('div', 'xc-embed-label', 'Theme');
    const seg = mk('div', 'xc-embed-seg');
    seg.setAttribute('role', 'radiogroup');
    const lightBtn = mk('button', 'xc-embed-seg-btn is-active', 'Light');
    const darkBtn = mk('button', 'xc-embed-seg-btn', 'Dark');
    for (const b of [lightBtn, darkBtn]) { b.type = 'button'; b.setAttribute('role', 'radio'); }
    seg.append(lightBtn, darkBtn);

    const langLbl = mk('label', 'xc-embed-label', 'Language');
    const langWrap = mk('div', 'xc-embed-select-wrap');
    const sel = mk('select', 'xc-embed-select');
    sel.dataset.testid = 'xclipEmbedLang';
    for (const [code, label] of EMBED_LANGS) {
      const o = mk('option', '', label);
      o.value = code;
      sel.appendChild(o);
    }
    langLbl.htmlFor = '';
    langWrap.appendChild(sel);

    const codeLbl = mk('div', 'xc-embed-label', 'Code');
    const codeBox = mk('pre', 'xc-embed-code');
    codeBox.dataset.testid = 'xclipEmbedCode';
    codeBox.tabIndex = 0;
    const codeInner = mk('code', '', codeText);
    codeBox.appendChild(codeInner);

    const legal = mk('div', 'xc-embed-legal');
    const mkLink = (text, href) => {
      const a = mk('a', '', text);
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      return a;
    };
    legal.append('By embedding X content in your website or app, you are agreeing to the ',
      mkLink('Developer Agreement', 'https://developer.x.com/en/developer-terms/agreement'), ' and ',
      mkLink('Developer Policy', 'https://developer.x.com/en/developer-terms/policy'), '.');

    const copyBtn = mk('button', 'xc-embed-copy', 'Copy code');
    copyBtn.type = 'button';
    copyBtn.dataset.testid = 'xclipEmbedCopy';

    if (typeLbl && typeSeg) right.append(typeLbl, typeSeg);
    right.append(themeLbl, seg, langLbl, langWrap, codeLbl, codeBox, legal, copyBtn);
    body.append(left, right);
    dlg.append(head, body);
    layer.appendChild(dlg);

    // v1.4.65: Ensure mouse wheel scrolls the Embed modal regardless of where the cursor is hovered (preview card, video, header, options).
    layer.addEventListener('wheel', (ev) => {
      ev.stopPropagation();
      const dy = Number(ev.deltaY || 0);
      if (!dy) return;
      const canScrollDir = (el) => {
        if (!el) return false;
        const max = el.scrollHeight - el.clientHeight;
        if (max <= 1) return false;
        return dy > 0 ? el.scrollTop < max - 1 : el.scrollTop > 0;
      };
      // Walk up from hovered target inside the dialog to see if a nested scrollable element can absorb this delta.
      let cur = ev.target && ev.target.nodeType === 1 ? ev.target : null;
      while (cur && cur !== dlg) {
        if (canScrollDir(cur)) return; // native scroll handles it cleanly
        cur = cur.parentElement;
      }
      // Otherwise forward wheel delta to whichever modal container can scroll (body, options, or preview).
      const fallback = [body, right, left].find(canScrollDir);
      if (fallback) {
        fallback.scrollTop += dy;
        ev.preventDefault();
      }
    }, { passive: false });

    const refreshCode = () => {
      const seq = ++reqSeq;
      codeText = buildFallbackEmbedCode(post, theme, lang, embedType);
      codeInner.textContent = codeText;
      fetchEmbedCode(post, theme, lang, embedType).then((html) => {
        if (seq !== reqSeq || !layer.isConnected) return;
        codeText = String(html || '').trim() + '\n';
        codeInner.textContent = codeText;
      });
    };
    const applyEmbedType = (kind) => {
      embedType = kind === 'video' ? 'video' : 'post';
      card.dataset.embedType = embedType;
      card.classList.toggle('is-video-only', embedType === 'video');
      if (postTypeBtn && videoTypeBtn) {
        postTypeBtn.classList.toggle('is-active', embedType === 'post');
        videoTypeBtn.classList.toggle('is-active', embedType === 'video');
        postTypeBtn.setAttribute('aria-checked', embedType === 'post' ? 'true' : 'false');
        videoTypeBtn.setAttribute('aria-checked', embedType === 'video' ? 'true' : 'false');
      }
      refreshCode();
    };
    const applyTheme = (t) => {
      theme = t;
      card.dataset.theme = t;
      lightBtn.classList.toggle('is-active', t === 'light');
      darkBtn.classList.toggle('is-active', t === 'dark');
      lightBtn.setAttribute('aria-checked', t === 'light' ? 'true' : 'false');
      darkBtn.setAttribute('aria-checked', t === 'dark' ? 'true' : 'false');
      refreshCode();
    };
    if (postTypeBtn && videoTypeBtn) {
      postTypeBtn.addEventListener('click', () => applyEmbedType('post'));
      videoTypeBtn.addEventListener('click', () => applyEmbedType('video'));
    }
    lightBtn.addEventListener('click', () => applyTheme('light'));
    darkBtn.addEventListener('click', () => applyTheme('dark'));
    sel.addEventListener('change', () => { lang = sel.value; refreshCode(); });

    let copiedTimer = 0;
    copyBtn.addEventListener('click', async () => {
      const txt = codeText;
      let ok = false;
      try { await win.navigator.clipboard.writeText(txt); ok = true; } catch { /* ignore */ }
      if (!ok) {
        try {
          const ta = mk('textarea');
          ta.value = txt;
          ta.style.cssText = 'position:fixed;opacity:0;';
          layer.appendChild(ta);
          ta.select();
          ok = doc.execCommand('copy');
          ta.remove();
        } catch { /* ignore */ }
      }
      copyBtn.textContent = 'Copied!';
      win.clearTimeout(copiedTimer);
      copiedTimer = win.setTimeout(() => { copyBtn.textContent = 'Copy code'; }, 1600);
    });

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeEmbedModal();
      }
    };
    layer.addEventListener('pointerdown', (e) => { if (e.target === layer) closeEmbedModal(); });
    closeBtn.addEventListener('click', () => closeEmbedModal());
    // Window capture runs before the player's document-level shortcut handler.
    win.addEventListener('keydown', onKey, true);
    layer._xcCleanup = () => win.removeEventListener('keydown', onKey, true);

    host.appendChild(layer);
    embedLayerRef = layer;
    applyTheme('light');
    try { dlg.tabIndex = -1; dlg.focus({ preventScroll: true }); } catch { /* ignore */ }
    return layer;
  }

  function openPosterMenu(anchorEl, item) {
    const menuHost = (anchorEl?.isConnected && anchorEl.closest?.('.xc-root')) || rootEl;
    const menuDoc = menuHost.ownerDocument || document;
    const existing = menuHost.querySelector('.xc-poster-menu');
    if (existing) { existing.remove(); return; }
    closeAllMenus();

    const handle = item.user.screenName || 'user';
    const uid = item.user.id || '';
    const postId = String((item.isLive && item.tweetId) || item.id || '');
    const url = 'https://x.com/' + handle + '/status/' + postId;
    const viewer = globalThis.XC_API?.viewerId?.() || '';
    const isOwn = Boolean(viewer && uid && String(uid) === String(viewer));

    const pop = menuDoc.createElement('div');
    pop.className = 'xc-menu-pop xc-poster-menu';
    pop.setAttribute('role', 'menu');


    const entries = isOwn ? [
      {
        icon: 'trash',
        label: 'Delete',
        danger: true,
        run: async () => {
          const ok = await showConfirmDialog({
            title: 'Delete post?',
            message: 'This can’t be undone and it will be removed from your profile and the timeline.',
            confirmText: 'Delete',
            danger: true,
          });
          if (!ok) return;
          try { await globalThis.XC_API?.deleteTweet?.(item.id); } catch { /* ignore */ }
        },
      },
      {
        icon: 'pin',
        label: 'Pin to your profile',
        run: async () => {
          try { await globalThis.XC_API?.setPinned?.(item.id, true); } catch { /* ignore */ }
        },
      },
      {
        icon: 'highlight',
        label: item.user.blueVerified ? 'Add/remove from Highlights' : 'Highlight on your profile',
        run: () => window.open(item.user.blueVerified ? url : 'https://x.com/i/premium_sign_up', '_blank', 'noopener'),
      },
      {
        icon: 'list',
        label: 'Add/remove from Lists',
        run: () => window.open(uid ? ('https://x.com/i/lists/add_member?user_id=' + uid) : ('https://x.com/' + handle + '/lists'), '_blank', 'noopener'),
      },
      {
        icon: item.conversationMuted ? 'unmute' : 'mute',
        label: item.conversationMuted ? 'Unmute this conversation' : 'Mute this conversation',
        run: async () => {
          const next = !item.conversationMuted;
          item.conversationMuted = next;
          try { await globalThis.XC_API?.setConversationMute?.(item.id, next); } catch { /* ignore */ }
        },
      },
      {
        icon: 'disclosure',
        label: 'Add/remove content disclosure',
        run: () => window.open(url, '_blank', 'noopener'),
      },
      {
        icon: 'comment',
        label: 'Change who can reply',
        run: () => window.open(url, '_blank', 'noopener'),
      },
      {
        icon: 'analytics',
        label: 'View post activity',
        run: () => window.open(url + '/quotes', '_blank', 'noopener'),
      },
      {
        icon: 'embed',
        label: 'Embed post',
        run: () => openEmbedModal(item.isLive && item.tweetId ? { ...item, id: item.tweetId } : item, anchorEl),
      },
      {
        icon: 'analytics',
        label: 'View post analytics',
        run: () => window.open(url + '/analytics', '_blank', 'noopener'),
      },
    ] : [
      {
        icon: item.user.following ? 'unfollow' : 'follow',
        label: (item.user.following ? 'Unfollow @' : 'Follow @') + handle,
        run: async () => {
          const next = !item.user.following;
          item.user.following = next;
          try { await globalThis.XC_API?.setFollow?.(uid, next); } catch { /* ignore */ }
        },
      },
      {
        icon: 'list',
        label: 'Add/remove from Lists',
        run: () => window.open(uid ? ('https://x.com/i/lists/add_member?user_id=' + uid) : ('https://x.com/' + handle + '/lists'), '_blank', 'noopener'),
      },
      {
        icon: item.user.muting ? 'unmute' : 'mute',
        label: (item.user.muting ? 'Unmute @' : 'Mute @') + handle,
        run: async () => {
          const next = !item.user.muting;
          item.user.muting = next;
          try { await globalThis.XC_API?.setMute?.(uid, next); } catch { /* ignore */ }
        },
      },
      {
        icon: 'block',
        label: (item.user.blocking ? 'Unblock @' : 'Block @') + handle,
        run: async () => {
          const next = !item.user.blocking;
          if (next) {
            const ok = await showConfirmDialog({
              title: 'Block @' + handle + '?',
              message: '@' + handle + ' will no longer be able to follow or message you, and you will not see notifications from them.',
              confirmText: 'Block',
              danger: true,
            });
            if (!ok) return;
          }
          item.user.blocking = next;
          try { await globalThis.XC_API?.setBlock?.(uid, next); } catch { /* ignore */ }
        },
      },
      {
        icon: 'analytics',
        label: 'View post activity',
        run: () => window.open(url + '/quotes', '_blank', 'noopener'),
      },
      {
        icon: 'embed',
        label: 'Embed post',
        run: () => openEmbedModal(item.isLive && item.tweetId ? { ...item, id: item.tweetId } : item, anchorEl),
      },
      {
        icon: 'report',
        label: 'Report post',
        run: () => window.open(reportPostUrl(postId, uid), '_blank', 'noopener'),
      },
      ...(item.isLive ? [{
        icon: 'report',
        label: 'Report Broadcast',
        run: () => window.open(reportBroadcastUrl(postId, uid), '_blank', 'noopener'),
      }] : []),
      {
        icon: 'note',
        label: 'Request Community Note',
        run: () => window.open('https://x.com/i/communitynotes/noterequest/' + item.id, '_blank', 'noopener'),
      },
    ];

    for (const ent of entries) {
      const btn = menuDoc.createElement('button');
      btn.type = 'button';
      btn.className = 'xc-menu-item' + (ent.danger ? ' is-danger' : '');
      btn.setAttribute('role', 'menuitem');
      const entIco = globalThis.XC_ICONS.createIcon(ent.icon, 18);
      btn.append(
        menuDoc !== document ? menuDoc.importNode(entIco, true) : entIco,
        Object.assign(menuDoc.createElement('span'), { textContent: ent.label }),
      );
      btn.addEventListener('click', () => {
        pop.remove();
        ent.run();
      });
      pop.appendChild(btn);
    }

    menuHost.appendChild(pop);

    // Anchor right-aligned to the 3-dot button opening upward (falling back below), clamped inside viewport
    const pad = 8;
    const menuWin = menuDoc.defaultView || window;
    const vw = menuWin.innerWidth;
    const vh = menuWin.innerHeight;
    pop.style.maxHeight = Math.max(160, vh - pad * 2) + 'px';
    const ar = anchorEl.getBoundingClientRect();
    const pr = pop.getBoundingClientRect();
    let left = ar.right - pr.width;
    left = Math.max(pad, Math.min(left, vw - pr.width - pad));
    let top = ar.top - pr.height - 6;
    if (top < pad && ar.bottom + 6 + pr.height <= vh - pad) top = ar.bottom + 6;
    top = Math.max(pad, Math.min(top, vh - pr.height - pad));
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';

    const onDown = (e) => {
      if (!pop.isConnected) { menuDoc.removeEventListener('pointerdown', onDown, true); return; }
      if (pop.contains(e.target) || anchorEl.contains(e.target)) return;
      pop.remove();
      menuDoc.removeEventListener('pointerdown', onDown, true);
    };
    setTimeout(() => menuDoc.addEventListener('pointerdown', onDown, true), 0);
  }

  function openQualityMenu(anchorEl, item) {
    const existing = rootEl.querySelector('.xc-quality-pop');
    if (existing) { existing.remove(); return; }
    const variants = item.variants || [];
    const hlsLevels = (activeHls && Array.isArray(activeHls.levels)) ? activeHls.levels : [];
    const isHlsLive = Boolean(item.isLive || hlsLevels.length > 0);
    if (!isHlsLive && !variants.length) return;

    const pop = document.createElement('div');
    pop.className = 'xc-menu-pop xc-quality-pop';
    pop.setAttribute('role', 'menu');
    pop.setAttribute('aria-label', 'Video quality');

    const heading = document.createElement('div');
    heading.className = 'xc-menu-heading';
    heading.textContent = 'Quality';
    pop.appendChild(heading);

    let options = [];
    let activeKey = 0;

    if (isHlsLive) {
      const byHeight = new Map();
      hlsLevels.forEach((lv, idx) => {
        const h = Number(lv?.height || 0);
        const br = Number(lv?.bitrate || 0);
        const key = h > 0 ? h : ('idx-' + idx);
        const prev = byHeight.get(key);
        if (!prev || br > prev.br) byHeight.set(key, { idx, h, br });
      });
      const sorted = [...byHeight.values()].sort((a, b) => (b.h - a.h) || (b.br - a.br));
      const curLvl = (activeHls && typeof activeHls.nextLevel === 'number' && activeHls.nextLevel >= 0)
        ? activeHls.nextLevel
        : ((activeHls && typeof activeHls.currentLevel === 'number' && activeHls.currentLevel >= 0 && activeHls.autoLevelEnabled === false)
          ? activeHls.currentLevel
          : -1);
      activeKey = curLvl;
      options.push({ q: -1, levelIdx: -1, h: 0, label: 'Auto (Best available)', isHls: true });
      if (sorted.length > 0) {
        sorted.forEach((lv, i) => {
          const baseLbl = lv.h > 0 ? (lv.h + 'p') : (lv.br > 0 ? Math.round(lv.br / 1000) + ' kbps' : ('Level ' + (i + 1)));
          const label = i === 0 ? (lv.h > 0 ? baseLbl + ' (Original)' : 'Original') : baseLbl;
          options.push({ q: lv.idx, levelIdx: lv.idx, h: lv.h, label, isHls: true });
        });
      } else {
        options.push({ q: 0, levelIdx: 0, h: 0, label: 'Original', isHls: true });
      }
    } else {
      const seenHeights = new Map();
      variants.forEach((v, idx) => {
        const h = variantHeight(v, idx);
        const lbl = h ? h + 'p' : variantLabel(v, idx);
        const key = h || lbl;
        if (!seenHeights.has(key)) seenHeights.set(key, { v, idx, h, lbl });
      });
      activeKey = prefs.quality || 0;
      options = [
        { q: 0, label: 'Best available', variant: variants[0], idx: 0 },
        ...[...seenHeights.values()]
          .sort((a, b) => (b.h || 0) - (a.h || 0))
          .map((e) => ({ q: e.h || (e.idx + 1), label: e.lbl, variant: e.v, idx: e.idx })),
      ];
    }

    const switchVariant = (opt) => {
      pop.remove();
      if (opt.isHls) {
        if (activeHls) {
          activeHls.currentLevel = opt.levelIdx;
          activeHls.nextLevel = opt.levelIdx;
          activeHls.loadLevel = opt.levelIdx;
        }
        prefs.liveQuality = opt.levelIdx === -1 ? 0 : (opt.h || 0);
        savePlayerPrefs(prefs);
        if (ui?.qualityLbl) {
          ui.qualityLbl.textContent = opt.levelIdx === -1 ? 'LIVE' : (opt.h > 0 ? opt.h + 'p' : 'Orig');
        }
        return;
      }
      prefs.quality = opt.q;
      savePlayerPrefs(prefs);
      const targetVar = opt.q === 0 ? variants[0] : opt.variant;
      if (!targetVar?.url) return;
      const curSrc = ui.video.currentSrc || ui.video.src;
      ui.qualityLbl.textContent = variantLabel(targetVar, opt.idx);
      if (curSrc === targetVar.url) return;
      const t = ui.video.currentTime || 0;
      const wasPaused = ui.video.paused;
      activeVariantIdx = opt.idx;
      ui.video.src = targetVar.url;
      ui.video.addEventListener('loadedmetadata', () => {
        ui.video.currentTime = Math.min(t, ui.video.duration || t);
        if (!wasPaused) ui.video.play().catch(() => {});
      }, { once: true });
    };

    for (const opt of options) {
      const isSelected = opt.isHls
        ? (opt.levelIdx === activeKey)
        : ((prefs.quality === 0 && opt.q === 0) || (prefs.quality > 0 && prefs.quality === opt.q));
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'xc-menu-item' + (isSelected ? ' is-active' : '');
      btn.setAttribute('role', 'menuitemradio');
      btn.setAttribute('aria-checked', String(isSelected));
      btn.dataset.q = String(opt.q);
      const txt = document.createElement('span');
      txt.textContent = opt.label;
      btn.appendChild(txt);
      if (isSelected) {
        const chk = document.createElement('span');
        chk.className = 'xc-menu-check';
        chk.appendChild(globalThis.XC_ICONS.createIcon('check', 16));
        btn.appendChild(chk);
      }
      btn.addEventListener('click', () => switchVariant(opt));
      pop.appendChild(btn);
    }

    rootEl.appendChild(pop);
    const ar = anchorEl.getBoundingClientRect();
    const pr = pop.getBoundingClientRect();
    const isFs = Boolean(
      document.fullscreenElement === rootEl ||
      rootEl.classList.contains('xc-fullscreen') ||
      rootEl.classList.contains('is-fullscreen')
    );
    const drawerW = (!isFs && commentsOpen && drawer?.el) ? drawer.el.getBoundingClientRect().width : 0;
    const stageRight = window.innerWidth - drawerW;
    let left = ar.right + 10;
    const ownerDoc = pop.ownerDocument || document;
    const ownerWin = ownerDoc.defaultView || window;
    // In fullscreen mode or whenever opening to the right would clip past the viewport/drawer edge, flip to the LEFT of the rail button
    if (isFs || (left + pr.width > Math.min(stageRight, ownerWin.innerWidth) - 12)) {
      left = ar.left - pr.width - 10;
    }
    left = Math.max(12, Math.min(left, ownerWin.innerWidth - pr.width - 12));
    const top = Math.max(12, Math.min(ar.bottom - pr.height, ownerWin.innerHeight - pr.height - 12));
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';

    const onDown = (e) => {
      if (!pop.isConnected) { ownerDoc.removeEventListener('pointerdown', onDown, true); return; }
      if (pop.contains(e.target) || anchorEl.contains(e.target)) return;
      pop.remove();
      ownerDoc.removeEventListener('pointerdown', onDown, true);
    };
    setTimeout(() => ownerDoc.addEventListener('pointerdown', onDown, true), 0);
  }

  function updateAmbientCanvas() {
    if (!rootEl || !ui?.ambientCanvas || !ui?.video) return;
    if (rootEl.dataset.stageBg !== 'ambient') return;
    const vid = ui.video;
    if (vid.readyState >= 2 && vid.videoWidth > 0) {
      try {
        const ctx = ui.ambientCanvas.getContext('2d');
        ctx.drawImage(vid, 0, 0, ui.ambientCanvas.width, ui.ambientCanvas.height);
      } catch { /* cross-origin canvas fallback uses xc-ambient-img */ }
    }
  }

  function applyAspectRatio(w, h) {
    if (!ui?.card || !w || !h) return;
    const ratio = Math.max(0.35, Math.min(2.4, Number(w) / Number(h)));
    if (!Number.isFinite(ratio) || ratio <= 0) return;
    const val = ratio.toFixed(4);
    ui.card.style.setProperty('--ar', val);
    ui.stageCenter?.style.setProperty('--ar', val);
    rootEl?.style.setProperty('--ar', val);
  }

  let slideAnimTimer = 0;
  function triggerSlideTransition(dir) {
    if (!ui?.card || !dir) return;
    clearTimeout(slideAnimTimer);
    ui.card.classList.remove('xc-slide-next', 'xc-slide-prev');
    void ui.card.offsetWidth;
    ui.card.classList.add(dir > 0 ? 'xc-slide-next' : 'xc-slide-prev');
    slideAnimTimer = setTimeout(() => {
      ui?.card?.classList.remove('xc-slide-next', 'xc-slide-prev');
    }, 300);
  }

  function renderCurrentItem() {
    const item = items[activeIndex];
    if (!item || !ui) return;

    // Apply video's true aspect ratio (--ar) immediately so portrait, square, and landscape videos all fit 1:1
    const arPair = Array.isArray(item.aspectRatio) && item.aspectRatio[0] > 0 && item.aspectRatio[1] > 0
      ? item.aspectRatio
      : [9, 16];
    applyAspectRatio(arPair[0], arPair[1]);

    // Video source (respects Best available = 0 or chosen resolution; HLS for LIVE streams)
    const myGen = ++renderGen;
    const picked = pickVariantForQuality(item.variants, prefs.quality);
    const firstVar = picked.variant || item.variants[0] || { url: item.url };
    ui.video.poster = item.poster || '';
    ui.ambientImg.src = item.poster || '';
    if (item.isLive) setLivePoster(ui.video, item);
    else clearLivePoster();
    ui.video.volume = prefs.volume;
    ui.video.muted = prefs.muted;
    ui.video.playbackRate = item.isLive ? 1 : prefs.speed;
    activeVariantIdx = picked.idx || 0;
    ui.video.loop = item.isLive ? false : !prefs.autoplay;
    updateLiveBadgeUi(item);

    if (item.isLive) {
      const myLiveSeq = firstVar?.url
        ? attachMediaSource(ui.video, firstVar.url, myGen)
        : attachMediaSource(ui.video, '', myGen);
      if (firstVar?.url) ui.video.play().catch(() => {});
      // Start playback as soon as stream URL is ready — never wait for BroadcastQuery metadata!
      resolveLiveStreamUrl(item).then(() => {
        if (!rootEl || !rootEl.isConnected || renderGen !== myGen || items[activeIndex] !== item) return;
        if (item._liveDead || !item.url) {
          skipFailedLive(myGen);
          return;
        }
        if (!firstVar?.url && item.url && liveLoadSeq === myLiveSeq) {
          attachMediaSource(ui.video, item.url, myGen);
          ui.video.play().catch(() => {});
        }
        if (drawer) drawer.setPost(item);
        pipSyncFn?.();
      });
      resolveLiveMetadata(item).then(() => {
        if (!rootEl || !rootEl.isConnected || renderGen !== myGen || items[activeIndex] !== item) return;
        updateLiveBadgeUi(item);
        const fmtLive = globalThis.XC_COMMENTS.formatCount;
        ui.likeBtn.classList.toggle('is-liked', item.liked);
        ui.likeLbl.textContent = fmtLive(item.likes) || 'Like';
        ui.commentLbl.textContent = fmtLive(item.replies) || 'Reply';
        ui.repostBtn.classList.toggle('is-reposted', item.retweeted);
        ui.repostLbl.textContent = fmtLive(item.retweets) || 'Repost';
        if (drawer) drawer.setPost(item);
        pipSyncFn?.();
      });
      prefetchUpcomingLiveStreams(activeIndex);
    } else {
      attachMediaSource(ui.video, firstVar?.url || '', myGen);
      applyCaptions(ui.video);
      ui.video.play().catch(() => {});
      syncWarmPool(activeIndex);
      scheduleNeighborPrefetch(activeIndex, myGen);
    }

    clearInterval(seenTimer);
    if (!item._xcSeen && !item.isLive) {
      const watchIdx = activeIndex;
      seenTimer = setInterval(() => {
        if (!rootEl || !rootEl.isConnected || activeIndex !== watchIdx || !ui?.video) {
          clearInterval(seenTimer);
          return;
        }
        if (ui.video.currentTime >= 2 || (ui.video.ended && ui.video.currentTime > 0)) {
          clearInterval(seenTimer);
          item._xcSeen = true;
          try { globalThis.XClipFeed?.seen?.mark?.(item); } catch { /* ignore */ }
          try { feedSource?.noteWatched?.(item); } catch { /* ignore */ }
        }
      }, 500);
    }

    // Scrubber reset (full red/accent bar for LIVE streams)
    ui.scrubFill.style.width = item.isLive ? '100%' : '0%';
    ui.scrubThumb.style.left = item.isLive ? '100%' : '0%';

    // Author overlay
    ui.authorAvatar.src = item.user.avatar || '';
    ui.authorAvatar.alt = item.user.name || '';
    ui.authorName.textContent = item.user.name || item.user.screenName || '';
    ui.authorHandle.textContent = item.user.screenName ? '@' + item.user.screenName : '';

    ui.resetZoom?.();
    ui.cancelHold?.();
    pipResetZoomFn?.();
    prefetchProfilesAndAvatars(activeIndex);
    ui.captionText.innerHTML = '';
    const capFull = String(item.text || '');
    ui.setCaptionExpanded?.(false);
    ui.captionText.appendChild(globalThis.XC_COMMENTS.buildRichText(capFull));
    if (ui.liveStartedEl) {
      const st = item.isLive ? formatStartedAgo(item.startedAtMs) : '';
      ui.liveStartedEl.textContent = st;
      ui.liveStartedEl.hidden = !st;
    }
    ui.syncCaptionUi?.();

    // Action rail stats
    const fmt = globalThis.XC_COMMENTS.formatCount;
    ui.likeBtn.classList.toggle('is-liked', item.liked);
    ui.likeIco.innerHTML = '';
    ui.likeIco.appendChild(globalThis.XC_ICONS.createIcon(item.liked ? 'heartSolid' : 'heart', 20));
    ui.likeLbl.textContent = fmt(item.likes) || 'Like';

    ui.commentBtn.classList.toggle('is-active', commentsOpen);
    ui.commentLbl.textContent = fmt(item.replies) || 'Reply';

    ui.repostBtn.classList.toggle('is-reposted', item.retweeted);
    ui.repostLbl.textContent = fmt(item.retweets) || 'Repost';

    ui.saveBtn.classList.toggle('is-bookmarked', item.bookmarked);
    ui.saveIco.innerHTML = '';
    ui.saveIco.appendChild(globalThis.XC_ICONS.createIcon(item.bookmarked ? 'bookmarkSolid' : 'bookmark', 20));
    ui.saveLbl.textContent = item.bookmarked ? 'Saved' : 'Save';

    ui.qualityLbl.textContent = item.isLive ? 'LIVE' : variantLabel(firstVar, 0);
    syncVolumeUi();
    syncSpeedUi();

    ui.prevBtn.disabled = activeIndex <= 0;

    // Persist state (skip synthetic live: IDs)
    try {
      if (item.id && !String(item.id).startsWith('live:')) {
        globalThis.XClipState?.save?.({ postId: item.id, handle: item.user.screenName });
      }
    } catch { /* ignore */ }

    // Update comments drawer
    if (drawer) drawer.setPost(item);

    // Dynamic tooltips on stateful buttons
    ui.likeBtn.title = item.liked ? 'Unlike (L)' : 'Like (L)';
    ui.repostBtn.title = item.retweeted ? 'Undo repost' : 'Repost';
    ui.saveBtn.title = item.bookmarked ? 'Remove bookmark (B)' : 'Bookmark (B)';
    ui.commentBtn.title = commentsOpen ? 'Hide replies (C)' : 'Show replies (C)';

    pipSyncFn?.();

    // Prefetch more if near end
    if (items.length - activeIndex <= 4) fetchMoreItems();
  }

  function syncVolumeUi() {
    if (!ui) return;
    const muted = prefs.muted || prefs.volume === 0;
    ui.volIco.innerHTML = '';
    ui.volIco.appendChild(globalThis.XC_ICONS.createIcon(muted ? 'volumeMute' : (prefs.volume < 0.5 ? 'volumeLow' : 'volumeHigh'), 20));
    pipSyncFn?.();
    ui.volLbl.textContent = muted ? 'Muted' : Math.round(prefs.volume * 100) + '%';
    ui.volSlider?.sync();
  }

  function syncSpeedUi() {
    if (!ui) return;
    const liveNow = isCurrentlyLive();
    if (ui.speedBtn) {
      ui.speedBtn.disabled = liveNow;
      ui.speedBtn.setAttribute('aria-disabled', liveNow ? 'true' : 'false');
      ui.speedBtn.title = liveNow
        ? 'Playback speed disabled for live streams'
        : 'Playback speed (0.25x – 2x, double-click button to reset)';
    }
    if (ui.speedWrap) {
      ui.speedWrap.classList.toggle('is-disabled', liveNow);
      if (liveNow) ui.speedWrap.classList.remove('is-open');
    }
    if (liveNow) {
      if (ui.video) ui.video.playbackRate = 1;
      ui.speedLbl.textContent = '1x';
      if (ui.speedReadout) ui.speedReadout.textContent = '1x';
      return;
    }
    if (ui.video) ui.video.playbackRate = prefs.speed;
    ui.speedLbl.textContent = formatSpeed(prefs.speed);
    if (ui.speedReadout) ui.speedReadout.textContent = formatSpeed(prefs.speed);
    ui.speedSlider?.sync();
  }

  const preloadedAvatarUrls = new Set();
  const preloadedAvatarImgs = [];
  function preloadAvatarUrl(url) {
    const u = String(url || '').trim();
    if (!u || preloadedAvatarUrls.has(u)) return;
    if (preloadedAvatarUrls.size > 300) preloadedAvatarUrls.clear();
    preloadedAvatarUrls.add(u);
    try {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.src = u;
      preloadedAvatarImgs.push(img);
      if (preloadedAvatarImgs.length > 48) preloadedAvatarImgs.shift();
    } catch { /* ignore */ }
  }
  function mergeProfileIntoUser(u, p) {
    if (!u || !p) return;
    if (p.banner && !u.banner) u.banner = p.banner;
    if (p.bio && !u.bio) u.bio = p.bio;
    if (p.avatar && !u.avatar) u.avatar = p.avatar;
    if (p.id && !u.id) u.id = String(p.id);
    if (p.name && (!u.name || u.name === 'Creator')) u.name = p.name;
    if (p.statsLoaded || p._full) {
      u.followers = Number(p.followers || 0);
      u.followingCount = Number(p.followingCount || 0);
      u.statsLoaded = true;
    }
    if (typeof p.following === 'boolean' && (p._full || p.statsLoaded)) u.following = p.following;
    if (p.blueVerified) u.blueVerified = true;
    if (p.verifiedType && !u.verifiedType) u.verifiedType = p.verifiedType;
    if (p.protected) u.protected = true;
  }
  // v1.4.68: full profile lookups (UserByScreenName) already requested, so live streams are not re-queried on every render.
  const profileFullRequested = new Map();
  function prefetchProfilesAndAvatars(centerIdx) {
    if (!items.length) return;
    // Immediately seed profileCache from every nearby item's core user data & preload next 5 avatars
    const startAv = Math.max(0, centerIdx - 1);
    const endAv = Math.min(items.length - 1, centerIdx + 5);
    for (let i = startAv; i <= endAv; i++) {
      const u = items[i]?.user;
      if (!u) continue;
      globalThis.XC_COMMENTS?.seedProfileCache?.(u);
      if (u.avatar) preloadAvatarUrl(u.avatar);
    }
    // v1.4.68: pre-fetch the FULL profile (followers/following, bio, banner) for the active item and the
    // next 4 upcoming items (livestreams included) so the profile preview renders complete instantly.
    const C = globalThis.XC_COMMENTS;
    const endProf = Math.min(items.length - 1, centerIdx + 4);
    for (let i = Math.max(0, centerIdx); i <= endProf; i++) {
      const it = items[i];
      const u = it?.user;
      const sn = String(u?.screenName || '').replace(/^@/, '');
      if (!sn || !C?.prefetchProfile) continue;
      const key = sn.toLowerCase();
      const cached = C.getCachedProfile?.(key);
      if (cached?._full) { mergeProfileIntoUser(u, cached); if (cached.banner) preloadAvatarUrl(cached.banner); continue; }
      // Non-live posts whose payload already has stats keep the old behaviour (no redundant lookups).
      if (!it.isLive && u.statsLoaded && u.bio && u.banner) continue;
      const last = profileFullRequested.get(key) || 0;
      if (Date.now() - last < 120000) continue;
      profileFullRequested.set(key, Date.now());
      if (profileFullRequested.size > 300) profileFullRequested.delete(profileFullRequested.keys().next().value);
      try {
        Promise.resolve(C.prefetchProfile(sn)).then((p) => {
          if (!p) { profileFullRequested.delete(key); return; }
          for (const x of items) {
            if (x?.user && String(x.user.screenName || '').replace(/^@/, '').toLowerCase() === key) mergeProfileIntoUser(x.user, p);
          }
          if (p.banner) preloadAvatarUrl(p.banner);
          if (p.avatar) preloadAvatarUrl(p.avatar);
        }).catch(() => { profileFullRequested.delete(key); });
      } catch { profileFullRequested.delete(key); }
    }
  }

  async function fetchMoreItems() {
    if (loadingMore || !feedSource) return;
    loadingMore = true;
    if (ui?.loadingPill) ui.loadingPill.hidden = false;
    try {
      const batch = await feedSource.next(8);
      for (const raw of (batch || [])) {
        const norm = normalizeItem(raw);
        if (norm && norm.id && !hasItem(norm)) {
          if (norm.user) globalThis.XC_COMMENTS?.seedProfileCache?.(norm.user);
          items.push(norm);
        }
      }
    } catch { /* ignore */ }
    loadingMore = false;
    if (ui?.loadingPill) ui.loadingPill.hidden = true;
    syncWarmPool(activeIndex);
    prefetchProfilesAndAvatars(activeIndex);
  }

  function goTo(index) {
    if (index < 0 || index >= items.length) return;
    const dir = index > activeIndex ? 1 : (index < activeIndex ? -1 : 0);
    const nextItem = items[index];
    const nextUrl = nextItem?.url || nextItem?.variants?.[0]?.url || '';
    const warmNext = nextItem?.isLive && nextUrl ? warmLivePool.get(nextUrl) : null;
    const willPromote = Boolean(warmNext && warmEntryReady(warmNext) && videoSwapHook);
    if (ui?.video && !willPromote) hideVideoForSwitch(ui.video);
    if (ui?.video && nextItem?.isLive) setLivePoster(ui.video, nextItem);
    activeIndex = index;
    renderCurrentItem();
    if (dir) triggerSlideTransition(dir);
  }

  function buildShell() {
    const root = document.createElement('div');
    root.id = 'xc-root';
    root.className = 'xc-root';

    // Stage column
    const stageWrap = document.createElement('div');
    stageWrap.className = 'xc-stage-wrap';

    // Ambient blur backdrop layer
    const ambientLayer = document.createElement('div');
    ambientLayer.className = 'xc-ambient-layer';
    const ambientImg = document.createElement('img');
    ambientImg.className = 'xc-ambient-img';
    ambientImg.alt = '';
    const ambientCanvas = document.createElement('canvas');
    ambientCanvas.className = 'xc-ambient-canvas';
    ambientCanvas.width = 96;
    ambientCanvas.height = 170;
    ambientLayer.append(ambientImg, ambientCanvas);
    stageWrap.appendChild(ambientLayer);

    // Top-left close button
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'xc-stage-btn xc-close-btn';
    closeBtn.setAttribute('aria-label', 'Close XClips');
    closeBtn.title = 'Close (Esc)';
    closeBtn.appendChild(globalThis.XC_ICONS.createIcon('close', 18));
    closeBtn.addEventListener('click', () => close());
    stageWrap.appendChild(closeBtn);

    // Top-right controls stack: Fullscreen, Autoplay, More/Appearance
    const topRight = document.createElement('div');
    topRight.className = 'xc-top-right';

    const fsBtn = document.createElement('button');
    fsBtn.type = 'button';
    fsBtn.className = 'xc-stage-btn';
    fsBtn.setAttribute('aria-label', 'Toggle fullscreen');
    fsBtn.title = 'Fullscreen (F)';
    fsBtn.appendChild(globalThis.XC_ICONS.createIcon('fullscreen', 18));
    fsBtn.addEventListener('click', () => {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else root.requestFullscreen?.().catch(() => {});
    });

    const autoBtn = document.createElement('button');
    autoBtn.type = 'button';
    autoBtn.className = 'xc-stage-btn' + (prefs.autoplay ? ' is-active' : '');
    autoBtn.setAttribute('aria-label', prefs.autoplay ? 'Auto Next: on' : 'Auto Next: off');
    autoBtn.title = prefs.autoplay ? 'Auto Next: on' : 'Auto Next: off';
    autoBtn.appendChild(globalThis.XC_ICONS.createIcon('autoplay', 18));
    autoBtn.addEventListener('click', () => {
      prefs.autoplay = !prefs.autoplay;
      savePlayerPrefs(prefs);
      autoBtn.classList.toggle('is-active', prefs.autoplay);
      autoBtn.title = prefs.autoplay ? 'Auto Next: on' : 'Auto Next: off';
      autoBtn.setAttribute('aria-label', autoBtn.title);
      if (ui?.video) ui.video.loop = !prefs.autoplay;
      pipSyncFn?.();
    });

    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'xc-stage-btn xc-more-btn';
    moreBtn.dataset.action = 'more';
    moreBtn.setAttribute('aria-label', 'More options');
    moreBtn.title = 'More options';
    moreBtn.appendChild(globalThis.XC_ICONS.createIcon('more', 18));
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openTopMoreMenu(moreBtn);
    });

    const pipBtn = document.createElement('button');
    pipBtn.type = 'button';
    pipBtn.className = 'xc-stage-btn xc-pip-btn';
    pipBtn.dataset.action = 'pip';
    pipBtn.setAttribute('aria-label', 'Picture in Picture');
    pipBtn.title = 'Picture in Picture';
    pipBtn.appendChild(globalThis.XC_ICONS.createIcon('pip', 18));
    pipBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      togglePip();
    });

    const liveBtn = document.createElement('button');
    liveBtn.type = 'button';
    liveBtn.className = 'xc-stage-btn xc-live-btn';
    liveBtn.dataset.action = 'live';
    liveBtn.setAttribute('aria-label', 'Live streams');
    liveBtn.setAttribute('aria-pressed', 'false');
    liveBtn.title = 'Live streams';
    // v1.4.60: Option 1 - plain bold LIVE text (OFF) / red dot + LIVE (ON)
    liveBtn.innerHTML = '<span class="xc-live-btn-dot" aria-hidden="true"></span><span class="xc-live-btn-word">LIVE</span>';
    liveBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleLiveMode();
    });

    topRight.append(fsBtn, autoBtn, pipBtn, liveBtn, moreBtn);
    stageWrap.appendChild(topRight);

    // Mid-right Up / Down arrows
    const navWrap = document.createElement('div');
    navWrap.className = 'xc-nav-arrows';

    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'xc-stage-btn xc-nav-btn';
    prevBtn.setAttribute('aria-label', 'Previous video');
    prevBtn.title = 'Previous (↑)';
    prevBtn.appendChild(globalThis.XC_ICONS.createIcon('chevronUp', 20));
    prevBtn.addEventListener('click', () => goTo(activeIndex - 1));

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'xc-stage-btn xc-nav-btn';
    nextBtn.setAttribute('aria-label', 'Next video');
    nextBtn.title = 'Next (↓)';
    nextBtn.appendChild(globalThis.XC_ICONS.createIcon('chevronDown', 20));
    nextBtn.addEventListener('click', () => goTo(activeIndex + 1));

    navWrap.append(prevBtn, nextBtn);
    stageWrap.appendChild(navWrap);

    // Center stage row: Video Card + Action Rail
    const stageCenter = document.createElement('div');
    stageCenter.className = 'xc-stage-center';

    // Video Card
    const card = document.createElement('div');
    card.className = 'xc-card';

    let video = document.createElement('video');
    // v1.4.66: track listeners on the active <video> so a promoted warm live <video> inherits all of them.
    const videoListenerLog = [];
    const trackVideoListeners = (el) => {
      const nativeAdd = el.addEventListener.bind(el);
      const nativeRemove = el.removeEventListener.bind(el);
      el.addEventListener = (type, fn, opts) => {
        videoListenerLog.push([type, fn, opts]);
        return nativeAdd(type, fn, opts);
      };
      el.removeEventListener = (type, fn, opts) => {
        const cap = (o) => (typeof o === 'boolean' ? o : Boolean(o && o.capture));
        for (let i = videoListenerLog.length - 1; i >= 0; i--) {
          const e = videoListenerLog[i];
          if (e[0] === type && e[1] === fn && cap(e[2]) === cap(opts)) { videoListenerLog.splice(i, 1); break; }
        }
        return nativeRemove(type, fn, opts);
      };
    };
    trackVideoListeners(video);
    videoSwapHook = (next) => {
      const old = video;
      if (!next || next === old) return;
      const nativeAdd = next.addEventListener.bind(next);
      for (const [type, fn, opts] of videoListenerLog) {
        try { nativeAdd(type, fn, opts); } catch { /* ignore */ }
      }
      trackVideoListeners(next);
      video = next;
      if (ui) ui.video = next;
    };
    video.addEventListener('loadedmetadata', () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        applyAspectRatio(video.videoWidth, video.videoHeight);
      }
    });
    video.className = 'xc-video';
    video.playsInline = true;
    video.preload = 'auto';

    const playIndicator = document.createElement('div');
    playIndicator.className = 'xc-play-flash';
    const speedPill = document.createElement('div');
    speedPill.className = 'xc-speed-pill';
    speedPill.setAttribute('aria-hidden', 'true');
    speedPill.textContent = '2× »';
    const zoomPill = document.createElement('div');
    zoomPill.className = 'xc-zoom-pill';
    zoomPill.setAttribute('aria-hidden', 'true');
    zoomPill.textContent = '1×';

    // Shift+mousewheel zoom & Shift+click-drag pan (Item 11)
    const zoom = { scale: 1, tx: 0, ty: 0, dragging: false, moved: false, startX: 0, startY: 0, startTx: 0, startTy: 0, pointerId: null, pillTimer: 0 };
    let suppressTapClick = false;
    function applyZoom(showPill = true) {
      if (zoom.scale <= 1.02) {
        zoom.scale = 1; zoom.tx = 0; zoom.ty = 0;
      } else {
        const r = card.getBoundingClientRect();
        const maxTx = ((zoom.scale - 1) * (r.width || 0)) / 2;
        const maxTy = ((zoom.scale - 1) * (r.height || 0)) / 2;
        zoom.tx = Math.max(-maxTx, Math.min(maxTx, zoom.tx));
        zoom.ty = Math.max(-maxTy, Math.min(maxTy, zoom.ty));
      }
      video.style.transform = zoom.scale > 1
        ? `translate3d(${zoom.tx.toFixed(1)}px, ${zoom.ty.toFixed(1)}px, 0) scale(${zoom.scale.toFixed(4)})`
        : '';
      card.classList.toggle('xc-zoomed', zoom.scale > 1);
      if (showPill) {
        zoomPill.textContent = `${Number(zoom.scale.toFixed(1))}×`;
        zoomPill.classList.add('is-show');
        clearTimeout(zoom.pillTimer);
        zoom.pillTimer = setTimeout(() => zoomPill.classList.remove('is-show'), 900);
      }
    }
    function zoomAt(clientX, clientY, factor) {
      const r = card.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const cx = clientX - (r.left + r.width / 2);
      const cy = clientY - (r.top + r.height / 2);
      const oldScale = zoom.scale;
      const newScale = Math.min(5, Math.max(1, oldScale * factor));
      if (newScale <= 1.02) {
        zoom.scale = 1; zoom.tx = 0; zoom.ty = 0;
      } else {
        const ratio = newScale / oldScale;
        zoom.tx = cx - (cx - zoom.tx) * ratio;
        zoom.ty = cy - (cy - zoom.ty) * ratio;
        zoom.scale = newScale;
      }
      applyZoom(true);
    }
    function resetZoom() {
      if (zoom.scale === 1 && zoom.tx === 0 && zoom.ty === 0) {
        // A PiP zoom writes straight onto the video; clear it even if the main zoom state is 1x.
        if (video.style.transform) video.style.transform = '';
        return;
      }
      zoom.scale = 1; zoom.tx = 0; zoom.ty = 0; zoom.dragging = false;
      card.classList.remove('xc-panning');
      zoomPill.classList.remove('is-show');
      applyZoom(false);
    }

    // Click-and-hold right side = 2x speed, left side = smooth rewind (Item 12)
    let holdTimer = 0;
    let holdMode = null; // '2x' | 'rewind' | null
    let holdPrevRate = 1;
    let rewindTimer = 0;
    let rewindWasPlaying = false;
    function cancelHold() {
      clearTimeout(holdTimer);
      holdTimer = 0;
      clearInterval(rewindTimer);
      rewindTimer = 0;
      if (holdMode === '2x') {
        video.playbackRate = holdPrevRate;
        card.classList.remove('xc-holding-2x');
      } else if (holdMode === 'rewind') {
        card.classList.remove('xc-holding-rewind');
        if (rewindWasPlaying) video.play().catch(() => {});
      }
      const wasActive = holdMode !== null;
      holdMode = null;
      window.removeEventListener('pointerup', cancelHold, true);
      window.removeEventListener('pointercancel', cancelHold, true);
      if (wasActive) setTimeout(() => { suppressTapClick = false; }, 140);
    }
    function endPan() {
      if (!zoom.dragging) return;
      zoom.dragging = false;
      card.classList.remove('xc-panning');
      try { if (zoom.pointerId != null) video.releasePointerCapture?.(zoom.pointerId); } catch { /* ignore */ }
      zoom.pointerId = null;
      if (zoom.moved) {
        suppressTapClick = true;
        setTimeout(() => { suppressTapClick = false; }, 140);
      }
    }
    video.addEventListener('pointerdown', (e) => {
      if (isPipActive()) return;
      if (e.button && e.button !== 0) return;
      if (e.shiftKey && zoom.scale > 1) {
        e.preventDefault();
        e.stopPropagation();
        zoom.dragging = true;
        zoom.moved = false;
        zoom.startX = e.clientX;
        zoom.startY = e.clientY;
        zoom.startTx = zoom.tx;
        zoom.startTy = zoom.ty;
        zoom.pointerId = e.pointerId;
        card.classList.add('xc-panning');
        try { video.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
        return;
      }
      const liveNow = isCurrentlyLive();
      const liveRange = liveNow ? getSeekRange(video, true) : null;
      const rect = video.getBoundingClientRect();
      if (!rect.width) return;
      const relX = (e.clientX - rect.left) / rect.width;
      if (relX >= 0.55) {
        if (liveNow && (!liveRange || (liveRange.end - video.currentTime) <= 1.5)) return;
        clearTimeout(holdTimer);
        window.addEventListener('pointerup', cancelHold, true);
        window.addEventListener('pointercancel', cancelHold, true);
        holdTimer = setTimeout(() => {
          holdTimer = 0;
          holdMode = '2x';
          suppressTapClick = true;
          holdPrevRate = liveNow ? 1 : (video.playbackRate || prefs.speed || 1);
          video.playbackRate = 2;
          speedPill.textContent = '2× »';
          card.classList.add('xc-holding-2x');
          if (video.paused) video.play().catch(() => {});
          if (liveNow) {
            rewindTimer = setInterval(() => {
              const r = getSeekRange(video, true);
              if (!video.isConnected || holdMode !== '2x' || !r || (r.end - video.currentTime) <= 0.8) {
                cancelHold();
              }
            }, 120);
          }
        }, 220);
      } else if (relX <= 0.45) {
        if (liveNow && !liveRange) return;
        clearTimeout(holdTimer);
        window.addEventListener('pointerup', cancelHold, true);
        window.addEventListener('pointercancel', cancelHold, true);
        holdTimer = setTimeout(() => {
          holdTimer = 0;
          holdMode = 'rewind';
          suppressTapClick = true;
          rewindWasPlaying = !video.paused;
          try { video.pause(); } catch { /* ignore */ }
          speedPill.textContent = '« 2×';
          card.classList.add('xc-holding-rewind');
          rewindTimer = setInterval(() => {
            if (!video.isConnected || holdMode !== 'rewind') { clearInterval(rewindTimer); return; }
            const r = liveNow ? getSeekRange(video, true) : null;
            const minT = r ? r.start : 0;
            try { video.currentTime = Math.max(minT, video.currentTime - (liveNow ? 0.16 : 0.12)); } catch { /* ignore */ }
            if (liveNow && r && (r.end - video.currentTime) > 5) setLiveBehindUi(true);
          }, 50);
        }, 220);
      }
    });
    video.addEventListener('pointermove', (e) => {
      if (isPipActive()) return;
      if (!zoom.dragging) return;
      e.preventDefault();
      const dx = e.clientX - zoom.startX;
      const dy = e.clientY - zoom.startY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) zoom.moved = true;
      zoom.tx = zoom.startTx + dx;
      zoom.ty = zoom.startTy + dy;
      applyZoom(false);
    });
    video.addEventListener('pointerup', endPan);
    video.addEventListener('pointercancel', endPan);

    video.addEventListener('click', () => {
      if (isPipActive()) return;
      if (suppressTapClick) { suppressTapClick = false; return; }
      if (video.paused) {
        video.play().catch(() => {});
        playIndicator.innerHTML = '';
        playIndicator.appendChild(globalThis.XC_ICONS.createIcon('play', 34));
      } else {
        video.pause();
        playIndicator.innerHTML = '';
        playIndicator.appendChild(globalThis.XC_ICONS.createIcon('pause', 34));
      }
      playIndicator.classList.remove('is-show');
      void playIndicator.offsetWidth;
      playIndicator.classList.add('is-show');
    });

    video.addEventListener('ended', () => {
      // v1.4.58: no Auto-Next while Grok is open on the main player.
      if (mainGrokHeld) return;
      if (prefs.autoplay && activeIndex + 1 < items.length) {
        goTo(activeIndex + 1);
      }
    });

    video.addEventListener('loadeddata', () => updateAmbientCanvas());
    const onHealthy = () => {
      if (rootEl && rootEl.isConnected && isVideoHealthy(video)) syncWarmPool(activeIndex);
    };
    video.addEventListener('canplaythrough', onHealthy);
    video.addEventListener('progress', onHealthy);
    video.addEventListener('error', () => {
      const it = items[activeIndex];
      if (it?.isLive) {
        if (liveMode) skipFailedLive(renderGen);
        return;
      }
      const vars = it?.variants || [];
      if (activeVariantIdx + 1 < vars.length) {
        activeVariantIdx += 1;
        const fallback = vars[activeVariantIdx];
        if (fallback?.url) {
          video.src = fallback.url;
          video.play().catch(() => {});
          if (ui?.qualityLbl) ui.qualityLbl.textContent = variantLabel(fallback, activeVariantIdx);
        }
      }
    });
    video.addEventListener('timeupdate', () => {
      if (isScrubbing) return;
      const it = items[activeIndex];
      if (it?.isLive) {
        const range = getSeekRange(video, true);
        if (range) {
          const behind = Math.max(0, range.end - video.currentTime);
          if (liveUserBehind && behind <= 3) setLiveBehindUi(false);
          const isBehind = Boolean(liveUserBehind && behind > 5);
          const pct = (!liveUserBehind || behind <= 4) ? 1 : Math.max(0, Math.min(1, (video.currentTime - range.start) / (range.end - range.start)));
          scrubFill.style.width = (pct * 100).toFixed(3) + '%';
          scrubThumb.style.left = (pct * 100).toFixed(3) + '%';
          liveBadge.classList.toggle('is-behind-live', isBehind);
          liveBadge.title = isBehind ? 'Jump to live' : 'Live';
        } else {
          scrubFill.style.width = '100%';
          scrubThumb.style.left = '100%';
          liveBadge.classList.remove('is-behind-live');
        }
      } else {
        const dur = video.duration;
        if (Number.isFinite(dur) && dur > 0) {
          const pct = Math.max(0, Math.min(1, video.currentTime / dur));
          scrubFill.style.width = (pct * 100).toFixed(3) + '%';
          scrubThumb.style.left = (pct * 100).toFixed(3) + '%';
        }
      }
      if (root.dataset.stageBg === 'ambient') updateAmbientCanvas();
    });

    // Bottom author gradient overlay
    const overlay = document.createElement('div');
    overlay.className = 'xc-card-overlay';

    const authorRow = document.createElement('div');
    authorRow.className = 'xc-author-row';

    const authorAvatar = document.createElement('img');
    authorAvatar.className = 'xc-author-avatar';
    authorAvatar.referrerPolicy = 'no-referrer';

    const authorName = document.createElement('span');
    authorName.className = 'xc-author-name';

    const authorHandle = document.createElement('span');
    authorHandle.className = 'xc-author-handle';

    const getAuthorSeed = () => items[activeIndex]?.user || null;
    const openAuthorProfile = (e) => {
      const sn = String(items[activeIndex]?.user?.screenName || '').replace(/^@/, '');
      if (!sn) return;
      e.stopPropagation();
      globalThis.XC_COMMENTS?.dismissHovercard?.();
      window.open('https://x.com/' + encodeURIComponent(sn), '_blank', 'noopener');
    };
    authorAvatar.addEventListener('click', openAuthorProfile);
    authorName.addEventListener('click', openAuthorProfile);
    authorHandle.addEventListener('click', openAuthorProfile);
    globalThis.XC_COMMENTS.attachHovercard(authorAvatar, root, getAuthorSeed, {
      onProfileSummary: (h) => openGrokSummary(h),
    });
    globalThis.XC_COMMENTS.attachHovercard(authorName, root, getAuthorSeed, {
      onProfileSummary: (h) => openGrokSummary(h),
    });
    globalThis.XC_COMMENTS.attachHovercard(authorHandle, root, getAuthorSeed, {
      onProfileSummary: (h) => openGrokSummary(h),
    });

    const grokAuthorBtn = document.createElement('button');
    grokAuthorBtn.type = 'button';
    grokAuthorBtn.className = 'xc-author-tool';
    grokAuthorBtn.setAttribute('aria-label', 'Ask Grok about this post');
    grokAuthorBtn.title = 'Explain this post';
    grokAuthorBtn.appendChild(globalThis.XC_ICONS.createIcon('grok', 16));
    grokAuthorBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const it = items[activeIndex];
      if (!it) return;
      leaveDockedShare();
      if (!commentsOpen) toggleComments(true);
      drawer?.openGrokFor({ id: it.id, screenName: it.user.screenName, text: it.text });
    });

    const posterMoreBtn = document.createElement('button');
    posterMoreBtn.type = 'button';
    posterMoreBtn.className = 'xc-author-tool xc-poster-more-btn';
    posterMoreBtn.setAttribute('aria-label', 'More');
    posterMoreBtn.title = 'More';
    posterMoreBtn.appendChild(globalThis.XC_ICONS.createIcon('more', 16));
    posterMoreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const it = items[activeIndex];
      if (it) openPosterMenu(posterMoreBtn, it);
    });

    let captionHidden = false;
    const hideDescBtn = document.createElement('button');
    hideDescBtn.type = 'button';
    hideDescBtn.className = 'xc-author-tool xc-hide-desc-btn';
    hideDescBtn.setAttribute('aria-label', 'Hide description');
    hideDescBtn.title = 'Hide description';
    hideDescBtn.appendChild(globalThis.XC_ICONS.createIcon('eyeOff', 15));

    const liveBadge = document.createElement('div');
    liveBadge.className = 'xc-live-badge';
    liveBadge.hidden = true;
    const liveDot = document.createElement('span');
    liveDot.className = 'xc-live-dot';
    const liveWord = document.createElement('span');
    liveWord.className = 'xc-live-word';
    liveWord.textContent = 'LIVE';
    const liveViewers = document.createElement('span');
    liveViewers.className = 'xc-live-viewers';
    liveViewers.hidden = true;
    liveBadge.append(liveDot, liveWord, liveViewers);
    liveBadge.addEventListener('click', (e) => {
      e.stopPropagation();
      if (items[activeIndex]?.isLive) jumpToLiveEdge(video);
    });

    const authorTools = document.createElement('div');
    authorTools.className = 'xc-author-tools';
    authorTools.append(grokAuthorBtn, hideDescBtn, liveBadge, posterMoreBtn);
    authorRow.append(authorAvatar, authorName, authorHandle, authorTools);

    const captionText = document.createElement('div');
    captionText.className = 'xc-caption';
    const liveStartedEl = document.createElement('div');
    liveStartedEl.className = 'xc-live-started';
    liveStartedEl.dataset.testid = 'xclipLiveStarted';
    liveStartedEl.hidden = true;
    const showMoreBtn = document.createElement('button');
    showMoreBtn.type = 'button';
    showMoreBtn.className = 'xc-show-more';
    showMoreBtn.textContent = 'Show more';
    showMoreBtn.hidden = true;

    function syncCaptionUi() {
      const expanded = captionText.classList.contains('is-expanded');
      captionText.classList.toggle('is-hidden', captionHidden);
      overlay.classList.toggle('is-caption-hidden', captionHidden);
      overlay.classList.toggle('is-expanded', expanded && !captionHidden);
      hideDescBtn.innerHTML = '';
      hideDescBtn.appendChild(globalThis.XC_ICONS.createIcon(captionHidden ? 'eye' : 'eyeOff', 15));
      const tip = captionHidden ? 'Show description' : 'Hide description';
      hideDescBtn.title = tip;
      hideDescBtn.setAttribute('aria-label', tip);
      if (captionHidden) {
        showMoreBtn.hidden = true;
        return;
      }
      requestAnimationFrame(() => {
        if (captionHidden) { showMoreBtn.hidden = true; return; }
        const isExp = captionText.classList.contains('is-expanded');
        showMoreBtn.hidden = isExp || !(captionText.scrollHeight > captionText.clientHeight + 2);
      });
    }
    function setCaptionExpanded(on) {
      captionText.classList.toggle('is-expanded', Boolean(on));
      overlay.classList.toggle('is-expanded', Boolean(on) && !captionHidden);
      syncCaptionUi();
    }
    hideDescBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      captionHidden = !captionHidden;
      if (captionHidden) captionText.classList.remove('is-expanded');
      syncCaptionUi();
    });
    showMoreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setCaptionExpanded(true);
    });
    captionText.addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
      e.stopPropagation();
      setCaptionExpanded(!captionText.classList.contains('is-expanded'));
    });

    overlay.append(authorRow, captionText, liveStartedEl, showMoreBtn);

    // Frame-accurate Zero-Skip Scrubber
    const scrubWrap = document.createElement('div');
    scrubWrap.className = 'xc-scrub-wrap';
    scrubWrap.setAttribute('role', 'slider');
    scrubWrap.setAttribute('aria-label', 'Video progress');
    scrubWrap.title = 'Seek';

    const scrubTrack = document.createElement('div');
    scrubTrack.className = 'xc-scrub-track';
    const scrubFill = document.createElement('div');
    scrubFill.className = 'xc-scrub-fill';
    const scrubThumb = document.createElement('div');
    scrubThumb.className = 'xc-scrub-thumb';
    const scrubTip = document.createElement('div');
    scrubTip.className = 'xc-scrub-tip';

    scrubTrack.append(scrubFill, scrubThumb);
    scrubWrap.append(scrubTip, scrubTrack);

    let isScrubbing = false;
    let wasPlayingBeforeScrub = false;
    let seekInFlight = false;
    let pendingSeekTime = null;

    function dispatchSeek(targetSec) {
      const range = getSeekRange(video, Boolean(items[activeIndex]?.isLive));
      if (!range) return;
      const clamped = Math.max(range.start, Math.min(range.end, targetSec));
      if (seekInFlight) {
        pendingSeekTime = clamped;
        return;
      }
      seekInFlight = true;
      pendingSeekTime = null;
      try {
        video.currentTime = clamped;
      } catch {
        seekInFlight = false;
      }
    }

    video.addEventListener('seeked', () => {
      seekInFlight = false;
      if (pendingSeekTime !== null) {
        const next = pendingSeekTime;
        pendingSeekTime = null;
        dispatchSeek(next);
      }
    });

    function scrubFromClientX(clientX) {
      const r = scrubWrap.getBoundingClientRect();
      if (r.width <= 0) return;
      const isLive = Boolean(items[activeIndex]?.isLive);
      const range = getSeekRange(video, isLive);
      if (!range) return;
      const ratio = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
      scrubFill.style.width = (ratio * 100).toFixed(3) + '%';
      scrubThumb.style.left = (ratio * 100).toFixed(3) + '%';
      const target = range.start + ratio * (range.end - range.start);
      if (isLive) setLiveBehindUi((range.end - target) > 5);
      scrubTip.textContent = isLive ? formatBehindLive(range.end - target) : (formatTime(target) + ' / ' + formatTime(range.end));
      scrubTip.style.left = Math.max(36, Math.min(r.width - 36, ratio * r.width)) + 'px';
      dispatchSeek(target);
    }

    scrubWrap.addEventListener('pointerdown', (e) => {
      const isLive = Boolean(items[activeIndex]?.isLive);
      const range = getSeekRange(video, isLive);
      if (!range) return;
      e.preventDefault();
      e.stopPropagation();
      isScrubbing = true;
      wasPlayingBeforeScrub = !video.paused;
      scrubWrap.classList.add('is-scrubbing');
      try { scrubWrap.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      if (wasPlayingBeforeScrub && !isLive) video.pause();
      scrubFromClientX(e.clientX);
    });

    scrubWrap.addEventListener('pointermove', (e) => {
      if (isScrubbing) {
        scrubFromClientX(e.clientX);
      } else {
        const r = scrubWrap.getBoundingClientRect();
        const isLive = Boolean(items[activeIndex]?.isLive);
        const range = getSeekRange(video, isLive);
        if (r.width > 0 && range) {
          const ratio = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
          const target = range.start + ratio * (range.end - range.start);
          scrubTip.textContent = isLive ? formatBehindLive(range.end - target) : (formatTime(target) + ' / ' + formatTime(range.end));
          scrubTip.style.left = Math.max(36, Math.min(r.width - 36, ratio * r.width)) + 'px';
        }
      }
    });

    const finishScrub = (e) => {
      if (!isScrubbing) return;
      scrubFromClientX(e.clientX);
      isScrubbing = false;
      scrubWrap.classList.remove('is-scrubbing');
      try { scrubWrap.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      if (wasPlayingBeforeScrub) {
        video.play().catch(() => {});
      }
    };
    scrubWrap.addEventListener('pointerup', finishScrub);
    scrubWrap.addEventListener('pointercancel', finishScrub);

    card.append(video, playIndicator, speedPill, zoomPill, overlay, scrubWrap);

    // Action Rail
    const rail = document.createElement('div');
    rail.className = 'xc-action-rail';

    function makeRailControl(iconName, labelText, ariaLabel, extraCls = '', actName = '') {
      const wrap = document.createElement('div');
      wrap.className = 'xc-rail-item ' + extraCls;
      if (actName) wrap.dataset.act = actName;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'xc-rail-btn';
      btn.setAttribute('aria-label', ariaLabel);
      const ico = document.createElement('span');
      ico.className = 'xc-rail-ico';
      ico.appendChild(globalThis.XC_ICONS.createIcon(iconName, 20));
      btn.appendChild(ico);
      const lbl = document.createElement('span');
      lbl.className = 'xc-rail-lbl';
      lbl.textContent = labelText;
      wrap.append(btn, lbl);
      rail.appendChild(wrap);
      return { wrap, btn, ico, lbl };
    }

    // 1. Like (unclipped overflow: visible)
    const likeCtl = makeRailControl('heart', '0', 'Like', 'xc-rail-like', 'like');
    likeCtl.btn.addEventListener('click', async () => {
      const it = items[activeIndex];
      if (!it) return;
      it.liked = !it.liked;
      it.likes = Math.max(0, it.likes + (it.liked ? 1 : -1));
      likeCtl.btn.classList.toggle('is-liked', it.liked);
      likeCtl.ico.innerHTML = '';
      likeCtl.ico.appendChild(globalThis.XC_ICONS.createIcon(it.liked ? 'heartSolid' : 'heart', 20));
      likeCtl.lbl.textContent = globalThis.XC_COMMENTS.formatCount(it.likes) || 'Like';
      if (it.liked) {
        globalThis.XC_COMMENTS.triggerHeartBurst(likeCtl.btn, 1);
        try { feedSource?.noteLiked?.(it); } catch { /* ignore */ }
      } else {
        globalThis.XC_COMMENTS.pulseEngagement?.(likeCtl.btn, '', -1);
      }
      pipSyncFn?.();
      try { await globalThis.XC_API?.setLike?.(it.id, it.liked); } catch { /* ignore */ }
    });

    // 2. Comments
    const commentCtl = makeRailControl('comment', '0', 'Comments', 'xc-rail-comment', 'comment');
    commentCtl.btn.addEventListener('click', () => toggleComments(!commentsOpen));

    // 3. Repost (opens Repost / Quote menu)
    const repostCtl = makeRailControl('repost', '0', 'Repost', 'xc-rail-repost', 'repost');
    const toggleActiveRepost = async () => {
      const it = items[activeIndex];
      if (!it) return;
      if (it.isLive && (!it.tweetId || String(it.id).startsWith('live:'))) {
        try { await resolveLiveItem(it, { eagerTweet: true }); } catch { /* ignore */ }
      }
      const targetId = it.tweetId || it.id;
      if (!targetId || String(targetId).startsWith('live:')) {
        showToast('This livestream has no post to repost');
        return;
      }
      it.retweeted = !it.retweeted;
      it.retweets = Math.max(0, it.retweets + (it.retweeted ? 1 : -1));
      repostCtl.btn.classList.toggle('is-reposted', it.retweeted);
      repostCtl.lbl.textContent = globalThis.XC_COMMENTS.formatCount(it.retweets) || 'Repost';
      globalThis.XC_COMMENTS.pulseEngagement?.(repostCtl.btn, it.retweeted ? 'repost' : '', it.retweeted ? 1 : -1);
      pipSyncFn?.();
      try { await globalThis.XC_API?.setRetweet?.(targetId, it.retweeted); } catch { /* ignore */ }
    };
    repostCtl.btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const it = items[activeIndex];
      if (it) openRepostMenu(repostCtl.btn, it, toggleActiveRepost);
    });

    // 4. Save
    const saveCtl = makeRailControl('bookmark', 'Save', 'Bookmark', 'xc-rail-save', 'bookmark');
    saveCtl.btn.addEventListener('click', async () => {
      const it = items[activeIndex];
      if (!it) return;
      it.bookmarked = !it.bookmarked;
      saveCtl.btn.classList.toggle('is-bookmarked', it.bookmarked);
      saveCtl.ico.innerHTML = '';
      saveCtl.ico.appendChild(globalThis.XC_ICONS.createIcon(it.bookmarked ? 'bookmarkSolid' : 'bookmark', 20));
      saveCtl.lbl.textContent = it.bookmarked ? 'Saved' : 'Save';
      if (it.bookmarked) globalThis.XC_COMMENTS.pulseEngagement?.(saveCtl.btn, 'bookmark', 0);
      try { await globalThis.XC_API?.setBookmark?.(it.id, it.bookmarked); } catch { /* ignore */ }
    });

    // 5. Share
    const shareCtl = makeRailControl('share', 'Share', 'Share', 'xc-rail-share', 'share');
    shareCtl.btn.title = 'Share';
    shareCtl.btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const it = items[activeIndex];
      if (it) globalThis.XC_SHARE?.openSharePopover(root, shareCtl.btn, it, { notify: showToast, onSendViaChat: (post) => openDockedShare(post) });
    });

    // 6. Open
    const openCtl = makeRailControl('openExternal', 'Open', 'Open post on X', 'xc-rail-open', 'open');
    openCtl.btn.title = 'Open post on X (O)';
    openCtl.btn.addEventListener('click', () => {
      const it = items[activeIndex];
      if (!it) return;
      window.open('https://x.com/' + (it.user.screenName || 'i') + '/status/' + it.id, '_blank', 'noopener');
    });

    // 7. Volume (hover opens vertical bare slider)
    const volCtl = makeRailControl('volumeHigh', '100%', 'Volume', 'xc-rail-volume xc-slider-host', 'volume');
    const volSlider = buildHoverSlider({
      min: 0,
      max: 1,
      step: 0.02,
      ariaLabel: 'Volume',
      getValue: () => (prefs.muted ? 0 : prefs.volume),
      onChange: (val) => {
        prefs.volume = val;
        prefs.muted = val === 0;
        video.volume = val;
        video.muted = prefs.muted;
        savePlayerPrefs(prefs);
        syncVolumeUi();
      },
    });
    volCtl.btn.title = 'Volume (- / +, or scroll here)';
    volSlider.el.title = 'Volume (- / +, or scroll here)';
    volCtl.wrap.appendChild(volSlider.el);
    wireHoverZone(volCtl.wrap, volSlider);
    volCtl.wrap.addEventListener('wheel', (e) => {
      e.preventDefault();
      e.stopPropagation();
      nudgeVolume(e.deltaY < 0 ? 0.05 : -0.05);
    }, { passive: false });
    volCtl.btn.addEventListener('click', () => {
      prefs.muted = !prefs.muted;
      if (!prefs.muted && prefs.volume === 0) prefs.volume = 0.6;
      video.muted = prefs.muted;
      video.volume = prefs.volume;
      savePlayerPrefs(prefs);
      syncVolumeUi();
    });

    // 8. Quality
    const qualityCtl = makeRailControl('quality', '1080p', 'Video quality', 'xc-rail-quality', 'quality');
    qualityCtl.btn.title = 'Video quality';
    qualityCtl.btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const it = items[activeIndex];
      if (it) openQualityMenu(qualityCtl.btn, it);
    });

    // 9. Speed (hover opens bare vertical slider matching Volume; double-click resets 1x)
    const speedCtl = makeRailControl('speed', '1x', 'Playback speed', 'xc-rail-speed xc-slider-host', 'speed');
    const speedSlider = buildHoverSlider({
      min: SPEED_MIN,
      max: SPEED_MAX,
      step: 0.05,
      ariaLabel: 'Playback speed',
      getValue: () => prefs.speed,
      onChange: (val) => {
        if (isCurrentlyLive()) return;
        prefs.speed = Math.round(val * 100) / 100;
        video.playbackRate = prefs.speed;
        savePlayerPrefs(prefs);
        syncSpeedUi();
      },
    });
    const speedReadout = document.createElement('div');
    speedReadout.className = 'xc-speed-readout';
    speedReadout.setAttribute('aria-hidden', 'true');
    speedReadout.textContent = formatSpeed(prefs.speed);
    speedSlider.el.prepend(speedReadout);
    speedSlider.el.classList.add('xc-speed-pop');
    speedCtl.btn.title = 'Playback speed (0.25x – 2x, double-click button to reset)';
    speedSlider.el.title = 'Playback speed (0.25x – 2x, scroll or drag)';
    speedCtl.wrap.appendChild(speedSlider.el);
    wireHoverZone(speedCtl.wrap, speedSlider);
    speedCtl.wrap.addEventListener('pointerenter', () => {
      if (isCurrentlyLive()) speedCtl.wrap.classList.remove('is-open');
    });
    speedCtl.btn.addEventListener('click', (e) => {
      if (isCurrentlyLive()) { e.preventDefault(); e.stopPropagation(); }
    });
    speedCtl.wrap.addEventListener('wheel', (e) => {
      if (isCurrentlyLive()) return;
      e.preventDefault();
      e.stopPropagation();
      nudgeSpeed(e.deltaY < 0 ? 0.05 : -0.05);
    }, { passive: false });
    speedCtl.btn.addEventListener('dblclick', (e) => {
      if (isCurrentlyLive()) return;
      e.preventDefault();
      prefs.speed = 1;
      video.playbackRate = 1;
      savePlayerPrefs(prefs);
      syncSpeedUi();
    });

    stageCenter.append(card, rail);
    stageWrap.appendChild(stageCenter);

    // Bottom loading indicator
    const loadingPill = document.createElement('div');
    loadingPill.className = 'xc-loading-pill';
    loadingPill.innerHTML = '<span class="xc-spinner"></span><span>Loading more...</span>';
    loadingPill.hidden = true;
    stageWrap.appendChild(loadingPill);

    // Toast
    const toast = document.createElement('div');
    toast.className = 'xc-toast';
    // v1.4.67: mount inside the stage column so the pill is centered on the video player even when the right panel is open.
    stageWrap.appendChild(toast);

    // Comments Drawer
    drawer = globalThis.XC_COMMENTS.createDrawer(root, {
      onClose: () => {
        if (isPipActive() && pipDrawerAttached) { pipCloseDrawerFn?.(); return; }
        toggleComments(false);
      },
      onGrokBackToVideo: () => {
        if (isPipActive() && pipDrawerAttached) { pipCloseDrawerFn?.(); return; }
        toggleComments(false);
      },
      notify: showToast,
      onQuote: (reply) => openQuoteModal(reply),
      onRepost: () => ui?.toggleRepost?.(),
      onOpenRepostMenu: (anchorEl, post) => {
        const it = post || items[activeIndex];
        if (!it) return;
        if (isPipActive() && pipDrawerAttached && typeof pipOpenRepostMenuFn === 'function') {
          pipOpenRepostMenuFn(anchorEl);
          return;
        }
        openRepostMenu(anchorEl, it, toggleActiveRepost);
      },
      onGrokVisibility: (shown) => onMainGrokVisibility(shown),
    });

    root.append(stageWrap, drawer.el);

    // Wheel navigation & Shift+wheel zoom on stage
    stageWrap.addEventListener('wheel', (e) => {
      if (e.target.closest('.xc-appearance-pop, .xc-menu-pop, .xc-share-modal, .xc-embed-layer, .xc-caption.is-expanded')) return;
      if (e.shiftKey) {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.16 : 1 / 1.16;
        zoomAt(e.clientX, e.clientY, factor);
        return;
      }
      if (Math.abs(e.deltaY) < 28) return;
      const now = Date.now();
      if (now - wheelLock < 360) return;
      wheelLock = now;
      if (e.deltaY > 0) goTo(activeIndex + 1);
      else goTo(activeIndex - 1);
    }, { passive: false });

    ui = {
      root,
      stageWrap,
      stageCenter,
      card,
      video,
      ambientImg,
      ambientCanvas,
      authorAvatar,
      authorName,
      authorHandle,
      captionText,
      liveStartedEl,
      scrubWrap,
      scrubFill,
      scrubThumb,
      likeBtn: likeCtl.btn,
      likeIco: likeCtl.ico,
      likeLbl: likeCtl.lbl,
      commentBtn: commentCtl.btn,
      commentLbl: commentCtl.lbl,
      repostBtn: repostCtl.btn,
      repostLbl: repostCtl.lbl,
      toggleRepost: toggleActiveRepost,
      saveBtn: saveCtl.btn,
      saveIco: saveCtl.ico,
      saveLbl: saveCtl.lbl,
      qualityLbl: qualityCtl.lbl,
      volBtn: volCtl.btn,
      volIco: volCtl.ico,
      volLbl: volCtl.lbl,
      volSlider,
      speedBtn: speedCtl.btn,
      speedWrap: speedCtl.wrap,
      speedLbl: speedCtl.lbl,
      speedReadout,
      speedSlider,
      autoBtn,
      pipBtn,
      liveBtn,
      liveBadge,
      liveViewers,
      resetZoom,
      cancelHold,
      setCaptionExpanded,
      syncCaptionUi,
      openBtn: openCtl.btn,
      prevBtn,
      nextBtn,
      loadingPill,
      toast,
    };

    return root;
  }

  function openGrokSummary(handle) {
    const it = items[activeIndex];
    leaveDockedShare();
    if (!commentsOpen) toggleComments(true);
    drawer?.openGrokFor({ id: it?.id, screenName: handle, text: 'Summarize @' + handle });
  }

  // 1.4.45: Send via Chat lives inside the right side panel, replacing the replies (like Grok).
  let sharePrevOpen = null;
  function leaveDockedShare() {
    if (!globalThis.XC_SHARE?.isDockedOpen?.(rootEl)) return false;
    globalThis.XC_SHARE.closeDocked(rootEl, true);
    drawer?.hideShare?.();
    sharePrevOpen = null;
    return true;
  }
  function openDockedShare(post) {
    const share = globalThis.XC_SHARE;
    if (!share || !drawer?.shareHost) { share?.openSendViaChatModal(rootEl, post, { notify: showToast }); return; }
    if (sharePrevOpen === null) sharePrevOpen = commentsOpen;
    if (!commentsOpen) toggleComments(true);
    drawer.showShare();
    share.openSendViaChatModal(rootEl, post, {
      notify: showToast,
      dock: { host: drawer.shareHost },
      onDismiss: () => {
        const wasOpen = sharePrevOpen;
        sharePrevOpen = null;
        drawer.hideShare?.();
        if (wasOpen === false) toggleComments(false);
      },
    });
  }

  // Document Picture-in-Picture with wheel/keydown next/prev video + standard PiP fallback (Item 18)
  let pipWin = null;
  let pipRootEl = null;
  let pipDrawerAttached = false;
  let pipCloseDrawerFn = null;
  let pipOpenRepostMenuFn = null;
  let pipWheelLock = 0;

  function isPipActive() {
    return Boolean(
      (pipWin && !pipWin.closed) ||
      (document.pictureInPictureElement && document.pictureInPictureElement === ui?.video)
    );
  }

  const PIP_CSS_FILES = ['src/xc-player.css', 'src/composer.css'];
  const pipCssCache = new Map();
  let pipCssPreloadPromise = null;

  function preloadPipStyles() {
    if (pipCssCache.size >= PIP_CSS_FILES.length) return Promise.resolve();
    if (pipCssPreloadPromise) return pipCssPreloadPromise;
    if (typeof chrome === 'undefined' || !chrome.runtime?.getURL) {
      return Promise.resolve();
    }
    pipCssPreloadPromise = (async () => {
      // 1. Primary path: ask background.js service worker for CSS text (immune to x.com CSP connect-src/style-src)
      if (typeof chrome.runtime?.sendMessage === 'function') {
        const bgRes = await new Promise((resolve) => {
          try {
            chrome.runtime.sendMessage({ type: 'xc-get-pip-css' }, (reply) => {
              if (chrome.runtime?.lastError) resolve(null);
              else resolve(reply || null);
            });
          } catch { resolve(null); }
        });
        if (bgRes?.ok && bgRes.files && typeof bgRes.files === 'object') {
          for (const rel of PIP_CSS_FILES) {
            const txt = bgRes.files[rel];
            if (typeof txt === 'string' && txt.length > 0) pipCssCache.set(rel, txt);
          }
        }
      }
      // 2. Fallback: direct fetch from content script if any file is still missing
      if (pipCssCache.size < PIP_CSS_FILES.length) {
        await Promise.all(
          PIP_CSS_FILES.map(async (rel) => {
            if (pipCssCache.has(rel)) return;
            try {
              const url = chrome.runtime.getURL(rel);
              const resp = await fetch(url);
              if (resp.ok) {
                const text = await resp.text();
                if (text) pipCssCache.set(rel, text);
              }
            } catch { /* ignore */ }
          })
        );
      }
    })().finally(() => {
      if (pipCssCache.size < PIP_CSS_FILES.length) pipCssPreloadPromise = null;
    });
    return pipCssPreloadPromise;
  }
  preloadPipStyles();

  async function injectRealStylesIntoPip(doc) {
    let injected = 0;
    try { await preloadPipStyles(); } catch { /* ignore */ }

    // 1. Primary path (real Chrome/Comet extension): inline fetched content-script CSS directly as <style>
    //    (Chrome isolates manifest content_scripts CSS out of document.styleSheets!)
    for (const rel of PIP_CSS_FILES) {
      const text = pipCssCache.get(rel);
      if (text) {
        const styleEl = doc.createElement('style');
        styleEl.dataset.xclipCopied = '1';
        styleEl.dataset.xcPipCss = rel;
        styleEl.textContent = text;
        doc.head.appendChild(styleEl);
        injected++;
      }
    }

    // 2. Also copy any runtime-injected <style> tags for XClips/Composer from main document.head
    try {
      for (const el of Array.from(document.querySelectorAll('head style'))) {
        const id = String(el.id || '');
        const txt = String(el.textContent || '');
        if (!txt) continue;
        if (
          id.startsWith('xc-') || id.startsWith('xclip') || id.startsWith('xcc-') ||
          txt.includes('.xc-grok') || txt.includes('.xcc-modal')
        ) {
          if (id && doc.getElementById(id)) continue;
          const clone = doc.createElement('style');
          if (id) clone.id = id;
          clone.dataset.xclipRuntime = '1';
          clone.textContent = txt;
          doc.head.appendChild(clone);
        }
      }
    } catch { /* ignore */ }

    // 3. Fallback for non-extension harnesses (e.g., Playwright mock page) where CSS is in document.styleSheets
    if (injected < 2) {
      try {
        for (const sheet of Array.from(document.styleSheets || [])) {
          let rules = null;
          try { rules = sheet.cssRules; } catch { continue; }
          if (!rules || !rules.length) continue;
          let text = '';
          let match = false;
          for (let i = 0; i < rules.length; i++) {
            const css = rules[i].cssText;
            if (!match && (css.includes('.xc-root') || css.includes('.xc-drawer') || css.includes('.xcc'))) {
              match = true;
            }
            text += css + '\n';
          }
          if (match && text) {
            const styleEl = doc.createElement('style');
            styleEl.dataset.xclipCopied = '1';
            styleEl.textContent = text;
            doc.head.appendChild(styleEl);
            injected++;
          }
        }
      } catch { /* ignore */ }
    }

    // 4. Final fallback: <link> via web_accessible_resources if fetch somehow failed
    if (injected < 2 && typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
      for (const rel of PIP_CSS_FILES) {
        if (pipCssCache.has(rel)) continue;
        try {
          const link = doc.createElement('link');
          link.rel = 'stylesheet';
          link.href = chrome.runtime.getURL(rel);
          doc.head.appendChild(link);
        } catch { /* ignore */ }
      }
    }
  }

  function closePip() {
    try { pipCloseDrawerFn?.(); } catch { /* ignore */ }
    try { pipResetZoomFn?.(); } catch { /* ignore */ }
    if (ui?.video && !ui.video.paused) {
      try { ui.video.pause(); } catch { /* ignore */ }
    }
    if (pipWin && !pipWin.closed) {
      try { pipWin.close(); } catch { /* ignore */ }
    }
    pipWin = null;
    if (liveMode) migrateWarmLivePool(document);
    pipRootEl = null;
    pipDrawerAttached = false;
    pipCloseDrawerFn = null;
    if (document.pictureInPictureElement && document.pictureInPictureElement === ui?.video) {
      document.exitPictureInPicture?.().catch(() => {});
    }
    if (drawer?.el && rootEl && rootEl.isConnected && drawer.el.parentElement !== rootEl) {
      rootEl.appendChild(drawer.el);
      drawer.el.hidden = !commentsOpen;
    }
    if (ui?.video && ui?.card && ui.video.parentElement !== ui.card) {
      ui.video.style.width = '';
      ui.video.style.height = '';
      ui.video.style.objectFit = '';
      ui.video.style.transform = '';
      ui.video.style.cursor = '';
      ui.card.prepend(ui.video);
      ensureLivePoster(ui.video);
      const cur = items[activeIndex];
      if (cur?.isLive && cur.url && activeHls) {
        attachMediaSource(ui.video, cur.url, renderGen);
      }
    }
    try { ui?.resetZoom?.(); } catch { /* ignore */ }
    ui?.pipBtn?.classList.remove('is-active');
  }

  let pipSyncFn = null;
  let pipResetZoomFn = null;

  async function togglePip() {
    if (!ui?.video || !ui?.card) return;
    if (pipWin && !pipWin.closed) { closePip(); return; }
    if (document.pictureInPictureElement === ui.video) {
      try { await document.exitPictureInPicture(); } catch { /* ignore */ }
      if (ui?.video && !ui.video.paused) { try { ui.video.pause(); } catch { /* ignore */ } }
      ui.pipBtn?.classList.remove('is-active');
      return;
    }

    if (window.documentPictureInPicture?.requestWindow) {
      try {
        const w = 520;
        const h = 740;
        const win = await window.documentPictureInPicture.requestWindow({ width: w, height: h });
        pipWin = win;
        if (!liveMode) scheduleLivePrefetch(0);
        if (liveMode) migrateWarmLivePool(win.document);
        const doc = win.document;

        const initialDay = globalThis.XC_THEME?.resolvedTheme?.() === 'day';
        const metaCS = doc.createElement('meta');
        metaCS.name = 'color-scheme';
        metaCS.content = initialDay ? 'only light' : 'only dark';
        doc.head.appendChild(metaCS);
        await injectRealStylesIntoPip(doc);

        const st = doc.createElement('style');
        st.textContent = [
          '*{box-sizing:border-box;}',
          'html,body{margin:0;padding:0;width:100vw;height:100vh;overflow:hidden;background:#000000;color:#e7e9ea;color-scheme:only dark;font-family:TwitterChirp,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;user-select:none;-webkit-user-select:none;}',
          'html.is-day,body.is-day{background:#ffffff !important;color:#0f1419 !important;color-scheme:only light !important;}',
          '.xcp-root{position:relative;display:flex;flex-direction:column;width:100%;height:100%;background:#000000;color:#e7e9ea;color-scheme:only dark;transition:background-color .16s ease,color .16s ease;}',
          '.xcp-root.is-day{background:#ffffff !important;color:#0f1419 !important;color-scheme:only light !important;}',
          '.xcp-bar{flex:none;height:38px;padding:0 clamp(3px,1.2vw,8px);display:flex;align-items:center;justify-content:space-between;gap:clamp(2px,0.8vw,4px);background:#000000;border-bottom:1px solid #2f3336;color:#e7e9ea;z-index:20;position:relative;overflow:hidden;min-width:0;}',
          '.xcp-root.is-day .xcp-bar{background:#ffffff !important;border-bottom-color:#eff3f4 !important;color:#0f1419 !important;}',
          '.xcp-brand-wrap{display:flex;align-items:center;gap:clamp(1px,0.6vw,4px);min-width:0;flex:0 1 auto;}',
          '.xcp-brand{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:999px;color:#e7e9ea;text-decoration:none;flex:0 1 auto;min-width:0;cursor:pointer;transition:background-color .14s ease,color .14s ease;}',
          '.xcp-brand:hover{background:rgba(255,255,255,0.12);}',
          '.xcp-root.is-day .xcp-brand{color:#0f1419 !important;}',
          '.xcp-root.is-day .xcp-brand:hover{background:rgba(15,20,25,0.08);}',
          '.xcp-actions{display:flex;align-items:center;gap:clamp(1px,0.5vw,2px);min-width:0;flex:0 1 auto;}',
          '.xcp-btn{position:relative;appearance:none;-webkit-appearance:none;border:0;background:transparent;color:inherit;height:28px;padding:0 7px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;gap:4px;cursor:pointer;font-family:inherit;font-size:12px;font-weight:600;line-height:1;font-variant-numeric:tabular-nums;transition:background-color .14s ease,color .14s ease,transform .12s ease;overflow:visible;}',
          '.xcp-btn:active{transform:scale(0.92);}',
          '.xcp-btn:hover{background:rgba(255,255,255,0.12);}',
          '.xcp-root.is-day .xcp-btn:hover{background:rgba(15,20,25,0.08);}',
          '.xcp-btn.is-icon-only{width:28px;padding:0;}',
          '.xcp-btn svg{flex:none;display:block;transition:color .2s,fill .2s;}',
          /* Exact main-player hover & active colors */
          '.xcp-btn.xcp-like:hover{color:#f91880 !important;background:rgba(249,24,128,0.14) !important;}',
          '.xcp-btn.xcp-like.is-liked{color:#f91880 !important;}',
          '.xcp-btn.xcp-repost:hover{color:#00ba7c !important;background:rgba(0,186,124,0.14) !important;}',
          '.xcp-btn.xcp-repost.is-reposted{color:#00ba7c !important;}',
          '.xcp-btn.xcp-comment:hover{color:#1d9bf0 !important;background:rgba(29,155,240,0.14) !important;}',
          '.xcp-btn.xcp-comment.is-active{color:#1d9bf0 !important;background:rgba(29,155,240,0.18) !important;}',
          '.xcp-btn.xcp-auto:hover{color:#1d9bf0 !important;background:rgba(29,155,240,0.14) !important;}',
          '.xcp-btn.xcp-auto.is-active{color:#1d9bf0 !important;background:rgba(29,155,240,0.22) !important;}',
          '.xcp-root.is-day .xcp-btn.xcp-auto.is-active{color:#1d9bf0 !important;background:rgba(29,155,240,0.16) !important;}',
          '.xcp-btn.xcp-theme:hover{color:#ffd400 !important;background:rgba(255,212,0,0.14) !important;}',
          '.xcp-root.is-day .xcp-btn.xcp-theme:hover{color:#1d9bf0 !important;background:rgba(29,155,240,0.12) !important;}',
          '.xcp-btn.xcp-profile{padding:0 3px;}',
          '.xcp-btn.xcp-profile.is-active{background:var(--xc-accent-soft,rgba(29,155,240,0.2)) !important;}',
          '.xcp-profile-av{width:22px;height:22px;border-radius:50%;object-fit:cover;display:block;background:#2f3336;}',
          /* Exact Dec 2026 x-web Like burst + flip, Repost pop, rolling count animations */
          '@keyframes xcp-heart-flip{0%{transform:translateY(0) scale(0.1,0.1) rotate(-10deg);animation-timing-function:cubic-bezier(0.33,0,0.16,1);}17%{transform:translateY(-10%) scale(0.55,1.25) rotate(8deg);animation-timing-function:cubic-bezier(0.01,0,0.63,1);}30%{transform:translateY(-14%) scale(1.7,1.7) rotate(20deg);animation-timing-function:cubic-bezier(0.84,0,0.67,1);}70%{transform:translateY(7%) scale(0.95,0.90) rotate(0deg);animation-timing-function:cubic-bezier(0.33,0,0.67,1);}100%{transform:translateY(0) scale(1,1) rotate(0deg);}}',
          '@keyframes xcp-heart-ring{0%{transform:scale(0.5);opacity:0.95;}100%{transform:scale(1.95);opacity:0;}}',
          '@keyframes xcp-repost-pop{0%{transform:scale(0.82) rotate(-18deg);}50%{transform:scale(1.22) rotate(6deg);}100%{transform:scale(1) rotate(0deg);}}',
          '@keyframes xcp-count-up{0%{opacity:0.25;transform:translateY(55%);}100%{opacity:1;transform:translateY(0);}}',
          '@keyframes xcp-count-down{0%{opacity:0.25;transform:translateY(-55%);}100%{opacity:1;transform:translateY(0);}}',
          '.xcp-btn.is-bursting::after{content:"";position:absolute;left:50%;top:50%;width:24px;height:24px;margin:-12px 0 0 -12px;border-radius:50%;border:2.5px solid #f91880;pointer-events:none;animation:xcp-heart-ring 0.46s ease-out forwards;}',
          '.xcp-btn.xcp-anim-like svg{animation:xcp-heart-flip 833ms forwards;transform-origin:center;}',
          '.xcp-btn.xcp-anim-repost svg{animation:xcp-repost-pop 340ms cubic-bezier(0.22,1,0.36,1);transform-origin:center;}',
          '.xcp-cnt.xcp-count-up{display:inline-block;animation:xcp-count-up 240ms cubic-bezier(0.22,1,0.36,1);}',
          '.xcp-cnt.xcp-count-down{display:inline-block;animation:xcp-count-down 240ms cubic-bezier(0.22,1,0.36,1);}',
          /* Volume hover slider */
          '.xcp-vol-wrap{position:relative;display:inline-flex;align-items:center;}',
          '.xcp-vol-pop{position:absolute;top:calc(100% + 6px);right:0;width:32px;height:110px;padding:10px 0;border-radius:999px;background:#16181c;border:1px solid #2f3336;box-shadow:0 8px 24px rgba(0,0,0,0.55);display:none;align-items:center;justify-content:center;z-index:40;touch-action:none;}',
          '.xcp-vol-wrap.is-open .xcp-vol-pop{display:flex;}',
          '.xcp-root.is-day .xcp-vol-pop{background:#ffffff;border-color:#e1e8ed;box-shadow:0 8px 24px rgba(15,20,25,0.16);}',
          '.xcp-vol-track{position:relative;width:4px;height:84px;border-radius:99px;background:rgba(255,255,255,0.24);cursor:pointer;}',
          '.xcp-root.is-day .xcp-vol-track{background:rgba(15,20,25,0.18);}',
          '.xcp-vol-fill{position:absolute;left:0;right:0;bottom:0;height:100%;border-radius:99px;background:var(--xc-accent,#1d9bf0);pointer-events:none;}',
          '.xcp-vol-thumb{position:absolute;left:50%;bottom:100%;width:12px;height:12px;border-radius:50%;background:var(--xc-accent,#1d9bf0);box-shadow:0 1px 4px rgba(0,0,0,0.45);transform:translate(-50%,50%);pointer-events:none;}',
          /* Repost / Quote menu */
          '.xcp-repost-menu{position:absolute;top:40px;min-width:154px;padding:4px 0;border-radius:12px;background:#000000;color:#e7e9ea;border:1px solid #2f3336;box-shadow:0 10px 28px rgba(0,0,0,0.6);z-index:45;}',
          '.xcp-root.is-day .xcp-repost-menu{background:#ffffff !important;color:#0f1419 !important;border-color:#e1e8ed;box-shadow:0 10px 28px rgba(15,20,25,0.16);}',
          '.xcp-menu-item{appearance:none;-webkit-appearance:none;width:100%;border:0;background:transparent;color:inherit;padding:9px 14px;display:flex;align-items:center;gap:10px;font-family:inherit;font-size:13.5px;font-weight:700;cursor:pointer;text-align:left;}',
          '.xcp-menu-item:hover{background:rgba(255,255,255,0.08);}',
          '.xcp-root.is-day .xcp-menu-item:hover{background:rgba(15,20,25,0.06);}',
          /* Inline Quote modal inside PiP */
          '.xcp-quote-box{position:absolute;top:42px;left:8px;right:8px;padding:12px;border-radius:14px;background:#000000;color:#e7e9ea;border:1px solid #2f3336;box-shadow:0 12px 32px rgba(0,0,0,0.65);z-index:46;display:flex;flex-direction:column;gap:8px;}',
          '.xcp-root.is-day .xcp-quote-box{background:#ffffff !important;color:#0f1419 !important;border-color:#e1e8ed;box-shadow:0 12px 32px rgba(15,20,25,0.18);}',
          '.xcp-quote-head{display:flex;align-items:center;justify-content:space-between;font-size:13px;font-weight:700;}',
          '.xcp-quote-ta{width:100%;min-height:66px;padding:8px 10px;border-radius:10px;border:1px solid #2f3336;background:#16181c;color:#e7e9ea;font-family:inherit;font-size:13px;resize:none;outline:none;user-select:text;-webkit-user-select:text;}',
          '.xcp-root.is-day .xcp-quote-ta{background:#f7f9f9;color:#0f1419;border-color:#cfd9de;}',
          '.xcp-quote-ta:focus{border-color:#1d9bf0;}',
          '.xcp-quote-foot{display:flex;align-items:center;justify-content:flex-end;gap:8px;}',
          '.xcp-qbtn{appearance:none;border:0;border-radius:99px;height:30px;padding:0 14px;font-family:inherit;font-size:12.5px;font-weight:700;cursor:pointer;}',
          '.xcp-qbtn.is-ghost{background:transparent;color:inherit;border:1px solid #2f3336;}',
          '.xcp-root.is-day .xcp-qbtn.is-ghost{border-color:#cfd9de;}',
          '.xcp-qbtn.is-primary{background:#1d9bf0;color:#ffffff;}',
          '.xcp-qbtn:disabled{opacity:0.5;cursor:default;}',
          /* Profile preview card */
          '.xcp-pcard{position:absolute;top:42px;left:8px;width:296px;max-width:calc(100% - 16px);max-height:calc(100% - 50px);overflow:auto;border-radius:16px;background:#000000;color:#e7e9ea;border:1px solid #2f3336;box-shadow:0 10px 30px rgba(0,0,0,0.55);z-index:35;font-size:13.5px;}',
          '.xcp-root.is-day .xcp-pcard{background:#ffffff !important;color:#0f1419 !important;border-color:#e1e8ed;box-shadow:0 10px 28px rgba(15,20,25,0.16);}',
          '.xcp-pc-banner{height:80px;background:#333639 center/cover no-repeat;}',
          '.xcp-root.is-day .xcp-pc-banner{background-color:#cfd9de;}',
          '.xcp-pc-body{padding:0 14px 12px;}',
          '.xcp-pc-top{display:flex;align-items:flex-start;justify-content:space-between;margin-top:-28px;margin-bottom:8px;}',
          '.xcp-pc-avwrap{width:58px;height:58px;border-radius:50%;padding:3px;background:#000000;box-sizing:border-box;}',
          '.xcp-root.is-day .xcp-pc-avwrap{background:#ffffff;}',
          '.xcp-pc-av{width:100%;height:100%;border-radius:50%;object-fit:cover;display:block;background:#2f3336;}',
          '.xcp-pc-follow{appearance:none;-webkit-appearance:none;height:32px;margin-top:38px;padding:0 16px;border-radius:99px;border:none;background:#eff3f4 !important;color:#0f1419 !important;font-family:inherit;font-size:13.5px;font-weight:700;line-height:1;cursor:pointer;flex:none;transition:background-color .14s ease,color .14s ease,border-color .14s ease;}',
          '.xcp-pc-follow:hover{background:#d7dbdc !important;}',
          '.xcp-pc-follow.is-following{background:transparent !important;color:#eff3f4 !important;border:1px solid #536471 !important;}',
          '.xcp-pc-follow.is-following:hover{color:#f4212e !important;border-color:rgba(244,33,46,0.4) !important;background:rgba(244,33,46,0.1) !important;}',
          '.xcp-root.is-day .xcp-pc-follow{background:#0f1419 !important;color:#ffffff !important;border:none;}',
          '.xcp-root.is-day .xcp-pc-follow:hover{background:#272c30 !important;}',
          '.xcp-root.is-day .xcp-pc-follow.is-following{background:transparent !important;color:#0f1419 !important;border:1px solid #cfd9de !important;}',
          '.xcp-root.is-day .xcp-pc-follow.is-following:hover{color:#f4212e !important;border-color:rgba(244,33,46,0.4) !important;background:rgba(244,33,46,0.1) !important;}',
          '.xcp-pc-name{display:flex;align-items:center;gap:4px;font-size:15px;font-weight:700;}',
          '.xcp-pc-name .xc-verified-badge{display:inline-flex;}',
          '.xcp-pc-handle{font-size:13px;color:#71767b;margin-bottom:8px;}',
          '.xcp-pc-bio{line-height:1.4;margin-bottom:10px;white-space:pre-wrap;overflow-wrap:anywhere;}',
          '.xcp-pc-bio a{color:#1d9bf0;text-decoration:none;}',
          '.xcp-pc-stats{display:flex;gap:14px;font-size:13px;color:#71767b;margin-bottom:10px;}',
          '.xcp-pc-stats strong{color:#e7e9ea;font-weight:700;}',
          '.xcp-root.is-day .xcp-pc-stats strong{color:#0f1419;}',
          '.xcp-pc-summary{appearance:none;-webkit-appearance:none;width:100%;height:34px;margin-bottom:8px;border-radius:9999px;border:1px solid rgb(83,100,113);background:transparent;background-color:transparent;color:#eff3f4;font-family:inherit;font-size:13px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;gap:7px;cursor:pointer;transition:background-color .14s ease;}',
          '.xcp-pc-summary:hover{background-color:rgba(239,243,244,0.1);}',
          '.xcp-root.is-day .xcp-pc-summary{background:transparent;background-color:transparent;color:#0f1419;border-color:#cfd9de;}',
          '.xcp-root.is-day .xcp-pc-summary:hover{background-color:rgba(15,20,25,0.1);}',
          '.xcp-pc-link{display:block;text-align:center;padding:8px 0;border-radius:9999px;border:1px solid rgb(83,100,113);background:transparent;background-color:transparent;color:#eff3f4;text-decoration:none;font-weight:700;font-size:13px;cursor:pointer;transition:background-color .14s ease;}',
          '.xcp-pc-link:hover{background-color:rgba(239,243,244,0.1);}',
          '.xcp-root.is-day .xcp-pc-link{background:transparent;background-color:transparent;border-color:#cfd9de;color:#0f1419;}',
          '.xcp-root.is-day .xcp-pc-link:hover{background-color:rgba(15,20,25,0.1);}',
          /* Dropdown Comments Panel inside PiP */
          '.xcp-comments{position:absolute;top:38px;left:0;right:0;bottom:0;background:#000000;color:#e7e9ea;z-index:30;display:flex;flex-direction:column;border-top:1px solid #2f3336;}',
          '.xcp-root.is-day .xcp-comments{background:#ffffff !important;color:#0f1419 !important;border-top-color:#eff3f4;}',
          '.xcp-cm-head{flex:none;height:36px;padding:0 12px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #2f3336;font-size:13.5px;font-weight:700;}',
          '.xcp-root.is-day .xcp-cm-head{border-bottom-color:#eff3f4;}',
          '.xcp-cm-list{flex:1 1 auto;min-height:0;overflow-y:auto;padding:8px 12px;display:flex;flex-direction:column;gap:10px;user-select:text;-webkit-user-select:text;}',
          '.xcp-cm-empty{padding:24px 8px;text-align:center;color:#71767b;font-size:13px;}',
          '.xcp-cm-row{display:flex;gap:8px;align-items:flex-start;padding-bottom:10px;border-bottom:1px solid rgba(47,51,54,0.6);}',
          '.xcp-root.is-day .xcp-cm-row{border-bottom-color:#eff3f4;}',
          '.xcp-cm-av{width:28px;height:28px;border-radius:50%;object-fit:cover;flex:none;background:#2f3336;}',
          '.xcp-cm-body{flex:1 1 auto;min-width:0;}',
          '.xcp-cm-meta{display:flex;align-items:center;gap:4px;flex-wrap:wrap;font-size:12.5px;line-height:1.25;margin-bottom:2px;}',
          '.xcp-cm-name{font-weight:700;color:inherit;}',
          '.xcp-cm-handle,.xcp-cm-time{color:#71767b;font-size:12px;}',
          '.xcp-cm-text{font-size:13px;line-height:1.38;white-space:pre-wrap;overflow-wrap:anywhere;}',
          '.xcp-cm-text a{color:var(--xc-accent,#1d9bf0);text-decoration:none;}',
          '.xcp-cm-media{margin-top:6px;max-width:100%;max-height:140px;border-radius:10px;object-fit:cover;display:block;}',
          '.xcp-cm-foot{margin-top:4px;font-size:11.5px;color:#71767b;display:flex;align-items:center;gap:10px;}',
          '.xcp-cm-form{flex:none;display:flex;align-items:center;gap:6px;padding:8px 10px;border-top:1px solid #2f3336;background:#0f1113;}',
          '.xcp-root.is-day .xcp-cm-form{border-top-color:#eff3f4;background:#f7f9f9;}',
          '.xcp-cm-input{flex:1 1 auto;min-width:0;height:32px;padding:0 12px;border-radius:99px;border:1px solid #2f3336;background:#000000;color:#e7e9ea;font-family:inherit;font-size:13px;outline:none;user-select:text;-webkit-user-select:text;}',
          '.xcp-root.is-day .xcp-cm-input{background:#ffffff;color:#0f1419;border-color:#cfd9de;}',
          '.xcp-cm-input:focus{border-color:var(--xc-accent,#1d9bf0);}',
          '.xcp-cm-send{appearance:none;border:0;height:32px;padding:0 14px;border-radius:99px;background:var(--xc-accent,#1d9bf0);color:#ffffff;font-family:inherit;font-size:12.5px;font-weight:700;cursor:pointer;flex:none;}',
          '.xcp-cm-send:disabled{opacity:0.5;cursor:default;}',
          /* Video stage + pills + bottom blue scrub slider */
          '.xcp-stage{position:relative;flex:1 1 auto;min-height:0;width:100%;display:flex;align-items:center;justify-content:center;overflow:hidden;background:#000000;transition:background-color .16s ease;}',
          '.xcp-root.is-day .xcp-stage{background:#ffffff !important;}',
          '.xcp-stage video{width:100%;height:100%;object-fit:contain;background:transparent !important;cursor:pointer;transform-origin:center center;}',
          '.xcp-pill{position:absolute;top:12px;left:50%;transform:translateX(-50%) translateY(-4px);padding:4px 11px;border-radius:999px;background:rgba(24,25,28,0.88);border:1px solid rgba(255,255,255,0.16);color:#ffffff;font-family:inherit;font-size:12px;font-weight:700;line-height:1.2;font-variant-numeric:tabular-nums;pointer-events:none;opacity:0;transition:opacity .15s ease,transform .15s ease;z-index:8;backdrop-filter:blur(8px);}',
          '.xcp-pill.is-show{opacity:1;transform:translateX(-50%) translateY(0);}',
          '.xcp-btn.xcp-grok:hover,.xcp-btn.xcp-grok.is-active{color:var(--xc-accent,#1d9bf0) !important;background:var(--xc-accent-soft,rgba(29,155,240,0.16)) !important;}',
          '.xcp-btn.xcp-share:hover,.xcp-btn.xcp-share.is-active{color:var(--xc-accent,#1d9bf0) !important;background:var(--xc-accent-soft,rgba(29,155,240,0.16)) !important;}',
          '.xcp-play-ind{position:absolute;top:50%;left:50%;width:52px;height:52px;border-radius:50%;background:rgba(0,0,0,0.58);color:#ffffff;display:flex;align-items:center;justify-content:center;pointer-events:none;opacity:0;transform:translate(-50%,-50%) scale(0.75);z-index:10;}',
          '@keyframes xcp-play-flash{0%{opacity:0.95;transform:translate(-50%,-50%) scale(0.82);}45%{opacity:0.92;transform:translate(-50%,-50%) scale(1.04);}100%{opacity:0;transform:translate(-50%,-50%) scale(1.18);}}',
          '.xcp-play-ind.is-show{animation:xcp-play-flash 420ms ease-out forwards;}',
          '.xcp-scrub{position:absolute;left:0;right:0;bottom:4px;height:18px;display:flex;align-items:center;padding:0 8px;cursor:pointer;z-index:15;touch-action:none;}',
          '.xcp-scrub-track{position:relative;width:100%;height:4px;background:rgba(255,255,255,0.28);transition:height .12s ease;}',
          '.xcp-root.is-day .xcp-scrub-track{background:rgba(15,20,25,0.22);}',
          '.xcp-scrub:hover .xcp-scrub-track,.xcp-scrub.is-dragging .xcp-scrub-track{height:6px;}',
          '.xcp-scrub-fill{position:absolute;left:0;top:0;bottom:0;width:0%;background:var(--xc-accent,#1d9bf0);border-radius:0 99px 99px 0;}',
          '.xcp-scrub-thumb{position:absolute;top:50%;left:0%;width:12px;height:12px;border-radius:50%;background:var(--xc-accent,#1d9bf0);box-shadow:0 1px 4px rgba(0,0,0,0.5);transform:translate(-50%,-50%) scale(0);transition:transform .12s ease;pointer-events:none;}',
          '.xcp-scrub:hover .xcp-scrub-thumb,.xcp-scrub.is-dragging .xcp-scrub-thumb{transform:translate(-50%,-50%) scale(1);}',
          /* Bottom-left caption toggle & overlay (default OFF) */
          '.xcp-cap-btn{appearance:none;-webkit-appearance:none;position:absolute;left:8px;bottom:22px;z-index:16;width:28px;height:28px;padding:0;border-radius:999px;border:1px solid rgba(255,255,255,0.18);background:rgba(15,20,25,0.72);color:#eff3f4;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;backdrop-filter:blur(8px);transition:background-color .14s ease,color .14s ease,border-color .14s ease;}',
          '.xcp-cap-btn:hover{background:rgba(15,20,25,0.88);}',
          '.xcp-cap-btn.is-active{background:var(--xc-accent,#1d9bf0);color:#ffffff;border-color:transparent;}',
          '.xcp-root.is-day .xcp-cap-btn{background:rgba(255,255,255,0.86);color:#0f1419;border-color:rgba(15,20,25,0.16);}',
          '.xcp-root.is-day .xcp-cap-btn.is-active{background:var(--xc-accent,#1d9bf0);color:#ffffff;border-color:transparent;}',
          '.xcp-cap-box{position:absolute;left:8px;right:8px;bottom:58px;max-height:42%;overflow-y:auto;padding:8px 10px;border-radius:10px;background:rgba(15,20,25,0.84);color:#eff3f4;border:1px solid rgba(255,255,255,0.14);backdrop-filter:blur(10px);font-size:12.5px;line-height:1.38;white-space:pre-wrap;overflow-wrap:anywhere;z-index:16;user-select:text;-webkit-user-select:text;}',
          '.xcp-root.is-day .xcp-cap-box{background:rgba(255,255,255,0.92);color:#0f1419;border-color:rgba(15,20,25,0.12);}',
          '.xcp-cap-box a,.xcp-cap-box a.xc-accent-link{color:var(--xc-accent,#1d9bf0) !important;text-decoration:none;cursor:pointer;}',
          '.xcp-cap-box a:hover{text-decoration:underline;}',
          '.xcp-cap-btn svg.xcp-cap-chev{transition:transform .2s cubic-bezier(0.22,1,0.36,1);transform:rotate(0deg);}',
          '.xcp-cap-btn.is-active svg.xcp-cap-chev{transform:rotate(180deg);}',
          '.xcp-body{position:relative;flex:1 1 auto;min-height:0;display:flex;width:100%;overflow:hidden;}',
          '.xcp-root.is-chat-pinned .xcp-stage{flex:1 1 auto;min-width:0;}',
          '.xcp-root.is-chat-pinned .xcp-drawer-host{position:relative !important;inset:auto !important;top:auto !important;left:auto !important;right:auto !important;bottom:auto !important;flex:0 0 320px;width:320px;max-width:48%;height:100%;border-left:1px solid #2f3336;z-index:12;}',
          '.xcp-root.is-day.is-chat-pinned .xcp-drawer-host{border-left-color:#eff3f4;}',
          '.xcp-live-badge{position:absolute;left:44px;bottom:22px;z-index:16;height:28px;max-width:calc(100% - 52px);box-sizing:border-box;overflow:hidden;white-space:nowrap;display:inline-flex;align-items:center;gap:6px;padding:0 10px;border-radius:999px;background:rgba(15,20,25,0.78);color:#ffffff;font-size:11px;font-weight:700;letter-spacing:0.04em;line-height:1;backdrop-filter:blur(8px);pointer-events:auto;cursor:pointer;border:1px solid rgba(255,255,255,0.14);}',
          'video.xc-vid-switching{opacity:0 !important;visibility:hidden !important;}',
          '.xcp-live-badge.is-behind-live .xcp-live-dot{background:#71767b !important;}',
          '.xcp-scrub-tip{position:absolute;bottom:18px;transform:translateX(-50%);padding:3px 7px;border-radius:6px;background:rgba(0,0,0,0.86);color:#ffffff;font-size:11px;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap;pointer-events:none;opacity:0;transition:opacity .12s ease;z-index:18;}',
          '.xcp-scrub:hover .xcp-scrub-tip,.xcp-scrub.is-dragging .xcp-scrub-tip{opacity:1;}',
          '.xcp-cap-started{color:#71767b;font-size:11.5px;margin-top:4px;}',
          '@media (max-width:520px){.xcp-bar{height:34px;padding:0 4px;}.xcp-brand,.xcp-btn.is-icon-only{width:24px;height:24px;}.xcp-btn{height:24px;padding:0 4px;font-size:11px;gap:2px;}.xcp-btn svg{width:14px;height:14px;}.xcp-profile-av{width:20px;height:20px;}.xcp-cnt{display:none;}.xcp-btn.xcp-live-btn{height:22px;padding:0 5px;font-size:10px;gap:3px;}.xcp-root.is-chat-pinned .xcp-drawer-host{flex:0 0 46%;width:46%;max-width:50%;}.xcp-cap-btn{left:8px;bottom:22px;width:24px;height:24px;}.xcp-live-badge{left:36px;bottom:22px;height:22px;padding:0 7px;gap:4px;font-size:10px;max-width:calc(100% - 42px);}.xcp-live-badge .xcp-live-v{padding-left:4px;}}',
          '@media (max-width:420px){.xcp-bar{height:32px;padding:0 3px;gap:2px;}.xcp-brand-wrap,.xcp-actions{gap:1px;}.xcp-brand,.xcp-btn.is-icon-only{width:22px;height:22px;}.xcp-btn{height:22px;padding:0 3px;}.xcp-btn svg{width:13px;height:13px;}.xcp-profile-av{width:18px;height:18px;}.xcp-btn.xcp-live-btn{height:20px;padding:0 4px;font-size:9.5px;gap:2px;}.xcp-cap-btn{left:6px;bottom:22px;width:22px;height:22px;}.xcp-live-badge{left:32px;bottom:22px;height:20px;padding:0 6px;gap:3px;font-size:9.5px;max-width:calc(100% - 36px);}}',
          '@media (max-width:360px){.xcp-brand,.xcp-btn.is-icon-only{width:20px;height:20px;}.xcp-btn{height:20px;padding:0 2px;}.xcp-btn svg{width:12px;height:12px;}.xcp-profile-av{width:16px;height:16px;}.xcp-btn.xcp-live-btn{height:20px;padding:0 3px;font-size:9px;gap:2px;}}',
          '.xcp-live-badge[hidden]{display:none !important;}',
          '.xcp-live-badge .xcp-live-v{padding-left:6px;border-left:1px solid rgba(255,255,255,0.25);font-weight:600;font-variant-numeric:tabular-nums;opacity:0.92;overflow:hidden;text-overflow:ellipsis;min-width:0;}',
          '.xcp-live-badge .xcp-live-v:empty{display:none;}',
          '.xcp-btn.xcp-live-btn{height:24px;padding:0 6px;border-radius:999px;font-size:11px;font-weight:800;letter-spacing:0.03em;gap:4px;border:0;background:transparent;color:#e7e9ea;}',
          '.xcp-root.is-day .xcp-btn.xcp-live-btn{color:#0f1419;}',
          '.xcp-btn.xcp-live-btn:hover{background:rgba(255,255,255,0.1);}',
          '.xcp-root.is-day .xcp-btn.xcp-live-btn:hover{background:rgba(15,20,25,0.08);}',
          '.xcp-btn.xcp-live-btn .xcp-live-btn-dot{width:6px;height:6px;border-radius:50%;background:#f4212e;display:none;flex:none;}',
          '.xcp-btn.xcp-live-btn.is-live-active{background:transparent !important;color:#ffffff !important;}',
          '.xcp-root.is-day .xcp-btn.xcp-live-btn.is-live-active{color:#0f1419 !important;}',
          '.xcp-btn.xcp-live-btn.is-live-active:hover{background:rgba(255,255,255,0.1) !important;}',
          '.xcp-root.is-day .xcp-btn.xcp-live-btn.is-live-active:hover{background:rgba(15,20,25,0.08) !important;}',
          '.xcp-btn.xcp-live-btn.is-live-active .xcp-live-btn-dot{display:inline-block;background:#f4212e;}',
          '.xcp-btn.xcp-pin-chat[hidden]{display:none !important;}',
          '.xcp-btn.xcp-pin-chat.is-active{color:var(--xc-accent,#1d9bf0) !important;background:var(--xc-accent-soft,rgba(29,155,240,0.16)) !important;}',
        ].join('');
        doc.head.appendChild(st);

        const mkIcon = (name, size) => doc.importNode(globalThis.XC_ICONS.createIcon(name, size), true);
        const openExternalUrl = (url) => {
          let opened = null;
          try { opened = window.open(url, '_blank', 'noopener'); } catch { /* ignore */ }
          if (!opened) {
            try { opened = win.open(url, '_blank', 'noopener'); } catch { /* ignore */ }
          }
          return opened;
        };

        const pipRoot = doc.createElement('div');
        pipRoot.className = 'xcp-root xc-root ' + (initialDay ? 'is-day xc-theme-day' : 'xc-theme-night');
        pipRoot.dataset.theme = initialDay ? 'day' : 'night';
        pipRoot.dataset.xcTheme = initialDay ? 'day' : 'night';
        pipRootEl = pipRoot;

        const bar = doc.createElement('div');
        bar.className = 'xcp-bar';

        // Item 6: X logo -> navigates to x.com/home, no "XCLIPS" title
        const brand = doc.createElement('a');
        brand.className = 'xcp-brand';
        brand.href = 'https://x.com/home';
        brand.target = '_blank';
        brand.rel = 'noopener noreferrer';
        brand.title = 'Home';
        brand.setAttribute('aria-label', 'X Home');
        brand.appendChild(mkIcon('xLogo', 15));
        brand.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          openExternalUrl('https://x.com/home');
        });

        // Profile button (current author's avatar) opens the profile preview card inside PiP.
        const profileBtn = doc.createElement('button');
        profileBtn.type = 'button';
        profileBtn.className = 'xcp-btn xcp-profile';
        profileBtn.title = 'Profile';
        profileBtn.setAttribute('aria-label', 'Profile preview');
        const profileAv = doc.createElement('img');
        profileAv.className = 'xcp-profile-av';
        profileAv.alt = '';
        profileAv.referrerPolicy = 'no-referrer';
        profileBtn.appendChild(profileAv);
        const profileFallback = mkIcon('follow', 15);
        profileFallback.classList.add('xcp-profile-fallback');
        profileFallback.style.display = 'none';
        profileBtn.appendChild(profileFallback);
        profileAv.addEventListener('error', () => { profileAv.style.display = 'none'; profileFallback.style.display = 'block'; });

        // Item 3: Grok button immediately to the right of author's profile picture
        const grokBtn = doc.createElement('button');
        grokBtn.type = 'button';
        grokBtn.className = 'xcp-btn is-icon-only xcp-grok';
        grokBtn.title = 'Ask Grok';
        grokBtn.setAttribute('aria-label', 'Ask Grok');
        grokBtn.setAttribute('aria-expanded', 'false');
        grokBtn.appendChild(mkIcon('grok', 15));

        const actions = doc.createElement('div');
        actions.className = 'xcp-actions';

        // Item 4: Like button with exact burst + flip + count roll animations
        const likeBtn = doc.createElement('button');
        likeBtn.type = 'button';
        likeBtn.className = 'xcp-btn xcp-like';
        likeBtn.title = 'Like';
        likeBtn.setAttribute('aria-label', 'Like');
        const likeIco = doc.createElement('span');
        const likeCnt = doc.createElement('span');
        likeCnt.className = 'xcp-cnt';
        likeBtn.append(likeIco, likeCnt);
        const animatePipBtn = (btn, cntEl, kind, dir) => {
          if (kind === 'like') {
            btn.classList.remove('is-bursting', 'xcp-anim-like');
            void btn.offsetWidth;
            btn.classList.add('is-bursting', 'xcp-anim-like');
            setTimeout(() => btn.classList.remove('is-bursting', 'xcp-anim-like'), 860);
          } else if (kind === 'repost') {
            btn.classList.remove('xcp-anim-repost');
            void btn.offsetWidth;
            btn.classList.add('xcp-anim-repost');
            setTimeout(() => btn.classList.remove('xcp-anim-repost'), 380);
          }
          if (cntEl && dir) {
            const cls = dir > 0 ? 'xcp-count-up' : 'xcp-count-down';
            cntEl.classList.remove('xcp-count-up', 'xcp-count-down');
            void cntEl.offsetWidth;
            cntEl.classList.add(cls);
            setTimeout(() => cntEl.classList.remove(cls), 280);
          }
        };
        likeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const wasLiked = Boolean(items[activeIndex]?.liked);
          ui?.likeBtn?.click();
          animatePipBtn(likeBtn, likeCnt, !wasLiked ? 'like' : '', !wasLiked ? 1 : -1);
        });

        // Item 3: Repost button opens Repost / Quote dropdown menu inside PiP
        const repostBtn = doc.createElement('button');
        repostBtn.type = 'button';
        repostBtn.className = 'xcp-btn xcp-repost';
        repostBtn.title = 'Repost';
        repostBtn.setAttribute('aria-label', 'Repost');
        const repostIco = doc.createElement('span');
        repostIco.appendChild(mkIcon('repost', 15));
        const repostCnt = doc.createElement('span');
        repostCnt.className = 'xcp-cnt';
        repostBtn.append(repostIco, repostCnt);

        let repostMenuEl = null;
        let wasPlayingBeforePipPanel = null;
        const hasAnyPipPanelOpen = () => Boolean(
          pipPanelMode ||
          repostMenuEl ||
          pipRoot.querySelector('.xcc-modal-layer, .xc-quote-backdrop')
        );
        const onPipPanelOpen = (mode = '') => {
          const v = ui?.video;
          if (!v) return;
          if (isCurrentlyLive() && (mode === 'comments' || mode === 'livechat' || mode === 'grok')) {
            return; // v1.4.59: never auto-pause a livestream in PiP when opening Comments/Chat/Grok
          }
          if (wasPlayingBeforePipPanel === null) {
            wasPlayingBeforePipPanel = !v.paused && !v.ended;
          }
          if (!v.paused) {
            try { v.pause(); } catch { /* ignore */ }
          }
        };
        const onPipPanelClose = () => {
          if (hasAnyPipPanelOpen()) return;
          const shouldResume = wasPlayingBeforePipPanel === true;
          wasPlayingBeforePipPanel = null;
          if (shouldResume && ui?.video && ui.video.paused) {
            try { ui.video.play().catch(() => {}); } catch { /* ignore */ }
          }
        };
        pipQuoteCloseCb = () => { setTimeout(onPipPanelClose, 0); };

        const closeRepostMenu = () => {
          if (repostMenuEl) { repostMenuEl.remove(); repostMenuEl = null; onPipPanelClose(); }
        };

        const openPipRepostMenu = (anchorOverride = null) => {
          const it = items[activeIndex];
          if (!it) return;
          if (repostMenuEl) { closeRepostMenu(); return; }
          closeProfileCard();
          onPipPanelOpen();
          const menu = doc.createElement('div');
          menu.className = 'xcp-repost-menu';
          menu.setAttribute('role', 'menu');

          const b1 = doc.createElement('button');
          b1.type = 'button';
          b1.className = 'xcp-menu-item';
          b1.setAttribute('role', 'menuitem');
          b1.dataset.action = 'repost';
          const b1Lbl = doc.createElement('span');
          b1Lbl.textContent = it.retweeted ? 'Undo repost' : 'Repost';
          b1.append(mkIcon('repost', 16), b1Lbl);
          b1.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const wasRt = Boolean(it.retweeted);
            closeRepostMenu();
            ui?.toggleRepost?.();
            animatePipBtn(repostBtn, repostCnt, !wasRt ? 'repost' : '', !wasRt ? 1 : -1);
          });

          const b2 = doc.createElement('button');
          b2.type = 'button';
          b2.className = 'xcp-menu-item';
          b2.setAttribute('role', 'menuitem');
          b2.dataset.action = 'quote';
          const b2Lbl = doc.createElement('span');
          b2Lbl.textContent = 'Quote';
          b2.append(mkIcon('quote', 16), b2Lbl);
          b2.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (repostMenuEl) { repostMenuEl.remove(); repostMenuEl = null; }
            closeProfileCard();
            onPipPanelOpen();
            openQuoteModal(it, pipRoot, { onClose: () => setTimeout(onPipPanelClose, 0) });
          });

          menu.append(b1, b2);
          menu.addEventListener('pointerdown', (ev) => ev.stopPropagation());
          menu.addEventListener('click', (ev) => ev.stopPropagation());
          repostMenuEl = menu;
          pipRoot.appendChild(menu);

          const anc = anchorOverride && anchorOverride.isConnected ? anchorOverride : repostBtn;
          const rr = anc.getBoundingClientRect();
          const mr = menu.getBoundingClientRect();
          const left = Math.max(6, Math.min(rr.left, pipRoot.clientWidth - mr.width - 6));
          const top = Math.max(6, Math.min(rr.bottom + 4, pipRoot.clientHeight - mr.height - 6));
          menu.style.left = Math.round(left) + 'px';
          menu.style.top = Math.round(top) + 'px';
        };
        pipOpenRepostMenuFn = openPipRepostMenu;
        repostBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          openPipRepostMenu();
        });

        // Real XClips drawer host inside PiP (Comments, Grok, Share — 100% real components!)
        const drawerHost = doc.createElement('div');
        drawerHost.className = 'xcp-drawer-host';
        drawerHost.hidden = true;
        drawerHost.addEventListener('pointerdown', (ev) => ev.stopPropagation());
        drawerHost.addEventListener('click', (ev) => ev.stopPropagation());

        const commentBtn = doc.createElement('button');
        commentBtn.type = 'button';
        commentBtn.className = 'xcp-btn xcp-comment';
        commentBtn.title = 'Replies';
        commentBtn.setAttribute('aria-label', 'Replies');
        commentBtn.setAttribute('aria-expanded', 'false');
        const commentIco = doc.createElement('span');
        commentIco.appendChild(mkIcon('comment', 15));
        const commentCnt = doc.createElement('span');
        commentCnt.className = 'xcp-cnt';
        commentBtn.append(commentIco, commentCnt);

        // Item 4: Share button in PiP top bar
        const shareBtn = doc.createElement('button');
        shareBtn.type = 'button';
        shareBtn.className = 'xcp-btn is-icon-only xcp-share';
        shareBtn.title = 'Share';
        shareBtn.setAttribute('aria-label', 'Share');
        shareBtn.setAttribute('aria-expanded', 'false');
        shareBtn.appendChild(mkIcon('share', 15));

        let pipPanelMode = null; // null | 'comments' | 'grok' | 'share'
        let pipChatPinned = false;
        const pipLiveBtn = doc.createElement('button');
        pipLiveBtn.type = 'button';
        pipLiveBtn.className = 'xcp-btn xcp-live-btn';
        pipLiveBtn.dataset.testid = 'xcpLiveBtn';
        pipLiveBtn.title = 'Live streams';
        pipLiveBtn.setAttribute('aria-label', 'Live streams');
        pipLiveBtn.setAttribute('aria-pressed', 'false');
        pipLiveBtn.innerHTML = '<span class="xcp-live-btn-dot"></span><span>LIVE</span>';

        const pipPinChatBtn = doc.createElement('button');
        pipPinChatBtn.type = 'button';
        pipPinChatBtn.className = 'xcp-btn is-icon-only xcp-pin-chat';
        pipPinChatBtn.dataset.testid = 'xcpPinChatBtn';
        pipPinChatBtn.title = 'Pin live chat';
        pipPinChatBtn.setAttribute('aria-label', 'Pin live chat');
        pipPinChatBtn.setAttribute('aria-pressed', 'false');
        pipPinChatBtn.appendChild(mkIcon('pin', 15));
        pipPinChatBtn.hidden = !isCurrentlyLive();

        const syncPipPanelBtns = () => {
          commentBtn.classList.toggle('is-active', pipPanelMode === 'comments');
          commentBtn.setAttribute('aria-expanded', pipPanelMode === 'comments' ? 'true' : 'false');
          grokBtn.classList.toggle('is-active', pipPanelMode === 'grok');
          grokBtn.setAttribute('aria-expanded', pipPanelMode === 'grok' ? 'true' : 'false');
          shareBtn.classList.toggle('is-active', pipPanelMode === 'share');
          shareBtn.setAttribute('aria-expanded', pipPanelMode === 'share' ? 'true' : 'false');
          const liveOn = isCurrentlyLive();
          pipLiveBtn.classList.toggle('is-live-active', liveOn);
          pipLiveBtn.setAttribute('aria-pressed', liveOn ? 'true' : 'false');
          pipLiveBtn.title = liveOn ? 'Exit Live feed' : 'Live streams';
          pipPinChatBtn.hidden = !liveOn;
          pipPinChatBtn.classList.toggle('is-active', pipChatPinned && liveOn);
          pipPinChatBtn.setAttribute('aria-pressed', (pipChatPinned && liveOn) ? 'true' : 'false');
          pipPinChatBtn.title = (pipChatPinned && liveOn) ? 'Unpin live chat' : 'Pin live chat';
          pipRoot.classList.toggle('is-chat-pinned', pipChatPinned && liveOn && pipDrawerAttached);
        };
        const cleanupPipPopovers = () => {
          try { globalThis.XC_COMMENTS?.dismissHovercard?.(); } catch { /* ignore */ }
          pipRoot.querySelectorAll('.xc-menu-pop, .xcc-emoji, .xcc-gif-popover, .xcc-gif-layer, .xcc-sheet-layer, .xcc-cd-popover').forEach((n) => n.remove());
        };
        const detachDrawerFromPip = () => {
          cleanupPipPopovers();
          if (globalThis.XC_SHARE?.isDockedOpen?.(pipRoot)) {
            try { globalThis.XC_SHARE.closeDocked(pipRoot, true); } catch { /* ignore */ }
          }
          drawer?.hideShare?.();
          drawerHost.hidden = true;
          if (drawer?.el && rootEl && rootEl.isConnected && drawer.el.parentElement !== rootEl) {
            rootEl.appendChild(drawer.el);
            drawer.el.hidden = !commentsOpen;
          }
          // v1.4.59b: closing the PiP chat panel aborts the live chat stream unless the main panel still shows it.
          if (!commentsOpen || !rootEl || !rootEl.isConnected) {
            try { drawer?.disconnectLiveChat?.(); } catch { /* ignore */ }
          }
          if (pipChatPinned) {
            pipChatPinned = false;
            try { win.resizeBy(-320, 0); } catch { /* ignore */ }
          }
          pipDrawerAttached = false;
          pipPanelMode = null;
          syncPipPanelBtns();
          onPipPanelClose();
        };
        pipCloseDrawerFn = detachDrawerFromPip;

        const attachDrawerToPip = (mode, grokPayload = null) => {
          const it = items[activeIndex];
          if (!drawer?.el || !it) return;
          if (pipPanelMode === mode && !grokPayload) {
            detachDrawerFromPip();
            return;
          }
          closeProfileCard();
          if (repostMenuEl) { repostMenuEl.remove(); repostMenuEl = null; }
          cleanupPipPopovers();
          onPipPanelOpen(mode);
          if (globalThis.XC_SHARE?.isDockedOpen?.(rootEl)) {
            try { globalThis.XC_SHARE.closeDocked(rootEl, true); } catch { /* ignore */ }
          }
          if (mode !== 'share' && globalThis.XC_SHARE?.isDockedOpen?.(pipRoot)) {
            try { globalThis.XC_SHARE.closeDocked(pipRoot, true); } catch { /* ignore */ }
            drawer.hideShare?.();
          }
          if (drawer.el.parentElement !== drawerHost) {
            drawerHost.appendChild(drawer.el);
          }
          drawer.el.hidden = false;
          drawerHost.hidden = false;
          pipDrawerAttached = true;
          pipPanelMode = mode;
          syncPipPanelBtns();

          if (mode === 'comments') {
            drawer.showReplies?.();
          } else if (mode === 'grok') {
            const payload = grokPayload || { id: it.id, screenName: it.user?.screenName || '', text: it.text || '' };
            drawer.openGrokFor?.(payload, { from: 'video' });
          } else if (mode === 'share') {
            drawer.showShare?.();
            globalThis.XC_SHARE?.openSendViaChatModal?.(pipRoot, it, {
              notify: showToast,
              dock: { host: drawer.shareHost },
              onDismiss: () => detachDrawerFromPip(),
            });
          }
        };

        commentBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          attachDrawerToPip('comments');
        });
        grokBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          attachDrawerToPip('grok');
        });
        shareBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          attachDrawerToPip('share');
        });
        pipLiveBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          toggleLiveMode().then(() => syncPip()).catch(() => {});
        });
        const setPipChatPinned = (pinOn) => {
          const want = Boolean(pinOn) && isCurrentlyLive();
          if (want === pipChatPinned) return;
          pipChatPinned = want;
          if (want) {
            try { win.resizeBy(320, 0); } catch { /* ignore */ }
            if (pipPanelMode !== 'comments') {
              attachDrawerToPip('comments');
            }
            drawer?.showLiveChat?.();
          } else {
            try { win.resizeBy(-320, 0); } catch { /* ignore */ }
            if (pipPanelMode === 'comments') {
              detachDrawerFromPip();
              return;
            }
          }
          syncPipPanelBtns();
        };
        pipPinChatBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          setPipChatPinned(!pipChatPinned);
        });

        // Item 2: Crisp Day / Night toggle (updates html, body, pipRoot, color-scheme meta & styles)
        const themeBtn = doc.createElement('button');
        themeBtn.type = 'button';
        themeBtn.className = 'xcp-btn is-icon-only xcp-theme';
        themeBtn.setAttribute('aria-label', 'Toggle Day / Night mode');
        let pipIsDay = initialDay;
        const syncPipAccent = () => {
          try {
            const srcEl = (rootEl && rootEl.isConnected) ? rootEl : document.documentElement;
            const cs = getComputedStyle(srcEl);
            const fallbackAccent = globalThis.XC_THEME?.resolvedAccent?.();
            const hex = (cs.getPropertyValue('--xc-accent') || '').trim() || fallbackAccent?.hex || '#1d9bf0';
            const rgb = (cs.getPropertyValue('--xc-accent-rgb') || '').trim() || (fallbackAccent?.rgb ? fallbackAccent.rgb.join(', ') : '29, 155, 240');
            const soft = (cs.getPropertyValue('--xc-accent-soft') || '').trim() || ('rgba(' + rgb + ', 0.16)');
            const hover = (cs.getPropertyValue('--xc-accent-hover') || '').trim() || ('rgba(' + rgb + ', 0.88)');
            for (const target of [doc.documentElement, pipRoot]) {
              target.style.setProperty('--xc-accent', hex);
              target.style.setProperty('--xc-accent-soft', soft);
              target.style.setProperty('--xc-accent-hover', hover);
              target.style.setProperty('--xc-accent-rgb', rgb);
            }
          } catch { /* ignore */ }
        };
        const unsubPipTheme = globalThis.XC_THEME?.subscribe?.(() => {
          syncPipAccent();
        });
        let pipAccentObs = null;
        try {
          pipAccentObs = new MutationObserver(() => syncPipAccent());
          pipAccentObs.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-xc-accent'] });
          if (rootEl) pipAccentObs.observe(rootEl, { attributes: true, attributeFilter: ['style', 'data-accent'] });
        } catch { /* ignore */ }

        const applyPipTheme = (isDay) => {
          pipIsDay = Boolean(isDay);
          pipRoot.classList.toggle('is-day', pipIsDay);
          pipRoot.classList.toggle('xc-theme-day', pipIsDay);
          pipRoot.classList.toggle('xc-theme-night', !pipIsDay);
          pipRoot.dataset.theme = pipIsDay ? 'day' : 'night';
          pipRoot.dataset.xcTheme = pipIsDay ? 'day' : 'night';
          syncPipAccent();
          doc.documentElement.dataset.xcTheme = pipIsDay ? 'day' : 'night';
          doc.body.classList.toggle('is-day', pipIsDay);
          doc.documentElement.classList.toggle('is-day', pipIsDay);
          try {
            const acc = globalThis.XC_THEME?.resolvedAccent?.();
            const hex = acc?.hex || '#1d9bf0';
            const rgb = Array.isArray(acc?.rgb) ? acc.rgb.join(', ') : '29, 155, 240';
            for (const target of [doc.documentElement, pipRoot]) {
              target.style.setProperty('--xc-accent', hex);
              target.style.setProperty('--xc-accent-soft', 'rgba(' + rgb + ', 0.16)');
              target.style.setProperty('--xc-accent-hover', 'rgba(' + rgb + ', 0.88)');
              target.style.setProperty('--xc-accent-rgb', rgb);
            }
          } catch { /* ignore */ }
          const cs = pipIsDay ? 'only light' : 'only dark';
          metaCS.content = cs;
          doc.documentElement.style.colorScheme = cs;
          doc.body.style.colorScheme = cs;
          pipRoot.style.colorScheme = cs;
          doc.documentElement.style.background = pipIsDay ? '#ffffff' : '#000000';
          doc.body.style.background = pipIsDay ? '#ffffff' : '#000000';
          themeBtn?.replaceChildren(mkIcon(pipIsDay ? 'moon' : 'sun', 15));
          themeBtn.title = pipIsDay ? 'Switch PiP to Night mode' : 'Switch PiP to Day mode';
          themeBtn.setAttribute('aria-pressed', pipIsDay ? 'true' : 'false');
        };
        applyPipTheme(initialDay);
        themeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          applyPipTheme(!pipIsDay);
        });

        // Auto-next toggle, same icon/state as the main player's Auto Next button.
        const autoNextBtn = doc.createElement('button');
        autoNextBtn.type = 'button';
        autoNextBtn.className = 'xcp-btn is-icon-only xcp-auto';
        autoNextBtn.appendChild(mkIcon('autoplay', 15));
        autoNextBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          ui?.autoBtn?.click();
          syncPipAuto();
        });
        const syncPipAuto = () => {
          const on = Boolean(prefs.autoplay);
          autoNextBtn.classList.toggle('is-active', on);
          autoNextBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
          autoNextBtn.title = on ? 'Auto Next: on' : 'Auto Next: off';
          autoNextBtn.setAttribute('aria-label', autoNextBtn.title);
        };

        // Item 5: Volume button — click to mute + hover vertical volume slider
        const volWrap = doc.createElement('div');
        volWrap.className = 'xcp-vol-wrap';
        const volBtn = doc.createElement('button');
        volBtn.type = 'button';
        volBtn.className = 'xcp-btn is-icon-only xcp-vol';
        volBtn.title = 'Mute / Unmute (hover for slider)';
        volBtn.setAttribute('aria-label', 'Volume');
        volBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          ui?.volBtn?.click();
          syncPipVolSlider();
        });

        const volPop = doc.createElement('div');
        volPop.className = 'xcp-vol-pop';
        volPop.setAttribute('role', 'slider');
        volPop.setAttribute('aria-label', 'Volume');
        volPop.setAttribute('aria-valuemin', '0');
        volPop.setAttribute('aria-valuemax', '100');
        const volTrack = doc.createElement('div');
        volTrack.className = 'xcp-vol-track';
        const volFill = doc.createElement('div');
        volFill.className = 'xcp-vol-fill';
        const volThumb = doc.createElement('div');
        volThumb.className = 'xcp-vol-thumb';
        volTrack.append(volFill, volThumb);
        volPop.appendChild(volTrack);
        volWrap.append(volBtn, volPop);

        const syncPipVolSlider = () => {
          const v = prefs.muted ? 0 : Math.max(0, Math.min(1, Number(prefs.volume ?? 1)));
          const pct = Math.round(v * 100);
          volFill.style.height = pct + '%';
          volThumb.style.bottom = pct + '%';
          volPop.setAttribute('aria-valuenow', String(pct));
        };
        const setPipVolumeFromY = (clientY) => {
          const r = volTrack.getBoundingClientRect();
          if (!r.height) return;
          const frac = Math.max(0, Math.min(1, (r.bottom - clientY) / r.height));
          const val = Math.round(frac * 50) / 50;
          prefs.volume = val;
          prefs.muted = val === 0;
          if (ui?.video) {
            ui.video.volume = val;
            ui.video.muted = prefs.muted;
          }
          savePlayerPrefs(prefs);
          syncVolumeUi();
          syncPipVolSlider();
        };
        let volDragging = false;
        volPop.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          volDragging = true;
          try { volPop.setPointerCapture(e.pointerId); } catch { /* ignore */ }
          setPipVolumeFromY(e.clientY);
        });
        volPop.addEventListener('pointermove', (e) => {
          if (!volDragging) return;
          setPipVolumeFromY(e.clientY);
        });
        const stopVolDrag = (e) => {
          if (!volDragging) return;
          volDragging = false;
          try { volPop.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
        };
        volPop.addEventListener('pointerup', stopVolDrag);
        volPop.addEventListener('pointercancel', stopVolDrag);
        volPop.addEventListener('click', (e) => e.stopPropagation());

        let volHideTimer = 0;
        const openVolPop = () => { clearTimeout(volHideTimer); volWrap.classList.add('is-open'); syncPipVolSlider(); };
        const schedCloseVolPop = () => { clearTimeout(volHideTimer); volHideTimer = setTimeout(() => { if (!volDragging) volWrap.classList.remove('is-open'); }, 180); };
        volWrap.addEventListener('pointerenter', openVolPop);
        volWrap.addEventListener('pointerleave', schedCloseVolPop);
        volWrap.addEventListener('mouseenter', openVolPop);
        volWrap.addEventListener('mouseleave', schedCloseVolPop);
        volWrap.addEventListener('wheel', (e) => {
          e.preventDefault();
          e.stopPropagation();
          nudgeVolume(e.deltaY < 0 ? 0.05 : -0.05);
          syncPipVolSlider();
        }, { passive: false });

        const pipMoreBtn = doc.createElement('button');
        pipMoreBtn.type = 'button';
        pipMoreBtn.className = 'xcp-btn is-icon-only xcp-more';
        pipMoreBtn.dataset.testid = 'xcpMoreBtn';
        pipMoreBtn.title = 'More';
        pipMoreBtn.setAttribute('aria-label', 'More options');
        pipMoreBtn.appendChild(mkIcon('more', 15));
        pipMoreBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const it = items[activeIndex];
          if (it) openPosterMenu(pipMoreBtn, it);
        });

        actions.append(likeBtn, repostBtn, commentBtn, shareBtn, themeBtn, autoNextBtn, volWrap, pipMoreBtn);
        const brandWrap = doc.createElement('div');
        brandWrap.className = 'xcp-brand-wrap';
        brandWrap.append(brand, profileBtn, grokBtn, pipLiveBtn, pipPinChatBtn);
        bar.append(brandWrap, actions);

        const stage = doc.createElement('div');
        stage.className = 'xcp-stage';

        const zoomPill = doc.createElement('div');
        zoomPill.className = 'xcp-pill xcp-zoom-pill';

        const speedPill = doc.createElement('div');
        speedPill.className = 'xcp-pill xcp-speed-pill';

        const playInd = doc.createElement('div');
        playInd.className = 'xcp-play-ind';

        const scrub = doc.createElement('div');
        scrub.className = 'xcp-scrub';
        const scrubTrack = doc.createElement('div');
        scrubTrack.className = 'xcp-scrub-track';
        const scrubFill = doc.createElement('div');
        scrubFill.className = 'xcp-scrub-fill';
        const scrubThumb = doc.createElement('div');
        scrubThumb.className = 'xcp-scrub-thumb';
        const scrubTip = doc.createElement('div');
        scrubTip.className = 'xcp-scrub-tip';
        scrubTrack.append(scrubFill, scrubThumb);
        scrub.append(scrubTrack, scrubTip);

        let pipCaptionOpen = false;
        const capBox = doc.createElement('div');
        capBox.className = 'xcp-cap-box';
        capBox.hidden = true;
        const capBtn = doc.createElement('button');
        capBtn.type = 'button';
        capBtn.className = 'xcp-cap-btn';
        capBtn.title = 'Show caption';
        capBtn.setAttribute('aria-label', 'Show caption');
        capBtn.setAttribute('aria-pressed', 'false');
        capBtn.innerHTML = '<svg class="xcp-cap-chev" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M5.5 15 12 8.5l6.5 6.5"/></svg>';
        const syncPipCaption = () => {
          const txt = String(items[activeIndex]?.text || '').trim();
          capBox.textContent = '';
          if (!txt) capBox.textContent = 'No caption';
          else {
            // v1.4.58: links / @mentions / #hashtags as clickable accent links, like the main description.
            try {
              const rich = globalThis.XC_COMMENTS?.buildRichText?.(txt);
              if (rich) capBox.appendChild(doc.importNode(rich, true)); else capBox.textContent = txt;
            } catch { capBox.textContent = txt; }
            capBox.querySelectorAll('a').forEach((a) => {
              a.target = '_blank';
              a.rel = 'noopener noreferrer';
              a.addEventListener('click', (ev) => ev.stopPropagation());
            });
          }
          const curIt = items[activeIndex];
          const startedTxt = curIt?.isLive ? formatStartedAgo(curIt.startedAtMs) : '';
          if (startedTxt) {
            const stEl = doc.createElement('div');
            stEl.className = 'xcp-cap-started';
            stEl.dataset.testid = 'xclipPipLiveStarted';
            stEl.textContent = startedTxt;
            capBox.appendChild(stEl);
          }
          capBox.hidden = !pipCaptionOpen;
          capBtn.classList.toggle('is-active', pipCaptionOpen);
          capBtn.setAttribute('aria-pressed', pipCaptionOpen ? 'true' : 'false');
          const lbl = pipCaptionOpen ? 'Hide caption' : 'Show caption';
          capBtn.title = lbl;
          capBtn.setAttribute('aria-label', lbl);
        };
        for (const evName of ['mousedown', 'pointerdown', 'wheel']) {
          capBtn.addEventListener(evName, (ev) => ev.stopPropagation());
          capBox.addEventListener(evName, (ev) => ev.stopPropagation());
        }
        capBox.addEventListener('click', (ev) => ev.stopPropagation());
        capBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          pipCaptionOpen = !pipCaptionOpen;
          syncPipCaption();
        });

        const pipLiveBadge = doc.createElement('div');
        pipLiveBadge.className = 'xcp-live-badge';
        pipLiveBadge.innerHTML = '<span class="xcp-live-dot" style="width:7px;height:7px;border-radius:50%;background:#f4212e;display:inline-block;flex-shrink:0;"></span><span>LIVE</span><span class="xcp-live-v"></span>';
        pipLiveBadge.hidden = !items[activeIndex]?.isLive;
        pipLiveBadge.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (items[activeIndex]?.isLive && ui?.video) jumpToLiveEdge(ui.video);
        });
        stage.append(ui.video, zoomPill, speedPill, playInd, capBox, capBtn, pipLiveBadge, scrub);
        ensureLivePoster(ui.video);
        if (items[activeIndex]?.isLive && items[activeIndex]?.url && activeHls) {
          const wasPlayingLive = !ui.video.paused;
          attachMediaSource(ui.video, items[activeIndex].url, renderGen);
          if (wasPlayingLive) ui.video.play().catch(() => {});
        }

        // Items 8, 9, 10, 11: Profile preview card inside the PiP window
        let pcard = null;
        let pcardHandle = '';
        const fmtN = (n) => (globalThis.XC_COMMENTS?.formatCount || ((v) => (v ? String(v) : '')))(n) || '0';
        const closeProfileCard = () => {
          if (pcard) { pcard.remove(); pcard = null; }
          pcardHandle = '';
          profileBtn.classList.remove('is-active');
        };
        const buildProfileCard = () => {
          const it = items[activeIndex];
          const u0 = it?.user || {};
          const handle = String(u0.screenName || '').replace(/^@/, '');
          if (!handle) return;
          closeProfileCard();
          closeRepostMenu();
          const mk = (tag, cls) => { const n = doc.createElement(tag); if (cls) n.className = cls; return n; };
          const card = mk('div', 'xcp-pcard');
          card.setAttribute('role', 'dialog');
          card.setAttribute('aria-label', 'Profile card for @' + handle);
          const banner = mk('div', 'xcp-pc-banner');
          const body = mk('div', 'xcp-pc-body');
          const top = mk('div', 'xcp-pc-top');
          const avWrap = mk('div', 'xcp-pc-avwrap');
          const av = mk('img', 'xcp-pc-av'); av.alt = ''; av.referrerPolicy = 'no-referrer';
          avWrap.appendChild(av);
          const follow = mk('button', 'xcp-pc-follow'); follow.type = 'button';
          top.append(avWrap, follow);
          const nameRow = mk('div', 'xcp-pc-name');
          const nameSpan = mk('span');
          nameRow.appendChild(nameSpan);
          const handleEl = mk('div', 'xcp-pc-handle'); handleEl.textContent = '@' + handle;
          const bio = mk('div', 'xcp-pc-bio');
          const stats = mk('div', 'xcp-pc-stats');

          // Item 9: Profile Summary button (Grok summary)
          const summaryBtn = mk('button', 'xcp-pc-summary');
          summaryBtn.type = 'button';
          const sumTxt = doc.createElement('span');
          sumTxt.textContent = 'Profile Summary';
          summaryBtn.append(mkIcon('grok', 15), sumTxt);
          summaryBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            closeProfileCard();
            attachDrawerToPip('grok', { id: it?.id, screenName: handle, text: 'Summarize @' + handle });
          });

          // Item 10: View full profile button reliably opens x.com/<handle> in a new tab
          const link = mk('a', 'xcp-pc-link');
          const profileUrl = 'https://x.com/' + encodeURIComponent(handle);
          link.href = profileUrl;
          link.target = '_blank'; link.rel = 'noopener noreferrer';
          link.textContent = 'View full profile';
          link.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            openExternalUrl(profileUrl);
            closeProfileCard();
          });

          body.append(top, nameRow, handleEl, bio, stats, summaryBtn, link);
          card.append(banner, body);
          card.addEventListener('pointerdown', (e) => e.stopPropagation());
          card.addEventListener('click', (e) => e.stopPropagation());

          let uid = String(u0.id || '');
          let isFollowing = Boolean(u0.following);
          const syncFollow = () => {
            follow.textContent = isFollowing ? 'Following' : 'Follow';
            follow.classList.toggle('is-following', isFollowing);
          };
          follow.addEventListener('pointerenter', () => { if (isFollowing) follow.textContent = 'Unfollow'; });
          follow.addEventListener('pointerleave', () => { if (isFollowing) follow.textContent = 'Following'; });

          const hydrate = (u) => {
            if (!u || pcard !== card) return;
            uid = String(u.id || uid || '');
            if (u.banner) banner.style.backgroundImage = 'url("' + String(u.banner).replace(/["\\]/g, '') + '")';
            if (u.avatar) av.src = u.avatar;
            nameSpan.textContent = u.name || handle;
            nameRow.querySelector('.xc-verified-badge')?.remove();
            if (u.blueVerified || u.verified) {
              try { nameRow.appendChild(doc.importNode(globalThis.XC_ICONS.createVerifiedBadge(u.verifiedType, 16), true)); } catch { /* ignore */ }
            }
            bio.textContent = '';
            const bioText = u.bio || u.description || '';
            if (bioText) {
              try {
                const rich = globalThis.XC_COMMENTS?.buildRichText?.(bioText);
                if (rich) bio.appendChild(doc.importNode(rich, true)); else bio.textContent = bioText;
              } catch { bio.textContent = bioText; }
            }
            if (typeof u.following === 'boolean') isFollowing = u.following;
            syncFollow();
            summaryBtn.hidden = Boolean(u.protected);
            const followingNum = Number(u.followingCount ?? u.friendsCount ?? 0);
            const followersNum = Number(u.followers ?? u.followersCount ?? 0);
            const hasStats = Boolean(u.statsLoaded || u._full || followingNum > 0 || followersNum > 0);
            stats.textContent = '';
            const s1 = mk('span'); const b1 = mk('strong');
            b1.textContent = hasStats ? fmtN(followingNum) : '—';
            s1.append(b1, doc.createTextNode(' Following'));
            const s2 = mk('span'); const b2 = mk('strong');
            b2.textContent = hasStats ? fmtN(followersNum) : '—';
            s2.append(b2, doc.createTextNode(' Followers'));
            stats.append(s1, s2);
          };
          follow.addEventListener('click', async (e) => {
            e.stopPropagation();
            if (!uid) return;
            const next = !isFollowing;
            isFollowing = next;
            syncFollow();
            if (it?.user) it.user.following = next;
            try { globalThis.XC_COMMENTS?.seedProfileCache?.({ screenName: handle, following: next }); } catch { /* ignore */ }
            try {
              await globalThis.XC_API?.setFollow?.(uid, next);
            } catch {
              isFollowing = !next;
              syncFollow();
              if (it?.user) it.user.following = !next;
            }
          });
          pcard = card;
          pcardHandle = handle.toLowerCase();
          pipRoot.appendChild(card);
          profileBtn.classList.add('is-active');
          hydrate(u0);
          // v1.4.68: paint the cached full profile synchronously (pre-fetched ahead of time) -> no "— Following" stall.
          try {
            const cp = globalThis.XC_COMMENTS?.getCachedProfile?.(handle);
            if (cp) hydrate({ ...u0, ...cp, avatar: cp.avatar || u0.avatar, name: cp.name || u0.name });
          } catch { /* ignore */ }
          try {
            const cacheP = globalThis.XC_COMMENTS?.prefetchProfile?.(handle);
            if (cacheP && typeof cacheP.then === 'function') cacheP.then((u) => { if (u) hydrate(u); }).catch(() => {});
          } catch { /* ignore */ }
        };
        let pcardHoverTimer = 0;
        profileBtn.addEventListener('pointerenter', () => {
          clearTimeout(pcardHoverTimer);
          if (!pcard) pcardHoverTimer = setTimeout(() => { if (!pcard) buildProfileCard(); }, 220);
        });
        profileBtn.addEventListener('pointerleave', () => {
          clearTimeout(pcardHoverTimer);
        });
        profileBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          clearTimeout(pcardHoverTimer);
          if (pcard) closeProfileCard();
          else buildProfileCard();
        });

        // Dismiss open popovers when clicking outside
        doc.addEventListener('pointerdown', (e) => {
          if (pcard && !pcard.contains(e.target) && !profileBtn.contains(e.target)) closeProfileCard();
          if (repostMenuEl && !repostMenuEl.contains(e.target) && !repostBtn.contains(e.target)) closeRepostMenu();
        }, true);
        win.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') {
            const qModal = pipRoot.querySelector('.xcc-modal-layer, .xc-quote-backdrop');
            if (qModal) { e.stopPropagation(); qModal.remove(); onPipPanelClose(); return; }
            if (repostMenuEl) { e.stopPropagation(); closeRepostMenu(); return; }
            if (pcard) { e.stopPropagation(); closeProfileCard(); return; }
            if (pipPanelMode) { e.stopPropagation(); detachDrawerFromPip(); return; }
          }
        }, true);

        const pipBody = doc.createElement('div');
        pipBody.className = 'xcp-body';
        pipBody.append(stage, drawerHost);
        pipRoot.append(bar, pipBody);
        doc.body.appendChild(pipRoot);
        ui.pipBtn?.classList.add('is-active');

        const syncPip = () => {
          if (!pipWin || pipWin.closed) return;
          const it = items[activeIndex];
          const fmt = globalThis.XC_COMMENTS?.formatCount || ((n) => (n ? String(n) : ''));
          if (it) {
            likeBtn.classList.toggle('is-liked', Boolean(it.liked));
            likeIco?.replaceChildren(mkIcon(it.liked ? 'heartSolid' : 'heart', 15));
            likeCnt.textContent = fmt(it.likes) || '';
            repostBtn.classList.toggle('is-reposted', Boolean(it.retweeted));
            repostCnt.textContent = fmt(it.retweets) || '';
            commentCnt.textContent = fmt(it.replies) || '';
          }
          const muted = prefs.muted || prefs.volume === 0;
          volBtn?.replaceChildren(mkIcon(muted ? 'volumeMute' : (prefs.volume < 0.5 ? 'volumeLow' : 'volumeHigh'), 15));
          syncPipVolSlider();
          syncPipAuto();
          syncPipCaption();
          syncPipAccent();
          if (pipLiveBadge) {
            const isL = Boolean(it?.isLive);
            pipLiveBadge.hidden = !isL;
            const lvEl = pipLiveBadge.querySelector('.xcp-live-v');
            if (lvEl) {
              const nv = Number(it?.watching || 0);
              lvEl.textContent = nv > 0 ? fmt(nv) : '';
            }
          }
          if (!isCurrentlyLive() && pipChatPinned) {
            setPipChatPinned(false);
          } else {
            syncPipPanelBtns();
          }
          const pu = items[activeIndex]?.user;
          const avUrl = pu?.avatar || '';
          if (avUrl) {
            if (profileAv.getAttribute('src') !== avUrl) { profileAv.style.display = 'block'; profileFallback.style.display = 'none'; profileAv.src = avUrl; }
          } else { profileAv.removeAttribute('src'); profileAv.style.display = 'none'; profileFallback.style.display = 'block'; }
          profileBtn.title = pu?.screenName ? 'Profile: @' + pu.screenName : 'Profile';
          if (pcard && String(pu?.screenName || '').replace(/^@/, '').toLowerCase() !== pcardHandle) buildProfileCard();
          if (pipPanelMode === 'share' && it) {
            globalThis.XC_SHARE?.openSendViaChatModal?.(pipRoot, it, {
              notify: showToast,
              dock: { host: drawer.shareHost },
              onDismiss: () => detachDrawerFromPip(),
            });
          }
        };
        pipSyncFn = syncPip;
        syncPip();

        // PiP Shift+wheel zoom & Shift+drag pan
        let pZoom = 1, pPanX = 0, pPanY = 0;
        let pDragging = false, pDragMoved = false, pStartX = 0, pStartY = 0, pBaseX = 0, pBaseY = 0;
        let pZoomHideTimer = 0;
        const applyPipZoom = () => {
          if (!ui?.video) return;
          if (pZoom <= 1.001) {
            pZoom = 1; pPanX = 0; pPanY = 0;
            ui.video.style.transform = '';
            ui.video.style.cursor = 'pointer';
          } else {
            const rect = stage.getBoundingClientRect();
            const maxX = (rect.width * (pZoom - 1)) / 2;
            const maxY = (rect.height * (pZoom - 1)) / 2;
            pPanX = Math.max(-maxX, Math.min(maxX, pPanX));
            pPanY = Math.max(-maxY, Math.min(maxY, pPanY));
            ui.video.style.transform = 'translate3d(' + pPanX + 'px,' + pPanY + 'px,0) scale(' + pZoom + ')';
            ui.video.style.cursor = pDragging ? 'grabbing' : 'grab';
          }
        };
        const showPipZoomPill = () => {
          zoomPill.textContent = pZoom.toFixed(2).replace(/\.00$/, '') + '\u00d7';
          zoomPill.classList.add('is-show');
          clearTimeout(pZoomHideTimer);
          pZoomHideTimer = setTimeout(() => zoomPill.classList.remove('is-show'), 1100);
        };
        pipResetZoomFn = () => {
          pZoom = 1; pPanX = 0; pPanY = 0; pDragging = false; pDragMoved = false;
          zoomPill.classList.remove('is-show');
          applyPipZoom();
        };

        // PiP Click-and-hold right = 2x forward, left = 2x rewind, short click = play/pause
        let holdTimer = 0;
        let holdMode = null;
        let holdTriggered = false;
        let prevRate = 1;
        let rewindIv = 0;
        let wasPlayingBeforeRewind = false;
        const endHold = () => {
          clearTimeout(holdTimer);
          holdTimer = 0;
          if (holdMode === 'fwd') {
            if (ui?.video) ui.video.playbackRate = prevRate;
            speedPill.classList.remove('is-show');
          } else if (holdMode === 'rev') {
            clearInterval(rewindIv);
            rewindIv = 0;
            speedPill.classList.remove('is-show');
            if (wasPlayingBeforeRewind && ui?.video) ui.video.play().catch(() => {});
          }
          holdMode = null;
        };

        const onStageDown = (e) => {
          if (e.button && e.button !== 0) return;
          if (e.target.closest('.xcp-scrub, .xcp-cap-btn, .xcp-cap-box, .xcp-live-badge, .xcp-drawer-host, .xcp-pcard, .xcp-repost-menu, .xcc-modal-layer, .xc-embed-layer, .xc-menu-pop')) return;
          if (e.shiftKey && pZoom > 1.001) {
            e.preventDefault();
            pDragging = true;
            pDragMoved = false;
            pStartX = e.clientX;
            pStartY = e.clientY;
            pBaseX = pPanX;
            pBaseY = pPanY;
            applyPipZoom();
            return;
          }
          const liveNow = isCurrentlyLive();
          const liveRange = liveNow && ui?.video ? getSeekRange(ui.video, true) : null;
          const rect = stage.getBoundingClientRect();
          const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
          holdTriggered = false;
          clearTimeout(holdTimer);
          if (relX >= 0.5) {
            if (liveNow && (!liveRange || (liveRange.end - (ui?.video?.currentTime || 0)) <= 1.5)) return;
            holdTimer = setTimeout(() => {
              holdTriggered = true;
              holdMode = 'fwd';
              prevRate = liveNow ? 1 : (ui?.video?.playbackRate || 1);
              if (ui?.video) {
                ui.video.playbackRate = 2;
                if (ui.video.paused) ui.video.play().catch(() => {});
              }
              speedPill.textContent = '2\u00d7 \u00bb';
              speedPill.classList.add('is-show');
              if (liveNow) {
                rewindIv = setInterval(() => {
                  const r = ui?.video ? getSeekRange(ui.video, true) : null;
                  if (!ui?.video || holdMode !== 'fwd' || !r || (r.end - ui.video.currentTime) <= 0.8) {
                    clearInterval(rewindIv);
                    rewindIv = 0;
                    endHold();
                  }
                }, 120);
              }
            }, 220);
          } else {
            if (liveNow && !liveRange) return;
            holdTimer = setTimeout(() => {
              holdTriggered = true;
              holdMode = 'rev';
              wasPlayingBeforeRewind = Boolean(ui?.video && !ui.video.paused);
              if (ui?.video) ui.video.pause();
              speedPill.textContent = '\u00ab 2\u00d7';
              speedPill.classList.add('is-show');
              rewindIv = setInterval(() => {
                if (!ui?.video) return;
                const r = liveNow ? getSeekRange(ui.video, true) : null;
                const minT = r ? r.start : 0;
                ui.video.currentTime = Math.max(minT, (ui.video.currentTime || 0) - (liveNow ? 0.16 : 0.12));
                if (liveNow && r && (r.end - ui.video.currentTime) > 5) setLiveBehindUi(true);
              }, 60);
            }, 220);
          }
        };
        stage.addEventListener('pointerdown', onStageDown);

        win.addEventListener('mousemove', (e) => {
          if (!pDragging) return;
          const dx = e.clientX - pStartX;
          const dy = e.clientY - pStartY;
          if (Math.abs(dx) > 3 || Math.abs(dy) > 3) pDragMoved = true;
          pPanX = pBaseX + dx;
          pPanY = pBaseY + dy;
          applyPipZoom();
        });

        const onWinUp = () => {
          if (pDragging) {
            pDragging = false;
            applyPipZoom();
            return;
          }
          endHold();
        };
        win.addEventListener('pointerup', onWinUp);
        win.addEventListener('pointercancel', onWinUp);
        win.addEventListener('mouseup', onWinUp);

        stage.addEventListener('click', (e) => {
          if (e.target.closest('.xcp-scrub, .xcp-drawer-host, .xcp-pcard, .xcp-repost-menu, .xcc-modal-layer, .xc-embed-layer, .xc-menu-pop')) return;
          if (pDragMoved) { pDragMoved = false; e.stopPropagation(); e.preventDefault(); return; }
          if (holdTriggered) { holdTriggered = false; e.stopPropagation(); e.preventDefault(); return; }
          if (ui?.video) {
            if (ui.video.paused) {
              ui.video.play().catch(() => {});
              playInd?.replaceChildren(mkIcon('play', 26));
            } else {
              ui.video.pause();
              playInd?.replaceChildren(mkIcon('pause', 26));
            }
            playInd.classList.remove('is-show');
            void playInd.offsetWidth;
            playInd.classList.add('is-show');
          }
        });

        // Draggable blue progress slider at bottom of PiP (normal videos + live DVR)
        let scrubbing = false;
        const updatePipScrubTip = (clientX) => {
          const isLive = Boolean(items[activeIndex]?.isLive);
          const range = ui?.video ? getSeekRange(ui.video, isLive) : null;
          const r = scrubTrack.getBoundingClientRect();
          if (!range || r.width <= 0) return;
          const frac = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
          const target = range.start + frac * (range.end - range.start);
          scrubTip.textContent = isLive ? formatBehindLive(range.end - target) : (formatTime(target) + ' / ' + formatTime(range.end));
          scrubTip.style.left = Math.max(28, Math.min(r.width - 28, frac * r.width)) + 'px';
        };
        const seekFromClientX = (clientX) => {
          const isLive = Boolean(items[activeIndex]?.isLive);
          const range = ui?.video ? getSeekRange(ui.video, isLive) : null;
          if (!range) return;
          const r = scrubTrack.getBoundingClientRect();
          const frac = Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width)));
          const target = range.start + frac * (range.end - range.start);
          if (isLive) setLiveBehindUi((range.end - target) > 5);
          ui.video.currentTime = target;
          scrubFill.style.width = (frac * 100) + '%';
          scrubThumb.style.left = (frac * 100) + '%';
          scrubTip.textContent = isLive ? formatBehindLive(range.end - target) : (formatTime(target) + ' / ' + formatTime(range.end));
          scrubTip.style.left = Math.max(28, Math.min(r.width - 28, frac * r.width)) + 'px';
        };
        scrub.addEventListener('pointerdown', (e) => {
          const isLive = Boolean(items[activeIndex]?.isLive);
          if (!ui?.video || !getSeekRange(ui.video, isLive)) return;
          e.preventDefault();
          e.stopPropagation();
          scrubbing = true;
          scrub.classList.add('is-dragging');
          try { scrub.setPointerCapture(e.pointerId); } catch { /* ignore */ }
          seekFromClientX(e.clientX);
        });
        scrub.addEventListener('pointermove', (e) => {
          if (scrubbing) seekFromClientX(e.clientX);
          else updatePipScrubTip(e.clientX);
        });
        const stopScrub = (e) => {
          if (!scrubbing) return;
          scrubbing = false;
          scrub.classList.remove('is-dragging');
          try { scrub.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
        };
        scrub.addEventListener('pointerup', stopScrub);
        scrub.addEventListener('pointercancel', stopScrub);

        let rafId = 0;
        const tickScrub = () => {
          if (!pipWin || pipWin.closed) return;
          if (!scrubbing && ui?.video) {
            if (items[activeIndex]?.isLive) {
              const range = getSeekRange(ui.video, true);
              if (range) {
                const behind = Math.max(0, range.end - ui.video.currentTime);
                if (liveUserBehind && behind <= 3) setLiveBehindUi(false);
                const isBehind = Boolean(liveUserBehind && behind > 5);
                const pct = (!liveUserBehind || behind <= 4) ? 100 : Math.max(0, Math.min(100, ((ui.video.currentTime - range.start) / (range.end - range.start)) * 100));
                scrubFill.style.width = pct + '%';
                scrubThumb.style.left = pct + '%';
                pipLiveBadge.classList.toggle('is-behind-live', isBehind);
                pipLiveBadge.title = isBehind ? 'Jump to live' : 'Live';
              } else {
                scrubFill.style.width = '100%';
                scrubThumb.style.left = '100%';
                pipLiveBadge.classList.remove('is-behind-live');
              }
            } else if (Number.isFinite(ui.video.duration) && ui.video.duration > 0) {
              const pct = Math.max(0, Math.min(100, (ui.video.currentTime / ui.video.duration) * 100));
              scrubFill.style.width = pct + '%';
              scrubThumb.style.left = pct + '%';
            }
          }
          rafId = win.requestAnimationFrame(tickScrub);
        };
        rafId = win.requestAnimationFrame(tickScrub);

        // Keep Live Chat pinned to latest during PiP window resize (Item 5)
        win.addEventListener('resize', () => {
          try { drawer?.onHostResize?.(); } catch { /* ignore */ }
        });

        // Wheel: Shift+wheel zooms; normal wheel switches next/prev video (except inside comments/profile/volume/embed/menus)
        win.addEventListener('wheel', (e) => {
          if (doc.querySelector('.xc-embed-layer') || e.target?.closest?.('.xcp-vol-wrap, .xcp-drawer-host, .xcp-pcard, .xcp-cap-box, .xcp-cap-btn, .xcc-modal-layer, .xcc-emoji, .xcc-gif-popover, .xcc-gif-layer, .xc-embed-layer, .xc-menu-pop')) return;
          e.preventDefault();
          if (e.shiftKey) {
            const step = e.deltaY < 0 ? 0.25 : -0.25;
            pZoom = Math.max(1, Math.min(4, Math.round((pZoom + step) * 100) / 100));
            applyPipZoom();
            showPipZoomPill();
            return;
          }
          if (Math.abs(e.deltaY) < 20) return;
          const now = Date.now();
          if (now - pipWheelLock < 350) return;
          pipWheelLock = now;
          if (e.deltaY > 0) goTo(activeIndex + 1);
          else goTo(activeIndex - 1);
        }, { passive: false });

        win.addEventListener('keydown', (e) => {
          const tag = String(e.target?.tagName || '').toUpperCase();
          if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;
          if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'J') { e.preventDefault(); goTo(activeIndex + 1); }
          else if (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'K') { e.preventDefault(); goTo(activeIndex - 1); }
          else if (e.key === ' ') { e.preventDefault(); if (ui?.video) { if (ui.video.paused) ui.video.play().catch(() => {}); else ui.video.pause(); } }
          else if (e.key === 'm' || e.key === 'M') { e.preventDefault(); ui?.volBtn?.click(); }
          else if (e.key === 'l' || e.key === 'L') { e.preventDefault(); likeBtn.click(); }
        });

        win.addEventListener('pagehide', () => {
          endHold();
          try { win.cancelAnimationFrame(rafId); } catch { /* ignore */ }
          closeProfileCard();
          closeRepostMenu();
          detachDrawerFromPip();
          pipRoot.querySelectorAll('.xcc-modal-layer, .xc-quote-backdrop, .xc-embed-layer, .xc-menu-pop').forEach((n) => n.remove());
          clearTimeout(pZoomHideTimer);
          clearTimeout(volHideTimer);
          // Item 1: Auto-pause video & reset zoom to 1x on exiting PiP
          if (ui?.video && !ui.video.paused) {
            try { ui.video.pause(); } catch { /* ignore */ }
          }
          try { pipResetZoomFn?.(); } catch { /* ignore */ }
          pipSyncFn = null;
          pipResetZoomFn = null;
          try { unsubPipTheme?.(); } catch { /* ignore */ }
          try { pipAccentObs?.disconnect(); } catch { /* ignore */ }
          pipQuoteCloseCb = null;
          wasPlayingBeforePipPanel = null;
          pipCloseDrawerFn = null;
          pipOpenRepostMenuFn = null;
          pipRootEl = null;
          pipWin = null;
          if (liveMode) migrateWarmLivePool(document);
          try { ui?.resetZoom?.(); } catch { /* ignore */ }
          if (ui?.video && ui?.card && ui.card.isConnected) {
            ui.video.style.width = '';
            ui.video.style.height = '';
            ui.video.style.objectFit = '';
            ui.video.style.transform = '';
            ui.video.style.cursor = '';
            ui.card.prepend(ui.video);
            ensureLivePoster(ui.video);
          }
          ui?.pipBtn?.classList.remove('is-active');
        }, { once: true });
        return;
      } catch { /* fall through to standard PiP */ }
    }

    if (typeof ui.video.requestPictureInPicture === 'function') {
      try {
        await ui.video.requestPictureInPicture();
        ui.pipBtn?.classList.add('is-active');
        try {
          navigator.mediaSession?.setActionHandler?.('nexttrack', () => goTo(activeIndex + 1));
          navigator.mediaSession?.setActionHandler?.('previoustrack', () => goTo(activeIndex - 1));
        } catch { /* ignore */ }
        ui.video.addEventListener('leavepictureinpicture', () => {
          if (ui?.video && !ui.video.paused) { try { ui.video.pause(); } catch { /* ignore */ } }
          ui?.pipBtn?.classList.remove('is-active');
        }, { once: true });
      } catch {
        showToast('Picture in Picture unavailable');
      }
    } else {
      showToast('Picture in Picture unavailable');
    }
  }

  let shiftKeyHandler = null;
  let winBlurHandler = null;
  let fsChangeHandler = null;
  let visChangeHandler = null;

  function toggleComments(open) {
    if (globalThis.XC_SHARE?.isDockedOpen?.(rootEl)) {
      // Comments button while Send via Chat is docked: go back to the replies.
      leaveDockedShare();
      open = true;
    }
    commentsOpen = Boolean(open);
    rootEl?.classList.toggle('xc-comments-open', commentsOpen);
    if (!commentsOpen && mainGrokHeld) onMainGrokVisibility(false);
    else if (commentsOpen && !mainGrokHeld && drawer?.isGrokShown?.()) onMainGrokVisibility(true);
    if (drawer?.el) drawer.el.hidden = !commentsOpen;
    // v1.4.59b: closing the chat panel aborts the live chat stream; reopening resumes it.
    if (!commentsOpen) {
      try { if (drawer?.getViewMode?.() === 'livechat') drawer.disconnectLiveChat?.(); } catch { /* ignore */ }
    } else if (drawer?.getViewMode?.() === 'livechat' && items[activeIndex]?.isLive) {
      try { drawer.showLiveChat?.(); } catch { /* ignore */ }
    }
    if (ui?.commentBtn) {
      ui.commentBtn.classList.toggle('is-active', commentsOpen);
      ui.commentBtn.title = commentsOpen ? 'Hide replies (C)' : 'Show replies (C)';
    }
  }

  async function open(seed = {}) {
    if (rootEl && rootEl.isConnected) return;

    items = [];
    activeIndex = 0;
    commentsOpen = window.innerWidth >= 860;

    rootEl = buildShell();
    document.body.appendChild(rootEl);
    document.documentElement.classList.add('xc-lock-scroll');
    // v1.4.68: start the LIVE feed prefetch immediately when XClips opens (it used to wait until the
    // seed tweet + first For You page had loaded, so LIVE clicked soon after opening started cold).
    scheduleLivePrefetch(0);
    // v1.4.68: streams whose HLS URL was resolved before XClips opened still need warming.
    setTimeout(() => { try { if (!liveMode && prefetchedLiveState?.items?.length) primeLiveStreams(prefetchedLiveState.items); } catch { /* ignore */ } }, 0);
    globalThis.XC_THEME?.apply(rootEl);
    toggleComments(commentsOpen);
    setTimeout(() => { try { globalThis.XC_SHARE?.prefetchInbox?.(globalThis.XC_API); } catch { /* ignore */ } }, 150);

    // Fullscreen mouse-idle auto-hide (ported 1:1 from xclip-feed-recover)
    const IDLE_MS = 2500;
    const IDLE_CONTROLS = '.xc-close-btn, .xc-top-right, .xc-action-rail, .xc-nav-arrows, .xc-card-overlay, .xc-scrub-wrap, .xc-drawer, .xc-hovercard, .xcc';
    let idleTimer = 0;
    let lastMouseX = -1;
    let lastMouseY = -1;
    const armIdle = () => {
      clearTimeout(idleTimer);
      if (document.fullscreenElement === rootEl) {
        idleTimer = setTimeout(goIdle, IDLE_MS);
      }
    };
    const wakeIdle = () => {
      if (!rootEl) return;
      rootEl.classList.remove('xc-idle');
      armIdle();
    };
    const goIdle = () => {
      if (!rootEl || !rootEl.isConnected || document.fullscreenElement !== rootEl) return;
      const vid = ui?.video;
      const busy = !vid || vid.paused || rootEl.querySelector(
        `:is(${IDLE_CONTROLS}):hover, .xc-slider-host.is-slider-open, .xc-menu-pop, .xc-appearance-pop, .xc-confirm-backdrop, .xc-share-backdrop, .xcc:focus-within, .xcc-modal-layer, .xcc-gif-layer, .xcc-emoji`
      );
      if (busy) armIdle();
      else rootEl.classList.add('xc-idle');
    };
    const onFullscreenChange = () => {
      if (!rootEl) return;
      const isFs = document.fullscreenElement === rootEl;
      rootEl.classList.toggle('xc-fullscreen', isFs);
      wakeIdle();
    };
    const onMouseMoveIdle = (e) => {
      if (e.screenX === lastMouseX && e.screenY === lastMouseY) return;
      lastMouseX = e.screenX;
      lastMouseY = e.screenY;
      wakeIdle();
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    rootEl.addEventListener('mousemove', onMouseMoveIdle);
    rootEl.addEventListener('pointerdown', wakeIdle);
    rootEl._xcCleanupIdle = () => {
      clearTimeout(idleTimer);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      rootEl?.removeEventListener('mousemove', onMouseMoveIdle);
      rootEl?.removeEventListener('pointerdown', wakeIdle);
    };

    // Warm API signer/ops on open
    try { globalThis.XC_API?.warm?.(); } catch { /* ignore */ }

    // Keyboard shortcuts (capture phase so X's own shortcuts underneath never fire)
    keyListener = (e) => {
      if (!rootEl || !rootEl.isConnected) return;
      if (globalThis.XClipGrok?.ownsEvent?.(e)) return;
      if (e.target?.closest?.('.xcc')) return;
      // v1.4.58: a Grok (Base UI) menu / listbox is open on the page: let X's own Escape close just that menu.
      if (e.key === 'Escape' && nativeGrokMenuOpen()) return;
      if (rootEl.querySelector('.xcc-modal-layer, .xcc-gif-layer, .xcc-prompt-layer')) {
        e.stopImmediatePropagation();
        return;
      }
      const typing = Boolean(e.target?.closest?.('textarea, input, [contenteditable="true"]'));
      if (typing) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopImmediatePropagation();
          const docked = rootEl.querySelector('.xc-share-docked');
          if (docked) { docked.querySelector('.xc-share-close')?.click(); return; }
          if (drawer?.grokMenusOpen?.()) { drawer.closeGrokMenus(); return; }
          e.target.blur?.();
        }
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      let handled = true;
      switch (e.key) {
        case 'Escape': {
          const docked = rootEl.querySelector('.xc-share-docked');
          if (docked) { docked.querySelector('.xc-share-close')?.click(); break; }
          const pop = rootEl.querySelector('.xc-confirm-backdrop, .xc-share-backdrop, .xc-appearance-pop, .xc-menu-pop');
          if (pop) { pop.remove(); break; }
          if (rootEl.querySelector('.xc-hovercard')) { globalThis.XC_COMMENTS?.dismissHovercard?.(); break; }
          if (drawer?.grokMenusOpen?.()) { drawer.closeGrokMenus(); break; }
          if (drawer?.isGrokShown?.()) { drawer.showReplies(); break; }
          if (commentsOpen) { toggleComments(false); break; }
          close();
          break;
        }
        case 'ArrowDown': case 'PageDown': case 'j': case 'J':
          goTo(activeIndex + 1);
          break;
        case 'ArrowUp': case 'PageUp': case 'k': case 'K':
          goTo(activeIndex - 1);
          break;
        case ' ': case 'Spacebar':
          if (ui?.video) {
            if (ui.video.paused) ui.video.play().catch(() => {});
            else ui.video.pause();
          }
          break;
        case 'ArrowRight':
          if (ui?.video && Number.isFinite(ui.video.duration)) {
            ui.video.currentTime = Math.min(ui.video.duration, ui.video.currentTime + 5);
          }
          break;
        case 'ArrowLeft':
          if (ui?.video) ui.video.currentTime = Math.max(0, ui.video.currentTime - 5);
          break;
        case 'm': case 'M':
          prefs.muted = !prefs.muted;
          if (ui?.video) ui.video.muted = prefs.muted;
          savePlayerPrefs(prefs);
          syncVolumeUi();
          break;
        case '-': case '_':
          nudgeVolume(-0.1);
          break;
        case '=': case '+':
          nudgeVolume(0.1);
          break;
        case 'l': case 'L':
          ui?.likeBtn?.click();
          break;
        case 'c': case 'C':
          toggleComments(!commentsOpen);
          break;
        case 'r': case 'R':
          ui?.repostBtn?.click();
          break;
        case 'b': case 'B':
          ui?.saveBtn?.click();
          break;
        case 'o': case 'O':
          ui?.openBtn?.click();
          break;
        case 'a': case 'A':
          ui?.autoBtn?.click();
          break;
        case 'f': case 'F':
          if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
          else rootEl.requestFullscreen?.().catch(() => {});
          break;
        case 's': case 'S': {
          const cur = items[activeIndex];
          if (cur && globalThis.XClipFeed?.createFeed) {
            try { feedSource?.close?.(); } catch { /* ignore */ }
            feedSource = globalThis.XClipFeed.createFeed({
              seed: { id: cur.id, handle: cur.user?.screenName || '' },
              mode: 'similar',
              inSession: (cand) => hasItem(cand),
            });
            items.splice(activeIndex + 1);
            showToast('Loading similar videos...');
            fetchMoreItems();
          }
          break;
        }
        default:
          handled = false;
      }
      e.stopImmediatePropagation();
      if (handled) e.preventDefault();
    };
    document.addEventListener('keydown', keyListener, true);
    shiftKeyHandler = (e) => { if (e.key === 'Shift') rootEl?.classList.toggle('xc-shift-held', e.type === 'keydown'); };
    winBlurHandler = () => { rootEl?.classList.remove('xc-shift-held'); ui?.cancelHold?.(); };
    fsChangeHandler = () => { const on = Boolean(document.fullscreenElement); rootEl?.classList.toggle('is-fullscreen', on); rootEl?.classList.toggle('xc-fullscreen', on); };
    window.addEventListener('keydown', shiftKeyHandler, true);
    window.addEventListener('keyup', shiftKeyHandler, true);
    window.addEventListener('blur', winBlurHandler);
    visChangeHandler = () => {
      if (document.visibilityState === 'hidden' && !isPipActive() && ui?.video && !ui.video.paused) {
        try { ui.video.pause(); } catch { /* ignore */ }
      }
    };
    document.addEventListener('visibilitychange', visChangeHandler);
    document.addEventListener('fullscreenchange', fsChangeHandler);
    fsChangeHandler();

    // Instant DOM seed if available
    if (seed?.domSeed) {
      const sItem = normalizeItem(seed.domSeed);
      if (sItem) {
        items.push(sItem);
        renderCurrentItem();
      }
    }

    // Create endless For You algorithm feed in parallel with authoritative seed tweet hydration
    const seedId = String(seed?.id || seed?.postId || '');
    if (seedId) drawer?.prefetchReplies?.(seedId, 'Relevance')?.catch?.(() => {});
    const seedHandle = String(seed?.handle || items[0]?.user?.screenName || '');
    const feedSeedObj = seedId ? { id: seedId, handle: seedHandle } : null;

    if (globalThis.XClipFeed?.createFeed) {
      feedSource = globalThis.XClipFeed.createFeed({
        seed: feedSeedObj,
        mode: 'blend',
        inSession: (cand) => hasItem(cand),
      });
    }

    const feedPromise = feedSource ? fetchMoreItems() : null;

    if (seedId && globalThis.XC_API?.tweet) {
      try {
        const fresh = await globalThis.XC_API.tweet(seedId);
        const norm = normalizeItem(fresh);
        if (norm) {
          if (items.length && items[0].id === norm.id) {
            items[0] = norm;
          } else {
            const dupIdx = items.findIndex((x) => x.id === norm.id);
            if (dupIdx >= 0) items.splice(dupIdx, 1);
            items.unshift(norm);
          }
          renderCurrentItem();
        }
      } catch { /* ignore */ }
    }

    if (feedPromise) {
      await feedPromise;
      if (items.length && !ui.video.src) renderCurrentItem();
      else prefetchProfilesAndAvatars(activeIndex);
    }
    if (!liveMode) scheduleLivePrefetch(0); else if (seedId && globalThis.XC_API?.relatedVideos) {
      try {
        const rel = await globalThis.XC_API.relatedVideos(seedId);
        const seen = new Set(items.map((x) => x.id));
        for (const r of (rel?.items || [])) {
          const n = normalizeItem(r);
          if (n && !seen.has(n.id)) { seen.add(n.id); items.push(n); }
        }
        if (items.length && !ui.video.src) renderCurrentItem();
        else prefetchProfilesAndAvatars(activeIndex);
      } catch { /* ignore */ }
    }
  }

  function nativeGrokMenuOpen() {
    try {
      for (const m of document.querySelectorAll('body > * [role="menu"], body > * [role="listbox"], body > [role="menu"], body > [role="listbox"]')) {
        if (m.closest('.xc-root, .xcp-root, #xc-root')) continue;
        if (m.hidden || m.getAttribute('aria-hidden') === 'true' || m.hasAttribute('data-closed')) continue;
        if (m.getClientRects().length) return true;
      }
    } catch { /* ignore */ }
    return false;
  }

  function close() {
    mainGrokHeld = false;
    mainGrokWasPlaying = false;
    closePip();
    destroyHls();
    liveMode = false;
    liveSkipStreak = 0;
    try { savedRegularState?.feedSource?.close?.(); } catch { /* ignore */ }
    savedRegularState = null;
    if (keyListener) {
      document.removeEventListener('keydown', keyListener, true);
      keyListener = null;
    }
    if (shiftKeyHandler) {
      window.removeEventListener('keydown', shiftKeyHandler, true);
      window.removeEventListener('keyup', shiftKeyHandler, true);
      shiftKeyHandler = null;
    }
    if (winBlurHandler) { window.removeEventListener('blur', winBlurHandler); winBlurHandler = null; }
    if (fsChangeHandler) { document.removeEventListener('fullscreenchange', fsChangeHandler); fsChangeHandler = null; }
    if (visChangeHandler) { document.removeEventListener('visibilitychange', visChangeHandler); visChangeHandler = null; }
    clearInterval(seenTimer);
    clearTimeout(prefetchTimer1);
    clearTimeout(prefetchTimer2);
    clearWarmPool();
    cancelAnimationFrame(ambientRaf);
    try { feedSource?.close?.(); } catch { /* ignore */ }
    try { globalThis.XClipFeed?.seen?.flush?.(); } catch { /* ignore */ }
    if (ui?.video) {
      try { ui.video.pause(); ui.video.removeAttribute('src'); ui.video.load(); } catch { /* ignore */ }
    }
    if (drawer) {
      drawer.destroy();
      drawer = null;
    }
    globalThis.XC_COMMENTS?.dismissHovercard();
    if (rootEl) {
      rootEl.remove();
      rootEl = null;
    }
    ui = null;
    feedSource = null;
    document.documentElement.classList.remove('xc-lock-scroll');
    try { globalThis.XClipState?.clear?.(); } catch { /* ignore */ }
  }

  // v1.4.68: pre-fetch the LIVE list + resolve/warm the first streams as soon as the extension loads on x.com,
  // so even LIVE clicked ~1 s after opening XClips lands on an already-decoding stream.
  setTimeout(() => { try { if (!liveMode) prefetchLiveFeedInBackground(); } catch { /* ignore */ } }, 0);

  globalThis.XC_PLAYER = {
    open,
    close,
    isOpen: () => Boolean(rootEl && rootEl.isConnected),
    getCurrentItem: () => items[activeIndex] || null,
    next: () => goTo(activeIndex + 1),
    prev: () => goTo(activeIndex - 1),
    openAppearance: () => rootEl && globalThis.XC_THEME?.openAppearancePopover(rootEl),
    refreshTheme: () => rootEl && globalThis.XC_THEME?.apply(rootEl),
    toggleLiveMode,
    prefetchLiveFeedInBackground,
    isLiveMode: () => liveMode,
    openEmbedModal,
    _getPerfState: () => ({ warmCount: warmVideos.size, warmIds: [...warmVideos.keys()], decodedPosters: decodedPosters.size, renderGen, liveMode, hasActiveHls: Boolean(activeHls) }),
  };
})();
