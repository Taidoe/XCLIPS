// XClips MV3 service worker — routes toolbar clicks and keyboard shortcut to the active X tab.
const X_SITE_PATTERN = /^https:\/\/(?:www\.)?x\.com\//i;
const FALLBACK_BOOKMARKS = 'https://x.com/i/bookmarks';

function handleActionClick(activeTab) {
  const id = activeTab?.id;
  if (typeof id !== 'number') return;
  chrome.tabs.sendMessage(id, { type: 'xc-open-from-page' }).catch(() => {
    if (X_SITE_PATTERN.test(activeTab.url || '')) {
      chrome.tabs.reload(id, {});
    } else {
      chrome.tabs.create({ url: FALLBACK_BOOKMARKS, active: true });
    }
  });
}

chrome.action.onClicked.addListener(handleActionClick);

// Serve extension CSS text to content scripts for Document PiP injection (bypasses x.com CSP).
const PIP_CSS_FILES = ['src/xc-player.css', 'src/composer.css'];
let cachedPipCss = null;

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  // v1.4.68: stream a video straight to disk through the browser download manager.
  if (msg?.type === 'xc-download-video') {
    const url = String(msg.url || '');
    if (!/^https:\/\/(?:[a-z0-9-]+\.)*twimg\.com\//i.test(url) || !chrome.downloads?.download) {
      sendResponse({ ok: false, error: 'download-unavailable' });
      return false;
    }
    const filename = String(msg.filename || 'xclip-video.mp4').replace(/[\\/:*?"<>|]+/g, '_');
    try {
      chrome.downloads.download({ url, filename, saveAs: false }, (id) => {
        const err = chrome.runtime.lastError;
        if (err || typeof id !== 'number') sendResponse({ ok: false, error: err?.message || 'download-failed' });
        else sendResponse({ ok: true, id });
      });
    } catch (e) {
      sendResponse({ ok: false, error: String(e?.message || e) });
    }
    return true;
  }
  if (msg?.type === 'xc-pscp-fetch') {
    const url = String(msg.url || '');
    if (!/^https:\/\/(?:[a-z0-9-]+\.)?(?:pscp|periscope)\.tv\//i.test(url)) {
      sendResponse({ ok: false, error: 'blocked-host' });
      return false;
    }
    const method = String(msg.method || 'POST').toUpperCase();
    const init = {
      method,
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      ...(typeof AbortSignal?.timeout === 'function' ? { signal: AbortSignal.timeout(15000) } : {}),
      ...(method !== 'GET' && msg.body !== undefined ? { body: typeof msg.body === 'string' ? msg.body : JSON.stringify(msg.body) } : {}),
    };
    fetch(url, init).then(async (resp) => {
      const txt = await resp.text();
      let data = null;
      try { data = txt ? JSON.parse(txt) : null; } catch { data = null; }
      sendResponse({ ok: resp.ok, status: resp.status, data });
    }).catch((err) => {
      sendResponse({ ok: false, error: String(err?.message || err) });
    });
    return true;
  }
  // Proxy X's public oEmbed endpoint for the "Embed this post" dialog (avoids page CORS).
  if (msg?.type === 'xc-oembed-fetch') {
    const url = String(msg.url || '');
    if (!/^https:\/\/publish\.(?:x|twitter)\.com\/oembed\?/i.test(url)) {
      sendResponse({ ok: false, error: 'blocked-host' });
      return false;
    }
    fetch(url, { headers: { accept: 'application/json' }, ...(typeof AbortSignal?.timeout === 'function' ? { signal: AbortSignal.timeout(15000) } : {}) }).then(async (resp) => {
      let data = null;
      try { data = await resp.json(); } catch { data = null; }
      sendResponse({ ok: resp.ok, status: resp.status, data });
    }).catch((err) => {
      sendResponse({ ok: false, error: String(err?.message || err) });
    });
    return true;
  }
  if (msg?.type !== 'xc-get-pip-css') return undefined;
  if (cachedPipCss && Object.keys(cachedPipCss).length >= PIP_CSS_FILES.length) {
    sendResponse({ ok: true, files: cachedPipCss });
    return false;
  }
  Promise.all(
    PIP_CSS_FILES.map(async (rel) => {
      try {
        const resp = await fetch(chrome.runtime.getURL(rel));
        return [rel, resp.ok ? await resp.text() : ''];
      } catch {
        return [rel, ''];
      }
    })
  ).then((entries) => {
    const files = Object.fromEntries(entries.filter(([, txt]) => Boolean(txt)));
    if (Object.keys(files).length >= PIP_CSS_FILES.length) cachedPipCss = files;
    sendResponse({ ok: true, files });
  }).catch((err) => {
    sendResponse({ ok: false, error: String(err?.message || err) });
  });
  return true;
});
