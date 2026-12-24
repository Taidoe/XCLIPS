// XClip feed: a mobile-style endless "For you" video stream for the XClip player.
// Blends three of X's own sources and never shows a video twice in a session:
//   mixer   = MediaTabVideoMixer, X's personalized video tab (x.com/i/video, "Video Screen")
//   home    = HomeTimeline ("For you"), video posts only, paged with cursors
//   related = ImmersiveMedia, related videos for the post you opened from (and posts you watch/like)
// Watched videos (post id + media key, since reposts share media) are remembered for 7 days in
// chrome.storage.local and filtered out; they come back only when every source is out of new ones.
(() => {
  'use strict';

  const TAG = '[XClip Feed]';
  const log = (...a) => { try { console.info(TAG, ...a); } catch { /* ignore */ } };
  // v1.4.68: source failures are handled fallbacks; log at debug level so chrome://extensions does not list them as Errors.
  const warn = (...a) => { try { console.debug(TAG, ...a); } catch { /* ignore */ } };
  const API = () => globalThis.XC_API;
  const now = () => Date.now();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------------------------------------------------------------------------
  // Seen store (persists across reloads and tabs)
  // ---------------------------------------------------------------------------
  const SEEN_KEY = 'xclipSeen:v1';
  const SEEN_CAP = 5000;
  const SEEN_TTL = 7 * 24 * 3600 * 1000;

  function storageArea() {
    try { return globalThis.chrome?.storage?.local || null; } catch { return null; }
  }

  function createSeenStore({ key = SEEN_KEY, cap = SEEN_CAP, ttl = SEEN_TTL, area = storageArea } = {}) {
    let list = []; // [{ i: postId, m: mediaKey, t: time }], oldest first
    const ids = new Map();
    const media = new Map();
    let saveTimer = null;

    const rebuild = () => {
      ids.clear(); media.clear();
      for (const e of list) { ids.set(e.i, e); if (e.m) media.set(e.m, e); }
    };
    const merge = (a, b) => {
      // newest time wins per post id; result oldest first, pruned and capped
      const by = new Map();
      for (const e of [...a, ...b]) {
        if (!e || !e.i) continue;
        const o = by.get(e.i);
        if (!o || e.t > o.t) by.set(e.i, { i: e.i, m: e.m || (o && o.m) || '', t: e.t });
      }
      const t0 = now();
      let out = [...by.values()].filter((e) => t0 - e.t < ttl).sort((x, y) => x.t - y.t);
      if (out.length > cap) out = out.slice(out.length - cap);
      return out;
    };
    const decode = (raw) => (Array.isArray(raw?.v) ? raw.v : [])
      .map((r) => (Array.isArray(r) ? { i: String(r[0] || ''), m: String(r[1] || ''), t: Number(r[2]) || 0 } : null))
      .filter(Boolean);
    const read = () => new Promise((resolve) => {
      const st = area();
      if (!st) return resolve([]);
      try { st.get(key, (res) => { try { resolve(decode(res && res[key])); } catch { resolve([]); } }); } catch { resolve([]); }
    });

    const ready = read().then((stored) => { list = merge(stored, list); rebuild(); log('seen store: ' + list.length + ' watched videos remembered'); });

    async function flush() {
      clearTimeout(saveTimer); saveTimer = null;
      const st = area();
      if (!st) return;
      try {
        await ready;
        list = merge(await read(), list); // keep what other tabs saved
        rebuild();
        await new Promise((resolve) => { try { st.set({ [key]: { v: list.map((e) => [e.i, e.m, e.t]) } }, () => resolve()); } catch { resolve(); } });
      } catch (e) { warn('could not save the seen list', e); }
    }
    const scheduleSave = () => { if (!saveTimer) saveTimer = setTimeout(flush, 1500); };

    const mediaKey = (item) => String(item?.video?.mediaKey || '');
    return {
      ready,
      has(item) {
        if (!item) return false;
        const m = mediaKey(item);
        return ids.has(String(item.id)) || (!!m && media.has(m));
      },
      mark(item) {
        if (!item || !item.id) return;
        const i = String(item.id);
        const old = ids.get(i);
        if (old) list = list.filter((e) => e !== old);
        const e = { i, m: mediaKey(item) || (old && old.m) || '', t: now() };
        list.push(e);
        if (list.length > cap) list = list.slice(list.length - cap);
        rebuild();
        scheduleSave();
      },
      size: () => list.length,
      flush,
      async clear() { list = []; rebuild(); const st = area(); if (st) await new Promise((r) => { try { st.remove(key, () => r()); } catch { r(); } }); },
    };
  }

  const seen = createSeenStore();
  try {
    window.addEventListener('pagehide', () => { seen.flush(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') seen.flush(); });
  } catch { /* ignore */ }

  // ---------------------------------------------------------------------------
  // Feed
  // ---------------------------------------------------------------------------
  // Slot order after the post you opened: mostly personalized (video tab + home), with related mixed in.
  const PATTERN = {
    blend: ['mixer', 'home', 'mixer', 'related', 'home', 'mixer', 'home', 'related'],
    similar: ['related'], // "S" / more like this: related first, the others only when it runs dry
  };
  const LOW_WATER = 4; // fetch ahead while a source has fewer buffered videos than this
  const FIRST_WAIT_MS = 250; // first batch: short blend window so opening XClips feels instant
  const OVERFLOW_CAP = 300;
  const FATAL = new Set([401, 403, 404, 429]);

  function keysOf(item) {
    const k = ['t:' + item.id];
    if (item.video?.mediaKey) k.push('m:' + item.video.mediaKey);
    return k;
  }

  function createFeed({ seed, mode = 'blend', inSession = () => false, store = seen, api = API } = {}) {
    const pattern = PATTERN[mode] || PATTERN.blend;
    const feed = { mode, exhausted: false, lastError: null, sources: null };
    const queued = new Set();
    const emittedKeys = new Set();
    const emitted = [];
    const overflow = [];
    const pendingSeen = [];
    const relSeeds = [];
    const usedSeeds = new Set();
    let ptr = 0;
    let first = true;
    let rel = { seed: null, cursor: null, emptyPages: 0 };
    let homeCursor = null;
    let switchSeed = false;
    let anyOk = false;

    if (seed && seed.id) relSeeds.push({ id: String(seed.id), handle: seed.handle || '' });

    const takeSeed = () => {
      while (relSeeds.length) {
        const s = relSeeds.shift();
        if (!usedSeeds.has(s.id)) { usedSeeds.add(s.id); return s; }
      }
      for (let i = emitted.length - 1; i >= 0; i--) { // newest shown videos are least likely to repeat
        const it = emitted[i];
        if (!usedSeeds.has(String(it.id))) { usedSeeds.add(String(it.id)); return { id: String(it.id), handle: it.screenName || '' }; }
      }
      return null;
    };

    const S = {};
    const source = (name, op, fetchPage, opts = {}) => {
      S[name] = { name, op, fetchPage, after: opts.after, onError: opts.onError, waiting: false, buf: [], done: false, lazy: !!opts.lazy, maxDry: opts.maxDry || 3, fails: 0, dry: 0, busy: null, ok: 0 };
    };
    source('mixer', 'MediaTabVideoMixer', async () => {
      const r = await api().videoMixer();
      return { items: r.items, total: r.total, more: true };
    }, { lazy: mode === 'similar', maxDry: 2 });
    source('home', 'HomeTimeline', async () => {
      const ids = pendingSeen.splice(0, 100);
      const r = await api().homeVideos(homeCursor, ids);
      homeCursor = r.cursor || null;
      return { items: r.items, total: r.total, more: !!r.cursor };
    }, { lazy: mode === 'similar', maxDry: 6 });
    source('related', 'ImmersiveMedia', async () => {
      if (!rel.seed || !rel.cursor || switchSeed) {
        switchSeed = false;
        const s = takeSeed();
        if (!s) return { noSeed: true }; // wait until a watched/shown video can seed it
        rel = { seed: s, cursor: null, emptyPages: 0 };
      }
      const cursor = rel.cursor;
      const r = await api().relatedVideos(rel.seed.id, rel.seed.handle, cursor);
      return { items: r.items, total: r.total, more: true, cursor: r.cursor, sent: cursor };
    }, {
      maxDry: 12,
      onError(src) {
        // retry the same post once (may be a blip), then branch off another one
        if (rel.seed && src.fails < 2) { usedSeeds.delete(rel.seed.id); relSeeds.unshift(rel.seed); }
        rel.seed = null;
        rel.cursor = null;
      },
      after(added, r) {
        // keep paging this post's related list while it brings new videos (one page of repeats allowed)
        rel.emptyPages = added ? 0 : rel.emptyPages + 1;
        rel.cursor = r.cursor && r.cursor !== r.sent && rel.emptyPages < 2 ? r.cursor : null;
      },
    });
    feed.sources = S;

    const has = (item) => keysOf(item).some((k) => queued.has(k) || emittedKeys.has(k));

    function ingest(src, items) {
      let added = 0;
      for (const item of items || []) {
        if (!item || !item.id || !item.video) continue;
        if (has(item) || inSession(item)) continue;
        if (store.has(item)) {
          if (overflow.length < OVERFLOW_CAP && !overflow.some((o) => String(o.id) === String(item.id))) overflow.push(item);
          continue;
        }
        item.feedSource = src.name;
        src.buf.push(item);
        for (const k of keysOf(item)) queued.add(k);
        added++;
      }
      return added;
    }

    function run(src) {
      if (src.busy || src.done || feed.closed) return src.busy;
      src.busy = (async () => {
        const t0 = performance.now();
        try {
          const r = await src.fetchPage(src);
          if (r.noSeed) { src.waiting = true; return; }
          const items = r.items || [];
          const added = ingest(src, items);
          src.fails = 0; src.ok++; anyOk = true;
          src.dry = added ? 0 : src.dry + 1;
          if (src.after) src.after(added, r);
          log(src.name + ' ' + src.op + ': HTTP 200, ' + (r.total ?? '?') + ' posts, ' + items.length + ' videos, ' + added + ' new (' + Math.round(performance.now() - t0) + ' ms)');
          if (r.more === false || src.dry >= src.maxDry) { src.done = true; log(src.name + ' is out of new videos'); }
        } catch (e) {
          src.fails++;
          feed.lastError = e;
          const status = e && e.status;
          warn(src.name + ' ' + src.op + ' failed: HTTP ' + (status ?? '-') + ' ' + ((e && e.message) || e));
          if (src.onError) src.onError(src);
          if (src.name === 'related') {
            if (status === 429 || src.fails >= 3) src.done = true;
          } else if (FATAL.has(status) || src.fails >= 2) {
            src.done = true;
          }
          if (src.done) log(src.name + ' disabled for this feed');
        } finally {
          src.busy = null;
        }
      })();
      return src.busy;
    }

    const all = () => Object.values(S);
    const active = () => all().filter((s) => !s.lazy && !s.done && !s.waiting);
    const buffered = () => all().reduce((n, s) => n + s.buf.length, 0);
    function kick() {
      for (const s of active()) if (!s.busy && s.buf.length < LOW_WATER) run(s);
    }

    function shift(src) {
      const item = src.buf.shift();
      for (const k of keysOf(item)) { queued.delete(k); emittedKeys.add(k); }
      emitted.push(item);
      S.related.waiting = false; // a new video to branch off from
      return item;
    }

    function take(want) {
      const out = [];
      for (let guard = 0; out.length < want && guard < want * pattern.length + pattern.length; guard++) {
        const s = S[pattern[ptr % pattern.length]];
        ptr++;
        if (s && s.buf.length) out.push(shift(s));
        if (!pattern.some((n) => S[n].buf.length)) break;
      }
      // pattern sources are empty: use whatever else is buffered
      for (const s of all()) while (s.buf.length && out.length < want) out.push(shift(s));
      return out;
    }

    feed.next = async function next(want = 6) {
      await store.ready;
      for (let round = 0; round < 60 && !feed.closed; round++) {
        kick();
        if (buffered()) {
          if (first) {
            first = false;
            const pending = all().filter((s) => s.busy).map((s) => s.busy);
            if (pending.length) await Promise.race([Promise.allSettled(pending), sleep(FIRST_WAIT_MS)]);
          }
          const out = take(want);
          kick(); // fetch ahead
          return out;
        }
        const inflight = all().filter((s) => s.busy).map((s) => s.busy);
        if (inflight.length) { await Promise.race(inflight); continue; }
        const lazy = all().filter((s) => s.lazy && !s.done);
        if (!active().length && lazy.length) { for (const s of lazy) s.lazy = false; log('related is out, adding ' + lazy.map((s) => s.name).join(' + ')); continue; }
        if (!active().length) break;
      }
      // Every source is out of new videos: allow already-watched ones, never repeating in this session.
      const out = [];
      while (overflow.length && out.length < want) {
        const it = overflow.shift();
        if (has(it) || inSession(it)) continue;
        for (const k of keysOf(it)) emittedKeys.add(k);
        emitted.push(it);
        it.feedSource = 'seen';
        out.push(it);
      }
      if (out.length) { log('every source is out of new videos; showing ' + out.length + ' already-watched'); return out; }
      feed.exhausted = true;
      log('feed exhausted');
      if (!anyOk && feed.lastError) throw feed.lastError;
      return out;
    };

    feed.noteWatched = (item) => {
      if (!item || !item.id) return;
      pendingSeen.push(String(item.id));
      if (pendingSeen.length > 200) pendingSeen.splice(0, pendingSeen.length - 200);
      relSeeds.push({ id: String(item.id), handle: item.screenName || '' });
      if (relSeeds.length > 50) relSeeds.splice(0, relSeeds.length - 50);
      S.related.waiting = false;
    };
    feed.noteLiked = (item) => {
      if (!item || !item.id) return;
      relSeeds.unshift({ id: String(item.id), handle: item.screenName || '' });
      switchSeed = true; // next related page comes from the liked video
      S.related.waiting = false;
      S.related.done = false;
      S.related.dry = 0;
    };
    feed.close = () => { feed.closed = true; }; // stop fetching (player closed or replaced this feed)
    feed.stats = () => Object.fromEntries(all().map((s) => [s.name, { buf: s.buf.length, done: s.done, ok: s.ok, fails: s.fails }]));
    return feed;
  }

  function prewarm(seed) {
    try { API()?.prewarmFeed?.(); } catch { /* ignore */ }
    if (seed?.id) { try { API()?.tweet?.(String(seed.id)).catch?.(() => {}); } catch { /* ignore */ } }
  }

  const sessionLiveSeen = new Set();

  const NON_LATIN_SCRIPT_RE = /[\u0370-\u03ff\u0400-\u052f\u0590-\u06ff\u0750-\u077f\u0900-\u0dff\u0e00-\u0fff\u1000-\u109f\u1100-\u11ff\u1780-\u17ff\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;
  const FOREIGN_DIACRITIC_RE = /[ãõçñáéíóúàèìòùâêîôûäöüßğşıİčšžłńśźżăâîșț]/i;
  const EN_WORD_RE = /\b(the|and|for|with|from|this|that|what|how|why|your|you|are|our|out|all|now|new|live|stream|streaming|news|watch|watching|talking|today|tonight|morning|breaking|game|gaming|music|chat|show|update|reaction|podcast|trading|crypto|sports|radio|playing|chill|hangout|hanging|christmas|holiday|world|daily|episode|special|ft|vs|on|in|to|of|is|at|by|we|my|me|here|come|join|lets|let's|ask|ama|q&a|recap|review|debate|coverage|press|conference|interview|market|bitcoin|btc|eth|stocks|nfl|nba|mlb|ufc|f1|gta|cod|valorant|fortnite|minecraft)\b/i;
  const FOREIGN_STOP_RE = /\b(el|la|los|las|que|por|para|con|una|uno|del|hoy|aqui|aquí|ahora|gracias|buenos|buenas|noche|dias|días|en vivo|directo|ao vivo|não|nao|você|voce|está|esta|com|mais|muito|tudo|aqui|agora|obrigado|brasil|avec|pour|dans|les|des|est|sur|mais|tout|bonjour|merci|soir|und|der|die|das|mit|für|nicht|ich|wir|heute|danke|welt|fokus|bir|ve|için|ile|bu|canlı|yayın|selam|dan|yang|ini|untuk|dari|dengan|tidak|selamat|mga|ang|ng|sa|mukama|katonda|yesu|kanisa|mungu|baba|amen|ibada|maombi|mahubiri|ghana|uganda|kenya|nigeria|lagos|kampala|accra|nairobi|hindi|bharat|namaste|desh|aaj|khabar|salam|allah|inshallah|mashallah|habibi|wallah|yalla|sobremesa)\b/i;

  // Regional-indicator flag emojis outside English-speaking Western countries (US, CA, GB, AU, NZ, IE).
  const ALLOWED_FLAGS = new Set(['🇺🇸', '🇨🇦', '🇬🇧', '🇦🇺', '🇳🇿', '🇮🇪']);
  const FLAG_PAIR_RE = /[🇦-🇿]{2}/gu;

  // Non-Western / foreign regional countries, cities, news networks & political bodies in author profile (handle/name/bio/location).
  const FOREIGN_PROFILE_RE = /(?:\b(?:india|india's|indian|bharat|hindustan|new delhi|delhi|mumbai|bengaluru|bangalore|chennai|kolkata|hyderabad|pune|ahmedabad|guwahati|assam|pradesh|maharashtra|karnataka|kerala|tamil nadu|gujarat|rajasthan|punjab|bihar|odisha|telangana|lok sabha|rajya sabha|sensex|nifty|sebi|ndtv|aaj tak|indiatv|bjp|aam aadmi|bollywood|pakistan|pakistani|islamabad|karachi|lahore|rawalpindi|nigeria|nigerian|lagos|abuja|kano|ibadan|kenya|kenyan|nairobi|mombasa|k24tv|k24|uganda|ugandan|kampala|ghana|ghanaian|accra|kumasi|africa|african|africalive|cgtnafrica|south africa|johannesburg|cape town|pretoria|zimbabwe|harare|tanzania|dar es salaam|ethiopia|addis ababa|cameroon|senegal|malaysia|malaysian|kuala lumpur|sinar|indonesia|indonesian|jakarta|surabaya|bandung|philippines|filipino|manila|cebu|bangladesh|dhaka|sri lanka|colombo|nepal|kathmandu|trinidad|tobago|cnc3|cnc3tv|brazil|brasil|sao paulo|rio de janeiro|mexico|argentina|buenos aires|colombia|bogota|peru|lima|chile|santiago|venezuela|caracas|turkey|turkiye|istanbul|ankara|saudi|riyadh|dubai|qatar|doha|egypt|cairo|morocco|casablanca|japan|tokyo|osaka|korea|seoul|china|beijing|shanghai|taiwan|taipei|vietnam|hanoi|thailand|bangkok|russia|moscow|ukraine|kyiv|germany|berlin|munich|france|paris|spain|madrid|barcelona|italy|rome|milan|poland|warsaw|netherlands|amsterdam|sweden|stockholm|press information bureau|press trust of india|ministry of information|ashwini vaishnaw|ani|pib|pti|mib)\b|(?:pib_|pti_|mib_|_india|india_|_gh$|_ng$|_ke$|_pk$|_my$|_id$|_ph$|_br$|_mx$|_tr$|_jp$|_kr$|9799kr|fnind|k24tv|cnc3tv|cgtnafrica|cgtn|newspk$|sinaronline|indiatvnews|aamaadmiparty))/i;

  // Foreign regional broadcast titles even when the tweet is tagged lang=en.
  const FOREIGN_TITLE_RE = /\b(lok sabha|rajya sabha|sensex|nifty|sebi|k24tv|africalive|cnc3|ashwinivaishnaw|rajdharam|bobby deol|ma aur hum|press information bureau|genzmanifesto|bjp|aam aadmi|parliament winter session|gst bill|ministry of information)\b/i;

  function hasForeignFlag(text) {
    if (!text) return false;
    const matches = String(text).match(FLAG_PAIR_RE);
    if (!matches) return false;
    return matches.some((f) => !ALLOWED_FLAGS.has(f));
  }

  function isForeignLiveItem(it, prefLang) {
    if (!it) return true;
    const u = (it.user && typeof it.user === 'object') ? it.user : it;
    const origin = String(it._liveOrigin || 'grid');
    // Streams from accounts the user explicitly follows are always allowed.
    if (origin === 'follows' || it.following || u?.following) return false;
    if (prefLang !== 'en') return false;

    const itemLang = String(it.language || '').toLowerCase().slice(0, 2);
    if (itemLang && !['en', 'un', 'zx', 'qn', 'qm'].includes(itemLang)) return true;

    const title = String(it.text || '').trim();
    const displayName = String(u?.name || it.name || '').trim();
    const handle = String(u?.screenName || it.screenName || '').trim();
    const bio = String(u?.bio || it.bio || u?.description || '').trim();
    const loc = String(u?.location || it.location || '').trim();
    const combined = title + ' ' + displayName;
    const profileText = handle + ' ' + displayName + ' ' + loc + ' ' + bio;

    // Reject any CJK, Japanese, Korean, Arabic, Cyrillic, Indic, Thai, Hebrew, Greek scripts in title, name, bio, or location.
    if (NON_LATIN_SCRIPT_RE.test(combined) || NON_LATIN_SCRIPT_RE.test(bio) || NON_LATIN_SCRIPT_RE.test(loc)) return true;

    // Reject non-Western country flag emojis in title, name, bio, or location.
    if (hasForeignFlag(combined) || hasForeignFlag(bio) || hasForeignFlag(loc)) return true;

    // Reject explicit non-English Latin stop-words in title, display name, or bio.
    if (FOREIGN_STOP_RE.test(title) || FOREIGN_STOP_RE.test(displayName) || FOREIGN_STOP_RE.test(bio)) return true;

    // Reject foreign regional accounts/broadcasters (India, Africa, SE Asia, LatAm, non-English Europe/Asia) across ALL sources.
    if (FOREIGN_PROFILE_RE.test(profileText)) return true;

    // Reject foreign regional broadcast titles even when tagged lang=en.
    if (FOREIGN_TITLE_RE.test(title)) return true;

    // Reject multiple non-English Latin diacritics in title/name/bio when no strong English signal.
    const diacMatches = (combined + ' ' + bio).match(new RegExp(FOREIGN_DIACRITIC_RE.source, 'gi')) || [];
    if (diacMatches.length >= 2 && !EN_WORD_RE.test(title)) return true;

    // Reject empty/punctuation-only unpersonalized grid titles (e.g. "." or "") with no lang tag.
    if (origin === 'grid' && !itemLang && !/[A-Za-z]{2,}/.test(title)) {
      return true;
    }

    return false;
  }

  function hasPositiveEnglishSignal(it) {
    const itemLang = String(it?.language || '').toLowerCase().slice(0, 2);
    if (itemLang === 'en') return true;
    const title = String(it?.text || '').trim();
    if (title.length < 4 || /^[.\-_!?,:;\s]+$/.test(title)) return false;
    if (EN_WORD_RE.test(title)) return true;
    // Allow clean multi-word ASCII titles (e.g. "Alex Jones Show", "GTA RP Server")
    const words = title.match(/[A-Za-z]{3,}/g) || [];
    return words.length >= 3;
  }

  function scoreLiveItem(it, prefLang) {
    let score = 0;
    const u = (it && it.user && typeof it.user === 'object') ? it.user : it;
    const origin = String(it?._liveOrigin || 'grid');
    if (origin === 'follows') score += 200;
    else if (origin === 'home') score += 160;
    else if (origin === 'search') score += 95;
    if (it?.following || u?.following) score += 120;

    const watching = Math.max(0, Number(it?.watching || 0) || 0);
    score += Math.min(36, Math.log10(watching + 1) * 10);

    const itemLang = String(it?.language || '').toLowerCase().slice(0, 2);
    const title = String(it?.text || '').trim();
    if (itemLang === prefLang) score += 55;
    else if (itemLang && !['un', 'zx', 'qn', 'qm'].includes(itemLang)) score -= 120;

    if (prefLang === 'en') {
      if (EN_WORD_RE.test(title)) score += 30;
      else if (origin === 'grid' && title.length < 4) score -= 50;
      if (isForeignLiveItem(it, prefLang)) score -= 200;
    }

    if (watching < 3 && origin === 'grid' && score < 40) score -= 15;
    return score;
  }

  function createLiveFeed({ api = API, onPartial = null } = {}) {
    const feed = { mode: 'live', exhausted: false, closed: false, lastError: null };
    const seenIds = new Set();
    const buf = [];
    const fallbackBuf = [];
    const recycledSessionBuf = [];
    let totalYielded = 0;
    let mainLoaded = false;
    let searchTopCursor = null;
    let searchLatestCursor = null;
    let searchTopPages = 0;
    let searchLatestPages = 0;
    let categories = null;
    let catIdx = 0;
    let anyOk = false;
    const prefLang = String(globalThis.navigator?.language || 'en').slice(0, 2).toLowerCase() || 'en';

    function itemKeys(it) {
      const keys = [];
      const bid = String(it.broadcastId || it.id || '').trim();
      const mk = String(it.mediaKey || it.video?.mediaKey || '').trim();
      const tid = String(it.tweetId || '').trim();
      const uid = String(it.userId || it.user?.id || '').trim();
      const handle = String(it.screenName || it.user?.screenName || '').trim().toLowerCase();
      const normTitle = String(it.text || '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (bid) keys.push('b:' + bid);
      if (mk) keys.push('m:' + mk);
      if (tid) keys.push('t:' + tid);
      if (uid) keys.push('u:' + uid);
      if (handle) keys.push('h:' + handle);
      if (normTitle.length >= 16) keys.push('title:' + normTitle.slice(0, 80));
      return { bid, keys };
    }

    function ingest(items, { allowUnverified = false } = {}) {
      const accepted = [];
      for (const it of items || []) {
        if (!it || !it.isLive || it.liveState !== 'Running') continue;
        const { bid, keys } = itemKeys(it);
        if (!bid) continue;
        if (keys.some((k) => seenIds.has(k))) continue;
        // Strictly drop foreign-script / non-English streams before ever queueing them
        if (isForeignLiveItem(it, prefLang)) {
          for (const k of keys) seenIds.add(k);
          continue;
        }
        const seenEarlier = keys.some((k) => sessionLiveSeen.has(k));
        for (const k of keys) {
          seenIds.add(k);
          sessionLiveSeen.add(k);
        }
        it.feedSource = 'live';
        // v1.4.68: let the player resolve/warm HLS for streams the moment a source returns them,
        // without waiting for the rest of the live sources.
        if (typeof onPartial === 'function') { try { onPartial(it); } catch { /* ignore */ } }
        if (seenEarlier) {
          // Hold only as last-resort if a newly opened LIVE session has 0 fresh streams; never recycle mid-session.
          recycledSessionBuf.push(it);
          continue;
        }
        accepted.push(it);
      }
      accepted.sort((a, b) => scoreLiveItem(b, prefLang) - scoreLiveItem(a, prefLang));
      let added = 0;
      for (const it of accepted) {
        const origin = String(it._liveOrigin || 'grid');
        const trusted = origin === 'follows' || origin === 'home' || origin === 'search' || it.following || it.user?.following;
        const strongEn = prefLang !== 'en' || trusted || hasPositiveEnglishSignal(it);
        if (strongEn || allowUnverified) {
          buf.push(it);
          added++;
        } else {
          fallbackBuf.push(it);
        }
      }
      return added;
    }

    async function fetchNextPage() {
      if (feed.closed) return false;
      const a = api();
      if (!a?.liveBroadcasts && !a?.liveSearchBroadcasts && !a?.homeLiveBroadcasts) {
        feed.exhausted = true;
        return false;
      }
      if (!mainLoaded) {
        mainLoaded = true;
        // v1.4.68: do not block the first playable streams on the slowest of the 5 live sources.
        // Each source is ingested as it arrives; once at least one stream is available we give the
        // higher-priority sources a short grace window, then return what we have. Late sources are
        // ingested into the buffer for the next page.
        const empty = { items: [], cursor: null };
        const settled = [null, null, null, null, null];
        const ingestedSrc = [false, false, false, false, false];
        const srcs = [
          a.liveSearchBroadcasts ? a.liveSearchBroadcasts({ lang: prefLang, product: 'Latest', followsOnly: true }).catch(() => empty) : Promise.resolve(empty),
          a.homeLiveBroadcasts ? a.homeLiveBroadcasts().catch(() => empty) : Promise.resolve(empty),
          a.liveSearchBroadcasts ? a.liveSearchBroadcasts({ lang: prefLang, product: 'Top' }).catch(() => empty) : Promise.resolve(empty),
          a.liveSearchBroadcasts ? a.liveSearchBroadcasts({ lang: prefLang, product: 'Latest' }).catch(() => empty) : Promise.resolve(empty),
          a.liveBroadcasts ? a.liveBroadcasts({ limit: 100 }).catch((e) => { feed.lastError = e; return empty; }) : Promise.resolve(empty),
        ];
        const GRACE_MS = 200;
        await new Promise((resolve) => {
          let finished = false;
          let graceTimer = 0;
          let pending = srcs.length;
          const finish = () => { if (finished) return; finished = true; clearTimeout(graceTimer); resolve(); };
          const maybeFinish = () => {
            if (finished) return;
            if (pending === 0) { finish(); return; }
            if (!buf.length) return;
            // Priority sources (follows, home) still pending: wait for them within the grace window.
            if (!graceTimer) graceTimer = setTimeout(finish, GRACE_MS);
            if (settled[0] && settled[1]) finish();
          };
          srcs.forEach((p, i) => {
            Promise.resolve(p).then((res) => res || empty, () => empty).then((res) => {
              settled[i] = res;
              pending--;
              if (i === 2 && res?.cursor) searchTopCursor = res.cursor;
              if (i === 3 && res?.cursor) searchLatestCursor = res.cursor;
              if (!finished) {
                ingestedSrc[i] = true;
                ingest(res?.items || []);
              }
              maybeFinish();
            });
          });
        });
        anyOk = true;
        const combined = [];
        for (let i = 0; i < settled.length; i++) {
          if (settled[i] && !ingestedSrc[i]) combined.push(...(settled[i].items || []));
        }
        // Late arrivals after an early return are ingested when they settle.
        srcs.forEach((p, i) => {
          if (settled[i]) return;
          Promise.resolve(p).then((res) => res || empty, () => empty).then((res) => {
            if (feed.closed) return;
            if (i === 2 && res?.cursor && !searchTopCursor) searchTopCursor = res.cursor;
            if (i === 3 && res?.cursor && !searchLatestCursor) searchLatestCursor = res.cursor;
            ingest(res?.items || []);
          });
        });
        ingest(combined);
        if (buf.length > 0) return true;
      }
      // Paginate Latest English live search (with its own cursor)
      while (searchLatestCursor && searchLatestPages < 4 && a.liveSearchBroadcasts && !feed.closed) {
        searchLatestPages++;
        const cur = searchLatestCursor;
        searchLatestCursor = null;
        try {
          const r = await a.liveSearchBroadcasts({ lang: prefLang, product: 'Latest', cursor: cur });
          anyOk = true;
          if (r?.cursor && r.cursor !== cur) searchLatestCursor = r.cursor;
          const added = ingest(r?.items || []);
          if (added > 0) return true;
        } catch { break; }
      }
      // Paginate Top English live search (with its own cursor)
      while (searchTopCursor && searchTopPages < 2 && a.liveSearchBroadcasts && !feed.closed) {
        searchTopPages++;
        const cur = searchTopCursor;
        searchTopCursor = null;
        try {
          const r = await a.liveSearchBroadcasts({ lang: prefLang, product: 'Top', cursor: cur });
          anyOk = true;
          if (r?.cursor && r.cursor !== cur) searchTopCursor = r.cursor;
          const added = ingest(r?.items || []);
          if (added > 0) return true;
        } catch { break; }
      }
      if (categories === null) {
        try {
          const rawCats = a.liveCategories ? (await a.liveCategories()) || [] : [];
          categories = [...rawCats].sort((c1, c2) => {
            const n1 = String(c1?.name || c1?.title || '').toLowerCase();
            const n2 = String(c2?.name || c2?.title || '').toLowerCase();
            const fy1 = /for you|trending|popular|featured|gaming|tech|news|podcast/.test(n1) ? 1 : 0;
            const fy2 = /for you|trending|popular|featured|gaming|tech|news|podcast/.test(n2) ? 1 : 0;
            if (fy1 !== fy2) return fy2 - fy1;
            return (Number(c2?.live_broadcasts || 0) - Number(c1?.live_broadcasts || 0));
          });
        } catch {
          categories = [];
        }
      }
      while (catIdx < categories.length && !feed.closed) {
        const cat = categories[catIdx++];
        if (!cat?.category_id) continue;
        try {
          const r = await a.liveBroadcasts({ categoryId: cat.category_id, limit: 100 });
          anyOk = true;
          const added = ingest(r?.items || []);
          if (added > 0) return true;
        } catch (e) {
          feed.lastError = e;
        }
      }
      if (fallbackBuf.length > 0) {
        fallbackBuf.sort((a, b) => scoreLiveItem(b, prefLang) - scoreLiveItem(a, prefLang));
        buf.push(...fallbackBuf.splice(0, 12));
        return true;
      }
      if (totalYielded === 0 && buf.length === 0 && recycledSessionBuf.length > 0) {
        recycledSessionBuf.sort((a, b) => scoreLiveItem(b, prefLang) - scoreLiveItem(a, prefLang));
        buf.push(...recycledSessionBuf.splice(0, 12));
        return true;
      }
      return false;
    }

    feed.next = async function next(want = 8) {
      while (buf.length < want && !feed.closed && !feed.exhausted) {
        const more = await fetchNextPage();
        if (!more) {
          if (!buf.length) feed.exhausted = true;
          break;
        }
        // v1.4.68: first page -> return the streams we already have instead of waiting for more pages.
        if (buf.length && totalYielded === 0) break;
      }
      const out = buf.splice(0, want);
      totalYielded += out.length;
      if (!out.length && !anyOk && feed.lastError) throw feed.lastError;
      return out;
    };

    feed.noteWatched = () => {};
    feed.noteLiked = () => {};
    feed.close = () => { feed.closed = true; };
    return feed;
  }

  globalThis.XClipFeed = { seen, createFeed, createLiveFeed, createSeenStore, prewarm, PATTERN };
})();
