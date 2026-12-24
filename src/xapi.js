// XClips API Layer — clean-room client for X's web GraphQL & REST endpoints.
(() => {
  'use strict';

  const WEB_BEARER =
    'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';
  const ASSET_CDN = 'https://abs.twimg.com/responsive-web/client-web/';
  const RELAY_HOST = 'https://api.x.com';
  const CACHE_KEYS = { signer: 'xc:signer:v1', ops: 'xc:ops:v1' };
  const RANKING_MODES = Object.freeze(['Relevance', 'Recency', 'Likes']);
  const TTL_TWEET_MS = 120000;
  const TTL_PREWARM_MS = 25000;
  const TX_SALT = 'obfiowerehiring';
  const TX_PAD = 3;

  const siteOrigin = () => (typeof location !== 'undefined' && location.origin) || 'https://x.com';

  function escapeRegex(s) {
    return String(s).replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
  }

  class XApiError extends globalThis.Error {
    constructor(message, status = 0, detail = null) {
      super(message);
      this.name = 'XApiError';
      this.status = status;
      this.detail = detail;
    }
  }

  const FLAG_DEFAULTS = {
    articles_preview_enabled: true,
    c9s_tweet_anatomy_moderator_badge_enabled: true,
    communities_web_enable_tweet_community_results_fetch: true,
    content_disclosure_ai_generated_indicator_enabled: true,
    content_disclosure_indicator_enabled: true,
    creator_subscriptions_tweet_preview_api_enabled: true,
    freedom_of_speech_not_reach_fetch_enabled: true,
    graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
    longform_notetweets_consumption_enabled: true,
    longform_notetweets_inline_media_enabled: false,
    longform_notetweets_rich_text_read_enabled: true,
    post_ctas_fetch_enabled: false,
    premium_content_api_read_enabled: false,
    profile_label_improvements_pcf_label_in_post_enabled: true,
    responsive_web_edit_tweet_api_enabled: true,
    responsive_web_enhance_cards_enabled: false,
    responsive_web_graphql_timeline_navigation_enabled: true,
    responsive_web_grok_analysis_button_from_backend: true,
    responsive_web_grok_analyze_button_fetch_trends_enabled: false,
    responsive_web_grok_analyze_post_followups_enabled: false,
    responsive_web_grok_annotations_enabled: true,
    responsive_web_grok_community_note_auto_translation_is_enabled: true,
    responsive_web_grok_image_annotation_enabled: true,
    responsive_web_grok_imagine_annotation_enabled: true,
    responsive_web_grok_share_attachment_enabled: true,
    responsive_web_grok_show_grok_translated_post: false,
    responsive_web_jetfuel_frame: true,
    responsive_web_made_on_x_label_enabled: false,
    responsive_web_nested_quote_preview_enabled: true,
    responsive_web_profile_redirect_enabled: false,
    responsive_web_twitter_article_tweet_consumption_enabled: true,
    rweb_cashtags_composer_attachment_enabled: false,
    rweb_cashtags_enabled: true,
    rweb_conversational_replies_downvote_enabled: false,
    rweb_sports_post_context_enabled: false,
    rweb_tipjar_consumption_enabled: false,
    rweb_video_screen_enabled: false,
    standardized_nudges_misinfo: true,
    tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
    verified_phone_label_enabled: false,
    view_counts_everywhere_api_enabled: true,
    x_elections_post_context_enabled: false,
  };

  const TIMELINE_FLAGS = Object.keys(FLAG_DEFAULTS);
  const TWEET_FLAGS = TIMELINE_FLAGS.filter(
    (k) => k !== 'rweb_video_screen_enabled' && k !== 'responsive_web_enhance_cards_enabled',
  );

  const PV_DEFAULTS = {
    __relay_internal__pv__xclientsfeaturesappviewerisloggedinrelayprovider: true,
    __relay_internal__pv__xclientsfeaturestweetcomponentssupplementaryframeenabledrelayprovider: false,
    __relay_internal__pv__replydownvoteenabledrelayprovider: false,
    __relay_internal__pv__xclientsfeaturestweetcomponentspostctapostctafetchenabledrelayprovider: false,
    __relay_internal__pv__xclientsfeaturestweetcomponentsgrokanalyzepostrelayprovider: true,
    __relay_internal__pv__xclientsfeaturestranslationgroktranslatedpostenabledrelayprovider: true,
    __relay_internal__pv__xclientsfeaturestranslationnoteautotranslationenabledrelayprovider: true,
    __relay_internal__pv__brandpartnerlabelenabledrelayprovider: true,
    __relay_internal__pv__brandpartnerreviewenabledrelayprovider: false,
    __relay_internal__pv__xclientsfeaturestweetcomponentsmediavideochaptersfetchenabledrelayprovider: true,
    __relay_internal__pv__composerv2enabledrelayprovider: true,
    __relay_internal__pv__xclientsfeaturestweetliveeventpostcontextliveeventpostcontextenabledrelayprovider: true,
    __relay_internal__pv__xclientsfeaturestweetsportspostcontextenabledrelayprovider: true,
    __relay_internal__pv__timelineuserbioautotranslationrelayprovider: false,
  };

  const PV_ALL = Object.keys(PV_DEFAULTS);
  const PV_TWEET = PV_ALL.filter(
    (k) => !k.includes('supplementaryframe') && !k.includes('userbioautotranslation'),
  );
  const PV_USER = [
    '__relay_internal__pv__xclientsfeaturesappviewerisloggedinrelayprovider',
    '__relay_internal__pv__timelineuserbioautotranslationrelayprovider',
  ];

  const opSpec = (id, method, chunk = 'main', features = null, forceMethod = null) =>
    ({ id, method, chunk, ...(features ? { features } : {}), ...(forceMethod ? { forceMethod } : {}) });

  const CLASSIC_OPS = {
    ImmersiveMedia: opSpec('kBIKnPM1tdmDOzkWklvT-g', 'GET', 'bundle.ImmersiveMediaViewer', TIMELINE_FLAGS),
    MediaTabVideoMixer: opSpec('KRfC4WLjSSDuVulvw5EWSA', 'GET', 'main', TIMELINE_FLAGS),
    HomeTimeline: opSpec('x_pyAlrvLS_gpSMHQGEoLQ', 'GET', [/bundle\.HomeTimeline/, 'loader.WideLayout', 'bundle.UserProfile', 'loader.immersiveTweetHandler'], TIMELINE_FLAGS),
    TweetResultByRestId: opSpec('U8lc5aomF5krJzZ9vJ9wxg', 'GET', 'main', TWEET_FLAGS),
    TweetDetail: opSpec('iFEr5AcUDBP6QyreEPNHuw', 'GET', 'main', TWEET_FLAGS),
    CreateTweet: opSpec('SeWnsEvL1PAMhfQHbUQbAw', 'POST', 'main', TWEET_FLAGS),
    UserByScreenName: opSpec('G3KFhC3qt7zOzJwIaTM2bA', 'GET', 'main', TWEET_FLAGS),
    CreateFriendship: opSpec('8h9JVdV8dlSyqyRDJEPCsA', 'POST'),
    DestroyFriendship: opSpec('ppXWuagMNXgvzx6WoXBW0Q', 'POST'),
    DeleteFriendship: opSpec('ppXWuagMNXgvzx6WoXBW0Q', 'POST'),
    CreateRetweet: opSpec('ojPdsZsimiJrUGLRvs08qA', 'POST'),
    DeleteRetweet: opSpec('iQtK4dl5hBmXewYZuEUKVA', 'POST'),
    MuteUser: opSpec('tZFh6VUx_Ks2_9oGpZwIzw', 'POST'),
    UnmuteUser: opSpec('Y692AjVDvdnhLD4KdvueXA', 'POST'),
    BlockUser: opSpec('wvSyldbY4NkZDxYbpf4Fjw', 'POST'),
    UnblockUser: opSpec('cG8d-JGt_8PzXWZtb7KB3A', 'POST'),
    CreateBookmark: opSpec('aoDbu3RHznuiSkQ9aNM67Q', 'POST'),
    DeleteBookmark: opSpec('Wlmlj2-xzyS1GN3a6cj-mQ', 'POST'),
    DeleteTweet: opSpec('nxpZCY2K-I6QoFHAHeojFQ', 'POST'),
    PinTweet: opSpec('VIHsNu89pK-kW35JpHq7Xw', 'POST'),
    UnpinTweet: opSpec('BhKei844ypCyLYCg0nwigw', 'POST'),
    FavoriteTweet: opSpec('lI07N6Otwv1PhnEgXILM7A', 'POST'),
    UnfavoriteTweet: opSpec('ZYKSe-w7KEslx3JhSIk5LA', 'POST'),
    SearchTimeline: opSpec('VhUd6vHVmLBcw0uX-6jMLA', 'POST', 'main', TWEET_FLAGS, 'POST'),
  };

  const RELAY_OPS = {
    TweetDetail: {
      opName: 'TweetDetail', id: 'Xh5ta6ROplRYWC-Szdoe4Q', method: 'GET', pvs: PV_ALL,
      transform: (vars) => ({
        focalTweetId: String(vars.focalTweetId),
        withFocalTweet: true,
        withRuxInjections: false,
        rankingMode: vars.rankingMode || 'Relevance',
        ...(vars.cursor ? { cursor: vars.cursor } : {}),
      }),
    },
    TweetResultByRestId: {
      opName: 'TweetResultByRestId', id: 'h5u2HWzTy1V4B0mVm3UK4w', method: 'GET', pvs: PV_TWEET,
      transform: (vars) => ({ restId: String(vars.tweetId ?? vars.restId), withFocalTweet: true }),
    },
    ImmersiveMedia: {
      opName: 'immersiveTimelineQuery', id: 'sLm7tGkx0mGgOGMlIcg1Kw', method: 'GET', pvs: PV_ALL,
      transform: (vars) => ({
        pinnedTweetId: String(vars.pinned_tweet_id ?? vars.pinnedTweetId ?? ''),
        pageName: vars.page_name ?? vars.pageName ?? '',
        ...(vars.cursor ? { cursor: vars.cursor } : {}),
      }),
    },
    HomeTimeline: {
      opName: 'HomeTimeline', id: 'yr12BPCIH3twWcRZsAomPw', method: 'GET', pvs: PV_ALL,
      transform: (vars) => ({
        count: vars.count || 40,
        ...(vars.cursor ? { cursor: vars.cursor } : {}),
        ...(vars.seenTweetIds?.length ? { seenTweetIds: vars.seenTweetIds } : {}),
      }),
    },
    SearchTimeline: {
      opName: 'SearchByRawQuery', id: 'GW9fqDOVREm5Th0P0bc_yg', method: 'GET', forceMethod: 'GET', pvs: PV_ALL,
      transform: (vars) => ({
        rawQuery: vars.rawQuery,
        count: vars.count || 20,
        querySource: vars.querySource || 'tdqt',
        product: vars.product || 'Top',
        withMediaGridTweet: false,
        ...(vars.cursor ? { cursor: vars.cursor } : {}),
      }),
    },
    UserByScreenName: {
      opName: 'UserByScreenName', id: 'gFItwaarqCVk6mXBeVywRA', method: 'GET', pvs: PV_USER,
      transform: (vars) => ({ screenName: vars.screen_name ?? vars.screenName, withIdentity: true }),
    },
    FavoriteTweet: {
      opName: 'FavoriteTweet', id: 'gWHQmsY1Atd_XuOoMR2v5A', method: 'POST', pvs: [],
      transform: (vars) => ({ tweetId: String(vars.tweet_id ?? vars.tweetId) }),
    },
    UnfavoriteTweet: {
      opName: 'likeButtonControlUnfavoriteMutation', id: 'jd_5MSDRzKH4MJ3c4BmrqQ', method: 'POST', pvs: [],
      transform: (vars) => ({ tweetId: String(vars.tweet_id ?? vars.tweetId) }),
    },
    CreateRetweet: {
      opName: 'CreateRetweet', id: 'lBRHQaQKWQwF0eaGzH209w', method: 'POST', pvs: [],
      transform: (vars) => ({ tweetId: String(vars.tweet_id ?? vars.tweetId) }),
    },
    DeleteRetweet: {
      opName: 'retweetButtonUnretweetMutation', id: 'TSIYEnua4u_yleM5nrWzFw', method: 'POST', pvs: [],
      transform: (vars) => ({ tweetId: String(vars.source_tweet_id ?? vars.tweet_id ?? vars.tweetId) }),
    },
    CreateBookmark: {
      opName: 'BookmarkAdd', id: '9559L3Eb62SZndMSVHIeNw', method: 'POST', pvs: [],
      transform: (vars) => ({ tweetId: String(vars.tweet_id ?? vars.tweetId) }),
    },
    DeleteBookmark: {
      opName: 'BookmarkDelete', id: 'jTTS9lZmxUq-eYwmY8pHiA', method: 'POST', pvs: [],
      transform: (vars) => ({ tweetId: String(vars.tweet_id ?? vars.tweetId) }),
    },
    CreateTweet: {
      opName: 'CreateTweet', id: 'Ib_iQykPoGrDr6-OjWYp4A', method: 'POST', pvs: PV_TWEET,
      transform: (vars) => {
        const copy = { ...vars };
        delete copy.dark_request;
        return copy;
      },
    },
    ExploreLiveBroadcastGrid: {
      opName: 'exploreLiveBroadcastGridQuery', id: 'lLp7nvLNos5BnPFcdgjmsg', method: 'GET',
      pvs: ['__relay_internal__pv__xclientsfeaturesappviewerisloggedinrelayprovider'],
      transform: (vars) => ({
        limit: Number(vars.limit) || 100,
        ...(vars.categoryId ? { categoryId: String(vars.categoryId) } : {}),
      }),
    },
    ExploreLiveCategories: {
      opName: 'exploreLiveCategoriesQuery', id: 'i6PXHd8zOtDWzvToDMITJg', method: 'GET', pvs: [],
      transform: () => ({}),
    },
    BroadcastQuery: {
      opName: 'BroadcastQuery', id: '_-yDvH7wz0yO4W8eTF3WLQ', method: 'GET',
      pvs: ['__relay_internal__pv__xclientsfeaturesappviewerisloggedinrelayprovider'],
      transform: (vars) => ({
        broadcastId: String(vars.broadcastId),
        withPage: vars.withPage !== false,
        '__relay_internal__pv__xclientsfeaturesappviewercansendmoneyrelayprovider': false,
        '__relay_internal__pv__broadcastsendmoneyenabledrelayprovider': false,
        '__relay_internal__pv__liveclippingenabledrelayprovider': false,
      }),
    },
  };

  let cachedShellPromise = null;
  const bundleCache = new Map();
  const resolvedOps = new Map();

  function detectRelayShell(html) {
    return typeof html === 'string' && html.includes('/x-web/x-web/entry-client');
  }

  function parseDocument(html) {
    return new globalThis.DOMParser().parseFromString(html, 'text/html');
  }

  function isUsableShell(html) {
    return typeof html === 'string' && (
      html.includes('twitter-site-verification') ||
      html.includes('client-web/main.') ||
      detectRelayShell(html)
    );
  }

  function extractChunkUrls(html) {
    const out = {};
    if (typeof html !== 'string') return out;
    const mainHit = html.match(/https:\/\/abs\.twimg\.com\/responsive-web\/client-web\/main\.[a-zA-Z0-9_-]+\.js/);
    if (mainHit) out.main = mainHit[0];

    const mapRe = /(\d+|["'][^"']+["'])\s*:\s*["']([a-zA-Z0-9._-]+)["']/g;
    const names = new Map();
    const hashes = new Map();
    const idxBlock = html.match(/\{\s*(?:\d+\s*:\s*["'](?:bundle|loader|shared)[^}]+)\}/);
    const hashBlock = html.match(/\}\[e\]\s*\|\|\s*e\)\s*\+\s*["']\.["']\s*\+\s*(\{[^}]+\})/);
    if (idxBlock && hashBlock) {
      let m;
      while ((m = mapRe.exec(idxBlock[0]))) names.set(m[1].replace(/['"]/g, ''), m[2]);
      mapRe.lastIndex = 0;
      while ((m = mapRe.exec(hashBlock[1]))) hashes.set(m[1].replace(/['"]/g, ''), m[2]);
      for (const [k, name] of names) {
        const h = hashes.get(k);
        if (h) out[name] = ASSET_CDN + name + '.' + h + 'a.js';
      }
    }
    return out;
  }

  function featureValueFromShell(html, flagName) {
    if (typeof html !== 'string') return undefined;
    const esc = escapeRegex(flagName);
    const re = new RegExp('"' + esc + '"\\s*:\\s*\\{\\s*"value"\\s*:\\s*(true|false)');
    const m = html.match(re);
    if (m) return m[1] === 'true';
    const re2 = new RegExp('"' + esc + '"\\s*:\\s*(true|false)');
    const m2 = html.match(re2);
    return m2 ? m2[1] === 'true' : undefined;
  }

  async function loadPageShell(force = false) {
    if (cachedShellPromise && !force) return cachedShellPromise;
    cachedShellPromise = (async () => {
      try {
        const domHtml = document.documentElement?.outerHTML || '';
        if (!force && isUsableShell(domHtml)) {
          return { html: domHtml, isRelay: detectRelayShell(domHtml), chunks: extractChunkUrls(domHtml) };
        }
      } catch { /* ignore */ }
      for (const path of ['/home', '/']) {
        try {
          const resp = await fetch(siteOrigin() + path, { credentials: 'include' });
          if (!resp.ok) continue;
          const html = await resp.text();
          if (isUsableShell(html)) {
            return { html, isRelay: detectRelayShell(html), chunks: extractChunkUrls(html) };
          }
        } catch { /* try next */ }
      }
      return { html: '', isRelay: false, chunks: {} };
    })();
    return cachedShellPromise;
  }

  async function fetchBundle(url) {
    if (bundleCache.has(url)) return bundleCache.get(url);
    const p = fetch(url).then((r) => (r.ok ? r.text() : '')).catch(() => '');
    bundleCache.set(url, p);
    return p;
  }

  function evalCubicBezier(ctrl, t) {
    if (t <= 0) return ctrl[0] > 0 ? (ctrl[1] / ctrl[0]) * t : (ctrl[1] === 0 && ctrl[2] > 0 ? (ctrl[3] / ctrl[2]) * t : 0);
    if (t >= 1) return ctrl[2] < 1 ? 1 + ((ctrl[3] - 1) / (ctrl[2] - 1)) * (t - 1) : (ctrl[2] === 1 && ctrl[0] < 1 ? 1 + ((ctrl[1] - 1) / (ctrl[0] - 1)) * (t - 1) : 1);
    let lo = 0;
    let hi = 1;
    let mid = 0.5;
    for (let i = 0; i < 24; i++) {
      mid = (lo + hi) * 0.5;
      const u = 1 - mid;
      const x = 3 * u * u * mid * ctrl[0] + 3 * u * mid * mid * ctrl[2] + mid * mid * mid;
      if (Math.abs(x - t) < 1e-5) break;
      if (x < t) lo = mid; else hi = mid;
    }
    const u = 1 - mid;
    return 3 * u * u * mid * ctrl[1] + 3 * u * mid * mid * ctrl[3] + mid * mid * mid;
  }

  function lerpArr(a, b, f) {
    return a.map((v, idx) => v * (1 - f) + b[idx] * f);
  }

  function numToHexStr(val) {
    const out = [];
    let intPart = Math.floor(val);
    let frac = val - intPart;
    while (intPart > 0) {
      out.unshift((intPart % 16).toString(16));
      intPart = Math.floor(intPart / 16);
    }
    if (!out.length) out.push('0');
    if (frac === 0) return out.join('');
    out.push('.');
    for (let i = 0; i < 20 && frac > 0; i++) {
      frac *= 16;
      const digit = Math.floor(frac);
      out.push(digit.toString(16));
      frac -= digit;
    }
    return out.join('');
  }

  function scaleByte(val, minV, maxV, roundInt) {
    const mapped = (val * (maxV - minV)) / 255 + minV;
    return roundInt ? Math.floor(mapped) : Number(mapped.toFixed(2));
  }

  function interpolateKeyframe(frames, targetTime) {
    const fromCol = [...frames.slice(0, 3), 1];
    const toCol = [...frames.slice(3, 6), 1];
    const fromRot = [0];
    const toRot = [scaleByte(frames[6], 60, 360, true)];
    const curves = frames.slice(7).map((v, idx) => scaleByte(v, idx % 2 ? -1 : 0, 1, false));
    const eased = evalCubicBezier(curves, targetTime);
    const col = lerpArr(fromCol, toCol, eased).map((v) => Math.max(0, v));
    const rot = lerpArr(fromRot, toRot, eased);
    const rad = (rot[0] * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const matrix = [cos, -sin, sin, cos, 0, 0];

    const parts = [];
    for (const c of col.slice(0, 3)) parts.push(Math.round(c).toString(16));
    for (const m of matrix) {
      const rounded = Number(m.toFixed(2));
      const str = numToHexStr(Math.abs(rounded));
      parts.push(str.startsWith('0') ? str : (rounded < 0 ? '-' : '') + str);
    }
    parts.push('0', '0');
    return parts.join('').replaceAll('.', '').replaceAll('-', '');
  }

  function b64Decode(str) {
    const raw = atob(str);
    const arr = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
    return arr;
  }

  function b64Encode(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/=+$/, '');
  }

  async function buildSignerFromShell(shellObj) {
    const html = shellObj?.html || '';
    const doc = parseDocument(html);
    const meta = doc.querySelector('meta[name="twitter-site-verification"]');
    const keyB64 = meta?.getAttribute('content') || '';
    if (!keyB64) {
      return async () => b64Encode(crypto.getRandomValues(new Uint8Array(32)));
    }
    const keyBytes = b64Decode(keyB64);

    let rowIdx = 0;
    let timeIndices = [1, 2, 3];
    try {
      const stored = JSON.parse(sessionStorage.getItem(CACHE_KEYS.signer) || 'null');
      if (stored && stored.key === keyB64 && Array.isArray(stored.ti)) {
        rowIdx = stored.ri;
        timeIndices = stored.ti;
      } else {
        const odMatch = html.match(/["']ondemand\.s["']\s*:\s*["']([a-zA-Z0-9_-]+)["']/);
        if (odMatch) {
          const js = await fetchBundle(ASSET_CDN + 'ondemand.s.' + odMatch[1] + 'a.js');
          const idxs = [...js.matchAll(/\(\w\[(\d{1,2})\],\s*16\)/g)].map((m) => Number(m[1]));
          if (idxs.length >= 4) {
            rowIdx = idxs[0];
            timeIndices = idxs.slice(1, 4);
            sessionStorage.setItem(CACHE_KEYS.signer, JSON.stringify({ key: keyB64, ri: rowIdx, ti: timeIndices }));
          }
        }
      }
    } catch { /* fallback defaults */ }

    const svgs = [...doc.querySelectorAll('[id^="loading-x-anim"]')];
    let animKey = '';
    if (svgs.length) {
      const pick = svgs[keyBytes[5] % svgs.length];
      const pathNode = pick?.querySelector('path:nth-of-type(2)');
      const dAttr = pathNode?.getAttribute('d') || '';
      const rows = dAttr.slice(9).split('C').map((seg) => (seg.match(/\d+/g) || []).map(Number));
      const row = rows[keyBytes[rowIdx] % Math.max(1, rows.length)] || [];
      if (row.length >= 11) {
        const total = timeIndices.reduce((acc, idx) => acc * ((keyBytes[idx] || 1) % 16 || 1), 1);
        const target = Math.round(total / 10) * 10 / 4096;
        animKey = interpolateKeyframe(row, target);
      }
    }

    return async (method, path) => {
      const nowSec = Math.floor((Date.now() - 1682924400000) / 1000);
      const timeBytes = [nowSec & 0xff, (nowSec >> 8) & 0xff, (nowSec >> 16) & 0xff, (nowSec >> 24) & 0xff];
      const payload = method.toUpperCase() + '!' + path + '!' + nowSec + TX_SALT + animKey;
      const digestBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
      const digest = new Uint8Array(digestBuf);
      const mask = Math.floor(Math.random() * 256);
      const raw = new Uint8Array(1 + keyBytes.length + 4 + 16 + 1);
      raw[0] = mask;
      let offset = 1;
      for (let i = 0; i < keyBytes.length; i++) raw[offset++] = keyBytes[i] ^ mask;
      for (let i = 0; i < 4; i++) raw[offset++] = timeBytes[i] ^ mask;
      for (let i = 0; i < 16; i++) raw[offset++] = digest[i] ^ mask;
      raw[offset] = TX_PAD ^ mask;
      return b64Encode(raw);
    };
  }

  let activeSigner = null;
  function acquireSigner(force = false) {
    if (activeSigner && !force) { return activeSigner; }
    activeSigner = loadPageShell(force).then(buildSignerFromShell).catch(() => async () => '');
    return activeSigner;
  }

  function findOpInSource(source, opName) {
    if (!source || !opName) return null;
    const esc = escapeRegex(opName);
    const re1 = new RegExp('queryId\\s*:\\s*["\']([A-Za-z0-9_-]{16,})["\']\\s*,\\s*operationName\\s*:\\s*["\']' + esc + '["\']');
    const m1 = source.match(re1);
    if (m1) return { id: m1[1], opName };
    const re2 = new RegExp('operationName\\s*:\\s*["\']' + esc + '["\']\\s*,\\s*queryId\\s*:\\s*["\']([A-Za-z0-9_-]{16,})["\']');
    const m2 = source.match(re2);
    if (m2) return { id: m2[1], opName };
    const re3 = new RegExp('id\\s*:\\s*["\']([A-Za-z0-9_-]{16,})["\'][\\s\\S]{0,160}?name\\s*:\\s*["\']' + esc + '["\']');
    const m3 = source.match(re3);
    if (m3) return { id: m3[1], opName };
    return null;
  }

  async function lookupOperation(name, force = false) {
    if (!force && resolvedOps.has(name)) return resolvedOps.get(name);
    const sh = await loadPageShell(false);
    if ((sh.isRelay || !CLASSIC_OPS[name]) && RELAY_OPS[name]) {
      const def = RELAY_OPS[name];
      const op = { ...def, relay: true };
      if (force) {
        try {
          const urls = Object.values(sh.chunks || {}).filter((u) => typeof u === 'string').slice(0, 12);
          for (const url of urls) {
            const js = await fetchBundle(url);
            const found = findOpInSource(js, def.opName);
            if (found?.id) { op.id = found.id; break; }
          }
        } catch { /* keep verified fallback id */ }
      }
      resolvedOps.set(name, op);
      return op;
    }
    const base = CLASSIC_OPS[name];
    if (!base) throw new XApiError('Unknown GraphQL operation: ' + name, 400);
    const op = { ...base, opName: name, relay: false };
    try {
      const stored = JSON.parse(sessionStorage.getItem(CACHE_KEYS.ops) || '{}');
      if (!force && stored[name]?.id) {
        op.id = stored[name].id;
        resolvedOps.set(name, op);
        return op;
      }
      const chunkList = Array.isArray(base.chunk) ? base.chunk : [base.chunk];
      for (const hint of chunkList) {
        let url = typeof hint === 'string' ? sh.chunks[hint] : null;
        if (!url && hint instanceof RegExp) {
          const hitKey = Object.keys(sh.chunks).find((k) => hint.test(k));
          if (hitKey) url = sh.chunks[hitKey];
        }
        if (!url) continue;
        const js = await fetchBundle(url);
        const found = findOpInSource(js, name);
        if (found?.id) {
          op.id = found.id;
          stored[name] = { id: found.id };
          try { sessionStorage.setItem(CACHE_KEYS.ops, JSON.stringify(stored)); } catch { /* quota */ }
          break;
        }
      }
    } catch { /* fallback id */ }
    resolvedOps.set(name, op);
    return op;
  }

  function readCookie(name) {
    const raw = (typeof document !== 'undefined' && document.cookie) || '';
    const parts = raw.split(';');
    for (const p of parts) {
      const idx = p.indexOf('=');
      if (idx === -1) continue;
      if (p.slice(0, idx).trim() === name) return decodeURIComponent(p.slice(idx + 1).trim());
    }
    return '';
  }

  function viewerId() {
    const twid = readCookie('twid');
    const m = twid.match(/u=(\d+)/);
    return m ? m[1] : '';
  }

  async function buildHeaders(method, path, extra = {}) {
    const csrf = readCookie('ct0');
    const headers = {
      authorization: 'Bearer ' + WEB_BEARER,
      'x-twitter-active-user': 'yes',
      'x-twitter-auth-type': 'OAuth2Session',
      'x-twitter-client-language': (navigator?.language || 'en').slice(0, 2),
      ...extra,
    };
    if (csrf) headers['x-csrf-token'] = csrf;
    try {
      const signer = await acquireSigner();
      const tx = await signer(method, path);
      if (tx) headers['x-client-transaction-id'] = tx;
    } catch { /* optional */ }
    return headers;
  }

  async function buildFeatureMap(names, extra = {}) {
    const sh = await loadPageShell(false);
    const result = {};
    for (const key of names || []) {
      const liveVal = featureValueFromShell(sh.html, key);
      result[key] = liveVal !== undefined ? liveVal : (FLAG_DEFAULTS[key] ?? true);
    }
    return Object.assign(result, extra);
  }

  async function gql(name, variables = {}, opts = {}) {
    const retryNum = opts.retryNum || 0;
    const op = await lookupOperation(name, Boolean(opts.force || retryNum > 0));
    const method = (opts.method || op.forceMethod || op.method || 'GET').toUpperCase();

    if (op.relay) {
      const mapped = op.transform ? op.transform(variables) : { ...variables };
      const signedIn = Boolean(readCookie('ct0'));
      for (const pv of op.pvs || []) {
        if (!(pv in mapped)) {
          mapped[pv] = pv === '__relay_internal__pv__xclientsfeaturesappviewerisloggedinrelayprovider'
            ? signedIn
            : (PV_DEFAULTS[pv] ?? false);
        }
      }
      if (opts.extraVars) Object.assign(mapped, opts.extraVars);
      const apiPath = '/graphql/' + op.id + '/' + op.opName;
      const headers = await buildHeaders(method, apiPath, { 'content-type': 'application/json' });
      let url = RELAY_HOST + apiPath;
      const init = { method, headers, credentials: 'include' };
      if (method === 'GET') {
        url += '?' + new URLSearchParams({ variables: JSON.stringify(mapped) }).toString().replace(/\+/g, '%20');
      } else {
        init.body = JSON.stringify({ variables: mapped, queryId: op.id });
      }
      const resp = await fetch(url, init);
      const rawTxt = await resp.text();
      let parsed = null;
      try { parsed = rawTxt ? JSON.parse(rawTxt) : null; } catch { /* ignore */ }
      if (resp.status === 422 && parsed?.errors?.length && retryNum < 2) {
        const missing = parsed.errors
          .filter((er) => er?.path?.[0] === 'variable' && er?.path?.[1] && /must be defined/i.test(er.message || ''))
          .map((er) => er.path[1]);
        if (missing.length) {
          const nextExtra = { ...(opts.extraVars || {}) };
          for (const k of missing) nextExtra[k] = PV_DEFAULTS[k] ?? false;
          return gql(name, variables, { ...opts, retryNum: retryNum + 1, extraVars: nextExtra });
        }
      }
      if (!resp.ok && !parsed?.data) {
        if (resp.status === 404 && retryNum < 1) {
          return gql(name, variables, { ...opts, force: true, retryNum: retryNum + 1 });
        }
        throw new XApiError('GraphQL ' + name + ' failed (' + resp.status + ')', resp.status, parsed);
      }
      return parsed;
    }

    const apiPath = '/i/api/graphql/' + op.id + '/' + op.opName;
    const featMap = op.features ? await buildFeatureMap(op.features, opts.extraFeatures) : null;
    const headers = await buildHeaders(method, apiPath, { 'content-type': 'application/json' });
    let url = siteOrigin() + apiPath;
    const init = { method, headers, credentials: 'include' };

    if (method === 'GET') {
      const qp = new URLSearchParams({ variables: JSON.stringify(variables) });
      if (featMap) qp.set('features', JSON.stringify(featMap));
      if (opts.fieldToggles) qp.set('fieldToggles', JSON.stringify(opts.fieldToggles));
      url += '?' + qp.toString().replace(/\+/g, '%20');
    } else {
      const payload = { variables, queryId: op.id };
      if (featMap) payload.features = featMap;
      init.body = JSON.stringify(payload);
    }

    const resp = await fetch(url, init);
    const rawTxt = await resp.text();
    let parsed = null;
    try { parsed = rawTxt ? JSON.parse(rawTxt) : null; } catch { /* ignore */ }
    if (!resp.ok && !parsed?.data) {
      if (resp.status === 404 && retryNum < 1) {
        return gql(name, variables, { ...opts, force: true, retryNum: retryNum + 1 });
      }
      throw new XApiError('GraphQL ' + name + ' failed (' + resp.status + ')', resp.status, parsed);
    }
    return parsed;
  }

  async function signedGet(pathWithQuery) {
    const cleanPath = pathWithQuery.split('?')[0];
    const headers = await buildHeaders('GET', cleanPath);
    const resp = await fetch(siteOrigin() + pathWithQuery, { method: 'GET', headers, credentials: 'include' });
    if (!resp.ok) throw new XApiError('GET ' + cleanPath + ' failed (' + resp.status + ')', resp.status);
    return resp.json();
  }

  async function signedFormPost(path, fields) {
    const headers = await buildHeaders('POST', path, { 'content-type': 'application/x-www-form-urlencoded' });
    const body = new globalThis.URLSearchParams(fields).toString();
    const resp = await fetch(siteOrigin() + path, { method: 'POST', headers, body, credentials: 'include' });
    if (!resp.ok) throw new XApiError('POST ' + path + ' failed (' + resp.status + ')', resp.status);
    const text = await resp.text();
    try { return JSON.parse(text); } catch { return { ok: true, raw: text }; }
  }

  function decodeHtmlEntities(str) {
    if (!str || !str.includes('&')) return str || '';
    return str
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
  }

  function normalizeRelayTweet(node) {
    const hasRelayFields = Boolean(
      node.details || node.counts || node.media_entities2 || node.media_entities ||
      node.perspective || node.quoted_tweet_results || node.retweeted_status_results ||
      node.view_count != null
    );
    if (!hasRelayFields) return node.legacy ? node : { ...node, legacy: {} };
    const baseLeg = node.legacy || {};
    const det = node.details || {};
    const cts = node.counts || {};
    const psp = node.perspective || {};
    const rawMedia = baseLeg.extended_entities?.media || node.media_entities2 || node.media_entities || null;
    const createdStr = baseLeg.created_at
      || det.created_at
      || (det.created_at_ms ? new Date(Number(det.created_at_ms)).toUTCString() : '');
    const unifiedLegacy = {
      ...baseLeg,
      id_str: baseLeg.id_str || node.rest_id || '',
      full_text: baseLeg.full_text ?? det.full_text ?? det.text ?? '',
      display_text_range: baseLeg.display_text_range ?? det.display_text_range,
      created_at: createdStr,
      favorite_count: baseLeg.favorite_count ?? cts.favorite_count ?? 0,
      reply_count: baseLeg.reply_count ?? cts.reply_count ?? 0,
      retweet_count: baseLeg.retweet_count ?? cts.retweet_count ?? 0,
      quote_count: baseLeg.quote_count ?? cts.quote_count ?? 0,
      bookmark_count: baseLeg.bookmark_count ?? cts.bookmark_count ?? 0,
      favorited: baseLeg.favorited ?? psp.favorited ?? false,
      retweeted: baseLeg.retweeted ?? psp.retweeted ?? false,
      bookmarked: baseLeg.bookmarked ?? psp.bookmarked ?? false,
      conversation_id_str: baseLeg.conversation_id_str || node.conversation_id_str || '',
      in_reply_to_status_id_str: baseLeg.in_reply_to_status_id_str || node.reply_to_results?.result?.rest_id || '',
      retweeted_status_result: baseLeg.retweeted_status_result || node.retweeted_status_results,
      entities: {
        ...(baseLeg.entities || {}),
        urls: baseLeg.entities?.urls || node.url_entities || [],
        user_mentions: baseLeg.entities?.user_mentions || node.mention_entities || [],
        hashtags: baseLeg.entities?.hashtags || det.hashtag_entities || [],
        symbols: baseLeg.entities?.symbols || det.cashtag_entities || [],
      },
      ...(rawMedia ? { extended_entities: { ...(baseLeg.extended_entities || {}), media: rawMedia } } : {}),
    };
    return {
      ...node,
      legacy: unifiedLegacy,
      quoted_status_result: node.quoted_status_result || node.quoted_tweet_results,
      views: node.views?.count != null
        ? node.views
        : (node.view_count != null ? { count: String(node.view_count) } : node.views),
    };
  }

  function unwrapTweet(raw) {
    if (!raw || typeof raw !== 'object') return null;
    let node = raw;
    if (node.__typename === 'TweetWithVisibilityResults' && node.tweet) node = node.tweet;
    else if (node.tweet) node = node.tweet;
    else if (node.result) node = node.result;
    if (!node || node.__typename === 'TweetTombstone' || node.__typename === 'TweetUnavailable') return null;
    if (!node.legacy && !node.details && !node.counts && !node.media_entities2 && !node.rest_id) return null;
    return normalizeRelayTweet(node);
  }

  function extractUserSummary(tweet) {
    const rawU = tweet?.core?.user_results?.result ?? {};
    const u = rawU.__typename === 'UserWithVisibilityResults' && rawU.user ? rawU.user : rawU;
    const leg = u.legacy ?? {};
    const usrCore = u.core ?? {};
    const rel = u.relationship_perspectives || {};
    const followersNum = pickFirstNumOrNull(
      leg.followers_count,
      leg.normal_followers_count,
      u.relationship_counts?.followers,
      u.followers_count,
      u.normal_followers_count,
      u.privacy?.following_followers_count?.followers,
      digUserCount(u, 'followers_count'),
      digUserCount(u, 'normal_followers_count'),
    );
    const followingNum = pickFirstNumOrNull(
      leg.friends_count,
      leg.following_count,
      u.relationship_counts?.following,
      u.friends_count,
      u.following_count,
      digUserCount(u, 'friends_count'),
      digUserCount(u, 'following_count'),
    );
    const statsLoaded = followersNum !== null || followingNum !== null;
    return {
      screenName: usrCore.screen_name || leg.screen_name || '',
      name: usrCore.name || leg.name || usrCore.screen_name || leg.screen_name || '',
      avatar: u.avatar?.image_url || leg.profile_image_url_https || '',
      bio: decodeHtmlEntities(leg.description || u.profile_bio?.description || u.description || ''),
      location: decodeHtmlEntities(u.location?.location || leg.location || ''),
      banner: u.banner?.image_url || u.profile_banner?.image_url || u.profile_banner_url || leg.profile_banner_url || u.legacy?.profile_banner_url || '',
      followers: followersNum ?? 0,
      followingCount: followingNum ?? 0,
      statsLoaded,
      protected: Boolean(u.privacy?.protected ?? leg.protected),
      blueVerified: Boolean(u.verification?.is_blue_verified ?? u.is_blue_verified ?? leg.is_blue_verified),
      verifiedType: u.verification?.verified_type || leg.verified_type || null,
      following: Boolean(rel.following ?? leg.following),
      followedBy: Boolean(rel.followed_by ?? leg.followed_by),
      muting: Boolean(rel.muting ?? leg.muting),
      blocking: Boolean(rel.blocking ?? leg.blocking),
      affiliateBadge: u.identity_profile_labels_highlighted_label?.label?.badge?.url || u.affiliates_highlighted_label?.label?.badge?.url || '',
    };
  }

  function selectBestMp4(mediaItem) {
    const variants = (mediaItem?.video_info?.variants || [])
      .filter((v) => Boolean(v?.url) && v.content_type === 'video/mp4')
      .sort((x, y) => (y.bitrate ?? 0) - (x.bitrate ?? 0));
    return variants[0]?.url || '';
  }

  function extractVideoInfo(legacy) {
    const list = legacy?.extended_entities?.media ?? legacy?.entities?.media ?? [];
    for (const m of list) {
      if (m.type !== 'video') continue;
      const variants = (m.video_info?.variants || [])
        .filter((v) => Boolean(v?.url) && v.content_type === 'video/mp4')
        .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))
        .map((v) => {
          const resMatch = v.url.match(/\/vid\/(?:avc1\/)?(\d+)x(\d+)\//);
          const w = resMatch ? Number(resMatch[1]) : 0;
          const h = resMatch ? Number(resMatch[2]) : 0;
          const label = h ? (Math.min(w, h) >= 1080 ? '1080p' : h + 'p') : (v.bitrate ? Math.round(v.bitrate / 1000) + 'k' : 'MP4');
          return { url: v.url, bitrate: v.bitrate || 0, width: w, height: h, label };
        });
      if (!variants.length) continue;
      const ar = m.video_info?.aspect_ratio || [16, 9];
      return {
        src: variants[0].url,
        variants,
        poster: m.media_url_https ?? '',
        width: m.original_info?.width || ar[0] || 16,
        height: m.original_info?.height || ar[1] || 9,
        durationMs: m.video_info?.duration_millis ?? 0,
        isGif: false,
        shortUrl: m.url ?? '',
      };
    }
    return null;
  }

  function tokenizeRichText(text, entities, ignoredUrls) {
    const urlLookup = new Map();
    for (const u of entities?.urls || []) {
      if (u.url) urlLookup.set(u.url, u);
    }
    const tokens = [];
    const tokenRe = /(https?:\/\/t\.co\/\w+)|(^|[^\p{L}\p{N}_&/])([#＃])([\p{L}\p{M}\p{N}_]*[\p{L}\p{M}][\p{L}\p{M}\p{N}_]*)|(^|[^\p{L}\p{N}_!#$%&*@＠/])([@＠])(\w{1,15})(?!\w)|(^|[^\p{L}\p{N}_])\$([A-Za-z]{1,6}(?:[._][A-Za-z]{1,2})?)(?![A-Za-z])/gu;
    let cursor = 0;
    let match;
    const emitText = (chunk) => { if (chunk) tokens.push({ type: 'text', text: chunk }); };

    while ((match = tokenRe.exec(text))) {
      if (match[1]) {
        emitText(text.slice(cursor, match.index));
        cursor = match.index + match[0].length;
        if (ignoredUrls?.has(match[1])) continue;
        const info = urlLookup.get(match[1]);
        tokens.push({ type: 'url', text: info?.display_url || match[1], href: info?.expanded_url || match[1] });
      } else if (match[3]) {
        const start = match.index + match[2].length;
        emitText(text.slice(cursor, start));
        cursor = match.index + match[0].length;
        tokens.push({ type: 'hashtag', text: match[3] + match[4], href: '/hashtag/' + encodeURIComponent(match[4]) + '?src=hashtag_click' });
      } else if (match[6]) {
        const start = match.index + match[5].length;
        emitText(text.slice(cursor, start));
        cursor = match.index + match[0].length;
        tokens.push({ type: 'mention', text: match[6] + match[7], href: '/' + match[7] });
      } else if (match[9]) {
        const start = match.index + match[8].length;
        emitText(text.slice(cursor, start));
        cursor = match.index + match[0].length;
        tokens.push({ type: 'cashtag', text: '$' + match[9], href: '/search?q=' + encodeURIComponent('$' + match[9]) + '&src=cashtag_click' });
      }
    }
    emitText(text.slice(cursor));
    if (tokens.length && tokens[tokens.length - 1].type === 'text') {
      tokens[tokens.length - 1].text = tokens[tokens.length - 1].text.replace(/\s+$/, '');
      if (!tokens[tokens.length - 1].text) tokens.pop();
    }
    if (tokens.length && tokens[0].type === 'text') {
      tokens[0].text = tokens[0].text.replace(/^\s+/, '');
      if (!tokens[0].text) tokens.shift();
    }
    return tokens;
  }

  function extractMediaList(legacy) {
    const items = legacy?.extended_entities?.media || legacy?.entities?.media || [];
    const out = [];
    for (const m of items) {
      const w = m.original_info?.width ?? m.sizes?.large?.w ?? 0;
      const h = m.original_info?.height ?? m.sizes?.large?.h ?? 0;
      if (m.type === 'photo' && m.media_url_https) {
        out.push({ type: 'photo', url: m.media_url_https, w, h, alt: m.ext_alt_text || '' });
      } else if (m.type === 'video' || m.type === 'animated_gif') {
        out.push({
          type: m.type === 'animated_gif' ? 'gif' : 'video',
          src: selectBestMp4(m),
          poster: m.media_url_https ?? '',
          w,
          h,
          alt: m.ext_alt_text || '',
          durationMs: m.video_info?.duration_millis ?? 0,
        });
      }
    }
    return out;
  }

  function extractCard(tweet) {
    const card = tweet?.card;
    if (!card?.legacy?.binding_values) return null;
    const kv = {};
    for (const entry of card.legacy.binding_values) {
      const val = entry.value || {};
      kv[entry.key] = val.string_value ?? val.image_value?.url ?? val.boolean_value ?? null;
    }
    if (!kv.title && !kv.description) return null;
    return {
      title: kv.title || '',
      description: kv.description || '',
      domain: kv.vanity_url || kv.domain || '',
      url: kv.card_url || card.legacy.url || '',
      image: kv.photo_image_full_size_large || kv.summary_photo_image_large || kv.thumbnail_image_large || '',
    };
  }

  function isAiLabeled(tweet) {
    return Boolean(tweet?.content_disclosure?.ai_generated || tweet?.legacy?.content_disclosure?.ai_generated);
  }

  function mapVideoItem(raw) {
    const outer = unwrapTweet(raw) || null;
    if (!outer) { return null; }
    const candidates = [
      outer,
      unwrapTweet(outer.legacy?.retweeted_status_result?.result),
      unwrapTweet(outer.quoted_status_result?.result),
    ].filter(Boolean);

    for (const t of candidates) {
      const video = extractVideoInfo(t.legacy);
      if (!video) { continue; }
      const author = extractUserSummary(t);
      const longNote = t.note_tweet?.note_tweet_results?.result;
      let text = longNote?.text || t.legacy.full_text || '';
      if (video.shortUrl) text = text.split(video.shortUrl).join('');
      text = decodeHtmlEntities(text).replace(/\s*https:\/\/t\.co\/\w+\s*$/, '').trim();
      const stripUrls = new Set();
      for (const m of t.legacy.extended_entities?.media || t.legacy.entities?.media || []) {
        if (m.url) stripUrls.add(m.url);
      }
      if (t.legacy.quoted_status_permalink?.url) stripUrls.add(t.legacy.quoted_status_permalink.url);

      return {
        id: t.rest_id || t.legacy.id_str,
        userId: t.core?.user_results?.result?.rest_id || t.legacy.user_id_str || '',
        ...author,
        conversationId: t.legacy.conversation_id_str || '',
        isReply: Boolean(t.legacy.in_reply_to_status_id_str),
        conversationMuted: Boolean(t.legacy.conversation_muted),
        text,
        video,
        sensitive: Boolean(t.legacy.possibly_sensitive),
        favorited: Boolean(t.legacy.favorited),
        bookmarked: Boolean(t.legacy.bookmarked),
        retweeted: Boolean(t.legacy.retweeted),
        createdAt: t.legacy.created_at || '',
        views: t.views?.count != null ? Number(t.views.count) : null,
        likes: Number(t.legacy.favorite_count || 0),
        replies: Number(t.legacy.reply_count || 0),
        retweets: Number(t.legacy.retweet_count || 0),
        quotes: t.legacy.quote_count != null ? t.legacy.quote_count : null,
        segments: tokenizeRichText(text, longNote?.entity_set || t.legacy.entities || {}, stripUrls),
        madeWithAi: isAiLabeled(t),
      };
    }
    return null;
  }

  function mapPostRecord(raw, depth = 0, extra = {}) {
    const t = unwrapTweet(raw) || null;
    if (!t) return null;
    const author = extractUserSummary(t);
    const longNote = t.note_tweet?.note_tweet_results?.result;
    const fullStr = longNote?.text || t.legacy.full_text || '';
    const visRange = !longNote && Array.isArray(t.legacy.display_text_range) ? t.legacy.display_text_range : null;
    const sliced = visRange ? Array.from(fullStr).slice(visRange[0], visRange[1]).join('') : fullStr;
    const rawText = decodeHtmlEntities(sliced);
    const stripUrls = new Set();
    for (const m of t.legacy.extended_entities?.media || t.legacy.entities?.media || []) {
      if (m.url) stripUrls.add(m.url);
    }
    if (t.legacy.quoted_status_permalink?.url) stripUrls.add(t.legacy.quoted_status_permalink.url);
    const card = extractCard(t);
    if (card?.url && /^https:\/\/t\.co\//.test(card.url)) stripUrls.add(card.url);
    const segs = tokenizeRichText(rawText, longNote?.entity_set || t.legacy.entities || {}, stripUrls);
    const cleanPlain = segs.map((s) => s.text).join('');

    const quotedRaw = depth < 1 ? t.quoted_status_result?.result : null;
    return {
      id: t.rest_id || t.legacy.id_str || '',
      userId: t.core?.user_results?.result?.rest_id || t.legacy.user_id_str || '',
      ...author,
      conversationId: t.legacy.conversation_id_str || '',
      isReply: Boolean(t.legacy.in_reply_to_status_id_str),
      conversationMuted: Boolean(t.legacy.conversation_muted),
      text: cleanPlain || rawText,
      segments: segs,
      media: extractMediaList(t.legacy),
      card,
      quoted: quotedRaw ? mapPostRecord(quotedRaw, depth + 1) : null,
      likes: t.legacy.favorite_count ?? 0,
      replies: t.legacy.reply_count ?? 0,
      retweets: t.legacy.retweet_count ?? 0,
      quotes: t.legacy.quote_count ?? 0,
      bookmarks: t.legacy.bookmark_count ?? 0,
      views: t.views?.count != null ? Number(t.views.count) : null,
      favorited: Boolean(t.legacy.favorited),
      retweeted: Boolean(t.legacy.retweeted),
      bookmarked: Boolean(t.legacy.bookmarked),
      createdAt: t.legacy.created_at || '',
      inReplyTo: t.legacy.in_reply_to_screen_name || '',
      madeWithAi: isAiLabeled(t),
      isAd: Boolean(extra.isAd || extra.promoted),
      promoted: Boolean(extra.promoted || extra.isAd),
      ...extra,
    };
  }

  function mapReplyRecord(raw, extra = {}) {
    return mapPostRecord(raw, 0, extra);
  }

  function locateInstructions(obj, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 8) { return null; }
    if (Array.isArray(obj.instructions)) { return obj.instructions; }
    for (const v of Object.values(obj)) {
      if (v !== null && typeof v === 'object') {
        const hit = locateInstructions(v, depth + 1);
        if (hit) return hit;
      }
    }
    return null;
  }

  function extractTimelineFeed(json) {
    const instructions = locateInstructions(json) || [];
    const items = [];
    const dedupe = new Set();
    let cursor = null;

    const visitEntry = (entry) => {
      if (!entry) return;
      const content = entry.content || entry;
      if (content.cursorType === 'Bottom' || content.cursor_type === 'Bottom') {
        cursor = content.value || cursor;
        return;
      }
      const tweetResult =
        content.itemContent?.tweet_results?.result ||
        content.item?.itemContent?.tweet_results?.result ||
        entry.item?.itemContent?.tweet_results?.result;
      if (tweetResult) {
        const item = mapVideoItem(tweetResult);
        if (item && item.id && !dedupe.has(item.id)) {
          dedupe.add(item.id);
          items.push(item);
        }
      }
      if (Array.isArray(content.items)) {
        for (const sub of content.items) visitEntry(sub);
      }
    };

    for (const inst of instructions) {
      if (Array.isArray(inst.entries)) {
        for (const e of inst.entries) visitEntry(e);
      }
      if (inst.entry) visitEntry(inst.entry);
      if (Array.isArray(inst.moduleItems)) {
        for (const mi of inst.moduleItems) visitEntry(mi);
      }
    }
    return { items, cursor: cursor || null };
  }

  function extractReplyThread(json, focalId) {
    const instructions = locateInstructions(json) || [];
    const replies = [];
    const dedupe = new Set();
    let cursor = null;
    let focal = null;

    const addTweet = (res, extra = {}) => {
      const post = mapReplyRecord(res, extra);
      if (!post || !post.id) return;
      if (String(post.id) === String(focalId)) {
        focal = post;
        return;
      }
      if (!dedupe.has(post.id)) {
        dedupe.add(post.id);
        replies.push(post);
      }
    };

    const visitNode = (node, entryKey) => {
      if (!node || typeof node !== 'object') return;
      if (node.cursorType || node.entryType === 'TimelineTimelineCursor' || node.itemType === 'TimelineTimelineCursor') {
        const val = node.value || node.itemContent?.value;
        if (node.cursorType === 'Bottom' || node.cursorType === 'ShowMore' || node.cursorType === 'ShowMoreThreads' || /cursor-bottom/i.test(entryKey || '')) {
          cursor = val || cursor;
        }
        return;
      }
      const ic = node.itemContent || node.item?.itemContent || node.content;
      if (ic?.tweet_results?.result) {
        const ad = /^promoted/i.test(entryKey || '') || Boolean(ic.promotedMetadata);
        addTweet(ic.tweet_results.result, { promoted: ad, isAd: ad });
        return;
      }
      if (ic && (ic.cursorType || ic.itemType === 'TimelineTimelineCursor')) {
        visitNode(ic, entryKey);
        return;
      }
      for (const sub of node.items || []) visitNode(sub.item || sub, sub.entryId || entryKey);
    };

    for (const inst of instructions) {
      const list = inst.entries || (inst.entry ? [inst.entry] : []);
      for (const entry of list) visitNode(entry.content, entry.entryId || entry.entry_id);
      for (const mi of inst.moduleItems || []) visitNode(mi.item, mi.entryId);
    }

    if (!replies.length && json?.data) {
      const scanDeep = (obj, depth) => {
        if (!obj || typeof obj !== 'object' || depth > 28) return;
        if (obj.tweet_results?.result) {
          addTweet(obj.tweet_results.result);
          return;
        }
        if (obj.cursorType === 'Bottom' && obj.value) cursor = obj.value;
        for (const val of Object.values(obj)) scanDeep(val, depth + 1);
      };
      scanDeep(json.data, 0);
    }
    return { replies, cursor, focal };
  }

  function pickFirstNumOrNull(...vals) {
    for (const v of vals) {
      if (v === null || v === undefined || v === '') continue;
      const n = typeof v === 'number' ? v : Number(String(v).replaceAll(',', ''));
      if (Number.isFinite(n) && n >= 0) { return n; }
    }
    return null;
  }

  function pickFirstNum(...vals) {
    const n = pickFirstNumOrNull(...vals);
    return n === null ? 0 : n;
  }

  function digUserCount(obj, key, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 5) return undefined;
    if (obj[key] != null && obj[key] !== '') {
      const n = Number(String(obj[key]).replaceAll(',', ''));
      if (Number.isFinite(n) && n >= 0) return n;
    }
    for (const k of Object.keys(obj)) {
      const v = obj[k];
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const hit = digUserCount(v, key, depth + 1);
        if (hit !== undefined) return hit;
      }
    }
    return undefined;
  }

  function mapUserProfile(raw) {
    let u =
      raw?.data?.user?.result ||
      raw?.data?.user_result_by_screen_name?.result ||
      raw?.data?.user_result?.result ||
      raw?.data?.user_results?.result ||
      raw?.data?.user ||
      raw?.user?.result ||
      raw;
    if (u?.__typename === 'UserWithVisibilityResults' && u.user) u = u.user;
    if (!u || u.__typename === 'UserUnavailable') { return null; }
    const leg = u.legacy ?? {};
    const usrCore = u.core ?? {};
    const rel = u.relationship_perspectives || {};
    const followersNum = pickFirstNumOrNull(
      leg.followers_count,
      leg.normal_followers_count,
      u.relationship_counts?.followers,
      u.followers_count,
      u.normal_followers_count,
      u.privacy?.following_followers_count?.followers,
      digUserCount(u, 'followers_count'),
      digUserCount(u, 'normal_followers_count'),
    );
    const followingNum = pickFirstNumOrNull(
      leg.friends_count,
      leg.following_count,
      u.relationship_counts?.following,
      u.friends_count,
      u.following_count,
      digUserCount(u, 'friends_count'),
      digUserCount(u, 'following_count'),
    );
    const statsLoaded = followersNum !== null || followingNum !== null;
    const bio = decodeHtmlEntities(leg.description || u.profile_bio?.description || u.description || '');
    const banner = u.banner?.image_url || u.profile_banner?.image_url || u.profile_banner_url || leg.profile_banner_url || u.legacy?.profile_banner_url || '';
    return {
      id: u.rest_id || leg.id_str || '',
      screenName: usrCore.screen_name || leg.screen_name || '',
      name: usrCore.name || leg.name || '',
      bio,
      avatar: (u.avatar?.image_url || leg.profile_image_url_https || '').replace('_normal', '_400x400'),
      banner,
      followers: followersNum ?? 0,
      followingCount: followingNum ?? 0,
      statsLoaded,
      protected: Boolean(u.privacy?.protected ?? leg.protected),
      following: Boolean(rel.following ?? leg.following),
      followedBy: Boolean(rel.followed_by ?? leg.followed_by),
      followRequestSent: Boolean(rel.follow_request_sent ?? leg.follow_request_sent),
      blocking: Boolean(rel.blocking ?? leg.blocking),
      blockedBy: Boolean(rel.blocked_by ?? leg.blocked_by),
      muting: Boolean(rel.muting ?? leg.muting),
      blueVerified: Boolean(u.verification?.is_blue_verified ?? u.is_blue_verified ?? leg.is_blue_verified),
      verifiedType: u.verification?.verified_type || leg.verified_type || null,
      profileImageShape: u.profile_image_shape || 'Circle',
      affiliateBadge: u.identity_profile_labels_highlighted_label?.label?.badge?.url || u.affiliates_highlighted_label?.label?.badge?.url || '',
      affiliateName: u.identity_profile_labels_highlighted_label?.label?.description || u.affiliates_highlighted_label?.label?.description || '',
    };
  }

  const tweetCache = new Map();
  let prewarmRecord = null;

  async function relatedVideos(seedId, seedHandle = '', cursor = null) {
    const vars = {
      pinned_tweet_id: String(seedId || ''),
      page_name: seedHandle ? String(seedHandle).replace(/^@/, '') : '',
      ...(cursor ? { cursor } : {}),
    };
    const json = await gql('ImmersiveMedia', vars);
    return extractTimelineFeed(json);
  }

  async function videoMixer() {
    if (prewarmRecord && Date.now() - prewarmRecord.ts < TTL_PREWARM_MS && prewarmRecord.mixer) {
      const cached = prewarmRecord.mixer;
      prewarmRecord.mixer = null;
      return cached;
    }
    const json = await gql('MediaTabVideoMixer', {});
    return extractTimelineFeed(json);
  }

  async function homeVideos(cursor, seenTweetIds = []) {
    const seenList = (seenTweetIds || []).map(String).filter(Boolean);
    if (!cursor && !seenList.length && prewarmRecord && Date.now() - prewarmRecord.ts < TTL_PREWARM_MS && prewarmRecord.home) {
      const cached = prewarmRecord.home;
      prewarmRecord.home = null;
      return cached;
    }
    const vars = {
      count: 40,
      includePromotedContent: true,
      withCommunity: true,
      ...(cursor ? { cursor } : {}),
      ...(seenList.length ? { seenTweetIds: seenList } : {}),
    };
    const json = await gql('HomeTimeline', vars, seenList.length ? { method: 'POST' } : {});
    return extractTimelineFeed(json);
  }

  function mapLiveBroadcast(b) {
    if (!b || b.state !== 'Running') return null;
    const broadcastId = String(b.rest_id || b.broadcast_id || '').trim();
    const mediaKey = String(b.media_key || '').trim();
    if (!broadcastId || !mediaKey) return null;
    const ur = b.user_results?.result || null;
    const user = ur ? extractUserSummary({ core: { user_results: { result: ur } }, legacy: {} }) : {
      id: '',
      name: 'Creator',
      screenName: '',
      avatar: '',
      bio: '',
      location: '',
      banner: '',
      followers: 0,
      followingCount: 0,
      statsLoaded: false,
      protected: false,
      following: false,
      followedBy: false,
      blueVerified: false,
      verifiedType: null,
      affiliateBadge: '',
    };
    const tweetId = String(
      b.tweet_results?.rest_id ||
      b.tweet_results?.result?.rest_id ||
      b.tweet_results?.result?.tweet?.rest_id ||
      ''
    ).trim();
    const width = Number(b.width || 1280) || 1280;
    const height = Number(b.height || 720) || 720;
    const watching = Number(b.total_watching || 0) || 0;
    const watched = Number(b.total_watched || 0) || 0;
    const parseStartMs = (val) => {
      if (val == null || val === '') return 0;
      const n = Number(val);
      if (Number.isFinite(n) && n > 0) return n < 1e12 ? n * 1000 : n;
      const t = Date.parse(String(val));
      return Number.isFinite(t) && t > 0 ? t : 0;
    };
    const startedAtMs = parseStartMs(b.start_ms ?? b.start_time ?? b.started_at ?? b.start ?? b.created_at ?? b.tweet_results?.result?.legacy?.created_at ?? b.tweet_results?.result?.tweet?.legacy?.created_at);
    const text = decodeHtmlEntities(String(b.status || '')).trim();
    return {
      ...user,
      user,
      id: tweetId || ('live:' + broadcastId),
      broadcastId,
      _liveMeta: { broadcastId },
      tweetId,
      isLive: true,
      liveState: 'Running',
      mediaKey,
      watching,
      watched,
      startedAtMs,
      language: String(b.language || b.lang || b.tweet_results?.result?.legacy?.lang || b.tweet_results?.result?.tweet?.legacy?.lang || '').toLowerCase(),
      userId: user.id || ur?.rest_id || '',
      text,
      video: {
        src: '',
        url: '',
        poster: b.image_url || '',
        mediaKey,
        width,
        height,
        aspect: [width, height],
        isLive: true,
        variants: [],
      },
      sensitive: false,
      favorited: false,
      bookmarked: false,
      retweeted: false,
      createdAt: '',
      views: watching || watched || null,
      likes: 0,
      replies: 0,
      retweets: 0,
      quotes: 0,
      segments: tokenizeRichText(text, {}, new Set()),
      madeWithAi: false,
    };
  }

  async function liveBroadcasts({ categoryId = null, limit = 100 } = {}) {
    const json = await gql('ExploreLiveBroadcastGrid', {
      limit: Number(limit) || 100,
      ...(categoryId ? { categoryId: String(categoryId) } : {}),
    });
    const raw = json?.data?.get_live_feed_gql?.broadcasts || [];
    const items = [];
    for (const b of raw) {
      if (!b || b.state !== 'Running') continue;
      const mapped = mapLiveBroadcast(b);
      if (mapped) items.push(mapped);
    }
    return { items, total: raw.length };
  }

  async function liveCategories() {
    const json = await gql('ExploreLiveCategories', {});
    const cats = json?.data?.list_live_categories_gql?.categories || [];
    return cats.filter((c) => c && c.category_id && Number(c.live_broadcasts) > 0);
  }

  function mapLiveTweetToBroadcast(raw, origin = 'search') {
    const tweet = unwrapTweet(raw);
    if (!tweet) return null;
    const leg = tweet.legacy || {};
    const tweetId = String(tweet.rest_id || leg.id_str || '').trim();
    const card = tweet.card?.legacy || tweet.card || null;
    const bvList = Array.isArray(card?.binding_values) ? card.binding_values : [];
    const bv = {};
    for (const entry of bvList) {
      if (!entry?.key) continue;
      const val = entry.value || {};
      bv[entry.key] = val.string_value ?? val.boolean_value ?? val.image_value?.url ?? '';
    }
    const cardState = String(bv.broadcast_state || bv.state || '').toUpperCase();
    if (cardState && cardState !== 'RUNNING' && cardState !== 'LIVE') return null;

    let broadcastId = String(bv.broadcast_id || bv.id || '').trim();
    let mediaKey = String(bv.broadcast_media_key || bv.media_key || '').trim();
    if (!broadcastId && bv.broadcast_url) {
      const m = String(bv.broadcast_url).match(/\/i\/broadcasts\/([A-Za-z0-9]+)/);
      if (m) broadcastId = m[1];
    }
    if (!broadcastId) {
      const urls = leg.entities?.urls || [];
      for (const u of urls) {
        const m = String(u?.expanded_url || u?.url || '').match(/\/i\/broadcasts\/([A-Za-z0-9]+)/);
        if (m) { broadcastId = m[1]; break; }
      }
    }
    const mediaList = leg.extended_entities?.media || leg.entities?.media || [];
    for (const m of mediaList) {
      const mk = String(m?.media_key || '');
      if (!mediaKey && (mk.startsWith('28_') || mk.startsWith('13_') || m?.type === 'live_video')) {
        mediaKey = mk;
      }
    }
    if (!broadcastId && !mediaKey) return null;
    if (!broadcastId) broadcastId = mediaKey;
    const user = extractUserSummary(tweet);
    const title = decodeHtmlEntities(String(bv.broadcast_title || leg.full_text || '')).trim();
    const poster = String(bv.broadcast_thumbnail_x_large || bv.broadcast_thumbnail_original || bv.broadcast_thumbnail_large || bv.broadcast_thumbnail || bv.thumbnail_image_large || mediaList[0]?.media_url_https || '').trim();
    const watching = Number(bv.broadcast_total_watching || bv.total_watching || 0) || 0;
    const startedAtMs = Date.parse(String(leg.created_at || '')) || 0;
    const lang = String(leg.lang || bv.broadcast_language || '').toLowerCase();
    const width = Number(bv.broadcast_width || 1280) || 1280;
    const height = Number(bv.broadcast_height || 720) || 720;
    if (origin === 'follows') user.following = true;
    return {
      ...user,
      user,
      following: Boolean(user.following || origin === 'follows'),
      id: tweetId || ('live:' + broadcastId),
      broadcastId,
      _liveMeta: { broadcastId },
      _liveOrigin: origin,
      tweetId,
      isLive: true,
      liveState: 'Running',
      mediaKey,
      watching,
      watched: 0,
      startedAtMs,
      language: lang,
      userId: user.id || '',
      text: title,
      video: {
        src: '',
        url: '',
        poster,
        mediaKey,
        width,
        height,
        aspect: [width, height],
        isLive: true,
        variants: [],
      },
      sensitive: Boolean(leg.possibly_sensitive),
      favorited: Boolean(leg.favorited),
      bookmarked: Boolean(leg.bookmarked),
      retweeted: Boolean(leg.retweeted),
      createdAt: String(leg.created_at || ''),
      views: Number(tweet.views?.count || watching || 0) || null,
      likes: Number(leg.favorite_count || 0) || 0,
      replies: Number(leg.reply_count || 0) || 0,
      retweets: Number(leg.retweet_count || 0) || 0,
      quotes: Number(leg.quote_count || 0) || 0,
      segments: tokenizeRichText(title, leg.entities || {}, new Set()),
      madeWithAi: isAiLabeled(tweet),
    };
  }

  function extractLiveTweetsFromTimeline(json, origin = 'search') {
    const instructions = locateInstructions(json) || [];
    const items = [];
    let cursor = null;
    const pushTweet = (res) => {
      const mapped = mapLiveTweetToBroadcast(res, origin);
      if (mapped) items.push(mapped);
    };
    for (const inst of instructions) {
      const entries = inst.entries || (inst.entry ? [inst.entry] : []);
      for (const entry of entries) {
        const c = entry?.content || {};
        if (c.cursorType === 'Bottom' || c.cursor_type === 'Bottom') { cursor = c.value || cursor; continue; }
        pushTweet(c.itemContent?.tweet_results?.result || c.item_content?.tweet_results?.result);
        for (const sub of c.items || []) {
          const ic = sub?.item?.itemContent || sub?.item?.item_content || sub?.itemContent;
          pushTweet(ic?.tweet_results?.result);
        }
      }
    }
    return { items, cursor };
  }

  async function homeLiveBroadcasts() {
    try {
      const json = await gql('HomeTimeline', { count: 40, includePromotedContent: false, withCommunity: true });
      return extractLiveTweetsFromTimeline(json, 'home');
    } catch {
      return { items: [], cursor: null };
    }
  }

  async function liveSearchBroadcasts({ lang = 'en', product = 'Top', cursor = null, followsOnly = false } = {}) {
    const cleanLang = String(lang || 'en').slice(0, 2).toLowerCase().replace(/[^a-z]/g, '') || 'en';
    const rawQuery = followsOnly
      ? 'url:"x.com/i/broadcasts" filter:follows'
      : ('url:"x.com/i/broadcasts" lang:' + cleanLang);
    const vars = {
      rawQuery,
      count: 40,
      querySource: 'typed_query',
      product: product === 'Latest' ? 'Latest' : 'Top',
      ...(cursor ? { cursor } : {}),
    };
    let json;
    try {
      json = await gql('SearchTimeline', vars);
    } catch (e) {
      if (e?.status === 401 || e?.status === 403 || e?.status === 429) return { items: [], cursor: null };
      try { json = await gql('SearchTimeline', vars, { method: 'GET' }); } catch { return { items: [], cursor: null }; }
    }
    return extractLiveTweetsFromTimeline(json, followsOnly ? 'follows' : 'search');
  }

  async function liveStreamStatus(mediaKey) {
    if (!mediaKey) return { hlsUrl: '', status: '', streamType: '', ended: true, chatToken: '', sessionId: '', shareUrl: '', chatPermissionType: '' };
    const path = '/i/api/1.1/live_video_stream/status/' + encodeURIComponent(String(mediaKey))
      + '?client=web&cookie_set_host=x.com&use_syndication_guest_id=false';
    const json = await signedGet(path);
    const src = json?.source || {};
    const hlsUrl = String(src.noRedirectPlaybackUrl || src.location || '').trim();
    const status = String(src.status || '');
    const streamType = String(src.streamType || '');
    const ended = Boolean(!hlsUrl || (status && !/LIVE/i.test(status)));
    const chatToken = String(json?.chatToken || json?.chat_token || '').trim();
    const sessionId = String(json?.sessionId || json?.session_id || '').trim();
    const shareUrl = String(json?.shareUrl || json?.share_url || '').trim();
    const chatPermissionType = String(json?.chatPermissionType || json?.chat_permission_type || '').trim();
    return { hlsUrl, status, streamType, ended, chatToken, sessionId, shareUrl, chatPermissionType, raw: json };
  }

  async function pscpJsonFetch(url, body) {
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body || {}),
      });
      if (resp.ok) return await resp.json();
    } catch { /* fall through to extension background proxy */ }
    if (globalThis.chrome?.runtime?.sendMessage) {
      const res = await new Promise((resolve) => {
        try {
          globalThis.chrome.runtime.sendMessage({ type: 'xc-pscp-fetch', url, method: 'POST', body: body || {} }, (r) => resolve(r || null));
        } catch { resolve(null); }
      });
      if (res?.ok && res.data) return res.data;
    }
    return null;
  }

  function parseLiveChatFrame(rawMsg) {
    if (!rawMsg || typeof rawMsg !== 'object') return null;
    if (rawMsg.kind !== undefined && Number(rawMsg.kind) !== 1) return null;
    let payload = rawMsg.payload;
    if (typeof payload === 'string') {
      try { payload = JSON.parse(payload); } catch { return null; }
    }
    if (!payload || typeof payload !== 'object') return null;
    let inner = payload.body;
    if (typeof inner === 'string') {
      try { inner = JSON.parse(inner); } catch { inner = null; }
    }
    if (!inner || typeof inner !== 'object') return null;
    // Periscope Chatman type 1 = user chat message (2 = heart, 3 = join, etc.)
    const msgType = Number(inner.type);
    if (Number.isFinite(msgType) && msgType !== 1) return null;
    const text = decodeHtmlEntities(String(inner.body || '')).trim();
    if (!text) return null;
    const sender = payload.sender && typeof payload.sender === 'object' ? payload.sender : {};
    const name = String(inner.displayName || sender.display_name || inner.username || sender.username || 'Viewer').trim();
    const screenName = String(inner.username || sender.username || '').replace(/^@/, '').trim();
    const avatar = String(inner.profileImageURL || sender.profile_image_url || '').trim();
    const verified = Boolean(sender.verified || inner.verified);
    const rawTs = Number(payload.timestamp || inner.timestamp || 0);
    let tsMs = Date.now();
    if (rawTs > 1e16) tsMs = Math.floor(rawTs / 1e6); // nanoseconds
    else if (rawTs > 1e12) tsMs = rawTs; // milliseconds
    else if (rawTs > 1e9) tsMs = rawTs * 1000; // seconds
    const id = String(inner.uuid || payload.uuid || (tsMs + ':' + screenName + ':' + text.slice(0, 24)));
    return {
      id,
      text,
      timestamp: tsMs,
      user: {
        id: String(sender.twitter_id || sender.user_id || ''),
        name,
        screenName,
        avatar,
        blueVerified: verified,
        verifiedType: verified ? 'Blue' : null,
      },
    };
  }

  async function accessLiveChat(chatToken) {
    const tok = String(chatToken || '').trim();
    if (!tok) return null;
    const data = await pscpJsonFetch('https://proxsee.pscp.tv/api/v2/accessChatPublic', { chat_token: tok });
    if (!data || !data.access_token || !data.endpoint) return null;
    return {
      accessToken: String(data.access_token),
      endpoint: String(data.endpoint).replace(/\/+$/, ''),
      roomId: String(data.room_id || ''),
      readOnly: Boolean(data.read_only),
      participantIndex: Number(data.participant_index || 0),
      raw: data,
    };
  }

  async function liveChatHistory({ endpoint, accessToken, cursor = '', limit = 50, since = 0 } = {}) {
    if (!endpoint || !accessToken) return { messages: [], cursor: '' };
    const url = String(endpoint).replace(/\/+$/, '') + '/chatapi/v1/history';
    const data = await pscpJsonFetch(url, {
      access_token: accessToken,
      cursor: String(cursor || ''),
      limit: Number(limit) || 50,
      since: Number(since) || 0,
      quick_get: true,
    });
    const rawList = Array.isArray(data?.messages) ? data.messages : [];
    const messages = [];
    for (const m of rawList) {
      const parsed = parseLiveChatFrame(m);
      if (parsed) messages.push(parsed);
    }
    return { messages, cursor: String(data?.cursor || '') };
  }

  // ---- v1.4.59b: native X Live Chat over https://api.x.com/live-chat (NDJSON stream) ----
  const X_LIVE_CHAT_URL = 'https://api.x.com/live-chat';

  function liveChatTsToMs(ts) {
    const s = String(ts ?? '').trim();
    if (!s) return Date.now();
    if (/^\d+$/.test(s)) {
      // X returns nanosecond decimal strings (e.g. 19 digits); also tolerate us / ms / s.
      if (s.length >= 18) return Math.floor(Number(s) / 1e6);
      if (s.length >= 15) return Math.floor(Number(s) / 1e3);
      if (s.length >= 12) return Number(s);
      if (s.length >= 9) return Number(s) * 1000;
      return Date.now();
    }
    const parsed = Date.parse(s);
    return Number.isFinite(parsed) ? parsed : Date.now();
  }

  function liveChatUserFromInfo(ui, fallbackId = '') {
    const info = ui && typeof ui === 'object' ? ui : {};
    const blue = Boolean(info.isBlueVerified);
    const vt = String(info.verifiedType || '').trim();
    return {
      id: String(info.userId || info.id || fallbackId || ''),
      name: String(info.displayName || info.username || 'Viewer').trim(),
      screenName: String(info.username || '').replace(/^@/, '').trim(),
      avatar: String(info.profileImageUrl || '').trim(),
      blueVerified: blue || Boolean(vt && vt !== 'None'),
      verifiedType: vt && vt !== 'None' ? vt : (blue ? 'Blue' : null),
    };
  }

  function parseXLiveChatLine(obj) {
    if (!obj || typeof obj !== 'object') return null;
    // Some frames may wrap the payload; unwrap one level if needed.
    if (obj.message === undefined && obj.data && typeof obj.data === 'object') obj = obj.data;
    const text = decodeHtmlEntities(String(obj.message ?? '')).trim();
    if (!text) return null; // control-only / empty lines
    if (!obj.userInfo || typeof obj.userInfo !== 'object') return null;
    const ts = String(obj.ts ?? '').trim();
    const userId = String(obj.userId ?? obj.userInfo.userId ?? '').trim();
    let replyTo = null;
    if (obj.reply && typeof obj.reply === 'object') {
      const ru = obj.reply.userInfo && typeof obj.reply.userInfo === 'object' ? obj.reply.userInfo : {};
      const handle = String(ru.username || obj.reply.username || '').replace(/^@/, '').trim();
      const rname = String(ru.displayName || obj.reply.displayName || '').trim();
      const rmsg = decodeHtmlEntities(String(obj.reply.message ?? obj.reply.text ?? '')).trim();
      const rts = String(obj.reply.ts ?? '').trim();
      const ruid = String(obj.reply.userId ?? ru.userId ?? '').trim();
      if (handle || rname || rmsg) {
        replyTo = { screenName: handle, name: rname || handle, message: rmsg, ts: rts, userId: ruid };
      }
    }
    return {
      id: ts + '\u0001' + userId + '\u0001' + text,
      ts,
      text,
      timestamp: liveChatTsToMs(ts),
      isBackfill: Boolean(obj.isBackfill),
      isModerator: Boolean(obj.isModerator),
      replyTo,
      user: liveChatUserFromInfo(obj.userInfo, userId),
    };
  }

  function parseNdjsonText(text) {
    const out = [];
    for (const line of String(text || '').split(/\r?\n/)) {
      const t = line.trim();
      if (!t) continue;
      try {
        const parsed = parseXLiveChatLine(JSON.parse(t));
        if (parsed) out.push(parsed);
      } catch { /* skip malformed line */ }
    }
    return out;
  }

  async function xLiveChatHeaders(method) {
    const headers = await buildHeaders(method, '/live-chat', { accept: 'application/x-ndjson, application/json, */*' });
    return headers;
  }

  const LIVE_CHAT_REPLAY_TTL_MS = 45000;
  const liveChatReplayCache = new Map();
  const liveChatReplayInFlight = new Map();

  function getCachedLiveChatReplay(broadcastId) {
    const bid = String(broadcastId || '').trim();
    if (!bid) return null;
    const entry = liveChatReplayCache.get(bid);
    if (!entry) return null;
    if (Date.now() - entry.ts > LIVE_CHAT_REPLAY_TTL_MS) {
      liveChatReplayCache.delete(bid);
      return null;
    }
    return entry.messages;
  }

  function storeLiveChatReplay(broadcastId, messages) {
    const bid = String(broadcastId || '').trim();
    if (!bid || !Array.isArray(messages)) return;
    liveChatReplayCache.set(bid, { messages, ts: Date.now() });
    if (liveChatReplayCache.size > 30) {
      const oldest = liveChatReplayCache.keys().next().value;
      if (oldest) liveChatReplayCache.delete(oldest);
    }
  }

  async function fetchXLiveChatReplay(broadcastId, signal) {
    const bid = String(broadcastId || '').trim();
    if (!bid) return { ok: false, status: 400, messages: [] };
    const url = X_LIVE_CHAT_URL + '?broadcastId=' + encodeURIComponent(bid) + '&replay=1';
    const headers = await xLiveChatHeaders('GET');
    const resp = await fetch(url, { method: 'GET', headers, credentials: 'include', signal });
    if (!resp.ok) return { ok: false, status: resp.status, messages: [] };
    const text = await resp.text();
    const messages = parseNdjsonText(text);
    storeLiveChatReplay(bid, messages);
    return { ok: true, status: resp.status, messages };
  }

  function prefetchLiveChatReplay(broadcastId) {
    const bid = String(broadcastId || '').trim();
    if (!bid) return Promise.resolve(null);
    const cached = getCachedLiveChatReplay(bid);
    if (cached) return Promise.resolve(cached);
    if (liveChatReplayInFlight.has(bid)) return liveChatReplayInFlight.get(bid);
    const p = fetchXLiveChatReplay(bid)
      .then((res) => (res?.ok ? res.messages : null))
      .catch(() => null)
      .finally(() => { liveChatReplayInFlight.delete(bid); });
    liveChatReplayInFlight.set(bid, p);
    return p;
  }

  async function sendLiveChatMessage({ broadcastId = '', message = '', reply = null } = {}) {
    const bid = String(broadcastId || '').trim();
    const text = String(message || '').trim().slice(0, 140);
    if (!bid || !text) return { ok: false, reason: 'invalid' };
    const payload = { broadcastId: bid, message: text };
    if (reply && typeof reply === 'object') {
      payload.reply = {
        ...(reply.ts ? { ts: String(reply.ts) } : {}),
        ...(reply.userId ? { userId: String(reply.userId) } : {}),
        ...(reply.message ? { message: String(reply.message) } : {}),
        userInfo: {
          ...(reply.userId ? { userId: String(reply.userId) } : {}),
          ...(reply.displayName ? { displayName: String(reply.displayName) } : {}),
          ...(reply.username ? { username: String(reply.username).replace(/^@/, '') } : {}),
        },
      };
    }
    // Primary: native web endpoint. Fallback: documented POST /2/broadcasts/:id/chat.
    try {
      const headers = await buildHeaders('POST', '/live-chat', { 'content-type': 'application/json' });
      const resp = await fetch(X_LIVE_CHAT_URL, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      if (resp.ok) return { ok: true };
      if (resp.status === 401 || resp.status === 403) return { ok: false, reason: 'read-only', status: resp.status };
      if (resp.status !== 404 && resp.status !== 405) return { ok: false, reason: 'failed', status: resp.status };
    } catch { /* try fallback */ }
    try {
      const path = '/2/broadcasts/' + encodeURIComponent(bid) + '/chat';
      const headers = await buildHeaders('POST', path, { 'content-type': 'application/json' });
      const resp = await fetch('https://api.x.com' + path, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({ text }),
      });
      if (resp.ok) return { ok: true };
      if (resp.status === 401 || resp.status === 403) return { ok: false, reason: 'read-only', status: resp.status };
      return { ok: false, reason: 'failed', status: resp.status };
    } catch {
      return { ok: false, reason: 'disconnected' };
    }
  }

  function connectLiveChat({ chatToken = '', mediaKey = '', broadcastId = '', shareUrl = '', onHistory, onMessage, onStatus } = {}) {
    let closed = false;
    let controller = null;
    let reconnectTimer = 0;
    let lastTs = '';
    let connectedOnce = false;
    const sessionId = String((Math.floor(Math.random() * 0x100000000)) >>> 0);
    const seenIds = new Set();
    let replayDelivered = false;
    let bid = String(broadcastId || '').trim();
    if (!bid) {
      const m = String(shareUrl || '').match(/\/i\/broadcasts\/([A-Za-z0-9]+)/);
      if (m) bid = m[1];
    }

    const remember = (m) => {
      if (!m || !m.id || seenIds.has(m.id)) return false;
      seenIds.add(m.id);
      if (seenIds.size > 2000) {
        const first = seenIds.values().next().value;
        if (first) seenIds.delete(first);
      }
      if (m.ts) lastTs = m.ts;
      return true;
    };

    const scheduleReconnect = (delayMs) => {
      if (closed || reconnectTimer) return;
      onStatus?.('reconnecting');
      reconnectTimer = setTimeout(() => {
        reconnectTimer = 0;
        openStream();
      }, delayMs);
    };
    const slowDelay = () => 5000 + Math.floor(Math.random() * 25000);

    const handleLine = (line, backfillBatch) => {
      const t = String(line || '').trim();
      if (!t) return;
      let obj = null;
      try { obj = JSON.parse(t); } catch { return; }
      const m = parseXLiveChatLine(obj);
      if (!m) return;
      if (!remember(m)) return;
      if (backfillBatch) backfillBatch.push(m);
      else onMessage?.(m);
    };

    async function openStream() {
      if (closed || !bid) return;
      controller = typeof AbortController === 'function' ? new AbortController() : null;
      const myController = controller;
      const params = new URLSearchParams({ broadcastId: bid, sessionId });
      if (lastTs && connectedOnce) params.set('cursor', lastTs);
      let resp;
      try {
        const headers = await xLiveChatHeaders('GET');
        if (closed) return;
        resp = await fetch(X_LIVE_CHAT_URL + '?' + params.toString(), {
          method: 'GET',
          headers,
          credentials: 'include',
          signal: myController?.signal,
        });
      } catch {
        if (closed) return;
        scheduleReconnect(slowDelay());
        return;
      }
      if (closed) { try { myController?.abort(); } catch { /* ignore */ } return; }
      const status = resp.status;
      if (status === 401 || status === 403 || status === 404) {
        onStatus?.('unavailable');
        return;
      }
      if (status === 503) { scheduleReconnect(1000); return; }
      if (status === 429 || !resp.ok) { scheduleReconnect(slowDelay()); return; }

      connectedOnce = true;
      onStatus?.('connected');
      // Buffer backfill lines that arrive on the live stream so they render as history (in order).
      let backfillBatch = [];
      let backfillFlushed = false;
      // Replay history may already be rendered; then stream backfill lines are appended (deduped) instead of replacing it.
      let historyDelivered = replayDelivered;
      const flushBackfill = () => {
        if (backfillFlushed) return;
        backfillFlushed = true;
        const batch = backfillBatch.splice(0);
        if (!batch.length) return;
        if (historyDelivered) batch.forEach((m) => onMessage?.(m));
        else { historyDelivered = true; onHistory?.(batch); }
      };
      const backfillTimer = setTimeout(flushBackfill, 250);

      try {
        if (resp.body && typeof resp.body.getReader === 'function') {
          const reader = resp.body.getReader();
          const decoder = new TextDecoder();
          let buf = '';
          for (;;) {
            const { value, done } = await reader.read();
            if (closed) { try { reader.cancel(); } catch { /* ignore */ } break; }
            if (value) buf += decoder.decode(value, { stream: true });
            let idx;
            while ((idx = buf.indexOf('\n')) >= 0) {
              const line = buf.slice(0, idx);
              buf = buf.slice(idx + 1);
              let isBf = false;
              try { isBf = Boolean(JSON.parse(line.trim() || 'null')?.isBackfill); } catch { /* ignore */ }
              if (!isBf) flushBackfill();
              handleLine(line, (!backfillFlushed && isBf) ? backfillBatch : null);
            }
            if (done) {
              buf += decoder.decode();
              if (buf.trim()) handleLine(buf, null);
              break;
            }
          }
        } else {
          const text = await resp.text();
          for (const line of String(text || '').split(/\r?\n/)) handleLine(line, null);
        }
      } catch { /* network drop or abort */ }
      clearTimeout(backfillTimer);
      flushBackfill();
      if (closed) return;
      // Stream ended by the server: reconnect (with cursor) after a short pause.
      scheduleReconnect(2000);
    }

    // Synchronous 0ms fast-path when replay history was pre-fetched for this broadcast.
    const cachedReplay = bid ? getCachedLiveChatReplay(bid) : null;
    if (cachedReplay && cachedReplay.length) {
      const fresh = [];
      for (const m of cachedReplay) if (remember(m)) fresh.push(m);
      if (fresh.length) {
        replayDelivered = true;
        onHistory?.(fresh);
      }
      onStatus?.('connected');
    }

    (async () => {
      if (!replayDelivered) onStatus?.('connecting');
      if (!bid && mediaKey) {
        try {
          const st = await liveStreamStatus(mediaKey);
          const m = String(st?.shareUrl || '').match(/\/i\/broadcasts\/([A-Za-z0-9]+)/);
          if (m) bid = m[1];
        } catch { /* ignore */ }
      }
      if (closed) return;
      if (!bid) {
        onStatus?.('unavailable');
        return;
      }
      // Open the live NDJSON stream immediately in parallel with replay backfill — never block stream startup!
      openStream();
      if (!replayDelivered) {
        try {
          const inFlight = liveChatReplayInFlight.get(bid);
          const hist = inFlight
            ? { ok: true, status: 200, messages: (await inFlight) || [] }
            : await fetchXLiveChatReplay(bid);
          if (closed) return;
          if (!hist.ok && hist.status === 404 && !connectedOnce) {
            onStatus?.('unavailable');
            return;
          }
          const fresh = [];
          for (const m of hist.messages || []) if (remember(m)) fresh.push(m);
          if (fresh.length) {
            replayDelivered = true;
            onHistory?.(fresh);
          }
        } catch { /* live stream already running */ }
      }
    })();

    return {
      close() {
        closed = true;
        clearTimeout(reconnectTimer);
        reconnectTimer = 0;
        if (controller) {
          try { controller.abort(); } catch { /* ignore */ }
          controller = null;
        }
      },
      send(text, opts = {}) {
        const body = String(text || '').trim();
        if (!body || closed || !bid) return Promise.resolve({ ok: false, reason: closed ? 'closed' : 'disconnected' });
        return sendLiveChatMessage({ broadcastId: bid, message: body, reply: opts?.reply || null });
      },
      getBroadcastId() { return bid; },
      getRoomInfo() { return { broadcastId: bid, sessionId }; },
    };
  }

  async function broadcastInfo(broadcastId) {
    if (!broadcastId) return null;
    const json = await gql('BroadcastQuery', { broadcastId: String(broadcastId), withPage: true });
    const bb = json?.data?.broadcast_by_rest_id || null;
    if (!bb) return null;
    const tweetNode = bb.tweet_results?.result || bb.page?.tweet_results?.result || null;
    const unwrapped = tweetNode ? unwrapTweet(tweetNode) : null;
    const tweetId = String(
      bb.tweet_results?.rest_id ||
      unwrapped?.rest_id ||
      unwrapped?.legacy?.id_str ||
      ''
    ).trim();
    const post = unwrapped ? mapPostRecord(unwrapped) : null;
    return {
      broadcastId: String(bb.rest_id || bb.broadcast_id || broadcastId),
      state: String(bb.state || ''),
      isRunning: bb.state === 'Running',
      mediaKey: String(bb.media_key || ''),
      watching: Number(bb.total_watching || 0) || 0,
      watched: Number(bb.total_watched || 0) || 0,
      startedAtMs: (() => {
        const val = bb.start_ms ?? bb.start_time ?? bb.started_at ?? bb.start ?? bb.created_at ?? unwrapped?.legacy?.created_at ?? post?.createdAt;
        if (val == null || val === '') return 0;
        const n = Number(val);
        if (Number.isFinite(n) && n > 0) return n < 1e12 ? n * 1000 : n;
        const t = Date.parse(String(val));
        return Number.isFinite(t) && t > 0 ? t : 0;
      })(),
      tweetId,
      post,
      raw: bb,
    };
  }

  function prewarmFeed() {
    if (prewarmRecord && Date.now() - prewarmRecord.ts < TTL_PREWARM_MS) return;
    prewarmRecord = { ts: Date.now(), mixer: null, home: null };
    Promise.all([
      gql('MediaTabVideoMixer', {}).then(extractTimelineFeed).then((r) => { prewarmRecord.mixer = r; }).catch(() => {}),
      gql('HomeTimeline', { count: 40, includePromotedContent: true, withCommunity: true }).then(extractTimelineFeed).then((r) => { prewarmRecord.home = r; }).catch(() => {}),
    ]);
  }

  async function tweet(id) {
    const key = String(id || '');
    if (!key) return null;
    const hit = tweetCache.get(key);
    if (hit && Date.now() - hit.ts < TTL_TWEET_MS) return hit.value;
    const json = await gql('TweetResultByRestId', {
      tweetId: key,
      withCommunity: false,
      includePromotedContent: false,
      withVoice: false,
    });
    const raw =
      json?.data?.tweetResult?.result ||
      json?.data?.tweet_result_by_rest_id?.result ||
      json?.data?.tweet_result?.result;
    const item = mapVideoItem(raw);
    if (item) tweetCache.set(key, { ts: Date.now(), value: item });
    return item;
  }

  async function replies(id, cursor = null, rankingMode = 'Relevance') {
    const vars = {
      focalTweetId: String(id),
      rankingMode: RANKING_MODES.includes(rankingMode) ? rankingMode : 'Relevance',
      withV2Timeline: true,
      with_rux_injections: false,
      includePromotedContent: true,
      withVoice: true,
      withCommunity: true,
      withBirdwatchNotes: true,
      withQuickPromoteEligibilityTweetFields: true,
      ...(cursor ? { cursor } : {}),
    };
    const json = await gql('TweetDetail', vars);
    return extractReplyThread(json, id);
  }

  async function quotes(id, cursor = null) {
    const vars = {
      rawQuery: 'quoted_tweet_id:' + String(id),
      count: 20,
      querySource: 'tdqt',
      product: 'Top',
      ...(cursor ? { cursor } : {}),
    };
    let json;
    try {
      json = await gql('SearchTimeline', vars);
    } catch (e) {
      if (e?.status === 401 || e?.status === 403 || e?.status === 429) throw e;
      json = await gql('SearchTimeline', vars, { method: 'GET' });
    }
    const instructions = locateInstructions(json) || [];
    const list = [];
    const dedupe = new Set();
    let nextCursor = null;
    const collectTweet = (res) => {
      if (!res) return;
      const p = mapPostRecord(res);
      if (p && p.id && String(p.id) !== String(id) && !dedupe.has(p.id)) {
        dedupe.add(p.id);
        list.push(p);
      }
    };
    for (const inst of instructions) {
      const entries = inst.entries || (inst.entry ? [inst.entry] : []);
      for (const entry of entries) {
        const c = entry?.content || {};
        if (c.cursorType === 'Bottom' || c.cursor_type === 'Bottom') { nextCursor = c.value || nextCursor; continue; }
        collectTweet(c.itemContent?.tweet_results?.result || c.item_content?.tweet_results?.result);
        for (const sub of c.items || []) {
          const ic = sub?.item?.itemContent || sub?.item?.item_content || sub?.itemContent;
          collectTweet(ic?.tweet_results?.result);
        }
      }
    }
    return { items: list, quotes: list, cursor: nextCursor };
  }

  async function createReply(id, text = '', mediaIds = []) {
    const cleanText = String(text ?? '').trim();
    const ids = Array.from(mediaIds || [], String).filter(Boolean);
    if (!cleanText && !ids.length) throw new XApiError('Reply text is empty.', 400);
    const payload = {
      tweet_text: cleanText,
      reply: { in_reply_to_tweet_id: String(id), exclude_reply_user_ids: [] },
      media: { possibly_sensitive: false, media_entities: ids.map((m) => ({ media_id: m, tagged_users: [] })) },
      semantic_annotation_ids: Array.of(),
      dark_request: Boolean(false),
    };
    const json = await gql('CreateTweet', payload);
    const res = json?.data?.create_tweet?.tweet_results?.result || json?.data?.createTweet?.tweet_results?.result;
    return mapReplyRecord(res) || { id: null, text: cleanText || '[GIF]', screenName: '', name: 'You', avatar: '', likes: 0, createdAt: '' };
  }

  async function createQuote(id, text, handle = 'i') {
    const cleanText = String(text ?? '').trim();
    if (!cleanText) throw new XApiError('Quote text is empty.', 400);
    const json = await gql('CreateTweet', {
      tweet_text: cleanText,
      attachment_url: 'https://x.com/' + handle + '/status/' + id,
      dark_request: Boolean(false),
      media: { media_entities: [], possibly_sensitive: false },
      semantic_annotation_ids: Array.of(),
    });
    const res = json?.data?.create_tweet?.tweet_results?.result || json?.data?.createTweet?.tweet_results?.result;
    return mapPostRecord(res) || { id: null, text: cleanText };
  }

  async function knownFollowers(screenName) {
    const handle = String(screenName || '').replace(/^@/, '').toLowerCase();
    const qp = new URLSearchParams({ screen_name: handle, count: '3', with_total_count: 'true', skip_status: '1' });
    const json = await signedGet('/i/api/1.1/friends/following/list.json?' + qp.toString());
    const users = (json?.users || []).map((u) => ({
      id: u.id_str || String(u.id || ''),
      name: u.name || '',
      screenName: u.screen_name || '',
      avatar: u.profile_image_url_https || '',
    }));
    return { total: Number(json?.total_count ?? users.length) || 0, users };
  }

  // v1.4.68: when UserByScreenName is rate-limited (HTTP 429) the profile page HTML that x.com
  // server-renders still embeds the full UserByScreenName result (followers/following, bio, banner).
  // Parse it so profile previews stay complete without spending GraphQL quota.
  const profileHtmlCache = new Map();
  function extractEmbeddedUser(html, handle) {
    const want = String(handle || '').toLowerCase();
    const marker = 'user_result_by_screen_name';
    let from = 0;
    let partial = null;
    while (true) {
      const at = html.indexOf(marker, from);
      if (at < 0) return partial;
      from = at + marker.length;
      // Walk back to the start of the JS string literal that holds this JSON.
      let q = at;
      const unescapedQuote = (i) => {
        if (html[i] !== '"') return false;
        let bs = 0; let k = i - 1;
        while (k >= 0 && html[k] === '\\') { bs++; k--; }
        return bs % 2 === 0;
      };
      while (q > 0 && !unescapedQuote(q)) q--;
      if (!unescapedQuote(q) || html.slice(Math.max(0, q - 7), q).indexOf('value:') < 0) continue;
      let e = at;
      while (e < html.length) {
        if (html[e] === '\\') { e += 2; continue; }
        if (html[e] === '"') break;
        e++;
      }
      try {
        const json = JSON.parse(JSON.parse('"' + html.slice(q + 1, e) + '"'));
        const res = json?.data?.user_result_by_screen_name?.result;
        const sn = String(res?.core?.screen_name || res?.legacy?.screen_name || '').toLowerCase();
        if (res && (!sn || sn === want)) {
          const rich = res.relationship_counts || res.legacy?.followers_count != null;
          if (rich) return json;
          if (!partial) partial = json;
        }
      } catch { /* try next occurrence */ }
    }
  }
  async function userFromProfileHtml(handle) {
    const key = String(handle || '').toLowerCase();
    if (!key) return null;
    let p = profileHtmlCache.get(key);
    if (!p) {
      p = (async () => {
        const resp = await fetch(siteOrigin() + '/' + encodeURIComponent(handle), { credentials: 'include', headers: { accept: 'text/html' } });
        if (!resp.ok) return null;
        const html = await resp.text();
        const json = extractEmbeddedUser(html, handle);
        const u = json ? mapUserProfile(json) : null;
        if (u) u.bannerChecked = true;
        return u;
      })().catch(() => null);
      profileHtmlCache.set(key, p);
      p.then((u) => { if (!u) profileHtmlCache.delete(key); });
      if (profileHtmlCache.size > 300) profileHtmlCache.delete(profileHtmlCache.keys().next().value);
    }
    return p;
  }

  async function userByScreenName(screenName) {
    const handle = String(screenName || '').replace(/^@/, '');
    let user = null;
    try {
      const json = await gql('UserByScreenName', { screen_name: handle, withSafetyModeUserFields: true });
      user = mapUserProfile(json);
    } catch {
      // GraphQL failed (e.g. 429): use the server-rendered profile page instead of the dead users/show.json (404).
      try { user = await userFromProfileHtml(handle); } catch { user = null; }
      if (user?.id) return user;
    }
    if (!user?.id || !user.avatar || !user.banner || !user.statsLoaded || (!user.followers && !user.followingCount)) {
      try {
        let rest = null;
        const qsShow = new URLSearchParams({ screen_name: handle }).toString();
        try {
          rest = await signedGet('/i/api/1.1/users/show.json?' + qsShow);
        } catch {
          const hShow = await buildHeaders('GET', '/1.1/users/show.json');
          const rShow = await fetch(RELAY_HOST + '/1.1/users/show.json?' + qsShow, { method: 'GET', headers: hShow, credentials: 'include' });
          if (rShow.ok) rest = await rShow.json();
        }
        if (rest?.id_str) {
          user = {
            ...(user || {}),
            id: user?.id || rest.id_str,
            screenName: user?.screenName || rest.screen_name || handle,
            name: user?.name || rest.name || handle,
            bio: user?.bio || decodeHtmlEntities(rest.description || ''),
            avatar: user?.avatar || (rest.profile_image_url_https || '').replace('_normal', '_400x400'),
            banner: user?.banner || rest.profile_banner_url || '',
            followers: user?.followers || Number(rest.followers_count || 0),
            followingCount: user?.followingCount || Number(rest.friends_count || 0),
            statsLoaded: Boolean(user?.statsLoaded || rest.followers_count != null || rest.friends_count != null),
            protected: Boolean(user?.protected ?? rest.protected),
            following: user?.following ?? Boolean(rest.following),
            followedBy: user?.followedBy ?? Boolean(rest.followed_by),
          };
        }
      } catch { /* ignore */ }
    }
    if (!user?.statsLoaded || !user.banner) {
      try {
        const h = await userFromProfileHtml(handle);
        if (h?.id) user = { ...(user || {}), ...h, avatar: h.avatar || user?.avatar || '' };
      } catch { /* ignore */ }
    }
    if (user) user.bannerChecked = true;
    return user;
  }

  async function searchGifs(query) {
    const q = String(query || '').trim();
    const endpoint = q
      ? '/i/api/2/foundmedia/search.json?' + new URLSearchParams({ provider: 'giphy', query: q, count: '24' })
      : '/i/api/2/foundmedia/categories.json?provider=giphy';
    const json = await signedGet(endpoint);
    const items = json?.data?.items || json?.data?.groups || [];
    return items.map((it) => {
      const img = it.still_image || it.preview_image || {};
      const vid = it.original_image || it.preview_image || {};
      return {
        id: it.id || it.item_id || '',
        url: vid.url || img.url || '',
        preview: img.url || vid.url || '',
        alt: it.alt_text || it.display_name || '',
        w: Number(vid.width || img.width || 0),
        h: Number(vid.height || img.height || 0),
      };
    }).filter((x) => x.url);
  }

  async function uploadMediaFromUrl(url) {
    const mediaResp = await fetch(url);
    if (!mediaResp.ok) throw new XApiError('Could not fetch media URL', mediaResp.status);
    const blob = await mediaResp.blob();
    const mediaType = blob.type || 'image/gif';
    const uploadUrl = 'https://upload.x.com/i/media/upload.json';
    const initForm = new URLSearchParams({
      command: 'INIT',
      total_bytes: String(blob.size),
      media_type: mediaType,
      media_category: mediaType === 'image/gif' ? 'tweet_gif' : 'tweet_image',
    });
    const initHeaders = await buildHeaders('POST', '/i/media/upload.json', { 'content-type': 'application/x-www-form-urlencoded' });
    const initResp = await fetch(uploadUrl, { method: 'POST', headers: initHeaders, body: initForm, credentials: 'include' });
    if (!initResp.ok) throw new XApiError('Media INIT failed', initResp.status);
    const initData = await initResp.json();
    const mediaId = initData.media_id_string;

    const fd = new FormData();
    fd.append('command', 'APPEND');
    fd.append('media_id', mediaId);
    fd.append('segment_index', '0');
    fd.append('media', blob);
    const appHeaders = await buildHeaders('POST', '/i/media/upload.json');
    const appResp = await fetch(uploadUrl, { method: 'POST', headers: appHeaders, body: fd, credentials: 'include' });
    if (!appResp.ok) throw new XApiError('Media APPEND failed', appResp.status);

    const finForm = new URLSearchParams({ command: 'FINALIZE', media_id: mediaId });
    const finResp = await fetch(uploadUrl, { method: 'POST', headers: initHeaders, body: finForm, credentials: 'include' });
    if (!finResp.ok) throw new XApiError('Media FINALIZE failed', finResp.status);
    return mediaId;
  }

  const setLike = (id, on) =>
    gql(on ? 'FavoriteTweet' : 'UnfavoriteTweet', { tweet_id: String(id) }).finally(() => tweetCache.delete(String(id)));

  const setBookmark = (id, on) =>
    gql(on ? 'CreateBookmark' : 'DeleteBookmark', { tweet_id: String(id) }).finally(() => tweetCache.delete(String(id)));

  const setRetweet = (id, on) =>
    gql(on ? 'CreateRetweet' : 'DeleteRetweet', on ? { tweet_id: String(id), dark_request: false } : { source_tweet_id: String(id), dark_request: false })
      .finally(() => tweetCache.delete(String(id)));

  async function setFollow(target, on) {
    const uid = typeof target === 'object' ? (target.userId || target.id) : String(target || '');
    const handle = typeof target === 'object' ? target.screenName : '';
    const fields = uid ? { user_id: String(uid) } : { screen_name: String(handle).replace(/^@/, '') };
    try {
      return await signedFormPost('/i/api/1.1/friendships/' + (on ? 'create' : 'destroy') + '.json', fields);
    } finally {
      tweetCache.clear();
    }
  }

  async function setMute(userId, on) {
    const id = String(userId || '').trim();
    if (!id) throw new XApiError('Missing user id', 400);
    try {
      return await signedFormPost('/i/api/1.1/mutes/users/' + (on ? 'create' : 'destroy') + '.json', { user_id: id });
    } catch (err) {
      try { return await gql(on ? 'MuteUser' : 'UnmuteUser', { user_id: id }); } catch { throw err; }
    } finally {
      tweetCache.clear();
    }
  }

  async function setBlock(userId, on) {
    const id = String(userId || '').trim();
    if (!id) throw new XApiError('Missing user id', 400);
    try {
      return await signedFormPost('/i/api/1.1/blocks/' + (on ? 'create' : 'destroy') + '.json', { user_id: id });
    } catch (err) {
      try { return await gql(on ? 'BlockUser' : 'UnblockUser', { user_id: id }); } catch { throw err; }
    } finally {
      tweetCache.clear();
    }
  }


  async function dmInbox() {
    const qp = new URLSearchParams({
      include_profile_interstitial_type: '1',
      include_blocking: '1',
      include_blocked_by: '1',
      include_followed_by: '1',
      include_want_retweets: '1',
      include_mute_edge: '1',
      include_can_dm: '1',
      include_groups: 'true',
      include_ext_is_blue_verified: '1',
      include_ext_verified_type: '1',
      include_ext_profile_image_shape: '1',
      cards_platform: 'Web-12',
      include_cards: '1',
      include_ext_alt_text: 'true',
      nsfw_filtering_enabled: 'false',
      filter_low_quality: 'false',
      include_quality: 'all',
      include_ext_business_affiliations_label: '1',
      dm_users: 'true',
    });
    const json = await signedGet('/i/api/1.1/dm/inbox_initial_state.json?' + qp.toString());
    const state = json?.inbox_initial_state || json || {};
    const usersMap = {};
    const rawUsers = state.users || {};
    const userList = Array.isArray(rawUsers) ? rawUsers : Object.entries(rawUsers).map(([k, u]) => ({ ...(u || {}), __key: k }));
    for (const u of userList) {
      if (!u) continue;
      for (const k of [u.__key, u.id_str, u.id]) if (k != null) usersMap[String(k)] = u;
    }
    for (const u of Object.values(usersMap)) {
      if (u) rememberSharePerson(u.id_str || u.id || u.__key, u.name, u.screen_name, xchatPic(u.profile_image_url_https || u.avatar?.image_url || ''));
    }
    const rawConvs = state.conversations || {};
    const convs = Array.isArray(rawConvs)
      ? Object.fromEntries(rawConvs.map((c) => [String(c?.conversation_id || c?.id || ''), c]))
      : rawConvs;
    const me = viewerId();
    const dmPic = (u) => {
      const url = String(u?.profile_image_url_https || u?.avatar?.image_url || u?.profile_image_url || '').trim();
      return url ? url.replace('_normal.', '_200x200.') : '';
    };
    const dmAffiliate = (u) => u?.ext_highlighted_label?.label?.badge?.url
      || u?.identity_profile_labels_highlighted_label?.label?.badge?.url
      || u?.affiliates_highlighted_label?.label?.badge?.url
      || u?.highlighted_label?.label?.badge?.url || '';
    const dmVType = (u) => u?.ext_verified_type || u?.verified_type || (u?.verified && !u?.ext_is_blue_verified ? 'Business' : null);
    const list = [];

    for (const [cid, conv] of Object.entries(convs)) {
      if (!conv || conv.status === 'DELETED') continue;
      const rawParts = conv.participants;
      const partList = Array.isArray(rawParts) ? rawParts
        : (rawParts && typeof rawParts === 'object' ? Object.entries(rawParts).map(([k, v]) => (v && typeof v === 'object') ? { user_id: v.user_id || k, ...v } : { user_id: k }) : []);
      const participants = partList.map((p) => String((p && typeof p === 'object') ? (p.user_id || p.user_id_str || '') : p)).filter(Boolean);
      const others = participants.filter((uid) => uid !== me);
      const isGroup = conv.type === 'GROUP_DM' || others.length > 1;
      const otherUsers = others.map((uid) => usersMap[uid]).filter(Boolean);
      const primary = otherUsers[0] || {};
      const groupHandles = otherUsers.map((u) => (u.screen_name ? '@' + u.screen_name : (u.name || ''))).filter(Boolean);
      let groupSub = 'Group chat';
      if (groupHandles.length === 1) groupSub = groupHandles[0];
      else if (groupHandles.length === 2) groupSub = groupHandles[0] + ' and ' + groupHandles[1];
      else if (groupHandles.length === 3) groupSub = groupHandles[0] + ', ' + groupHandles[1] + ', and ' + groupHandles[2];
      else if (groupHandles.length > 3) groupSub = groupHandles[0] + ', ' + groupHandles[1] + ', and ' + (groupHandles.length - 2) + ' others';
      const rawGroupName = isGroup ? plainGroupName(conv.metadata, String(conv.name || conv.title || conv.metadata?.name || '').trim()) : '';
      const hasCustomName = Boolean(isGroup && rawGroupName && !isEncryptedChatTitle(rawGroupName, conv));
      const title = isGroup
        ? (rawGroupName || groupSub || 'Group chat')
        : (primary.name || primary.screen_name || 'Chat');
      // Group photo order used by X: other members first, yourself only if fewer than 2 others have a picture.
      const otherPics = others.map((uid) => dmPic(usersMap[uid])).filter(Boolean);
      const myPic = me ? dmPic(usersMap[me]) : '';
      const groupPics = otherPics.length >= 2 ? otherPics : [...otherPics, ...(myPic ? [myPic] : [])];
      const customGroupPic = isGroup ? plainGroupPic(conv.metadata, conv.avatar?.image?.original_info?.url || conv.avatar?.image_url || conv.avatar_image_https || conv.metadata?.avatar_url || '') : '';
      const hasCustomAvatar = Boolean(isGroup && customGroupPic);
      const groupAvatars = isGroup && !customGroupPic ? groupPics.slice(0, 3) : [];
      const pinned = Boolean(conv.is_pinned || conv.pinned || conv.pinned_timestamp || conv.pinned_at_msec);
      const pinnedAt = Number(conv.pinned_timestamp || conv.pinned_at_msec || 0);
      list.push({
        id: cid,
        conversationId: cid,
        recipientId: isGroup ? null : (others[0] || null),
        isGroup,
        type: isGroup ? 'GROUP_DM' : 'ONE_TO_ONE',
        name: title,
        hasCustomName,
        hasCustomAvatar,
        subtitle: isGroup ? groupSub : (primary.screen_name ? '@' + primary.screen_name : ''),
        screenName: isGroup ? '' : (primary.screen_name || ''),
        avatar: isGroup ? customGroupPic : dmPic(primary),
        groupAvatars,
        verified: Boolean(!isGroup && (primary.ext_is_blue_verified || primary.verified || dmVType(primary))),
        blueVerified: Boolean(!isGroup && (primary.ext_is_blue_verified || primary.verified)),
        verifiedType: !isGroup ? dmVType(primary) : null,
        affiliateBadge: !isGroup ? dmAffiliate(primary) : '',
        pinned,
        pinnedAt,
        sortTimestamp: Number(conv.sort_timestamp || 0),
      });
    }
    return list.sort((a, b) => {
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      if (a.pinned && b.pinned && (b.pinnedAt || 0) !== (a.pinnedAt || 0)) return (b.pinnedAt || 0) - (a.pinnedAt || 0);
      return b.sortTimestamp - a.sortTimestamp;
    });
  }

  // ---------------------------------------------------------------------------
  // X Chat inbox page (v1.4.46). X Chat keeps group chats such as "Build & Bot
  // Ambassadors" in its own inbox (GetInitialXChatPageQuery on api.x.com); the legacy
  // DM inbox and TypeaheadXChatQuery can miss them. Message events are encrypted, but
  // the outer event envelope carries created_at_msec, which gives each chat its
  // last-activity time for recency sorting.
  // ---------------------------------------------------------------------------
  const XCHAT_PAGE_ID = '-0eI3qztYTEJs9Oj9RfNkw';

  function xchatPageHash() {
    const entries = globalThis.performance?.getEntriesByType?.('resource') || [];
    for (let i = entries.length - 1; i >= 0; --i) {
      const hit = /\/graphql\/([\w-]+)\/GetInitialXChatPageQuery(?:\?|$)/.exec(entries[i].name || '');
      if (hit) return hit[1];
    }
    return XCHAT_PAGE_ID;
  }

  // Minimal Thrift Binary reader: pulls one top-level string/i64 field out of a struct.
  function thriftTopField(bytes, wantId) {
    let p = 0;
    const need = (n) => { if (p + n > bytes.length) throw new Error('short'); };
    const u8 = () => { need(1); return bytes[p++]; };
    const i16 = () => { need(2); const v = (bytes[p] << 8) | bytes[p + 1]; p += 2; return v; };
    const i32 = () => { need(4); const v = ((bytes[p] << 24) | (bytes[p + 1] << 16) | (bytes[p + 2] << 8) | bytes[p + 3]) >>> 0; p += 4; return v; };
    const skip = (type, depth) => {
      if (depth > 12) throw new Error('deep');
      switch (type) {
        case 2: case 3: p += 1; break;
        case 6: p += 2; break;
        case 8: p += 4; break;
        case 4: case 10: p += 8; break;
        case 11: { const n = i32(); if (n > bytes.length) throw new Error('len'); p += n; break; }
        case 12: {
          for (;;) {
            const t = u8();
            if (t === 0) break;
            i16();
            skip(t, depth + 1);
          }
          break;
        }
        case 13: { const kt = u8(); const vt = u8(); const n = i32(); for (let i = 0; i < n; i++) { skip(kt, depth + 1); skip(vt, depth + 1); } break; }
        case 14: case 15: { const et = u8(); const n = i32(); for (let i = 0; i < n; i++) skip(et, depth + 1); break; }
        default: throw new Error('type');
      }
      need(0);
    };
    try {
      for (;;) {
        const type = u8();
        if (type === 0) return null;
        const id = i16();
        if (id === wantId && type === 11) {
          const n = i32();
          need(n);
          return new TextDecoder().decode(bytes.subarray(p, p + n));
        }
        if (id === wantId && type === 10) {
          need(8);
          let v = 0n;
          for (let i = 0; i < 8; i++) v = (v << 8n) | BigInt(bytes[p + i]);
          return v.toString();
        }
        skip(type, 0);
      }
    } catch { return null; }
  }

  function decodeB64(s) {
    try {
      const bin = atob(String(s || '').replace(/-/g, '+').replace(/_/g, '/'));
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    } catch { return null; }
  }

  // created_at_msec is field 6 of the MessageEvent envelope.
  function xchatEventTime(encoded) {
    const bytes = typeof encoded === 'string' ? decodeB64(encoded) : null;
    if (!bytes || !bytes.length) return 0;
    const v = Number(thriftTopField(bytes, 6));
    return Number.isFinite(v) && v > 1e12 && v < 4e12 ? v : 0;
  }

  // Fallback: X sequence ids are snowflakes (timestamp in the top bits).
  function snowflakeTime(id) {
    const s = String(id || '');
    if (!/^\d{15,20}$/.test(s)) return 0;
    try {
      const ms = Number((BigInt(s) >> 22n) + 1288834974657n);
      return ms > 1288834974657 && ms < Date.now() + 86400000 ? ms : 0;
    } catch { return 0; }
  }

  function xchatMemberUser(m) {
    if (m == null) return null;
    if (typeof m === 'string' || typeof m === 'number') {
      const only = String(m);
      return /^\d+$/.test(only) ? { id: only, user: {} } : null;
    }
    if (typeof m !== 'object') return null;
    const w = m.user_results || m.member_results || m;
    const u = w?.result || m.result || m.user || m;
    const id = String(m.rest_id || m.user_id || m.user_id_str || w?.rest_id || u?.rest_id || u?.id_str || '');
    if (!u || typeof u !== 'object' || u.__typename === 'UserUnavailable') return id ? { id, user: {} } : null;
    return id ? { id, user: u } : null;
  }

  function xchatMemberPic(u) {
    return xchatPic(u?.avatar?.image_url || u?.legacy?.profile_image_url_https || u?.profile_image_url_https || '');
  }

  function xchatHandleList(handles) {
    if (!handles.length) return '';
    if (handles.length === 1) return handles[0];
    if (handles.length === 2) return `${handles[0]} and ${handles[1]}`;
    if (handles.length === 3) return `${handles[0]}, ${handles[1]}, and ${handles[2]}`;
    return `${handles[0]}, ${handles[1]}, and ${handles.length - 2} others`;
  }

  // ---------------------------------------------------------------------------
  // v1.4.47: X Chat group names are end-to-end encrypted, so GetInitialXChatPageQuery
  // returns them as base64 ciphertext. Never show that: name such groups after their
  // members, and fill missing member photos from the other Share sources.
  // ---------------------------------------------------------------------------
  const sharePeopleById = new Map();
  const sharePeopleByHandle = new Map();

  function rememberSharePerson(id, name, handle, pic) {
    const key = String(id || '');
    const h = String(handle || '').replace(/^@/, '').toLowerCase();
    if (!key && !h) return;
    const prev = (key && sharePeopleById.get(key)) || (h && sharePeopleByHandle.get(h)) || {};
    const next = {
      id: key || prev.id || '',
      name: String(name || '').trim() || prev.name || '',
      handle: h || prev.handle || '',
      pic: String(pic || '') || prev.pic || '',
    };
    if (next.id) sharePeopleById.set(next.id, next);
    if (next.handle) sharePeopleByHandle.set(next.handle, next);
  }

  function lookupSharePerson(id, handle) {
    const h = String(handle || '').replace(/^@/, '').toLowerCase();
    return (id && sharePeopleById.get(String(id))) || (h && sharePeopleByHandle.get(h)) || null;
  }

  function rememberXChatUser(m) {
    const w = m?.user_results || m?.member_results || m;
    const u = w?.result || m?.result || m;
    if (!u || typeof u !== 'object') return;
    const id = String(m?.rest_id || m?.user_id || w?.rest_id || u.rest_id || u.id_str || '');
    const name = u.core?.name || u.legacy?.name || u.name || '';
    const sn = u.core?.screen_name || u.legacy?.screen_name || u.screen_name || '';
    const pic = xchatPic(u?.avatar?.image_url || u?.legacy?.profile_image_url_https || u?.profile_image_url_https || '');
    if ((name || sn || pic) && (id || sn)) rememberSharePerson(id, name, sn, pic);
  }

  function isEncryptedChatTitle(value, meta) {
    if (meta && (meta.encrypted === true || meta.is_encrypted === true || meta.group_name_encrypted === true
      || meta.name_encrypted === true || meta.is_group_name_encrypted === true)) return true;
    const t = String(value || '').trim();
    if (t.length < 20 || /\s/.test(t)) return false;
    if (!/^[A-Za-z0-9+/_=-]+$/.test(t)) return false;
    if (/[+/=]/.test(t)) return true;
    const mixed = /[a-z]/.test(t) && /[A-Z]/.test(t);
    if (mixed && /\d/.test(t)) return true;
    const bytes = decodeB64(t);
    if (bytes && bytes.length >= 12) {
      let odd = 0;
      for (let i = 0; i < bytes.length; i++) {
        const c = bytes[i];
        if (c < 9 || (c > 13 && c < 32) || c >= 127) odd++;
      }
      if (odd / bytes.length > 0.15) return true;
    }
    return false;
  }

  // X Chat group names are end-to-end encrypted, but a group's invite link carries the same
  // name in plain text (group_metadata.group_invite_details.group_name). Use it when present.
  function plainGroupName(meta, fallback) {
    const inv = String(meta?.group_invite_details?.group_name || '').trim();
    if (inv && !isEncryptedChatTitle(inv)) return inv;
    return fallback;
  }

  // X Chat group photos are stored encrypted (ton.x.com/.../xchat_media/<group>/<id>) and cannot be
  // drawn by an <img>. Only the public copy (.../xchat_media/<group>/public/<file>) is a real image.
  function isEncryptedGroupPic(url) {
    const u = String(url || '');
    return /\/xchat_media\//.test(u) && !/\/xchat_media\/[^/]+\/public\//.test(u);
  }

  function plainGroupPic(meta, fallback) {
    const inv = String(meta?.group_invite_details?.group_avatar_url || '').trim();
    if (inv && !isEncryptedGroupPic(inv)) return inv;
    const fb = String(fallback || '').trim();
    return isEncryptedGroupPic(fb) ? '' : fb;
  }

  function joinMemberLabels(labels) {

    if (!labels.length) return '';
    if (labels.length === 1) return labels[0];
    if (labels.length === 2) return labels[0] + ', ' + labels[1];
    return labels[0] + ', ' + labels[1] + ' & ' + (labels.length - 2) + (labels.length - 2 === 1 ? ' other' : ' others');
  }

  // Members of a group row: [{ id, name, handle, pic }], without the viewer when known.
  function groupMemberList(row) {
    const selfId = viewerId() || '';
    const raw = Array.isArray(row.xchatMembers) ? row.xchatMembers : [];
    const out = [];
    const seen = new Set();
    for (const m of raw) {
      if (!m || (selfId && String(m.id) === selfId)) continue;
      const k = String(m.id || m.handle || '');
      if (k && seen.has(k)) continue;
      if (k) seen.add(k);
      const known = lookupSharePerson(m.id, m.handle) || {};
      out.push({
        id: String(m.id || known.id || ''),
        name: String(m.name || known.name || '').trim(),
        handle: String(m.handle || known.handle || '').replace(/^@/, ''),
        pic: String(m.pic || known.pic || ''),
      });
    }
    return out;
  }

  function polishGroupRow(row) {
    if (!row || row.type !== 'GROUP_DM') return row;
    if (isEncryptedGroupPic(row.avatar)) { row.avatar = ''; row.hasCustomAvatar = false; }
    const members = groupMemberList(row);
    const names = members.map((m) => m.name).filter(Boolean);
    const handles = members.map((m) => m.handle).filter(Boolean);
    const atHandles = handles.map((h) => '@' + h);
    const count = Number(row.memberCount) || (Array.isArray(row.xchatMembers) ? row.xchatMembers.length : 0) || 0;
    const peopleText = count ? 'Group \u00b7 ' + count + (count === 1 ? ' person' : ' people') : 'Group chat';
    const encrypted = isEncryptedChatTitle(row.name, row.xchatGroupMeta);
    if (encrypted || !String(row.name || '').trim()) {
      if (names.length) {
        row.name = joinMemberLabels(names);
        row.subtitle = atHandles.length ? xchatHandleList(atHandles) : peopleText;
      } else if (handles.length) {
        row.name = joinMemberLabels(handles);
        row.subtitle = peopleText;
      } else if (encrypted && /^@/.test(String(row.subtitle || '')) && !isEncryptedChatTitle(row.subtitle)) {
        row.name = String(row.subtitle);
      } else if (encrypted) {
        row.name = 'Group chat';
        if (!row.subtitle || isEncryptedChatTitle(row.subtitle)) row.subtitle = peopleText;
      }
    }
    if (isEncryptedChatTitle(row.subtitle)) row.subtitle = atHandles.length ? xchatHandleList(atHandles) : peopleText;
    if (isEncryptedChatTitle(row.name)) row.name = 'Group chat';
    // Member photo collage when the group has no custom photo.
    // A lone member photo may sit in `avatar`; only a non-profile picture is a custom group photo.
    const hasCustom = !!row.avatar && !/profile_images|default_profile/.test(String(row.avatar))
      && !(row.avatars || []).length && !(row.groupAvatars || []).length;
    const collage = (row.avatars || []).length ? row.avatars : (row.groupAvatars || []);
    if (!hasCustom && collage.length < 2 && members.length) {
      const pics = members.map((m) => m.pic).filter(Boolean);
      let use = pics;
      if (pics.length < 2) {
        const selfId = viewerId() || '';
        const me = selfId ? sharePeopleById.get(selfId) : null;
        if (me?.pic) use = [...pics, me.pic];
      }
      if (use.length >= 2) {
        row.avatar = '';
        row.avatars = use.slice(0, 3);
        row.groupAvatars = use.slice(0, 3);
      } else if (use.length === 1 && !row.avatar) {
        row.avatar = use[0];
      }
    }
    const words = [];
    for (const m of members) { if (m.name) words.push(m.name); if (m.handle) words.push(m.handle, '@' + m.handle); }
    row.searchText = words.join(' ');
    return row;
  }

  function polishShareRows(rows) {
    if (!Array.isArray(rows)) return rows;
    // Learn people from 1:1 rows so group members without photos can borrow them.
    for (const r of rows) {
      if (!r || r.type === 'GROUP_DM') continue;
      if (r.recipientId) rememberSharePerson(r.recipientId, r.name === 'User' ? '' : r.name, r.screenName || r.subtitle, r.avatar);
    }
    for (const r of rows) polishGroupRow(r);
    return rows;
  }

  function parseXChatInboxPage(json) {
    const page = json?.data?.get_initial_chat_page;
    const items = Array.isArray(page?.items) ? page.items : [];
    const selfId = viewerId() || '';
    const out = [];
    items.forEach((item, idx) => {
      const d = item?.conversation_detail;
      if (!item || !d || typeof d !== 'object') return;
      if (item.is_deleted_by_viewer === true || d.is_archived === true) return;
      const convId = String(d.conversation_id || '');
      if (!convId) return;
      const isGroup = d.__typename === 'XChatGroupConversationDetail' || !!d.group_metadata || Array.isArray(d.group_members_results);
      const preview = (Array.isArray(d.participants_results) ? d.participants_results : []).map(xchatMemberUser).filter(Boolean);
      const members = (Array.isArray(d.group_members_results) ? d.group_members_results : []).map(xchatMemberUser).filter(Boolean);
      // Union of full member list and preview, richer user object wins.
      const byId = new Map();
      for (const m of [...members, ...preview]) {
        const prev = byId.get(m.id);
        if (!prev || Object.keys(m.user || {}).length > Object.keys(prev.user || {}).length) byId.set(m.id, m);
      }
      for (const m of byId.values()) rememberXChatUser({ rest_id: m.id, result: m.user });
      const people = byId.size ? [...byId.values()] : (preview.length ? preview : members);
      const events = []
        .concat(item.latest_message_events || [], item.latest_notifiable_message_create_event || [], item.latest_non_notifiable_message_create_event || [])
        .filter((e) => typeof e === 'string');
      let ts = 0;
      for (const e of events) ts = Math.max(ts, xchatEventTime(e));
      if (!ts) ts = snowflakeTime(item.latest_message_sequence_id);
      if (!ts) ts = Number(d.group_metadata?.updated_at_msec || d.group_metadata?.created_at_msec || 0) || 0;
      const order = items.length - idx;
      const isPinned = Boolean(item.is_pinned || item.pinned || d.is_pinned || d.pinned || item.pinned_at_msec || d.pinned_at_msec);
      const pinnedAt = Number(item.pinned_at_msec || d.pinned_at_msec || item.pinned_timestamp || d.pinned_timestamp || 0);
      if (isGroup) {
        const others = people.filter((m) => !selfId || m.id !== selfId);
        const handles = others.map((m) => m.user.core?.screen_name || m.user.legacy?.screen_name || m.user.screen_name).filter(Boolean).map((h) => `@${h}`);
        const count = Math.max(members.length, people.length);
        const sub = xchatHandleList(handles) || (count ? `${count} members` : 'Group chat');
        const rawGName = plainGroupName(d.group_metadata, String(d.group_metadata?.group_name || d.group_metadata?.name || d.group_metadata?.title || d.name || d.title || '').trim());
        const hasCustomName = Boolean(rawGName && !isEncryptedChatTitle(rawGName, d.group_metadata || d));
        const custom = plainGroupPic(d.group_metadata, d.group_metadata?.group_avatar_url || d.group_metadata?.avatar_url || d.group_metadata?.avatar?.image_url || d.avatar?.image?.original_info?.url || d.avatar?.image_url || d.avatar_image_https || '');
        const otherPics = others.map((m) => xchatMemberPic(m.user)).filter(Boolean);
        const mine = people.filter((m) => selfId && m.id === selfId).map((m) => xchatMemberPic(m.user)).filter(Boolean);
        const pics = (otherPics.length >= 2 ? otherPics : [...otherPics, ...mine]).slice(0, 3);
        out.push({
          id: convId, type: 'GROUP_DM', isGroup: true,
          name: rawGName || sub || 'Group chat',
          hasCustomName,
          hasCustomAvatar: Boolean(custom),
          subtitle: sub,
          avatar: custom ? xchatPic(custom) : (pics.length >= 2 ? '' : (pics[0] || '')),
          avatars: custom ? [] : (pics.length >= 2 ? pics : []),
          groupAvatars: custom ? [] : (pics.length >= 2 ? pics : []),
          verified: false, verifiedType: null, affiliateBadge: '',
          recipientId: null, conversationId: convId, memberCount: count || null,
          xchatGroupMeta: d.group_metadata || null,
          xchatMembers: people.map((m) => ({
            id: m.id,
            name: m.user.core?.name || m.user.legacy?.name || m.user.name || '',
            handle: m.user.core?.screen_name || m.user.legacy?.screen_name || m.user.screen_name || '',
            pic: xchatMemberPic(m.user),
          })),
          pinned: isPinned, pinnedAt,
          sortTimestamp: ts, xchatPageOrder: order, fromXChat: true, xchatInbox: true,
        });
        return;
      }
      const ids = convId.includes(':') ? convId.split(':') : (convId.includes('-') ? convId.split('-') : []);
      let other = people.find((m) => !selfId || m.id !== selfId) || null;
      let uid = other?.id || ids.find((id) => !selfId || id !== selfId) || '';
      if (!uid || (selfId && uid === selfId)) return;
      const u = other?.user || {};
      const name = u.core?.name || u.legacy?.name || u.name || '';
      const sn = u.core?.screen_name || u.legacy?.screen_name || u.screen_name || '';
      const v = u.verification || {};
      const verifiedType = v.verified_type || (v.is_verified_organization ? 'Business' : null);
      out.push({
        id: convId, type: 'ONE_TO_ONE', isGroup: false,
        name: name || sn || 'User', subtitle: sn ? `@${sn}` : '',
        avatar: xchatMemberPic(u), avatars: [], groupAvatars: [],
        verified: !!(v.is_blue_verified || v.verified || v.is_verified_organization || verifiedType),
        verifiedType,
        affiliateBadge: u.identity_profile_labels_highlighted_label?.label?.badge?.url || '',
        recipientId: uid, conversationId: convId,
        pinned: isPinned, pinnedAt,
        sortTimestamp: ts, xchatPageOrder: order, fromXChat: true, xchatInbox: true,
      });
    });
    return out;
  }

  async function xchatInboxPage() {
    const opPath = '/graphql/' + xchatPageHash() + '/GetInitialXChatPageQuery';
    const vars = {
      include_user_public_keys: false, include_username_change: false,
      include_all_group_member_user_objects: true, include_participants_results_for_inbox_preview: true,
    };
    const params = new globalThis.URLSearchParams({
      variables: JSON.stringify(vars),
      features: JSON.stringify({ android_profile_dark_images_fetch_enabled: false }),
    });
    const headers = await buildHeaders('GET', opPath);
    const resp = await fetch(RELAY_HOST + opPath + '?' + params.toString(), { method: 'GET', headers, credentials: 'include' });
    if (!resp.ok) throw new XApiError('X Chat inbox failed (' + resp.status + ')', resp.status);
    const body = await resp.json();
    return parseXChatInboxPage(body);
  }


  // X Chat share sheet suggestions (1.4.45). Newer X Chat group chats may not be in the legacy DM inbox.
  const XCHAT_SUGGEST_HASH = 'kgIdZUJe5qbZc8sX5beiyw';

  function xchatSuggestHash() {
    const entries = globalThis.performance?.getEntriesByType?.('resource') || [];
    for (let i = entries.length - 1; i >= 0; --i) {
      const hit = /\/graphql\/([\w-]+)\/TypeaheadXChatQuery(?:\?|$)/.exec(entries[i].name || '');
      if (hit) return hit[1];
    }
    return XCHAT_SUGGEST_HASH;
  }

  function xchatPic(u) {
    const raw = (typeof u === 'string' ? u : '')
      || u?.avatar?.image_url
      || u?.core?.avatar?.image_url
      || u?.avatar_image_url
      || u?.profile_image_url_https
      || u?.legacy?.profile_image_url_https
      || u?.profile_image?.url
      || u?.image_url
      || u?.result?.avatar?.image_url
      || u?.user?.avatar?.image_url
      || '';
    let url = String(raw || '').trim();
    if (url.startsWith('//')) url = 'https:' + url;
    return url.replace('_normal.', '_200x200.');
  }

  function xchatUserEntry(ur, rank) {
    const u = ur?.result;
    const uid = String(ur?.rest_id || u?.rest_id || '');
    if (!uid || !u || u.__typename === 'UserUnavailable' || uid === viewerId()) return null;
    rememberXChatUser(ur);
    const ver = u.verification || {};
    const vType = ver.verified_type || (ver.is_verified_organization ? 'Business' : null);
    const handle = u.core?.screen_name || u.legacy?.screen_name || '';
    return {
      id: 'user-' + uid,
      recipientId: uid,
      conversationId: null,
      isGroup: false,
      type: 'ONE_TO_ONE',
      name: u.core?.name || u.legacy?.name || handle || 'User',
      subtitle: handle ? '@' + handle : '',
      screenName: handle,
      avatar: xchatPic(u),
      groupAvatars: [],
      verified: Boolean(ver.is_blue_verified || ver.verified || ver.is_verified_organization || vType),
      blueVerified: Boolean(ver.is_blue_verified),
      verifiedType: vType,
      affiliateBadge: u.identity_profile_labels_highlighted_label?.label?.badge?.url || '',
      sortTimestamp: 0,
      xchatRank: rank,
    };
  }

  function xchatGroupEntry(conv, rank) {
    const cid = String(conv.conversation_id || conv.id || '');
    if (!cid) return null;
    const membersRaw = conv.group_members_results || conv.participants_results || conv.participants || [];
    const members = membersRaw.map((m) => m?.result || m).filter((m) => m && typeof m === 'object');
    const pics = members.map(xchatPic).filter(Boolean);
    const custom = plainGroupPic(conv.group_metadata, conv.group_metadata?.group_avatar_url || conv.group_avatar_url || conv.avatar_image_https || '');
    const handles = members.map((m) => m.core?.screen_name || m.screen_name).filter(Boolean).map((h) => '@' + h);
    const title = plainGroupName(conv.group_metadata, conv.group_metadata?.group_name || conv.group_name || conv.name || '');
    membersRaw.forEach(rememberXChatUser);
    return {
      id: cid,
      conversationId: cid,
      recipientId: null,
      isGroup: true,
      type: 'GROUP_DM',
      name: title || handles.join(', ') || 'Group chat',
      subtitle: handles.length ? handles.join(', ') : 'Group chat',
      screenName: '',
      avatar: custom ? xchatPic(custom) : (pics.length >= 2 ? '' : (pics[0] || '')),
      groupAvatars: custom ? [] : pics.slice(0, 3),
      verified: false,
      blueVerified: false,
      verifiedType: null,
      affiliateBadge: '',
      sortTimestamp: 0,
      xchatRank: rank,
      xchatGroupMeta: conv.group_metadata || null,
      xchatMembers: membersRaw.map(xchatMemberUser).filter(Boolean).map((m) => ({
        id: m.id,
        name: m.user.core?.name || m.user.legacy?.name || m.user.name || '',
        handle: m.user.core?.screen_name || m.user.legacy?.screen_name || m.user.screen_name || '',
        pic: xchatMemberPic(m.user),
      })),
    };
  }

  async function xchatShareSuggestions(query = '') {
    const opPath = '/graphql/' + xchatSuggestHash() + '/TypeaheadXChatQuery';
    const vars = {
      query: String(query || ''), include_group_check: null, conv_id: null, surface: 'ShareSheet',
      max_count: 40, include_x_number: false, include_follow_relationship: false,
    };
    const params = new globalThis.URLSearchParams({
      variables: JSON.stringify(vars),
      features: JSON.stringify({ android_profile_dark_images_fetch_enabled: false }),
    });
    const headers = await buildHeaders('GET', opPath);
    const resp = await fetch(RELAY_HOST + opPath + '?' + params.toString(), { method: 'GET', headers, credentials: 'include' });
    if (!resp.ok) return [];
    const body = await resp.json();
    const found = body?.data?.search_by_raw_query?.x_chat_users_typeahead;
    if (!Array.isArray(found)) return [];
    const out = [];
    found.forEach((row, i) => {
      const rank = found.length - i;
      const conv = row?.conversation || row?.conversation_detail || row?.group;
      const entry = conv && typeof conv === 'object'
        ? xchatGroupEntry(conv, rank)
        : xchatUserEntry(row?.typeahead_user?.user_results || row?.user_results, rank);
      if (entry) out.push(entry);
    });
    return out;
  }

  // X Chat conversation ids may use ":" between the two user ids where legacy DMs use "-".
  function convKeyOf(id) {
    return String(id || '').replace(/:/g, '-');
  }

  // Page rows (groups + 1:1) and legacy DM rows are sorted together by last activity, so an active
  // X Chat group lands where X shows it. Typeahead-only suggestions have no activity time: they keep
  // X's order and follow the chats that were active after the oldest loaded X Chat inbox chat.
  function mergeShareChats(page, xchat, inbox) {
    const rows = [];
    const byConv = new Map();
    const byUser = new Map();
    const find = (c) => {
      const ck = c.conversationId ? convKeyOf(c.conversationId) : '';
      const uk = c.type !== 'GROUP_DM' && c.recipientId ? String(c.recipientId) : '';
      return (ck && byConv.get(ck)) || (uk && byUser.get(uk)) || null;
    };
    const index = (c) => {
      if (c.conversationId) byConv.set(convKeyOf(c.conversationId), c);
      if (c.type !== 'GROUP_DM' && c.recipientId) byUser.set(String(c.recipientId), c);
    };
    const fill = (hit, c) => {
      if (!hit.conversationId && c.conversationId) hit.conversationId = c.conversationId;
      // Legacy DMs send through dm/new2.json with the legacy id; keep it when the same chat is in both.
      if (c.legacyConversationId && !hit.legacyConversationId) hit.legacyConversationId = c.legacyConversationId;
      if (!hit.sortTimestamp && c.sortTimestamp) hit.sortTimestamp = c.sortTimestamp;
      if (!hit.avatar && c.avatar && !(hit.avatars || []).length && !(hit.groupAvatars || []).length) hit.avatar = c.avatar;
      if (!(hit.avatars || []).length && !(hit.groupAvatars || []).length && !hit.avatar) {
        const pics = (c.avatars || []).length ? c.avatars : (c.groupAvatars || []);
        if (pics.length) { hit.avatars = pics; hit.groupAvatars = pics; }
      }
      if (c.pinned && !hit.pinned) { hit.pinned = true; hit.pinnedAt = c.pinnedAt || hit.pinnedAt || 0; }
      if (hit.type === 'GROUP_DM' && c.type === 'GROUP_DM') {
        if ((!hit.subtitle || hit.subtitle === 'Group chat') && c.subtitle) hit.subtitle = c.subtitle;
        const cGoodName = Boolean(c.hasCustomName || (c.name && c.name !== 'Group chat' && !isEncryptedChatTitle(c.name, c.xchatGroupMeta)));
        const hitGoodName = Boolean(hit.hasCustomName || (hit.name && hit.name !== 'Group chat' && !isEncryptedChatTitle(hit.name, hit.xchatGroupMeta)));
        if (cGoodName && !hitGoodName) { hit.name = c.name; hit.hasCustomName = true; }
        else if ((!hit.name || hit.name === 'Group chat') && c.name) hit.name = c.name;
        if (c.hasCustomAvatar && c.avatar && !hit.hasCustomAvatar) {
          hit.avatar = c.avatar;
          hit.avatars = [];
          hit.groupAvatars = [];
          hit.hasCustomAvatar = true;
        }
      }
      if ((!hit.name || hit.name === 'User') && c.name) hit.name = c.name;
      if (!hit.subtitle && c.subtitle) hit.subtitle = c.subtitle;
      if (!hit.verified && c.verified) { hit.verified = c.verified; hit.verifiedType = hit.verifiedType || c.verifiedType; }
      if (!hit.affiliateBadge && c.affiliateBadge) hit.affiliateBadge = c.affiliateBadge;
      index(hit);
    };
    const add = (c) => {
      if (!c) return;
      const hit = find(c);
      if (hit) { fill(hit, c); return; }
      const copy = { ...c };
      rows.push(copy);
      index(copy);
    };
    for (const c of page || []) add(c);
    for (const c of inbox || []) add(c.conversationId ? { ...c, legacyConversationId: c.legacyConversationId || String(c.conversationId) } : c);
    const pending = [];
    for (const c of xchat || []) {
      const hit = find(c);
      if (hit) fill(hit, c);
      else pending.push({ ...c });
    }
    const pageTimes = (page || []).map((c) => Number(c.sortTimestamp) || 0).filter(Boolean);
    const floor = pageTimes.length ? Math.min(...pageTimes) : 0;
    const timed = rows.filter((c) => (Number(c.sortTimestamp) || 0) > 0).sort((a, b) => b.sortTimestamp - a.sortTimestamp);
    const untimed = rows.filter((c) => !((Number(c.sortTimestamp) || 0) > 0));
    const out = [];
    let inserted = false;
    for (const c of timed) {
      if (!inserted && floor && c.sortTimestamp < floor) { out.push(...pending); inserted = true; }
      out.push(c);
    }
    if (!inserted) {
      // No timestamps at all: keep X Chat inbox order first, then suggestions.
      if (!timed.length) out.push(...untimed.splice(0));
      out.push(...pending);
    }
    out.push(...untimed);
    const pinnedOut = out.filter((r) => r.pinned).sort((a, b) => {
      if ((b.pinnedAt || 0) !== (a.pinnedAt || 0)) return (b.pinnedAt || 0) - (a.pinnedAt || 0);
      if ((b.xchatPageOrder || 0) !== (a.xchatPageOrder || 0)) return (b.xchatPageOrder || 0) - (a.xchatPageOrder || 0);
      return (Number(b.sortTimestamp) || 0) - (Number(a.sortTimestamp) || 0);
    });
    if (!pinnedOut.length) return out;
    const unpinnedOut = out.filter((r) => !r.pinned);
    return [...pinnedOut, ...unpinnedOut];
  }

  // Put X Chat suggestions on top (X order), then inbox/search rows; fold duplicates together.
  function blendChatRows(primary, secondary) {
    const result = [];
    const index = new Map();
    const keysOf = (r) => {
      const ks = [];
      if (r.conversationId) ks.push('conv:' + r.conversationId);
      if (!r.isGroup && r.recipientId) ks.push('user:' + r.recipientId);
      return ks;
    };
    for (const row of [...(primary || []), ...(secondary || [])]) {
      if (!row) continue;
      const ks = keysOf(row);
      const prev = ks.map((k) => index.get(k)).find(Boolean);
      if (prev) {
        if (!prev.conversationId && row.conversationId) prev.conversationId = row.conversationId;
        if (!prev.avatar && !(prev.groupAvatars || []).length) {
          prev.avatar = row.avatar || '';
          if ((row.groupAvatars || []).length) prev.groupAvatars = row.groupAvatars;
        }
        if (!prev.verified && row.verified) { prev.verified = true; prev.verifiedType = prev.verifiedType || row.verifiedType; }
        if (!prev.affiliateBadge && row.affiliateBadge) prev.affiliateBadge = row.affiliateBadge;
        for (const k of keysOf(prev)) index.set(k, prev);
        continue;
      }
      const copy = { ...row };
      result.push(copy);
      for (const k of ks) index.set(k, copy);
    }
    const pinnedRes = result.filter((r) => r.pinned);
    if (!pinnedRes.length) return result;
    return [...pinnedRes, ...result.filter((r) => !r.pinned)];
  }

  // v1.4.53: Read-only, time-bounded lookup for decrypted X Chat group names/avatars
  // stored locally by X's web client (IndexedDB, localStorage, or open chat DOM) when
  // the user has unlocked X Chat in their browser.
  function pickPlainGroupMeta(obj, wantedSet, out) {
    if (!obj || typeof obj !== 'object') return;
    const rawId = obj.conversation_id || obj.conversationId || obj.group_id || obj.groupId || obj.id || '';
    const cid = String(rawId || '').trim();
    if (!cid) return;
    const key = convKeyOf(cid);
    const matched = wantedSet.has(cid) ? cid : (wantedSet.has(key) ? key : '');
    if (!matched) return;
    const meta = obj.group_metadata || obj.groupMetadata || obj.metadata || obj;
    const candidates = [
      obj.decrypted_name, obj.decryptedName, obj.plaintext_name, obj.plaintextName,
      meta?.decrypted_name, meta?.decryptedName, meta?.group_invite_details?.group_name,
      obj.group_name, obj.groupName, meta?.group_name, meta?.groupName,
      obj.display_name, obj.displayName, obj.title, obj.name,
    ];
    let name = '';
    for (const c of candidates) {
      const s = String(c || '').trim();
      if (!s || s === 'Group chat' || isEncryptedChatTitle(s, meta)) continue;
      if (s.length >= 1 && s.length <= 120) { name = s; break; }
    }
    const avatarCands = [
      meta?.group_invite_details?.group_avatar_url,
      obj.decrypted_avatar_url, obj.group_avatar_url, obj.groupAvatarUrl,
      meta?.group_avatar_url, meta?.groupAvatarUrl, obj.avatar_image_https, obj.avatarUrl,
    ];
    let avatar = '';
    for (const a of avatarCands) {
      const s = String(a || '').trim();
      if (!s || isEncryptedGroupPic(s)) continue;
      if (/^https?:\/\//i.test(s) || s.startsWith('blob:') || s.startsWith('data:image/')) { avatar = s; break; }
    }
    if (name || avatar) {
      const prev = out.get(matched) || {};
      out.set(matched, { name: prev.name || name, avatar: prev.avatar || avatar });
    }
  }

  const groupMetaCache = new Map();

  function walkObjForGroupMeta(rootVal, wantedSet, out, maxSteps = 500) {
    if (!rootVal || typeof rootVal !== 'object') return;
    const visited = new WeakSet();
    const stack = [[rootVal, '']];
    let steps = 0;
    while (stack.length && steps++ < maxSteps) {
      const [cur, keyHint] = stack.pop();
      if (!cur || typeof cur !== 'object' || visited.has(cur)) continue;
      visited.add(cur);
      if (Array.isArray(cur)) {
        for (let j = 0; j < Math.min(cur.length, 100); j++) {
          if (cur[j] && typeof cur[j] === 'object') stack.push([cur[j], '']);
        }
      } else {
        if (keyHint && !cur.conversation_id && !cur.conversationId && !cur.id && (wantedSet.has(keyHint) || wantedSet.has(convKeyOf(keyHint)))) {
          pickPlainGroupMeta({ ...cur, conversationId: keyHint }, wantedSet, out);
        } else {
          pickPlainGroupMeta(cur, wantedSet, out);
        }
        const keys = Object.keys(cur);
        for (let j = 0; j < Math.min(keys.length, 80); j++) {
          const k = keys[j];
          const v = cur[k];
          if (v && typeof v === 'object') stack.push([v, k]);
        }
      }
    }
  }

  function scanDomForGroupNames(wantedSet, out) {
    try {
      const links = document.querySelectorAll('a[href*="/messages/"], a[href*="/i/chat/"], [data-testid="conversation"]');
      for (const node of links) {
        const a = node.tagName === 'A' ? node : (node.querySelector('a[href*="/messages/"], a[href*="/i/chat/"]') || node.closest('a[href*="/messages/"], a[href*="/i/chat/"]'));
        const href = String(a?.getAttribute('href') || '');
        const m = /\/(?:messages|i\/chat)\/([^/?#]+)/.exec(href);
        if (!m) continue;
        const cid = decodeURIComponent(m[1]);
        const key = convKeyOf(cid);
        const matched = wantedSet.has(cid) ? cid : (wantedSet.has(key) ? key : '');
        if (!matched) continue;
        const cur = out.get(matched) || {};
        if (!cur.name) {
          const spans = node.querySelectorAll('span');
          for (const sp of spans) {
            const txt = String(sp.textContent || '').trim();
            if (!txt || txt.startsWith('@') || txt.length < 2 || txt.length > 90) continue;
            if (/^\d+[smhdw]$|^yesterday$|^today$/i.test(txt)) continue;
            if (isEncryptedChatTitle(txt)) continue;
            cur.name = txt;
            break;
          }
        }
        if (!cur.avatar) {
          const img = node.querySelector('img[src]');
          const src = String(img?.getAttribute('src') || '').trim();
          if (src && !isEncryptedGroupPic(src) && (/^https?:\/\//i.test(src) || src.startsWith('blob:') || src.startsWith('data:image/'))) {
            cur.avatar = src;
          }
        }
        if (cur.name || cur.avatar) out.set(matched, cur);
      }
    } catch { /* ignore */ }
  }

  function scanStorageForGroupNames(storage, wantedSet, out) {
    try {
      if (!storage) return;
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (!k || !/xchat|chat|dm|conv|group|redux|entities|inbox|twitter|apollo/i.test(k)) continue;
        const raw = storage.getItem(k);
        if (!raw || raw.length > 800000 || (raw[0] !== '{' && raw[0] !== '[')) continue;
        let parsed = null;
        try { parsed = JSON.parse(raw); } catch { continue; }
        walkObjForGroupMeta(parsed, wantedSet, out, 500);
      }
    } catch { /* ignore */ }
  }

  async function readMainWorldGroupMeta(convIds, wantedSet, out) {
    try {
      if (typeof document === 'undefined' || !convIds.length) return;
      const reqId = 'gm-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
      const entries = await new Promise((resolve) => {
        let done = false;
        const finish = (arr) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          document.removeEventListener('xclip:grok-result', onRes);
          resolve(arr || []);
        };
        const onRes = (ev) => {
          try {
            const d = JSON.parse(ev.detail);
            if (d && d.reqId === reqId) finish(Array.isArray(d.entries) ? d.entries : []);
          } catch { /* ignore */ }
        };
        const timer = setTimeout(() => finish([]), 350);
        document.addEventListener('xclip:grok-result', onRes);
        document.dispatchEvent(new CustomEvent('xclip:grok-request', {
          detail: JSON.stringify({ reqId, op: 'groupMeta', convIds }),
        }));
      });
      for (const e of entries) {
        if (!e || !e.id) continue;
        const matched = wantedSet.has(e.id) ? e.id : (wantedSet.has(convKeyOf(e.id)) ? convKeyOf(e.id) : '');
        if (!matched) continue;
        const prev = out.get(matched) || {};
        out.set(matched, { name: prev.name || e.name || '', avatar: prev.avatar || e.avatar || '' });
      }
    } catch { /* ignore */ }
  }

  async function scanIdbForGroupNames(wantedIds, wantedSet, out) {
    try {
      if (typeof indexedDB === 'undefined' || typeof indexedDB.databases !== 'function') return;
      const dbs = await indexedDB.databases();
      const targets = (dbs || [])
        .filter((d) => d?.name && !/firebase|workbox|analytics|telemetry/i.test(d.name))
        .sort((a, b) => {
          const score = (n) => (/xchat|chat|dm|message|conv|e2ee|krypton|realm/i.test(n) ? 0 : 1);
          return score(a.name) - score(b.name);
        })
        .slice(0, 12);
      for (const info of targets) {
        await new Promise((resolve) => {
          let settled = false;
          const finish = () => { if (!settled) { settled = true; resolve(); } };
          let req;
          try { req = indexedDB.open(info.name); } catch { finish(); return; }
          req.onerror = finish;
          req.onblocked = finish;
          req.onsuccess = () => {
            const db = req.result;
            try {
              const storeNames = Array.from(db.objectStoreNames || []).filter((n) =>
                /conv|group|chat|room|meta|thread|inbox|keyvalue|entities|state|cache|items|records|data/i.test(n)
              ).slice(0, 10);
              if (!storeNames.length) { db.close(); finish(); return; }
              const tx = db.transaction(storeNames, 'readonly');
              tx.oncomplete = () => { try { db.close(); } catch {} finish(); };
              tx.onerror = () => { try { db.close(); } catch {} finish(); };
              tx.onabort = () => { try { db.close(); } catch {} finish(); };
              for (const sName of storeNames) {
                const store = tx.objectStore(sName);
                for (const id of wantedIds) {
                  for (const keyTry of [id, convKeyOf(id)]) {
                    if (!keyTry) continue;
                    try {
                      const g = store.get(keyTry);
                      g.onsuccess = () => { if (g.result) walkObjForGroupMeta(g.result, wantedSet, out, 180); };
                    } catch { /* ignore */ }
                  }
                }
                try {
                  let count = 0;
                  const curReq = store.openCursor();
                  curReq.onsuccess = () => {
                    const cur = curReq.result;
                    if (!cur || ++count > 300) return;
                    if (cur.value && typeof cur.value === 'object') {
                      const v = cur.value;
                      if (!v.conversation_id && !v.conversationId && !v.id && typeof cur.key === 'string') {
                        walkObjForGroupMeta({ ...v, conversationId: cur.key }, wantedSet, out, 120);
                      } else {
                        walkObjForGroupMeta(v, wantedSet, out, 120);
                      }
                    }
                    cur.continue();
                  };
                } catch { /* ignore */ }
              }
            } catch {
              try { db.close(); } catch {}
              finish();
            }
          };
        });
      }
    } catch { /* ignore */ }
  }

  async function readBrowserGroupMeta(convIds) {
    const out = new Map();
    if (!convIds.length) return out;
    const wantedSet = new Set();
    for (const id of convIds) {
      const s = String(id);
      const k = convKeyOf(s);
      wantedSet.add(s);
      if (k) wantedSet.add(k);
      const cached = groupMetaCache.get(s) || groupMetaCache.get(k);
      if (cached && (cached.name || cached.avatar)) out.set(s, { ...cached });
    }
    scanDomForGroupNames(wantedSet, out);
    scanStorageForGroupNames(globalThis.localStorage, wantedSet, out);
    scanStorageForGroupNames(globalThis.sessionStorage, wantedSet, out);
    let remaining = convIds.filter((id) => !out.get(String(id))?.name && !out.get(convKeyOf(id))?.name);
    if (remaining.length) {
      await Promise.all([
        readMainWorldGroupMeta(remaining, wantedSet, out),
        Promise.race([
          scanIdbForGroupNames(remaining, wantedSet, out),
          new Promise((r) => setTimeout(r, 900)),
        ]),
      ]);
    }
    for (const [k, v] of out.entries()) {
      if (v && (v.name || v.avatar)) groupMetaCache.set(k, { ...v });
    }
    return out;
  }

  const GROUP_META_LS_KEY = 'xc_xchat_group_meta_v1';
  function readStoredGroupMeta() {
    try {
      const raw = globalThis.localStorage?.getItem?.(GROUP_META_LS_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return (parsed && typeof parsed === 'object') ? parsed : {};
    } catch { return {}; }
  }
  function saveStoredGroupMeta(entriesMap) {
    try {
      const prev = readStoredGroupMeta();
      let dirty = false;
      for (const [k, v] of entriesMap.entries()) {
        if (!k || !v || (!v.name && !v.avatar)) continue;
        const cur = prev[k] || {};
        if (cur.name !== (v.name || cur.name) || cur.avatar !== (v.avatar || cur.avatar)) {
          prev[k] = { name: v.name || cur.name || '', avatar: v.avatar || cur.avatar || '', at: Date.now() };
          dirty = true;
        }
      }
      if (dirty) globalThis.localStorage?.setItem?.(GROUP_META_LS_KEY, JSON.stringify(prev));
    } catch { /* ignore */ }
  }
  function groupMemberKeyOf(row) {
    const members = groupMemberList(row);
    const handles = members.map((m) => String(m.handle || '').toLowerCase()).filter(Boolean).sort();
    return handles.length ? ('m:' + handles.join(',')) : '';
  }

  const XCHAT_GROUP_CACHE_KEY = 'xc_xchat_group_cache';
  function readXChatGroupCache() {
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

  async function enrichGroupRowsFromBrowser(rows) {
    if (!Array.isArray(rows) || !rows.length) return rows;
    const unresolved = rows.filter((r) => r && (r.isGroup || r.type === 'GROUP_DM') && (!r.hasCustomName || !r.hasCustomAvatar) && r.conversationId);
    if (!unresolved.length) return rows;
    const stored = readStoredGroupMeta();
    const [metaMap, chromeGroupCache] = await Promise.all([
      readBrowserGroupMeta(unresolved.map((r) => String(r.conversationId))),
      readXChatGroupCache(),
    ]);
    for (const [k, v] of Object.entries(chromeGroupCache || {})) {
      if (!v || (!v.name && !v.avatar)) continue;
      const cur = metaMap.get(k) || {};
      const merged = { name: v.name || cur.name || '', avatar: v.avatar || cur.avatar || '', handles: v.handles || cur.handles || [] };
      metaMap.set(k, merged);
      const bare = convKeyOf(k);
      if (bare && bare !== k) metaMap.set(bare, merged);
      if (bare && !k.startsWith('g')) metaMap.set('g' + bare, merged);
    }
    for (const [k, v] of Object.entries(stored)) {
      if (v && (v.name || v.avatar) && !metaMap.has(k)) metaMap.set(k, v);
    }
    if (!metaMap.size) return rows;
    const toPersist = new Map();
    for (const r of unresolved) {
      const cid = String(r.conversationId);
      const mKey = groupMemberKeyOf(r);
      const bareCid = cid.replace(/^g/i, '');
      let hit = metaMap.get(cid) || metaMap.get(convKeyOf(cid)) || metaMap.get(bareCid) || metaMap.get('g' + bareCid) || (mKey ? metaMap.get(mKey) : null);
      if (!hit || !hit.name) {
        // v1.4.58: fall back to matching the cached group by its member handles.
        const hs = groupMemberList(r).map((m) => String(m.handle || '').toLowerCase()).filter(Boolean).sort();
        if (hs.length) {
          for (const v of metaMap.values()) {
            if (!v || !v.name || !Array.isArray(v.handles) || !v.handles.length) continue;
            const vh = v.handles.map((h) => String(h).toLowerCase());
            if (hs.every((h) => vh.includes(h)) || vh.every((h) => hs.includes(h))) { hit = { ...(hit || {}), ...v }; break; }
          }
        }
      }
      if (!hit) continue;
      // CRITICAL: Check only hit.name itself — NEVER pass r.xchatGroupMeta (whose server-side
      // group_name_encrypted:true flag would falsely reject the decrypted plaintext title!).
      if (hit.name && !r.hasCustomName && !isEncryptedChatTitle(hit.name)) {
        r.name = hit.name;
        r.hasCustomName = true;
        r.searchText = [hit.name, r.searchText || ''].filter(Boolean).join(' ');
      }
      if (hit.avatar && !r.hasCustomAvatar && !isEncryptedGroupPic(hit.avatar)) {
        r.avatar = hit.avatar;
        r.avatars = [];
        r.groupAvatars = [];
        r.hasCustomAvatar = true;
      }
      if (hit.name || hit.avatar) {
        toPersist.set(cid, hit);
        if (mKey) toPersist.set(mKey, hit);
      }
    }
    if (toPersist.size) saveStoredGroupMeta(toPersist);
    return rows;
  }

  async function recentChatsForShare() {
    const settled = await Promise.allSettled([dmInbox(), xchatShareSuggestions(''), xchatInboxPage()]);
    const [inboxS, chatS, pageS] = settled;
    const inboxRows = inboxS.status === 'fulfilled' && Array.isArray(inboxS.value) ? inboxS.value : [];
    const chatRows = chatS.status === 'fulfilled' && Array.isArray(chatS.value) ? chatS.value : [];
    const pageRows = pageS.status === 'fulfilled' && Array.isArray(pageS.value) ? pageS.value : [];
    if (inboxS.status === 'rejected' && !chatRows.length && !pageRows.length) throw inboxS.reason;
    // X Chat inbox unavailable or empty (no X Chat, locked encrypted chat, error): previous behaviour.
    const rows = !pageRows.length
      ? polishShareRows(chatRows.length ? blendChatRows(chatRows, inboxRows) : inboxRows)
      : polishShareRows(mergeShareChats(pageRows, chatRows, inboxRows));
    return enrichGroupRowsFromBrowser(rows);
  }

  async function searchUsers(query) {
    const q = String(query || '').trim();
    if (!q) return [];
    const settled = await Promise.allSettled([searchUsersLegacy(q), xchatShareSuggestions(q)]);
    const base = settled[0].status === 'fulfilled' ? (settled[0].value || []) : [];
    const extra = settled[1].status === 'fulfilled' ? (settled[1].value || []) : [];
    if (settled[0].status === 'rejected' && !extra.length) throw settled[0].reason;
    return polishShareRows(extra.length ? blendChatRows(extra, base) : base);
  }

  async function searchUsersLegacy(query) {
    const q = String(query || '').trim();
    if (!q) return [];
    const qp = new URLSearchParams({
      q,
      src: 'compose_message',
      result_type: 'users',
      include_ext_is_blue_verified: '1',
      include_ext_verified_type: '1',
      include_ext_profile_image_shape: '1',
      include_ext_business_affiliations_label: '1',
    });
    const json = await signedGet('/i/api/1.1/search/typeahead.json?' + qp.toString());
    return (json?.users || []).map((u) => ({
      id: String(u.id_str || u.id || ''),
      recipientId: String(u.id_str || u.id || ''),
      conversationId: null,
      isGroup: false,
      type: 'ONE_TO_ONE',
      name: u.name || u.screen_name || '',
      subtitle: u.screen_name ? '@' + u.screen_name : '',
      screenName: u.screen_name || '',
      avatar: String(u.profile_image_url_https || u.avatar?.image_url || '').replace('_normal.', '_200x200.'),
      verified: Boolean(u.ext_is_blue_verified || u.verified || u.ext_verified_type),
      blueVerified: Boolean(u.ext_is_blue_verified || u.verified),
      verifiedType: u.ext_verified_type || u.verified_type || (u.verified && !u.ext_is_blue_verified ? 'Business' : null),
      affiliateBadge: u.ext_highlighted_label?.label?.badge?.url || u.identity_profile_labels_highlighted_label?.label?.badge?.url
        || u.affiliates_highlighted_label?.label?.badge?.url || u.highlighted_label?.label?.badge?.url || '',
      sortTimestamp: 0,
    }));
  }

  async function sendDm(opts = {}) {
    const apiPath = '/i/api/1.1/dm/new2.json';
    const headers = await buildHeaders('POST', apiPath, { 'content-type': 'application/json' });
    const body = {
      text: String(opts.text || ''),
      cards_platform: 'Web-12',
      include_cards: 1,
      include_quote_count: true,
      dm_users: false,
      request_id: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(36).slice(2)),
    };
    if (opts.conversationId) body.conversation_id = String(opts.conversationId);
    else if (opts.recipientId) body.recipient_ids = String(opts.recipientId);
    const resp = await fetch(siteOrigin() + apiPath, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      credentials: 'include', // session cookie
    });
    if (!resp.ok && opts.conversationId && String(opts.conversationId).includes(':') && resp.status >= 400 && resp.status < 500) {
      // X Chat writes 1:1 ids as "a:b" while the legacy DM endpoint expects "a-b": retry once in that form.
      body.conversation_id = String(opts.conversationId).replace(/:/g, '-');
      const again = await fetch(siteOrigin() + apiPath, { method: 'POST', headers, body: JSON.stringify(body), credentials: 'include' });
      if (again.ok) return again.json().catch(() => ({ ok: true }));
    }
    if (!resp.ok) throw new XApiError('Send DM failed (' + resp.status + ')', resp.status);
    return resp.json().catch(() => ({ ok: true }));
  }

  async function bookmarkFolders() {
    try {
      const json = await gql('BookmarkFoldersSlice', {});
      const items = json?.data?.viewer?.user_results?.result?.bookmark_collections_slice?.items
        || json?.data?.bookmark_collections_slice?.items
        || [];
      return items.map((f) => ({ id: String(f.id || ''), name: String(f.name || 'Folder') })).filter((f) => f.id);
    } catch {
      return [];
    }
  }

  async function bookmarkToFolder(tweetId, folderId) {
    if (!folderId) return setBookmark(tweetId, true);
    try {
      return await gql('BookmarkFolderAdd', { tweet_id: String(tweetId), bookmark_collection_id: String(folderId) });
    } catch {
      return setBookmark(tweetId, true);
    }
  }

  const deleteTweet = (id) => gql('DeleteTweet', { tweet_id: String(id), dark_request: false });
  const setPinned = (id, on) => gql(on ? 'PinTweet' : 'UnpinTweet', { tweet_id: String(id) });
  const setConversationMute = (id, on) => signedFormPost('/i/api/1.1/mutes/conversations/' + (on ? 'create' : 'destroy') + '.json', { tweet_id: String(id) });
  const sign = async (method, path) => (await acquireSigner())(method, path);
  const shellHtml = async () => (await loadPageShell(false)).html;

  let warmTask = null;
  function warm() {
    if (warmTask) return warmTask;
    warmTask = Promise.all([
      acquireSigner(),
      ...['TweetResultByRestId', 'ImmersiveMedia', 'TweetDetail', 'MediaTabVideoMixer', 'HomeTimeline'].map((op) =>
        lookupOperation(op).catch(() => null),
      ),
    ]).catch(() => { warmTask = null; });
    return warmTask;
  }

  globalThis.XC_API = {
    relatedVideos,
    videoMixer,
    homeVideos,
    liveBroadcasts,
    liveCategories,
    homeLiveBroadcasts,
    liveSearchBroadcasts,
    liveStreamStatus,
    broadcastInfo,
    accessLiveChat,
    liveChatHistory,
    parseLiveChatFrame,
    connectLiveChat,
    prefetchLiveChatReplay,
    getCachedLiveChatReplay,
    parseXLiveChatLine,
    sendLiveChatMessage,
    tweet,
    replies,
    quotes,
    createReply,
    createQuote,
    userByScreenName,
    knownFollowers,
    viewerId,
    sign,
    RANKING_MODES,
    warm,
    prewarmFeed,
    shellHtml,
    setFollow,
    setMute,
    setBlock,
    setRetweet,
    setLike,
    setBookmark,
    deleteTweet,
    setPinned,
    setConversationMute,
    uploadMediaFromUrl,
    searchGifs,
    dmInbox: recentChatsForShare,
    dmInboxLegacy: dmInbox,
    xchatShareSuggestions,
    searchUsers,
    sendDm,
    bookmarkFolders,
    bookmarkToFolder,
    XApiError,
    _internal: {
      createSigner: buildSignerFromShell,
      chunkUrls: extractChunkUrls,
      findOpInSource,
      featureValueFromShell,
      parseTimeline: extractTimelineFeed,
      parseConversation: extractReplyThread,
      toItem: mapVideoItem,
      toLiveItem: mapLiveBroadcast,
      toReply: mapReplyRecord,
      toPost: mapPostRecord,
      parseUser: mapUserProfile,
      gql,
      animate: interpolateKeyframe,
      resolveOp: lookupOperation,
    },
  };
})();
