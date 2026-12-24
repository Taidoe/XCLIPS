// XClips Clean-Room Native Share Popover & Send via Chat Modal
(() => {
  'use strict';

  const INBOX_CACHE_KEY = 'xc_share_inbox_v1';
  const INBOX_CACHE_TTL = 10 * 60 * 1000;
  let cachedInboxRows = null;
  let cachedInboxAt = 0;
  let inflightInbox = null;

  function readCachedInbox() {
    if (Array.isArray(cachedInboxRows) && (Date.now() - cachedInboxAt) < INBOX_CACHE_TTL) {
      return cachedInboxRows;
    }
    try {
      const raw = sessionStorage.getItem(INBOX_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.rows) && (Date.now() - Number(parsed.at || 0)) < INBOX_CACHE_TTL) {
          cachedInboxRows = parsed.rows;
          cachedInboxAt = Number(parsed.at || Date.now());
          return cachedInboxRows;
        }
      }
    } catch { /* ignore */ }
    return null;
  }

  function writeCachedInbox(rows) {
    if (!Array.isArray(rows)) return;
    cachedInboxRows = rows;
    cachedInboxAt = Date.now();
    try {
      sessionStorage.setItem(INBOX_CACHE_KEY, JSON.stringify({ at: cachedInboxAt, rows: rows.slice(0, 80) }));
    } catch { /* ignore */ }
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

  function applyXChatGroupCacheToRows(rows, cache) {
    if (!Array.isArray(rows) || !cache || typeof cache !== 'object') return rows;
    for (const r of rows) {
      if (!r || (!r.isGroup && r.type !== 'GROUP_DM')) continue;
      const cid = String(r.conversationId || r.id || '').trim();
      if (!cid) continue;
      const bare = cid.replace(/^g/i, '');
      let hit = cache[cid] || cache['g' + bare] || cache[bare];
      if (!hit || !hit.name) {
        const mem = Array.isArray(r.xchatMembers) ? r.xchatMembers : [];
        const hs = mem.map((m) => String(m?.handle || '').replace(/^@/, '').toLowerCase()).filter(Boolean);
        const sub = String(r.subtitle || '') + ' ' + String(r.name || '');
        for (const v of Object.values(cache)) {
          if (!v || !v.name || !Array.isArray(v.handles) || !v.handles.length) continue;
          const ok = hs.length ? v.handles.every((h) => hs.includes(String(h).toLowerCase()))
            : v.handles.every((h) => sub.toLowerCase().includes('@' + String(h).toLowerCase()));
          if (ok && (hs.length || /@/.test(sub))) { hit = { ...(hit || {}), ...v }; break; }
        }
      }
      if (!hit) continue;
      if (hit.name) {
        r.name = hit.name;
        r.hasCustomName = true;
        r.searchText = [hit.name, r.searchText || ''].filter(Boolean).join(' ');
      }
      if (hit.avatar) {
        r.avatar = hit.avatar;
        r.avatars = [];
        r.groupAvatars = [];
        r.hasCustomAvatar = true;
      }
    }
    return rows;
  }

  function fetchInboxDedup(api) {
    if (!api?.dmInbox) return Promise.resolve([]);
    if (inflightInbox) return inflightInbox;
    inflightInbox = Promise.all([Promise.resolve(api.dmInbox()), readXChatGroupCache()])
      .then(([rows, groupCache]) => {
        const arr = applyXChatGroupCacheToRows(Array.isArray(rows) ? rows : [], groupCache);
        if (arr.length) writeCachedInbox(arr);
        return arr;
      })
      .finally(() => { inflightInbox = null; });
    return inflightInbox;
  }

  function prefetchInbox(api) {
    if (!api?.dmInbox) return;
    const existing = readCachedInbox();
    if (existing && (Date.now() - cachedInboxAt) < 90 * 1000) return;
    fetchInboxDedup(api).catch(() => {});
  }

  function postUrl(item) {
    const handle = item?.user?.screenName || item?.screenName || 'i';
    const id = item?.id || '';
    return id ? 'https://x.com/' + handle + '/status/' + id : location.href;
  }

  function initialsFor(name) {
    const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function normalizeAvatarUrl(url) {
    const s = String(url || '').trim();
    if (!s) return '';
    if (s.includes('pbs.twimg.com/profile_images/') && s.includes('_normal.')) {
      return s.replace('_normal.', '_bigger.');
    }
    return s;
  }

  function createAvatarNode(entry) {
    const box = document.createElement('div');
    box.className = 'xc-dm-avatar';

    const makeFallback = () => {
      box.classList.remove('is-group-stack', 'is-trio');
      box?.replaceChildren();
      const fb = document.createElement('span');
      fb.className = 'xc-dm-avatar-fallback';
      fb.textContent = initialsFor(entry.name || entry.subtitle);
      box.appendChild(fb);
    };

    const makeImg = (url, cls, onFail) => {
      const img = document.createElement('img');
      img.className = cls;
      img.src = url;
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.loading = 'eager';
      img.draggable = false;
      img.addEventListener('error', () => {
        // A handful of older pictures only exist at the _normal size.
        if (!img.dataset.retried && /_(bigger|200x200)\./.test(img.getAttribute('src') || '')) {
          img.dataset.retried = '1';
          img.src = img.getAttribute('src').replace(/_(bigger|200x200)\./, '_normal.');
          return;
        }
        onFail(img);
      });
      return img;
    };

    const singleUrl = normalizeAvatarUrl(entry.avatar);
    const rawGroup = Array.isArray(entry.groupAvatars) ? entry.groupAvatars
      : (Array.isArray(entry.avatars) ? entry.avatars : []);
    const groupUrls = rawGroup.map(normalizeAvatarUrl).filter(Boolean).slice(0, 3);

    if (!singleUrl && entry.isGroup && groupUrls.length >= 2) {
      box.classList.add('is-group-stack');
      if (groupUrls.length === 3) box.classList.add('is-trio');
      groupUrls.forEach((u) => {
        const cell = document.createElement('span');
        cell.className = 'xc-dm-avatar-cell';
        cell.appendChild(makeImg(u, 'xc-dm-avatar-mini', (img) => {
          cell.remove();
          if (!box.querySelector('img')) makeFallback();
        }));
        box.appendChild(cell);
      });
      return box;
    }

    if (singleUrl) {
      box.appendChild(makeImg(singleUrl, 'xc-dm-avatar-img', () => makeFallback()));
      return box;
    }

    makeFallback();
    return box;
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        return true;
      } catch {
        return false;
      }
    }
  }

  function openBookmarkFolderMenu(rootEl, anchorEl, item, notify) {
    const old = rootEl.querySelector('.xc-folder-pop');
    if (old) old.remove();

    const pop = document.createElement('div');
    pop.className = 'xc-menu-pop xc-folder-pop';
    const title = document.createElement('div');
    title.className = 'xc-menu-heading';
    title.textContent = 'Bookmark to Folder';
    pop.appendChild(title);

    const loading = document.createElement('div');
    loading.className = 'xc-menu-empty';
    loading.textContent = 'Loading folders...';
    pop.appendChild(loading);

    rootEl.appendChild(pop);
    positionMenu(pop, anchorEl);

    const api = globalThis.XC_API;
    Promise.resolve(api?.bookmarkFolders?.() || [])
      .then((folders) => {
        loading.remove();
        if (!folders.length) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'xc-menu-item';
          btn.append(globalThis.XC_ICONS.createIcon('bookmark', 18), Object.assign(document.createElement('span'), { textContent: 'Save to All Bookmarks' }));
          btn.addEventListener('click', async () => {
            pop.remove();
            try {
              await api?.setBookmark?.(item.id, true);
              notify?.('Added to Bookmarks');
            } catch {
              notify?.('Could not save bookmark');
            }
          });
          pop.appendChild(btn);
          return;
        }
        for (const f of folders) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'xc-menu-item';
          btn.append(globalThis.XC_ICONS.createIcon('folder', 18), Object.assign(document.createElement('span'), { textContent: f.name }));
          btn.addEventListener('click', async () => {
            pop.remove();
            try {
              await api?.bookmarkToFolder?.(item.id, f.id);
              notify?.('Saved to ' + f.name);
            } catch {
              notify?.('Could not save to folder');
            }
          });
          pop.appendChild(btn);
        }
      })
      .catch(() => {
        loading.textContent = 'Could not load folders';
      });

    attachOutsideDismiss(pop, anchorEl);
  }

  function positionMenu(pop, anchorEl) {
    const pad = 8;
    const ownerDoc = pop?.ownerDocument || document;
    const ownerWin = ownerDoc.defaultView || window;
    const vw = ownerWin.innerWidth;
    const vh = ownerWin.innerHeight;
    const ar = anchorEl.getBoundingClientRect();
    const pr = pop.getBoundingClientRect();
    const mw = pr.width || 228;
    const mh = pr.height || 180;
    let left = ar.left - mw - 8;
    if (left < pad) left = ar.right + 8;
    left = Math.max(pad, Math.min(left, vw - mw - pad));
    let top = ar.top;
    if (top + mh > vh - pad) top = Math.max(pad, ar.bottom - mh);
    top = Math.max(pad, Math.min(top, vh - mh - pad));
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';
  }

  function attachOutsideDismiss(pop, anchorEl) {
    const ownerDoc = pop?.ownerDocument || document;
    const onDown = (e) => {
      if (!pop.isConnected) {
        ownerDoc.removeEventListener('pointerdown', onDown, true);
        return;
      }
      if (pop.contains(e.target) || (anchorEl && anchorEl.contains(e.target))) return;
      pop.remove();
      ownerDoc.removeEventListener('pointerdown', onDown, true);
    };
    setTimeout(() => ownerDoc.addEventListener('pointerdown', onDown, true), 0);
  }

  function openSharePopover(rootEl, anchorEl, item, opts = {}) {
    const existing = rootEl.querySelector('.xc-share-pop');
    if (existing) {
      existing.remove();
      return null;
    }

    const notify = opts.notify || (() => {});
    const url = postUrl(item);
    const ownerDoc = rootEl?.ownerDocument || document;
    const ownerWin = ownerDoc.defaultView || window;
    const inPip = ownerWin !== window;

    const pop = ownerDoc.createElement('div');
    pop.className = 'xc-menu-pop xc-share-pop';
    pop.setAttribute('role', 'menu');

    const actions = [
      {
        icon: 'chat',
        label: 'Send via Chat',
        onClick: () => {
          pop.remove();
          if (typeof opts.onSendViaChat === 'function') opts.onSendViaChat(item);
          else openSendViaChatModal(rootEl, item, opts);
        },
      },
      {
        icon: 'link',
        label: 'Copy link',
        onClick: async () => {
          pop.remove();
          const ok = await copyText(url);
          notify(ok ? 'Link copied' : 'Could not copy link');
        },
      },
      {
        icon: 'share',
        label: 'Share post via ...',
        onClick: async () => {
          pop.remove();
          const shareNav = ownerWin?.navigator;
          if (!inPip && typeof shareNav?.share === 'function') {
            try {
              await shareNav.share({ url, text: item?.text || '' });
              return;
            } catch { /* user cancelled or unsupported */ }
          } else if (inPip && typeof shareNav?.share === 'function') {
            try {
              await shareNav.share({ url, text: item?.text || '' });
              return;
            } catch { /* fall back strictly inside PiP, never main window */ }
          }
          openSendViaChatModal(rootEl, item, opts);
        },
      },
      {
        icon: 'folder',
        label: 'Bookmark to Folder',
        onClick: () => {
          pop.remove();
          openBookmarkFolderMenu(rootEl, anchorEl, item, notify);
        },
      },
    ];

    for (const act of actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'xc-menu-item';
      btn.setAttribute('role', 'menuitem');
      btn.append(
        globalThis.XC_ICONS.createIcon(act.icon, 18),
        Object.assign(document.createElement('span'), { textContent: act.label }),
      );
      btn.addEventListener('click', act.onClick);
      pop.appendChild(btn);
    }

    rootEl.appendChild(pop);
    positionMenu(pop, anchorEl);
    attachOutsideDismiss(pop, anchorEl);
    return pop;
  }

  function openSendViaChatModal(rootEl, item, opts = {}) {
    const old = rootEl.querySelector('.xc-share-backdrop');
    if (old) old.remove();
    rootEl.querySelector('.xc-share-docked')?.remove();

    const notify = opts.notify || (() => {});
    const url = postUrl(item);
    const api = globalThis.XC_API;

    const backdrop = document.createElement('div');
    backdrop.className = 'xc-share-backdrop';

    const modal = document.createElement('div');
    modal.className = 'xc-share-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Send via Chat');

    const handle = document.createElement('div');
    handle.className = 'xc-share-handle';
    modal.appendChild(handle);

    // Search header
    const searchRow = document.createElement('div');
    searchRow.className = 'xc-share-search-row';

    const searchBox = document.createElement('div');
    searchBox.className = 'xc-share-search-box';
    searchBox.appendChild(globalThis.XC_ICONS.createIcon('search', 16, 'xc-share-search-ico'));

    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'xc-share-search-input';
    searchInput.placeholder = 'Search';
    searchInput.setAttribute('aria-label', 'Search people and groups');
    searchBox.appendChild(searchInput);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'xc-share-close';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.appendChild(globalThis.XC_ICONS.createIcon('close', 18));
    const dismiss = () => {
      const docked = backdrop.classList.contains('xc-share-docked');
      backdrop.remove();
      if (docked && typeof opts.onDismiss === 'function') opts.onDismiss();
    };
    closeBtn.addEventListener('click', dismiss);

    searchRow.append(searchBox, closeBtn);
    modal.appendChild(searchRow);

    // Recipients list
    const listEl = document.createElement('div');
    listEl.className = 'xc-share-list';
    listEl.innerHTML = '<div class="xc-share-status">Loading recent chats...</div>';
    modal.appendChild(listEl);

    // Multi-select compose & send footer (visible when >=1 selected)
    const sendFooter = document.createElement('div');
    sendFooter.className = 'xc-share-send-bar';
    sendFooter.hidden = true;

    const noteInput = document.createElement('input');
    noteInput.type = 'text';
    noteInput.className = 'xc-share-note-input';
    noteInput.placeholder = 'Add a comment...';

    const sendBtn = document.createElement('button');
    sendBtn.type = 'button';
    sendBtn.className = 'xc-share-send-btn';
    sendBtn.textContent = 'Send';
    sendFooter.append(noteInput, sendBtn);
    modal.appendChild(sendFooter);

    // Bottom 7-target share bar
    const targetsBar = document.createElement('div');
    targetsBar.className = 'xc-share-targets';

    const encodedUrl = encodeURIComponent(url);
    const encodedText = encodeURIComponent((item?.text || '').slice(0, 140) + ' ' + url);

    const targets = [
      {
        id: 'copy',
        label: 'Copy Link',
        icon: 'link',
        bg: '#2f3336',
        fg: '#ffffff',
        action: async () => {
          const ok = await copyText(url);
          notify(ok ? 'Link copied' : 'Could not copy link');
          dismiss();
        },
      },
      {
        id: 'native',
        label: 'Share via...',
        icon: 'share',
        bg: '#2f3336',
        fg: '#ffffff',
        action: async () => {
          const shareWin = rootEl?.ownerDocument?.defaultView || window;
          const shareNav = shareWin?.navigator;
          if (typeof shareNav?.share === 'function') {
            try { await shareNav.share({ url, text: item?.text || '' }); dismiss(); return; } catch { /* ignore */ }
          }
          await copyText(url);
          notify('Link copied to share');
          dismiss();
        },
      },
      {
        id: 'messages',
        label: 'Messages',
        icon: 'messages',
        bg: '#34c759',
        fg: '#ffffff',
        action: () => { window.open('sms:?&body=' + encodedText, '_blank', 'noopener'); dismiss(); },
      },
      {
        id: 'telegram',
        label: 'Telegram',
        icon: 'telegram',
        bg: '#26a5e4',
        fg: '#ffffff',
        action: () => { window.open('https://t.me/share/url?url=' + encodedUrl, '_blank', 'noopener'); dismiss(); },
      },
      {
        id: 'mail',
        label: 'Mail',
        icon: 'mail',
        bg: '#007aff',
        fg: '#ffffff',
        action: () => { window.open('mailto:?subject=' + encodeURIComponent('Post on X') + '&body=' + encodedText, '_blank', 'noopener'); dismiss(); },
      },
      {
        id: 'whatsapp',
        label: 'WhatsApp',
        icon: 'whatsapp',
        bg: '#25d366',
        fg: '#ffffff',
        action: () => { window.open('https://wa.me/?text=' + encodedText, '_blank', 'noopener'); dismiss(); },
      },
      {
        id: 'community',
        label: 'Community',
        icon: 'community',
        bg: '#1d9bf0',
        fg: '#ffffff',
        action: () => { window.open('https://x.com/compose/post?text=' + encodedUrl, '_blank', 'noopener'); dismiss(); },
      },
    ];

    const targetsWrap = document.createElement('div');
    targetsWrap.className = 'xc-share-targets-wrap';

    const prevArrow = document.createElement('button');
    prevArrow.type = 'button';
    prevArrow.className = 'xc-share-targets-arrow is-prev';
    prevArrow.setAttribute('aria-label', 'Previous share options');
    prevArrow.appendChild(globalThis.XC_ICONS.createIcon('chevronLeft', 18));

    const targetsViewport = document.createElement('div');
    targetsViewport.className = 'xc-share-targets-viewport';

    const nextArrow = document.createElement('button');
    nextArrow.type = 'button';
    nextArrow.className = 'xc-share-targets-arrow is-next';
    nextArrow.setAttribute('aria-label', 'More share options');
    nextArrow.appendChild(globalThis.XC_ICONS.createIcon('chevronRight', 18));

    for (const t of targets) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'xc-share-target';
      btn.dataset.target = t.id;

      const circle = document.createElement('span');
      circle.className = 'xc-share-target-circle';
      circle.appendChild(globalThis.XC_ICONS.createIcon(t.icon, 20));

      const lbl = document.createElement('span');
      lbl.className = 'xc-share-target-label';
      lbl.textContent = t.label;

      btn.append(circle, lbl);
      btn.addEventListener('click', t.action);
      targetsBar.appendChild(btn);
    }

    let carouselOffset = 0;
    let visibleSlots = 4;

    const syncCarousel = () => {
      const vw = targetsViewport.clientWidth || 280;
      visibleSlots = Math.max(3, Math.min(targets.length, Math.floor(vw / 66)));
      targetsBar.style.setProperty('--xc-share-cols', String(visibleSlots));
      const maxOffset = Math.max(0, targets.length - visibleSlots);
      carouselOffset = Math.max(0, Math.min(carouselOffset, maxOffset));
      const pct = (carouselOffset * 100) / visibleSlots;
      targetsBar.style.transform = 'translate3d(-' + pct + '%, 0, 0)';
      prevArrow.disabled = carouselOffset <= 0;
      nextArrow.disabled = carouselOffset >= maxOffset;
      prevArrow.classList.toggle('is-hidden', maxOffset === 0);
      nextArrow.classList.toggle('is-hidden', maxOffset === 0);
    };

    prevArrow.addEventListener('click', () => {
      carouselOffset = Math.max(0, carouselOffset - visibleSlots);
      syncCarousel();
    });
    nextArrow.addEventListener('click', () => {
      const maxOffset = Math.max(0, targets.length - visibleSlots);
      carouselOffset = Math.min(maxOffset, carouselOffset + visibleSlots);
      syncCarousel();
    });
    targetsViewport.addEventListener('wheel', (e) => {
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(delta) < 12) return;
      e.preventDefault();
      const maxOffset = Math.max(0, targets.length - visibleSlots);
      carouselOffset = Math.max(0, Math.min(maxOffset, carouselOffset + (delta > 0 ? 1 : -1)));
      syncCarousel();
    }, { passive: false });

    targetsViewport.appendChild(targetsBar);
    targetsWrap.append(prevArrow, targetsViewport, nextArrow);
    modal.appendChild(targetsWrap);
    requestAnimationFrame(syncCarousel);
    // v1.4.58: PiP lays out in its own window/document; re-check overflow after layout settles and on PiP resize.
    const ownerWin = targetsViewport.ownerDocument?.defaultView || window;
    const lateSyncs = [setTimeout(syncCarousel, 60), setTimeout(syncCarousel, 250), setTimeout(syncCarousel, 600)];
    ownerWin.addEventListener('resize', syncCarousel);
    backdrop.addEventListener('xc-dismiss', () => {
      for (const t of lateSyncs) clearTimeout(t);
      ownerWin.removeEventListener('resize', syncCarousel);
    }, { once: true });
    const RO = ownerWin.ResizeObserver || (typeof ResizeObserver !== 'undefined' ? ResizeObserver : null);
    if (RO) {
      const cro = new RO(syncCarousel);
      cro.observe(targetsViewport);
      if (targetsWrap.parentElement) cro.observe(targetsWrap.parentElement);
      backdrop.addEventListener('xc-dismiss', () => cro.disconnect(), { once: true });
    }
    backdrop.appendChild(modal);
    if (opts.dock && opts.dock.host) {
      // Docked: fills the right side panel in place of the replies (same frame as Grok).
      backdrop.classList.add('xc-share-docked');
      modal.setAttribute('aria-modal', 'false');
      opts.dock.host.appendChild(backdrop);
      opts.dock.onMounted?.();
    } else {
      rootEl.appendChild(backdrop);
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) dismiss();
      });
    }

    const selected = new Map();
    let inboxEntries = [];
    let searchTimer = 0;

    function updateSendBar() {
      const count = selected.size;
      sendFooter.hidden = count === 0;
      sendBtn.textContent = count > 1 ? 'Send (' + count + ')' : 'Send';
    }

    function renderEntries(entries, emptyMsg) {
      listEl.innerHTML = '';
      if (!entries.length) {
        const empty = document.createElement('div');
        empty.className = 'xc-share-status';
        empty.textContent = emptyMsg || 'No contacts found';
        listEl.appendChild(empty);
        return;
      }

      for (const entry of entries) {
        const key = String(entry.conversationId || entry.recipientId || entry.id);
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'xc-share-row';
        row.dataset.key = key;
        const isOn = selected.has(key);
        row.classList.toggle('is-selected', isOn);
        row.setAttribute('aria-pressed', isOn ? 'true' : 'false');

        const av = createAvatarNode(entry);
        const meta = document.createElement('div');
        meta.className = 'xc-share-row-meta';

        const nameLine = document.createElement('div');
        nameLine.className = 'xc-share-row-name';
        const nameText = document.createElement('span');
        nameText.textContent = entry.name || 'Chat';
        nameLine.appendChild(nameText);
        if (entry.verified || entry.blueVerified || entry.verifiedType) {
          nameLine.appendChild(globalThis.XC_ICONS.createVerifiedBadge(entry.verifiedType, 17));
        }
        if (entry.affiliateBadge) {
          const aff = document.createElement('img');
          aff.className = 'xc-share-affiliate';
          aff.src = entry.affiliateBadge;
          aff.alt = '';
          aff.referrerPolicy = 'no-referrer';
          nameLine.appendChild(aff);
        }
        meta.appendChild(nameLine);

        const sub = entry.subtitle || (entry.screenName ? '@' + entry.screenName : '');
        if (sub && sub !== entry.name) {
          const subEl = document.createElement('div');
          subEl.className = 'xc-share-row-sub';
          subEl.textContent = sub;
          meta.appendChild(subEl);
        }

        const radio = document.createElement('span');
        radio.className = 'xc-share-radio';
        if (isOn) radio.appendChild(globalThis.XC_ICONS.createIcon('check', 13));

        row.append(av, meta, radio);
        row.addEventListener('click', () => {
          if (selected.has(key)) {
            selected.delete(key);
            row.classList.remove('is-selected');
            row.setAttribute('aria-pressed', 'false');
            radio.innerHTML = '';
          } else {
            selected.set(key, entry);
            row.classList.add('is-selected');
            row.setAttribute('aria-pressed', 'true');
            radio.innerHTML = '';
            radio.appendChild(globalThis.XC_ICONS.createIcon('check', 13));
          }
          updateSendBar();
        });
        listEl.appendChild(row);
      }
    }

    // Render cached contacts immediately (0ms), then refresh silently in the background
    const warmRows = readCachedInbox();
    if (warmRows && warmRows.length) {
      inboxEntries = warmRows;
      renderEntries(inboxEntries, 'No recent chats');
    }
    // v1.4.58: when the /i/chat group cache changes (a group name/avatar learned), refresh the rows.
    const onGroupCacheChanged = (changes, area) => {
      if (area && area !== 'local') return;
      if (!changes || !changes[XCHAT_GROUP_CACHE_KEY]) return;
      if (!backdrop.isConnected) { try { chrome.storage.onChanged.removeListener(onGroupCacheChanged); } catch { /* ignore */ } return; }
      cachedInboxRows = null;
      fetchInboxDedup(api).then((rows) => {
        if (!backdrop.isConnected || !Array.isArray(rows) || !rows.length) return;
        inboxEntries = rows;
        if (!searchInput.value.trim() && selected.size === 0) renderEntries(inboxEntries, 'No recent chats');
      }).catch(() => {});
    };
    try { chrome.storage.onChanged.addListener(onGroupCacheChanged); } catch { /* ignore */ }
    try { globalThis.__XC_SCAN_XCHAT_GROUPS?.(); } catch { /* ignore */ }

    fetchInboxDedup(api)
      .then((rows) => {
        if (!backdrop.isConnected) return;
        const fresh = Array.isArray(rows) ? rows : [];
        if (!fresh.length && inboxEntries.length) return;
        inboxEntries = fresh;
        if (!searchInput.value.trim() && selected.size === 0) {
          renderEntries(inboxEntries, 'No recent chats');
        }
      })
      .catch(() => {
        if (!backdrop.isConnected) return;
        if (!searchInput.value.trim() && !inboxEntries.length) {
          renderEntries([], 'Could not load recent chats');
        }
      });

    // Live search
    searchInput.addEventListener('input', () => {
      const q = searchInput.value.trim();
      clearTimeout(searchTimer);
      if (!q) {
        renderEntries(inboxEntries, 'No recent chats');
        return;
      }
      const lower = q.toLowerCase();
      const localMatches = inboxEntries.filter((e) =>
        String(e.name || '').toLowerCase().includes(lower) ||
        String(e.subtitle || e.screenName || '').toLowerCase().includes(lower) ||
        String(e.searchText || '').toLowerCase().includes(lower),
      );
      if (localMatches.length) renderEntries(localMatches);
      else listEl.innerHTML = '<div class="xc-share-status">Searching...</div>';

      searchTimer = setTimeout(async () => {
        try {
          const remote = await api?.searchUsers?.(q);
          if (searchInput.value.trim() !== q) return;
          const merged = [...localMatches];
          const seen = new Set(merged.map((m) => String(m.recipientId || m.conversationId || m.id)));
          for (const u of (remote || [])) {
            const k = String(u.recipientId || u.id);
            if (!seen.has(k)) {
              seen.add(k);
              merged.push(u);
            }
          }
          renderEntries(merged, 'No matching people');
        } catch {
          if (searchInput.value.trim() === q && !localMatches.length) {
            renderEntries([], 'No matching people');
          }
        }
      }, 180);
    });

    // Multi-select Send
    sendBtn.addEventListener('click', async () => {
      if (!selected.size) return;
      sendBtn.disabled = true;
      sendBtn.textContent = 'Sending...';
      const note = noteInput.value.trim();
      const messageText = note ? note + '\n' + url : url;
      let sent = 0;
      for (const entry of selected.values()) {
        try {
          await api?.sendDm?.({
            conversationId: entry.legacyConversationId || entry.conversationId || null,
            recipientId: entry.recipientId || null,
            text: messageText,
          });
          sent++;
        } catch { /* continue to next recipient */ }
      }
      if (sent > 0) {
        notify(sent === 1 ? 'Sent via Chat' : 'Sent to ' + sent + ' chats');
        dismiss();
      } else {
        sendBtn.disabled = false;
        updateSendBar();
        notify('Could not send message');
      }
    });

    return backdrop;
  }

  globalThis.XC_SHARE = {
    openSharePopover,
    openSendViaChatModal,
    prefetchInbox,
    isDockedOpen: (rootEl) => Boolean(rootEl?.querySelector?.('.xc-share-docked')),
    closeDocked: (rootEl, silent = false) => {
      const node = rootEl?.querySelector?.('.xc-share-docked');
      if (!node) return false;
      if (silent) node.classList.remove('xc-share-docked');
      node.querySelector('.xc-share-close')?.click();
      if (silent && node.isConnected) node.remove();
      return true;
    },
  };
})();
