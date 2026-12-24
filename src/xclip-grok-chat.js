// XClip – Grok chat client (isolated world).  window.XClipGrokChat   (1.4.22, + history/attachments/Expert in 1.4.23)
// Talks to X's own Grok web API with the user's session, the same way X's apps do:
//   1. GraphQL mutation CreateGrokConversation (queryId vvC5uy7pWWHXS2aDi1FZeA) → conversation_id
//   2. POST /2/grok/add_response.json (api.x.com, as X's current web app calls it; fallbacks
//      x.com/i/api/2/grok/… and grok.x.com/2/grok/…) → newline-delimited JSON stream
//      {"result":{"sender":"ASSISTANT","message":"<delta>",…}} / {"conversationId":…} / {"result":{"responseType":"limiter","upsell":{…}}}
// Headers: X's public web bearer, ct0 → x-csrf-token, x-client-transaction-id from xapi.js's signer.
// Every step logs "[XClip Grok] chat: …" with endpoint + HTTP status so a console paste can diagnose it.
(() => {
  'use strict';
  if (globalThis.XClipGrokChat) return;
  const TAG = '[XClip Grok]';
  const log = (...a) => console.debug(TAG, 'chat:', ...a);
  const warn = (...a) => console.debug(TAG, 'chat:', ...a);
  const BEARER = 'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';
  const CREATE = { id: 'vvC5uy7pWWHXS2aDi1FZeA', name: 'CreateGrokConversation' };
  const ADD_PATH = '/2/grok/add_response.json';
  const endpoints = () => [
    { url: 'https://api.x.com' + ADD_PATH, path: ADD_PATH, label: 'api.x.com' },
    { url: location.origin + '/i/api' + ADD_PATH, path: '/i/api' + ADD_PATH, label: location.host + '/i/api' },
    { url: 'https://grok.x.com' + ADD_PATH, path: ADD_PATH, label: 'grok.x.com' },
  ];
  const MODELS = ['grok-3', 'grok-4', 'grok-2'];
  let goodEndpoint = null; // remembered after the first stream that answered
  let goodModel = null;

  class GrokError extends Error {
    // kind: auth | rate | changed | network | server | empty | aborted
    constructor(kind, message, extra = {}) { super(message); this.name = 'GrokError'; this.kind = kind; Object.assign(this, extra); }
  }

  function readCookieVal(name) {
    const m = document.cookie.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  }
  async function headers(method, path, extra = {}) {
    const h = {
      authorization: 'Bearer ' + BEARER,
      'content-type': 'application/json',
      'x-twitter-active-user': 'yes',
      'x-twitter-client-language': document.documentElement.lang || 'en',
    };
    try { const sign = globalThis.XC_API?.sign; if (sign) h['x-client-transaction-id'] = await sign(method, path); } catch (e) { warn('transaction-id signer failed', String(e?.message || e)); }
    const csrf = readCookieVal('ct0');
    if (csrf) { h['x-csrf-token'] = csrf; h['x-twitter-auth-type'] = 'OAuth2Session'; }
    return Object.assign(h, extra);
  }
  function kindFor(status) {
    if (status === 401 || status === 403) return 'auth';
    if (status === 429) return 'rate';
    if (status === 404 || status === 410) return 'changed';
    if (status >= 500) return 'server';
    return 'server';
  }
  function errText(body) {
    try {
      const j = JSON.parse(body);
      const e = j?.errors?.[0] || j?.error || j;
      return String(e?.message || e?.detail || body).slice(0, 300);
    } catch { return String(body || '').slice(0, 300); }
  }

  const opIdCache = new Map();
  async function discoverGrokOpId(opName, fallbackId) {
    if (opIdCache.has(opName)) return opIdCache.get(opName);
    try {
      const html = await globalThis.XC_API?.shellHtml?.();
      const urls = [];
      if (typeof html === 'string') {
        for (const m of html.matchAll(/https:\/\/abs\.twimg\.com\/[^"'\s<>]+\.js/g)) urls.push(m[0]);
      }
      if (typeof performance !== 'undefined' && performance.getEntriesByType) {
        for (const e of performance.getEntriesByType('resource')) {
          if (e.name && e.name.includes('twimg.com') && e.name.endsWith('.js')) urls.push(e.name);
        }
      }
      const seen = new Set();
      const re1 = new RegExp('queryId\\s*:\\s*["\']([A-Za-z0-9_-]{16,})["\']\\s*,\\s*operationName\\s*:\\s*["\']' + opName + '["\']');
      const re2 = new RegExp('operationName\\s*:\\s*["\']' + opName + '["\']\\s*,\\s*queryId\\s*:\\s*["\']([A-Za-z0-9_-]{16,})["\']');
      const re3 = new RegExp('id\\s*:\\s*["\']([A-Za-z0-9_-]{16,})["\'][\\s\\S]{0,160}?name\\s*:\\s*["\']' + opName + '["\']');
      for (const u of urls) {
        if (seen.has(u) || seen.size > 24) continue;
        if (!/main|grok|entry|shared|bundle/i.test(u)) continue;
        seen.add(u);
        try {
          const r = await fetch(u, { credentials: 'omit' });
          if (!r.ok) continue;
          const js = await r.text();
          const hit = js.match(re1) || js.match(re2) || js.match(re3);
          if (hit?.[1]) { opIdCache.set(opName, hit[1]); return hit[1]; }
        } catch { /* ignore */ }
      }
    } catch { /* ignore */ }
    opIdCache.set(opName, fallbackId);
    return fallbackId;
  }

  async function createConversation({ signal } = {}) {
    const ids = [CREATE.id];
    const discovered = await discoverGrokOpId(CREATE.name, CREATE.id);
    if (discovered && !ids.includes(discovered)) ids.unshift(discovered);
    const hosts = [
      { base: 'https://api.x.com', prefix: '/graphql/' },
      { base: location.origin, prefix: '/i/api/graphql/' },
    ];
    let lastStatus = 0, lastBody = '', lastPath = '';
    for (const qid of ids) {
      for (const host of hosts) {
        const path = host.prefix + qid + '/' + CREATE.name;
        const url = host.base + path;
        lastPath = url;
        let res;
        try {
          res = await fetch(url, {
            method: 'POST', credentials: 'include', signal,
            headers: await headers('POST', path),
            body: JSON.stringify({ variables: {}, queryId: qid }),
          });
        } catch (e) {
          if (e?.name === 'AbortError') throw new GrokError('aborted', 'aborted');
          warn('POST', url, 'network error', String(e?.message || e));
          continue;
        }
        const body = await res.text();
        lastStatus = res.status;
        lastBody = body;
        log('POST', url, '→ HTTP', res.status);
        let json = null; try { json = JSON.parse(body); } catch { /* not json */ }
        const id = json?.data?.create_grok_conversation?.conversation_id || json?.data?.createGrokConversation?.conversation_id;
        if (res.ok && id) return String(id);
        if (res.status === 404 || res.status === 405) continue;
        const msg = errText(body);
        warn('CreateGrokConversation failed', { status: res.status, message: msg });
        throw new GrokError(res.ok ? 'changed' : kindFor(res.status), msg || ('HTTP ' + res.status), { status: res.status, endpoint: url });
      }
    }
    const msg = errText(lastBody);
    warn('CreateGrokConversation failed on all endpoints', { status: lastStatus, message: msg });
    throw new GrokError(lastStatus ? kindFor(lastStatus) : 'network', msg || ('HTTP ' + (lastStatus || 404)), { status: lastStatus || 404, endpoint: lastPath });
  }

  function bodyFor({ conversationId, message, promptMetadata, model, reasoning = false, fileAttachments = [] }) {
    return {
      responses: [{ message, sender: 1, promptSource: '', fileAttachments: fileAttachments || [] }],
      systemPromptName: '',
      grokModelOptionId: model,
      conversationId,
      returnSearchResults: true,
      returnCitations: true,
      promptMetadata: promptMetadata || { promptSource: 'NATURAL', action: 'INPUT' },
      imageGenerationCount: 4,
      requestFeatures: { eagerTweets: true, serverHistory: true },
      enableSideBySide: true,
      toolOverrides: {},
      isDeepsearch: false,
      isReasoning: !!reasoning,
    };
  }

  async function post(ep, payload, signal) {
    return fetch(ep.url, { method: 'POST', credentials: 'include', signal, headers: await headers('POST', ep.path), body: JSON.stringify(payload) });
  }

  // send() resolves when the stream ends. onLine(obj) gets every parsed JSON line.
  // reasoning (Expert) and fileAttachments are optional; without them the body is exactly 1.4.22's.
  async function send({ conversationId, message, promptMetadata, onLine, signal, reasoning = false, fileAttachments = [] }) {
    let think = !!reasoning;
    const eps = goodEndpoint ? [goodEndpoint, ...endpoints().filter((e) => e.url !== goodEndpoint.url)] : endpoints();
    const models = goodModel ? [goodModel, ...MODELS.filter((m) => m !== goodModel)] : MODELS;
    let res = null, used = null, model = models[0], lastErr = null;
    outer: for (const ep of eps) {
      for (let mi = 0; mi < models.length; mi++) {
        model = models[mi];
        try {
          res = await post(ep, bodyFor({ conversationId, message, promptMetadata, model, reasoning: think, fileAttachments }), signal);
        } catch (e) {
          if (e?.name === 'AbortError') throw new GrokError('aborted', 'aborted');
          warn('POST', ep.url, 'network/CORS error', String(e?.message || e), '– trying the next endpoint');
          lastErr = new GrokError('network', 'Couldn’t reach Grok (' + (e?.message || e) + ')', { endpoint: ep.url });
          res = null;
          continue outer;
        }
        log('POST', ep.url, { model }, '→ HTTP', res.status);
        if (res.status === 404 || res.status === 405) { lastErr = new GrokError('changed', 'Grok endpoint not found (HTTP ' + res.status + ')', { status: res.status, endpoint: ep.url }); res = null; continue outer; }
        if (res.status === 400 || res.status === 422) {
          const t = await res.text();
          warn('add_response rejected the request', { status: res.status, model, reasoning: think, message: errText(t) });
          lastErr = new GrokError('changed', errText(t) || ('HTTP ' + res.status), { status: res.status, endpoint: ep.url });
          res = null;
          if (think) { think = false; mi--; warn('Expert (isReasoning) was rejected – asking again without it'); continue; }
          continue; // maybe the model id: try the next one
        }
        used = ep;
        break outer;
      }
    }
    if (!res) throw lastErr || new GrokError('changed', 'Grok didn’t answer');
    if (!res.ok) {
      const t = await res.text();
      const msg = errText(t);
      warn('add_response failed', { status: res.status, endpoint: used.url, message: msg });
      throw new GrokError(kindFor(res.status), msg || ('HTTP ' + res.status), { status: res.status, endpoint: used.url });
    }
    goodEndpoint = used; goodModel = model;
    if (!res.body) throw new GrokError('empty', 'Grok returned no stream', { endpoint: used.url });
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '', lines = 0;
    const handle = (line) => {
      line = line.trim();
      if (!line) return;
      let obj;
      try { obj = JSON.parse(line); } catch { warn('unparsable stream line', line.slice(0, 160)); return; }
      lines++;
      if (lines <= 3) log('stream line', lines, line.slice(0, 200));
      onLine?.(obj);
    };
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) { handle(buf.slice(0, i)); buf = buf.slice(i + 1); }
      }
      buf += dec.decode();
      handle(buf);
    } catch (e) {
      if (e?.name === 'AbortError') throw new GrokError('aborted', 'aborted');
      throw new GrokError('network', 'The Grok stream broke off (' + (e?.message || e) + ')', { endpoint: used.url });
    }
    log('stream done', { endpoint: used.label, model, reasoning: think, lines });
    return { endpoint: used.url, model, lines, reasoning: think };
  }

  // ---- 1.4.23: history, conversation items, attachments (X's own web endpoints, same session headers) ----
  const HISTORY = { id: '9Hyh5D4-WXLnExZkONSkZg', name: 'GrokHistory' };
  const ITEMS = { id: 'LXb-pfaedDsQKHE_rCJhcQ', name: 'GrokConversationItemsByRestId' };
  const ITEM_FEATURES = {"creator_subscriptions_tweet_preview_api_enabled":true,"premium_content_api_read_enabled":false,"communities_web_enable_tweet_community_results_fetch":true,"c9s_tweet_anatomy_moderator_badge_enabled":true,"responsive_web_grok_analyze_button_fetch_trends_enabled":false,"responsive_web_grok_analyze_post_followups_enabled":true,"rweb_cashtags_composer_attachment_enabled":true,"responsive_web_jetfuel_frame":true,"rweb_sports_post_context_enabled":true,"x_elections_post_context_enabled":true,"responsive_web_grok_share_attachment_enabled":true,"responsive_web_grok_annotations_enabled":true,"articles_preview_enabled":true,"responsive_web_edit_tweet_api_enabled":true,"rweb_conversational_replies_downvote_enabled":false,"graphql_is_translatable_rweb_tweet_is_translatable_enabled":true,"view_counts_everywhere_api_enabled":true,"longform_notetweets_consumption_enabled":true,"responsive_web_twitter_article_tweet_consumption_enabled":true,"content_disclosure_indicator_enabled":true,"content_disclosure_ai_generated_indicator_enabled":true,"responsive_web_grok_show_grok_translated_post":true,"responsive_web_grok_analysis_button_from_backend":true,"post_ctas_fetch_enabled":true,"rweb_cashtags_enabled":true,"freedom_of_speech_not_reach_fetch_enabled":true,"standardized_nudges_misinfo":true,"tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled":true,"longform_notetweets_rich_text_read_enabled":true,"longform_notetweets_inline_media_enabled":false,"profile_label_improvements_pcf_label_in_post_enabled":true,"responsive_web_profile_redirect_enabled":true,"rweb_tipjar_consumption_enabled":false,"verified_phone_label_enabled":false,"responsive_web_nested_quote_preview_enabled":true,"responsive_web_grok_image_annotation_enabled":true,"responsive_web_grok_imagine_annotation_enabled":true,"responsive_web_grok_community_note_auto_translation_is_enabled":true,"responsive_web_graphql_timeline_navigation_enabled":true};

  async function gqlGet(op, variables, features, signal) {
    const qid = await discoverGrokOpId(op.name, op.id);
    const qsFull = 'variables=' + encodeURIComponent(JSON.stringify(variables || {})) + (features ? '&features=' + encodeURIComponent(JSON.stringify(features)) : '');
    const qsRelay = 'variables=' + encodeURIComponent(JSON.stringify(variables || {}));
    const attempts = [
      { base: 'https://api.x.com', path: '/graphql/' + qid + '/' + op.name, qs: qsRelay },
      { base: location.origin, path: '/i/api/graphql/' + qid + '/' + op.name, qs: qsFull },
    ];
    let lastStatus = 0, lastBody = '', lastPath = '';
    for (const att of attempts) {
      lastPath = att.base + att.path;
      let res;
      try {
        const h = await headers('GET', att.path); delete h['content-type'];
        res = await fetch(att.base + att.path + '?' + att.qs, { method: 'GET', credentials: 'include', signal, headers: h });
      } catch (e) {
        if (e?.name === 'AbortError') throw new GrokError('aborted', 'aborted');
        continue;
      }
      const body = await res.text();
      lastStatus = res.status;
      lastBody = body;
      log('GET', att.base + att.path, '→ HTTP', res.status);
      let json = null; try { json = JSON.parse(body); } catch { /* not json */ }
      if (res.ok && json?.data) return json.data;
      if (res.status === 404 || res.status === 405) continue;
      throw new GrokError(res.ok ? 'changed' : kindFor(res.status), errText(body) || ('HTTP ' + res.status), { status: res.status, endpoint: lastPath });
    }
    throw new GrokError(lastStatus ? kindFor(lastStatus) : 'network', errText(lastBody) || ('HTTP ' + (lastStatus || 404)), { status: lastStatus || 404, endpoint: lastPath });
  }
  // → { items: [{ id, title, createdAt }], cursor }
  async function history({ cursor, signal } = {}) {
    const data = await gqlGet(HISTORY, cursor ? { cursor } : {}, null, signal);
    const h = data.grok_conversation_history || {};
    const items = (h.items || []).map((it) => ({
      id: String(it?.grokConversation?.rest_id || it?.grokConversation?.id || it?.grok_conversation?.rest_id || it?.id || ''),
      title: String(it?.title || it?.grokConversation?.title || ''),
      createdAt: Number(it?.created_at_ms || 0) || null,
    })).filter((x) => /^\d+$/.test(x.id));
    log('history:', items.length, 'conversations');
    return { items, cursor: h.cursor || null };
  }
  // → [{ sender: 'User'|'Agent', message, createdAt }] oldest first
  async function conversationItems(restId, { signal } = {}) {
    const data = await gqlGet(ITEMS, { restId: String(restId) }, ITEM_FEATURES, signal);
    const items = (data.grok_conversation_items_by_rest_id?.items || []).map((it) => ({
      sender: it?.sender === 'User' || it?.sender === 1 || it?.sender_type === 'User' ? 'User' : 'Agent',
      message: String(it?.message || ''),
      createdAt: Number(it?.created_at_ms || 0) || 0,
    }));
    items.sort((a, b) => a.createdAt - b.createdAt);
    log('conversation', restId, ':', items.length, 'items');
    return items;
  }
  // X web's Grok upload: POST api.x.com/2/grok/attachment.json (FormData "image") → { fileName, mediaId, mimeType, url }
  async function uploadAttachment(file, { signal } = {}) {
    const path = '/2/grok/attachment.json';
    const url = 'https://api.x.com' + path;
    const h = await headers('POST', path, { 'x-xai-request-id': (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())) });
    delete h['content-type'];
    const fd = new FormData(); fd.append('image', file, file.name || 'file');
    let res;
    try { res = await fetch(url, { method: 'POST', credentials: 'include', signal, headers: h, body: fd }); } catch (e) {
      if (e?.name === 'AbortError') throw new GrokError('aborted', 'aborted');
      throw new GrokError('network', 'Upload failed (' + (e?.message || e) + ')', { endpoint: url });
    }
    const body = await res.text();
    log('POST', url, '(upload', file.name, file.size + ' bytes) → HTTP', res.status);
    let j = null; try { j = JSON.parse(body); } catch { /* not json */ }
    if (!res.ok || !j?.mediaId) throw new GrokError(res.ok ? 'changed' : kindFor(res.status), errText(body) || ('HTTP ' + res.status), { status: res.status, endpoint: url });
    return { fileName: j.fileName || file.name, mediaId: String(j.mediaId), mimeType: j.mimeType || file.type, url: j.url || (url + '?mediaId=' + j.mediaId) };
  }

  globalThis.XClipGrokChat = { createConversation, send, history, conversationItems, uploadAttachment, GrokError, _bodyFor: bodyFor, _endpoints: endpoints, CREATE, HISTORY, ITEMS };
})();
