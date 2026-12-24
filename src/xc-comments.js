// XClips Clean-Room Comments Drawer, Profile Hovercard & Grok Mount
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


  function formatCount(n) {
    const num = Number(n || 0);
    if (!Number.isFinite(num) || num <= 0) return '';
    if (num >= 1_000_000) return (num / 1_000_000).toFixed(num >= 10_000_000 ? 0 : 1).replace(/\.0$/, '') + 'M';
    if (num >= 1_000) return (num / 1_000).toFixed(num >= 100_000 ? 0 : 1).replace(/\.0$/, '') + 'K';
    return String(Math.round(num));
  }

  function formatRelTime(dateInput) {
    if (!dateInput) return '';
    const ts = Date.parse(dateInput);
    if (!Number.isFinite(ts)) return '';
    const diffSec = Math.max(1, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return diffSec + 's';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return diffMin + 'm';
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return diffHr + 'h';
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 7) return diffDay + 'd';
    const d = new Date(ts);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function buildRichText(text) {
    const frag = document.createDocumentFragment();
    const str = String(text || '');
    const tokenRe = /(https?:\/\/[^\s]+|@[A-Za-z0-9_]{1,20}|#[A-Za-z0-9_]+)/g;
    let cursor = 0;
    let m;
    while ((m = tokenRe.exec(str))) {
      if (m.index > cursor) {
        frag.appendChild(document.createTextNode(str.slice(cursor, m.index)));
      }
      const tok = m[0];
      const a = document.createElement('a');
      a.className = 'xc-accent-link';
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = tok;
      if (tok.startsWith('@')) {
        a.href = 'https://x.com/' + tok.slice(1);
      } else if (tok.startsWith('#')) {
        a.href = 'https://x.com/hashtag/' + encodeURIComponent(tok.slice(1));
      } else {
        a.href = tok;
      }
      a.addEventListener('click', (e) => e.stopPropagation());
      frag.appendChild(a);
      cursor = m.index + tok.length;
    }
    if (cursor < str.length) {
      frag.appendChild(document.createTextNode(str.slice(cursor)));
    }
    return frag;
  }

  function segCharLen(segs) {
    let n = 0;
    for (const s of segs || []) n += String(s.text || '').length;
    return n;
  }

  function trimSegments(segs, limit) {
    const out = [];
    let left = limit;
    for (const s of segs || []) {
      if (left <= 0) break;
      const t = String(s.text || '');
      if (t.length <= left) {
        out.push(s);
        left -= t.length;
      } else {
        out.push({ ...s, text: t.slice(0, left) + '…' });
        left = 0;
      }
    }
    return out;
  }

  function buildSegmentsFragment(segments, fallbackText = '') {
    if (!Array.isArray(segments) || !segments.length) return buildRichText(fallbackText);
    const frag = document.createDocumentFragment();
    for (const seg of segments) {
      const txt = String(seg.text || '');
      if (!txt) continue;
      if (seg.type === 'mention' || seg.type === 'hashtag' || seg.type === 'cashtag' || seg.type === 'url' || seg.href) {
        const a = document.createElement('a');
        a.className = 'xc-accent-link';
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = txt;
        a.href = seg.href || (seg.type === 'mention'
          ? 'https://x.com/' + txt.replace(/^@/, '')
          : seg.type === 'hashtag'
            ? 'https://x.com/hashtag/' + encodeURIComponent(txt.replace(/^#/, ''))
            : seg.type === 'cashtag'
              ? 'https://x.com/search?q=' + encodeURIComponent(txt)
              : txt);
        a.addEventListener('click', (e) => e.stopPropagation());
        frag.appendChild(a);
      } else {
        frag.appendChild(document.createTextNode(txt));
      }
    }
    return frag;
  }

  function buildMediaGrid(mediaList, compact = false) {
    const list = (mediaList || []).slice(0, 4);
    const grid = document.createElement('div');
    grid.className = 'xc-reply-media xc-reply-media-' + list.length + (compact ? ' is-compact' : '');
    if (list.length === 1) {
      const m = list[0];
      const ar = (m.w && m.h) ? (m.w / m.h) : (16 / 9);
      grid.style.aspectRatio = String(Math.max(0.75, Math.min(ar, 2)));
    }
    for (const m of list) {
      if (m.type === 'photo') {
        const a = document.createElement('a');
        a.className = 'xc-reply-media-cell';
        a.href = m.url ? (m.url.includes('?') ? m.url : m.url + '?name=orig') : '#';
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.addEventListener('click', (e) => e.stopPropagation());
        const img = document.createElement('img');
        img.src = m.url ? (m.url.includes('?') ? m.url : m.url + '?name=small') : '';
        img.alt = m.alt || 'Image';
        img.loading = 'lazy';
        img.referrerPolicy = 'no-referrer';
        a.appendChild(img);
        grid.appendChild(a);
      } else {
        const cell = document.createElement('div');
        cell.className = 'xc-reply-media-cell';
        cell.addEventListener('click', (e) => e.stopPropagation());
        const v = document.createElement('video');
        v.playsInline = true;
        v.muted = true;
        const isGif = m.type === 'gif' || m.type === 'animated_gif';
        if (m.src) v.src = m.src;
        if (m.poster) v.poster = m.poster;
        if (isGif) { v.loop = true; v.autoplay = true; v.preload = 'auto'; }
        else { v.controls = true; v.preload = 'none'; }
        cell.appendChild(v);
        if (isGif) {
          const badge = document.createElement('span');
          badge.className = 'xc-reply-media-badge';
          badge.textContent = 'GIF';
          cell.appendChild(badge);
        }
        grid.appendChild(cell);
      }
    }
    return grid;
  }

  function buildCardNode(card) {
    if (!card) return null;
    if (card.type === 'poll' && Array.isArray(card.choices)) {
      const box = document.createElement('div');
      box.className = 'xc-poll-card';
      const total = card.choices.reduce((acc, c) => acc + Number(c.count || 0), 0);
      const top = Math.max(0, ...card.choices.map((c) => Number(c.count || 0)));
      for (const ch of card.choices) {
        const pct = total > 0 ? Math.round((Number(ch.count || 0) / total) * 100) : 0;
        const row = document.createElement('div');
        row.className = 'xc-poll-row' + (top > 0 && Number(ch.count || 0) === top ? ' is-leader' : '');
        const bar = document.createElement('div');
        bar.className = 'xc-poll-bar';
        bar.style.width = pct + '%';
        const lbl = document.createElement('span');
        lbl.className = 'xc-poll-lbl';
        lbl.textContent = ch.label || '';
        const pctEl = document.createElement('span');
        pctEl.className = 'xc-poll-pct';
        pctEl.textContent = pct + '%';
        row.append(bar, lbl, pctEl);
        box.appendChild(row);
      }
      const meta = document.createElement('div');
      meta.className = 'xc-poll-meta';
      meta.textContent = formatCount(total) + ' votes' + (card.final ? ' · Final results' : '');
      box.appendChild(meta);
      return box;
    }
    if (card.url || card.title) {
      const a = document.createElement('a');
      a.className = 'xc-link-card';
      a.href = card.url || '#';
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.addEventListener('click', (e) => e.stopPropagation());
      if (card.image) {
        const img = document.createElement('img');
        img.className = 'xc-link-card-img';
        img.src = card.image;
        img.alt = '';
        img.loading = 'lazy';
        img.referrerPolicy = 'no-referrer';
        a.appendChild(img);
      }
      const info = document.createElement('div');
      info.className = 'xc-link-card-info';
      if (card.domain) {
        const dom = document.createElement('div');
        dom.className = 'xc-link-card-domain';
        dom.textContent = card.domain;
        info.appendChild(dom);
      }
      if (card.title) {
        const tit = document.createElement('div');
        tit.className = 'xc-link-card-title';
        tit.textContent = card.title;
        info.appendChild(tit);
      }
      a.appendChild(info);
      return a;
    }
    return null;
  }

  function buildQuotedNode(q) {
    if (!q) return null;
    const card = document.createElement('a');
    card.className = 'xc-quoted-card';
    card.href = q.screenName && q.id ? ('https://x.com/' + q.screenName + '/status/' + q.id) : '#';
    card.target = '_blank';
    card.rel = 'noopener noreferrer';
    card.addEventListener('click', (e) => e.stopPropagation());

    const head = document.createElement('div');
    head.className = 'xc-quoted-head';
    if (q.avatar) {
      const av = document.createElement('img');
      av.className = 'xc-quoted-avatar';
      av.src = q.avatar;
      av.alt = '';
      av.referrerPolicy = 'no-referrer';
      head.appendChild(av);
    }
    const nm = document.createElement('span');
    nm.className = 'xc-quoted-name';
    nm.textContent = q.name || q.screenName || 'User';
    head.appendChild(nm);
    if (q.blueVerified || q.verified) {
      head.appendChild(globalThis.XC_ICONS.createVerifiedBadge(q.verifiedType, 13));
    }
    const hd = document.createElement('span');
    hd.className = 'xc-quoted-handle';
    hd.textContent = (q.screenName ? '@' + q.screenName : '') + (q.createdAt ? ' · ' + formatRelTime(q.createdAt) : '');
    head.appendChild(hd);
    card.appendChild(head);

    if ((q.segments && q.segments.length) || q.text) {
      const txt = document.createElement('div');
      txt.className = 'xc-quoted-text';
      txt.appendChild(buildSegmentsFragment(q.segments, q.text));
      card.appendChild(txt);
    }
    if (q.media?.length) {
      card.appendChild(buildMediaGrid(q.media, true));
    }
    return card;
  }

  function positionAnchoredMenu(pop, anchorEl) {
    const pad = 8;
    const ownerWin = (pop.ownerDocument || document).defaultView || window;
    const vw = ownerWin.innerWidth;
    const vh = ownerWin.innerHeight;
    const ar = anchorEl.getBoundingClientRect();
    const pr = pop.getBoundingClientRect();
    const mw = pr.width || 220;
    const mh = pr.height || 140;
    let left = ar.right - mw;
    left = Math.max(pad, Math.min(left, vw - mw - pad));
    let top = ar.bottom + 6;
    if (top + mh > vh - pad && ar.top - mh - 6 >= pad) top = ar.top - mh - 6;
    top = Math.max(pad, Math.min(top, vh - mh - pad));
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';
  }

  function pulseEngagement(btn, kind, dir = 0) {
    if (!btn) return;
    const cls = kind ? 'xc-anim-' + kind : '';
    if (cls) {
      btn.classList.remove(cls);
      void btn.offsetWidth;
      btn.classList.add(cls);
      setTimeout(() => btn.classList.remove(cls), kind === 'like' ? 860 : 380);
    }
    if (dir) {
      const lbl = btn.nextElementSibling?.classList?.contains('xc-rail-lbl')
        ? btn.nextElementSibling
        : btn.querySelector('.xc-reply-act-cnt');
      if (lbl) {
        const dCls = dir > 0 ? 'xc-count-up' : 'xc-count-down';
        lbl.classList.remove('xc-count-up', 'xc-count-down');
        void lbl.offsetWidth;
        lbl.classList.add(dCls);
        setTimeout(() => lbl.classList.remove(dCls), 280);
      }
    }
  }

  function triggerHeartBurst(btn, dir = 1) {
    if (!btn) return;
    btn.classList.remove('is-bursting');
    void btn.offsetWidth;
    btn.classList.add('is-bursting');
    setTimeout(() => btn.classList.remove('is-bursting'), 860);
    pulseEngagement(btn, 'like', dir);
  }

  // ---------------------------------------------------------------------------
  // Profile Hovercard Manager (Night & Day mode crisp contrast + viewport clamp)
  // ---------------------------------------------------------------------------
  const profileCache = new Map();
  const profileInFlight = new Map();
  const profileFailedAt = new Map();
  const PROFILE_FAIL_COOLDOWN_MS = 60000;
  let activeCard = null;

  function isRichProfile(u) {
    if (!u) return false;
    return Boolean(u.banner || (Number(u.followers || 0) > 0) || (Number(u.followingCount || 0) > 0) || u.bio);
  }

  function seedProfileCache(u) {
    const handle = String(u?.screenName || u?.handle || '').replace(/^@/, '').toLowerCase();
    if (!handle) return;
    const prev = profileCache.get(handle) || {};
    const merged = {
      ...prev,
      ...u,
      screenName: u.screenName || u.handle || prev.screenName || handle,
      name: u.name || prev.name || handle,
      avatar: u.avatar || prev.avatar || '',
      banner: u.banner || u.profile_banner_url || prev.banner || '',
      bannerChecked: Boolean(u.bannerChecked || prev.bannerChecked || u._full || prev._full || u.banner || u.profile_banner_url || prev.banner),
      bio: u.bio || prev.bio || '',
      followers: Number(u.followers || u.followersCount || 0) || Number(prev.followers || 0) || 0,
      followingCount: Number(u.followingCount || u.friendsCount || 0) || Number(prev.followingCount || 0) || 0,
      statsLoaded: Boolean(u.statsLoaded || prev.statsLoaded || Number(u.followers || u.followersCount || 0) > 0 || Number(u.followingCount || u.friendsCount || 0) > 0),
      protected: Boolean(u.protected ?? prev.protected ?? false),
      following: u.following ?? prev.following ?? false,
      followedBy: u.followedBy ?? prev.followedBy ?? false,
      blueVerified: Boolean(u.blueVerified || u.verified || prev.blueVerified),
      verifiedType: u.verifiedType || prev.verifiedType || null,
      _full: Boolean(u._full || prev._full),
    };
    if (profileCache.size > 200) profileCache.delete(profileCache.keys().next().value);
    profileCache.set(handle, merged);
  }

  function getCachedProfile(handleRaw) {
    const handle = String(handleRaw || '').replace(/^@/, '').toLowerCase();
    return handle ? (profileCache.get(handle) || null) : null;
  }

  function prefetchProfile(handleRaw) {
    const handle = String(handleRaw || '').replace(/^@/, '').toLowerCase();
    if (!handle || !globalThis.XC_API?.userByScreenName) return Promise.resolve(null);
    const cached = profileCache.get(handle);
    if (cached && (cached._full || (cached.bannerChecked && cached.statsLoaded))) return Promise.resolve(cached);
    const failedAt = profileFailedAt.get(handle);
    if (failedAt && (Date.now() - failedAt) < PROFILE_FAIL_COOLDOWN_MS) {
      return Promise.resolve(cached || null);
    }
    const inflight = profileInFlight.get(handle);
    if (inflight) return inflight;
    const p = globalThis.XC_API.userByScreenName(handle)
      .then((u) => {
        profileInFlight.delete(handle);
        if (u) {
          profileFailedAt.delete(handle);
          seedProfileCache({ ...u, _full: true, bannerChecked: true });
          return profileCache.get(handle);
        }
        profileFailedAt.set(handle, Date.now());
        return cached || null;
      })
      .catch(() => {
        profileInFlight.delete(handle);
        profileFailedAt.set(handle, Date.now());
        return cached || null;
      });
    profileInFlight.set(handle, p);
    return p;
  }
  let showTimer = 0;
  let hideTimer = 0;

  function dismissHovercard() {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    if (activeCard) {
      activeCard.remove();
      activeCard = null;
    }
  }

  function renderHovercard(rootEl, anchorEl, seedUser, opts = {}) {
    dismissHovercard();
    const handle = String(seedUser?.screenName || seedUser?.handle || '').replace(/^@/, '');
    if (!handle) return null;

    const hostRoot = (anchorEl?.isConnected && anchorEl.closest?.('.xc-root')) || rootEl;
    const hDoc = hostRoot?.ownerDocument || document;
    const card = hDoc.createElement('div');
    card.className = 'xc-hovercard';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'Profile card for @' + handle);

    const banner = document.createElement('div');
    banner.className = 'xc-hc-banner';

    const body = document.createElement('div');
    body.className = 'xc-hc-body';

    const topRow = document.createElement('div');
    topRow.className = 'xc-hc-top';

    const avWrap = document.createElement('div');
    avWrap.className = 'xc-hc-avatar-wrap';
    const avImg = document.createElement('img');
    avImg.className = 'xc-hc-avatar';
    avImg.alt = seedUser?.name || handle;
    avImg.referrerPolicy = 'no-referrer';
    if (seedUser?.avatar) avImg.src = seedUser.avatar;
    avWrap.appendChild(avImg);

    const followBtn = document.createElement('button');
    followBtn.type = 'button';
    followBtn.className = 'xc-hc-follow';
    let isFollowing = Boolean(seedUser?.following);
    const syncFollow = () => {
      followBtn.textContent = isFollowing ? 'Following' : 'Follow';
      followBtn.classList.toggle('is-following', isFollowing);
    };
    syncFollow();
    followBtn.addEventListener('pointerenter', () => {
      if (isFollowing) followBtn.textContent = 'Unfollow';
    });
    followBtn.addEventListener('pointerleave', () => {
      if (isFollowing) followBtn.textContent = 'Following';
    });

    topRow.append(avWrap, followBtn);

    const nameRow = document.createElement('div');
    nameRow.className = 'xc-hc-name';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = seedUser?.name || handle;
    nameRow.appendChild(nameSpan);

    const handleEl = document.createElement('div');
    handleEl.className = 'xc-hc-handle';
    handleEl.textContent = '@' + handle;

    const bioEl = document.createElement('div');
    bioEl.className = 'xc-hc-bio';
    if (seedUser?.bio || seedUser?.description) {
      bioEl.appendChild(buildRichText(seedUser.bio || seedUser.description));
    }

    const statsEl = document.createElement('div');
    statsEl.className = 'xc-hc-stats';

    const knownEl = document.createElement('div');
    knownEl.className = 'xc-hc-known';
    knownEl.hidden = true;

    const summaryBtn = document.createElement('button');
    summaryBtn.type = 'button';
    summaryBtn.className = 'xc-hc-summary-btn';
    summaryBtn.append(
      globalThis.XC_ICONS.createIcon('grok', 15),
      Object.assign(document.createElement('span'), { textContent: 'Profile Summary' }),
    );
    summaryBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      dismissHovercard();
      if (opts.onProfileSummary) opts.onProfileSummary(handle);
      else window.open('https://x.com/i/grok?text=' + encodeURIComponent('Summarize @' + handle), '_blank', 'noopener');
    });

    const profileLink = document.createElement('a');
    profileLink.className = 'xc-hc-profile-link';
    const profileUrl = 'https://x.com/' + encodeURIComponent(handle);
    profileLink.href = profileUrl;
    profileLink.target = '_blank';
    profileLink.rel = 'noopener noreferrer';
    profileLink.textContent = 'View full profile';
    profileLink.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dismissHovercard();
      window.open(profileUrl, '_blank', 'noopener');
    });

    body.append(topRow, nameRow, handleEl, bioEl, statsEl, knownEl, summaryBtn, profileLink);
    card.append(banner, body);

    let currentUserId = seedUser?.id || '';

    function hydrate(u) {
      if (!u) return;
      currentUserId = u.id || currentUserId;
      if (u.banner) {
        banner.style.backgroundImage = 'url("' + u.banner.replace(/"/g, '') + '")';
        banner.style.backgroundSize = 'cover';
        banner.style.backgroundPosition = 'center';
      }
      if (u.avatar) avImg.src = u.avatar;
      nameSpan.textContent = u.name || handle;
      const oldBadge = nameRow.querySelector('.xc-verified-badge');
      if (oldBadge) oldBadge.remove();
      if (u.blueVerified || u.verified) {
        nameRow.appendChild(globalThis.XC_ICONS.createVerifiedBadge(u.verifiedType, 16));
      }
      const oldAff = nameRow.querySelector('.xc-affiliate-badge');
      if (oldAff) oldAff.remove();
      if (u.affiliateBadge) {
        const aff = document.createElement('img');
        aff.className = 'xc-affiliate-badge';
        aff.src = u.affiliateBadge;
        aff.alt = '';
        aff.referrerPolicy = 'no-referrer';
        nameRow.appendChild(aff);
      }
      if (u.id && !knownEl.dataset.loaded && globalThis.XC_API?.knownFollowers) {
        knownEl.dataset.loaded = '1';
        globalThis.XC_API.knownFollowers(u.id).then((kf) => {
          if (!card.isConnected || !kf?.count || !kf.names?.length) return;
          const names = kf.names.slice(0, 2).join(', ');
          const extra = kf.count > 2 ? ' and ' + (kf.count - 2) + ' others you follow' : '';
          knownEl.textContent = 'Followed by ' + names + extra;
          knownEl.hidden = false;
        }).catch(() => {});
      }
      bioEl.innerHTML = '';
      if (u.bio || u.description) bioEl.appendChild(buildRichText(u.bio || u.description));
      isFollowing = Boolean(u.following);
      syncFollow();

      summaryBtn.hidden = Boolean(u.protected);
      const followingNum = Number(u.followingCount ?? u.friendsCount ?? 0);
      const followersNum = Number(u.followers ?? u.followersCount ?? 0);
      const hasStats = Boolean(u.statsLoaded || u._full || followingNum > 0 || followersNum > 0);
      statsEl.innerHTML = '';
      const f1 = document.createElement('span');
      f1.className = 'xc-hc-stat';
      f1.innerHTML = '<strong>' + (hasStats ? (formatCount(followingNum) || '0') : '—') + '</strong> <span>Following</span>';
      const f2 = document.createElement('span');
      f2.className = 'xc-hc-stat';
      f2.innerHTML = '<strong>' + (hasStats ? (formatCount(followersNum) || '0') : '—') + '</strong> <span>Followers</span>';
      statsEl.append(f1, f2);
    }

    followBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!currentUserId) return;
      const next = !isFollowing;
      isFollowing = next;
      syncFollow();
      try {
        await globalThis.XC_API?.setFollow?.(currentUserId, next);
      } catch {
        isFollowing = !next;
        syncFollow();
      }
    });

    hydrate(seedUser);

    const ownerWin = hDoc.defaultView || window;
    hostRoot.appendChild(card);
    activeCard = card;

    // Position and clamp strictly within viewport (including narrow PiP windows)
    const ar = anchorEl.getBoundingClientRect();
    const cr = card.getBoundingClientRect();
    const pad = ownerWin.innerWidth < 460 ? 6 : 12;
    let left = ar.left;
    let top = ar.bottom + 6;
    if (top + cr.height > ownerWin.innerHeight - pad) {
      top = Math.max(pad, ar.top - cr.height - 6);
    }
    if (left + cr.width > ownerWin.innerWidth - pad) {
      left = Math.max(pad, ownerWin.innerWidth - cr.width - pad);
    }
    left = Math.max(pad, left);
    card.style.left = Math.round(left) + 'px';
    card.style.top = Math.round(top) + 'px';

    card.addEventListener('pointerenter', () => clearTimeout(hideTimer));
    card.addEventListener('pointerleave', () => {
      hideTimer = setTimeout(dismissHovercard, 180);
    });

    const cached = profileCache.get(handle.toLowerCase());
    if (cached) hydrate({ ...seedUser, ...cached, avatar: cached.avatar || seedUser?.avatar, name: cached.name || seedUser?.name });
    if (!cached?._full && !cached?.bannerChecked) {
      prefetchProfile(handle).then((u) => {
        if (u && activeCard === card) hydrate(u);
      });
    }

    return card;
  }

  function attachHovercard(triggerEl, rootEl, getUser, opts = {}) {
    triggerEl.addEventListener('pointerenter', () => {
      clearTimeout(hideTimer);
      clearTimeout(showTimer);
      const uPre = typeof getUser === 'function' ? getUser() : getUser;
      const hPre = uPre?.screenName || uPre?.handle;
      if (hPre) {
        seedProfileCache(uPre);
        prefetchProfile(hPre);
      }
      showTimer = setTimeout(() => {
        const u = typeof getUser === 'function' ? getUser() : getUser;
        if (u && (u.screenName || u.handle)) {
          renderHovercard(rootEl, triggerEl, u, opts);
        }
      }, 200);
    });
    triggerEl.addEventListener('pointerleave', () => {
      clearTimeout(showTimer);
      hideTimer = setTimeout(dismissHovercard, 200);
    });
  }

  // ---------------------------------------------------------------------------
  // Comments Drawer
  // ---------------------------------------------------------------------------
  const SORT_OPTIONS = [
    { mode: 'Relevance', label: 'Relevant' },
    { mode: 'Recency', label: 'Recent' },
    { mode: 'Likes', label: 'Liked' },
  ];

  function createDrawer(rootEl, hooks = {}) {
    const aside = document.createElement('aside');
    aside.className = 'xc-drawer';
    aside.setAttribute('aria-label', 'Replies');

    // Header
    const header = document.createElement('div');
    header.className = 'xc-drawer-head';

    const titleGroup = document.createElement('div');
    titleGroup.className = 'xc-drawer-title-group';

    const titleEl = document.createElement('span');
    titleEl.className = 'xc-drawer-title';
    titleEl.textContent = 'Replies';

    const sortBtn = document.createElement('button');
    sortBtn.type = 'button';
    sortBtn.className = 'xc-sort-btn';
    sortBtn.title = 'Sort replies';
    const sortLbl = document.createElement('span');
    sortLbl.textContent = 'Relevant';
    sortBtn.append(sortLbl, globalThis.XC_ICONS.createIcon('chevronDown', 14));

    const liveToggleWrap = document.createElement('div');
    liveToggleWrap.className = 'xc-livechat-toggle';
    liveToggleWrap.setAttribute('role', 'tablist');
    liveToggleWrap.setAttribute('aria-label', 'Live stream panel mode');
    liveToggleWrap.dataset.testid = 'xclipLiveChatToggle';
    liveToggleWrap.hidden = true;

    const liveTabBtn = document.createElement('button');
    liveTabBtn.type = 'button';
    liveTabBtn.className = 'xc-lc-tab is-active';
    liveTabBtn.setAttribute('role', 'tab');
    liveTabBtn.setAttribute('aria-selected', 'true');
    liveTabBtn.setAttribute('aria-label', 'Live Chat');
    liveTabBtn.title = 'Live Chat';
    liveTabBtn.dataset.mode = 'livechat';
    const liveTabIcon = document.createElement('span');
    liveTabIcon.className = 'xc-lc-tab-icon xc-lc-tab-dot';
    liveTabIcon.setAttribute('aria-hidden', 'true');
    const liveTabLbl = document.createElement('span');
    liveTabLbl.className = 'xc-lc-tab-label';
    liveTabLbl.textContent = 'Live Chat';
    liveTabBtn.append(liveTabIcon, liveTabLbl);

    const repliesTabBtn = document.createElement('button');
    repliesTabBtn.type = 'button';
    repliesTabBtn.className = 'xc-lc-tab';
    repliesTabBtn.setAttribute('role', 'tab');
    repliesTabBtn.setAttribute('aria-selected', 'false');
    repliesTabBtn.setAttribute('aria-label', 'Replies');
    repliesTabBtn.title = 'Replies';
    repliesTabBtn.dataset.mode = 'replies';
    const repliesTabIcon = document.createElement('span');
    repliesTabIcon.className = 'xc-lc-tab-icon xc-lc-tab-reply-ico';
    repliesTabIcon.setAttribute('aria-hidden', 'true');
    repliesTabIcon.appendChild(globalThis.XC_ICONS.createIcon('comment', 15));
    const repliesTabLbl = document.createElement('span');
    repliesTabLbl.className = 'xc-lc-tab-label';
    repliesTabLbl.textContent = 'Replies';
    repliesTabBtn.append(repliesTabIcon, repliesTabLbl);

    liveToggleWrap.append(liveTabBtn, repliesTabBtn);
    titleGroup.append(titleEl, liveToggleWrap, sortBtn);

    const headRight = document.createElement('div');
    headRight.className = 'xc-drawer-head-right';

    const liveMoreBtn = document.createElement('button');
    liveMoreBtn.type = 'button';
    liveMoreBtn.className = 'xc-livechat-more-btn';
    liveMoreBtn.title = 'Live chat options';
    liveMoreBtn.setAttribute('aria-label', 'Live chat options');
    liveMoreBtn.setAttribute('aria-haspopup', 'menu');
    liveMoreBtn.dataset.testid = 'xclipLiveChatMore';
    liveMoreBtn.appendChild(globalThis.XC_ICONS.createIcon('more', 18));
    liveMoreBtn.hidden = true;

    const quotesBtn = document.createElement('button');
    quotesBtn.type = 'button';
    quotesBtn.className = 'xc-quotes-btn';
    quotesBtn.append(
      Object.assign(document.createElement('span'), { textContent: 'View quotes' }),
      globalThis.XC_ICONS.createIcon('chevronRight', 15),
    );

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'xc-drawer-close';
    closeBtn.title = 'Hide replies (C)';
    closeBtn.setAttribute('aria-label', 'Close replies');
    closeBtn.appendChild(globalThis.XC_ICONS.createIcon('close', 18));
    closeBtn.addEventListener('click', () => hooks.onClose?.());

    headRight.append(liveMoreBtn, quotesBtn, closeBtn);
    header.append(titleGroup, headRight);

    // Replies / Quotes scroll list
    const listWrap = document.createElement('div');
    listWrap.className = 'xc-drawer-body';

    // Live Chat container (v1.4.59)
    const liveChatWrap = document.createElement('div');
    liveChatWrap.className = 'xc-livechat-wrap';
    liveChatWrap.dataset.testid = 'xclipLiveChatWrap';
    liveChatWrap.hidden = true;

    const liveChatList = document.createElement('div');
    liveChatList.className = 'xc-livechat-list';
    liveChatList.setAttribute('role', 'log');
    liveChatList.setAttribute('aria-live', 'polite');

    const liveChatJumpBtn = document.createElement('button');
    liveChatJumpBtn.type = 'button';
    liveChatJumpBtn.className = 'xc-lc-jump';
    liveChatJumpBtn.textContent = 'Jump to latest';
    liveChatJumpBtn.hidden = true;

    liveChatWrap.append(liveChatList, liveChatJumpBtn);

    // Live Chat emoji-only "Say something" input bar (v1.4.59)
    const liveChatInputBar = document.createElement('div');
    liveChatInputBar.className = 'xc-lc-inputbar';
    liveChatInputBar.dataset.testid = 'xclipLiveChatInputBar';
    liveChatInputBar.hidden = true;

    const lcPill = document.createElement('div');
    lcPill.className = 'xc-lc-pill';

    const lcInput = document.createElement('input');
    lcInput.type = 'text';
    lcInput.className = 'xc-lc-input';
    lcInput.placeholder = 'Say something';
    lcInput.setAttribute('aria-label', 'Say something');
    lcInput.autocomplete = 'off';

    const LC_RECENT_KEY = 'xc_live_recent_emojis';
    const LC_DEFAULT_EMOJIS = ['🫶', '😂', '😤'];
    let lcRecentEmojis = LC_DEFAULT_EMOJIS.slice();
    let lcReplyTarget = null; // { ts, userId, displayName, username, message }

    const lcReplyChip = document.createElement('div');
    lcReplyChip.className = 'xc-lc-reply-chip';
    lcReplyChip.dataset.testid = 'xclipLcReplyChip';
    lcReplyChip.hidden = true;
    const lcReplyChipText = document.createElement('span');
    lcReplyChipText.className = 'xc-lc-reply-chip-text';
    const lcReplyChipClose = document.createElement('button');
    lcReplyChipClose.type = 'button';
    lcReplyChipClose.className = 'xc-lc-reply-chip-close';
    lcReplyChipClose.setAttribute('aria-label', 'Cancel reply');
    lcReplyChipClose.textContent = '×';
    lcReplyChipClose.addEventListener('click', (ev) => {
      ev.stopPropagation();
      setLiveChatReplyTarget(null);
    });
    lcReplyChip.append(lcReplyChipText, lcReplyChipClose);

    function setLiveChatReplyTarget(target) {
      lcReplyTarget = target || null;
      if (!lcReplyTarget) {
        lcReplyChip.hidden = true;
        lcReplyChipText.textContent = '';
        return;
      }
      const who = lcReplyTarget.displayName || (lcReplyTarget.username ? '@' + lcReplyTarget.username : 'Viewer');
      const snippet = String(lcReplyTarget.message || '').trim();
      lcReplyChipText.textContent = 'Replying to ' + who + (snippet ? ': ' + snippet : '');
      lcReplyChip.hidden = false;
      try { lcInput.focus(); } catch { /* ignore */ }
    }

    function insertLiveEmoji(emo) {
      const start = typeof lcInput.selectionStart === 'number' ? lcInput.selectionStart : lcInput.value.length;
      const end = typeof lcInput.selectionEnd === 'number' ? lcInput.selectionEnd : start;
      lcInput.value = lcInput.value.slice(0, start) + emo + lcInput.value.slice(end);
      const nextPos = start + emo.length;
      try { lcInput.setSelectionRange(nextPos, nextPos); } catch { /* ignore */ }
      lcInput.focus();
      recordLiveEmoji(emo);
    }

    const lcQuickWrap = document.createElement('div');
    lcQuickWrap.className = 'xc-lc-quick';

    function renderQuickEmojis() {
      const doc = lcQuickWrap.ownerDocument || document;
      lcQuickWrap.textContent = '';
      const top3 = [];
      for (const e of lcRecentEmojis) {
        if (top3.length >= 3) break;
        if (e && !top3.includes(e)) top3.push(e);
      }
      for (const d of LC_DEFAULT_EMOJIS) {
        if (top3.length >= 3) break;
        if (!top3.includes(d)) top3.push(d);
      }
      for (const emo of top3) {
        const qb = doc.createElement('button');
        qb.type = 'button';
        qb.className = 'xc-lc-qemoji';
        qb.textContent = emo;
        qb.title = 'Insert ' + emo;
        qb.setAttribute('aria-label', 'Insert ' + emo);
        qb.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          insertLiveEmoji(emo);
        });
        lcQuickWrap.appendChild(qb);
      }
    }

    function saveRecentLiveEmojis() {
      try { globalThis.chrome?.storage?.local?.set?.({ [LC_RECENT_KEY]: lcRecentEmojis }); } catch { /* ignore */ }
    }

    function recordLiveEmoji(emo) {
      if (!emo) return;
      lcRecentEmojis = [emo, ...lcRecentEmojis.filter((e) => e !== emo)].slice(0, 24);
      saveRecentLiveEmojis();
      renderQuickEmojis();
    }

    try {
      globalThis.chrome?.storage?.local?.get?.([LC_RECENT_KEY], (res) => {
        if (res && Array.isArray(res[LC_RECENT_KEY])) {
          lcRecentEmojis = res[LC_RECENT_KEY].filter((e) => typeof e === 'string' && e).slice(0, 24);
          renderQuickEmojis();
        }
      });
    } catch { /* ignore */ }
    renderQuickEmojis();

    const lcEmojiMoreBtn = document.createElement('button');
    lcEmojiMoreBtn.type = 'button';
    lcEmojiMoreBtn.className = 'xc-lc-emoji-more';
    lcEmojiMoreBtn.title = 'Add emoji';
    lcEmojiMoreBtn.setAttribute('aria-label', 'Add emoji');
    lcEmojiMoreBtn.dataset.testid = 'xclipLiveChatEmojiBtn';
    lcEmojiMoreBtn.textContent = '+';

    lcPill.append(lcInput, lcQuickWrap, lcEmojiMoreBtn);
    liveChatInputBar.append(lcReplyChip, lcPill);

    // Grok view container
    const grokHost = document.createElement('div');
    grokHost.className = 'xc-grok-host';
    grokHost.hidden = true;

    // Composer host
    const composerHost = document.createElement('div');
    composerHost.className = 'xc-composer-host';

    // Send via Chat host (1.4.45): shown in place of replies / Grok.
    const shareHost = document.createElement('div');
    shareHost.className = 'xc-share-host';
    shareHost.hidden = true;

    aside.append(header, listWrap, liveChatWrap, grokHost, composerHost, liveChatInputBar, shareHost);

    let currentPost = null;
    let currentSort = 'Relevance';
    let viewMode = 'replies'; // 'replies' | 'quotes' | 'grok'
    const hostRoot = () => (aside.isConnected && aside.closest?.('.xc-root')) || rootEl;
    const hostDoc = () => hostRoot()?.ownerDocument || document;
    const hostWin = () => hostDoc().defaultView || window;
    let composerInstance = null;
    let grokView = null;
    let pipGrokView = null;
    let grokOpenedFrom = 'replies'; // 'video' | 'replies'
    let loadSeq = 0;

    function handleGrokBack() {
      const inPipDoc = aside.ownerDocument && aside.ownerDocument !== document;
      if (grokOpenedFrom === 'video' && (inPipDoc || typeof hooks.onGrokBackToVideo === 'function')) {
        if (pipGrokView) pipGrokView.hide();
        if (grokView) grokView.hide();
        if (typeof hooks.onGrokBackToVideo === 'function') {
          hooks.onGrokBackToVideo();
          return;
        }
        hooks.onClose?.();
        return;
      }
      if (currentPost?.isLive) {
        setViewMode('livechat');
        startLiveChat(currentPost);
      } else {
        setViewMode('replies');
      }
    }

    function ensureGrokView() {
      const inPipDoc = aside.ownerDocument && aside.ownerDocument !== document;
      if (inPipDoc) {
        if (grokView?.el) grokView.el.hidden = true;
        if (pipGrokView) { if (pipGrokView.el) pipGrokView.el.hidden = false; return pipGrokView; }
        if (globalThis.XClipGrok?.createPipBridgeView && globalThis.XClipGrok.hasXwebDock?.()) {
          pipGrokView = globalThis.XClipGrok.createPipBridgeView({
            backIcon: globalThis.XC_ICONS.createIcon('arrowLeft', 18).outerHTML,
            onBack: () => handleGrokBack(),
          });
          if (pipGrokView?.el) grokHost.appendChild(pipGrokView.el);
          return pipGrokView;
        }
        if (globalThis.XClipGrok?.createView) {
          pipGrokView = globalThis.XClipGrok.createView({
            backIcon: globalThis.XC_ICONS.createIcon('arrowLeft', 18).outerHTML,
            onBack: () => handleGrokBack(),
            onClose: () => hooks.onClose?.(),
          });
          if (pipGrokView?.el) grokHost.appendChild(pipGrokView.el);
          return pipGrokView;
        }
        return null;
      }
      if (pipGrokView?.el) pipGrokView.el.hidden = true;
      if (grokView) { if (grokView.el) grokView.el.hidden = false; return grokView; }
      // 1.4.51: on X's x-web app, dock X's own working Grok drawer over this panel instead of
      // XClip's chat client (its add_response.json endpoint now returns HTTP 404).
      if (globalThis.XClipGrok?.createDockedView && globalThis.XClipGrok.hasXwebDock?.()) {
        grokView = globalThis.XClipGrok.createDockedView({ host: grokHost, onBack: () => setViewMode('replies') });
        if (grokView?.el) grokHost.appendChild(grokView.el);
        return grokView;
      }
      if (!globalThis.XClipGrok?.createView) return grokView;
      grokView = globalThis.XClipGrok.createView({
        backIcon: globalThis.XC_ICONS.createIcon('arrowLeft', 18).outerHTML,
        onBack: () => setViewMode('replies'),
        onClose: () => hooks.onClose?.(),
      });
      if (grokView?.el) grokHost.appendChild(grokView.el);
      return grokView;
    }

    // ---- Live Chat state & persisted prefs (v1.4.59) ----
    const LC_PREFS_KEY = 'xcLiveChatPrefs:v1';
    let lcPrefs = { showTimestamps: false, showAvatars: true };
    try {
      const raw = JSON.parse(localStorage.getItem(LC_PREFS_KEY) || 'null');
      if (raw && typeof raw === 'object') {
        lcPrefs.showTimestamps = Boolean(raw.showTimestamps);
        lcPrefs.showAvatars = raw.showAvatars !== false;
      }
    } catch { /* ignore */ }
    try {
      const st = globalThis.chrome?.storage?.local;
      if (st?.get) {
        st.get(LC_PREFS_KEY, (res) => {
          const val = res && res[LC_PREFS_KEY];
          if (val && typeof val === 'object') {
            lcPrefs.showTimestamps = Boolean(val.showTimestamps);
            lcPrefs.showAvatars = val.showAvatars !== false;
            applyLiveChatPrefs();
          }
        });
      }
    } catch { /* ignore */ }
    function saveLiveChatPrefs() {
      try { localStorage.setItem(LC_PREFS_KEY, JSON.stringify(lcPrefs)); } catch { /* ignore */ }
      try { globalThis.chrome?.storage?.local?.set?.({ [LC_PREFS_KEY]: { ...lcPrefs } }); } catch { /* ignore */ }
    }
    function applyLiveChatPrefs() {
      liveChatList.classList.toggle('is-show-timestamps', Boolean(lcPrefs.showTimestamps));
      liveChatList.classList.toggle('is-hide-avatars', !lcPrefs.showAvatars);
    }
    applyLiveChatPrefs();

    let liveChatConn = null;
    let liveChatPostKey = '';
    let liveChatStatus = 'idle'; // 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'unavailable'
    let liveChatPinnedBottom = true;
    let liveChatRowCount = 0;
    const liveChatSeenIds = new Set();
    let lcMenuEl = null;
    let lcMsgMenuEl = null;
    let lcEmojiPopEl = null;
    let lcViewerProfile = null;

    function scrapeDomViewerProfile() {
      const out = { id: '', name: '', screenName: '', avatar: '', blueVerified: false };
      try {
        const sw = document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]');
        if (sw) {
          const img = sw.querySelector('img[src*="profile_images"]') || sw.querySelector('img[src]');
          if (img?.src) out.avatar = img.src;
          if (sw.querySelector('svg[data-testid="icon-verified"]')) out.blueVerified = true;
          const spans = Array.from(sw.querySelectorAll('span')).map((el) => String(el.textContent || '').trim()).filter(Boolean);
          for (const t of spans) {
            if (!out.screenName && t.startsWith('@') && t.length > 1) out.screenName = t.slice(1);
            else if (!out.name && !t.startsWith('@')) out.name = t;
          }
        }
        if (!out.avatar) {
          const fallbackImg = document.querySelector('header [data-testid^="UserAvatar-Container"] img[src*="profile_images"]');
          if (fallbackImg?.src) out.avatar = fallbackImg.src;
        }
      } catch { /* ignore */ }
      return out;
    }

    function getViewerProfile() {
      const cv = globalThis.XClipComposer?.api?.cachedViewer || null;
      const dom = scrapeDomViewerProfile();
      const merged = {
        id: String(lcViewerProfile?.id || cv?.id || dom.id || ''),
        name: String(lcViewerProfile?.name || cv?.name || dom.name || ''),
        screenName: String(lcViewerProfile?.screenName || cv?.screenName || dom.screenName || '').replace(/^@/, ''),
        avatar: String(lcViewerProfile?.avatar || cv?.avatar || dom.avatar || ''),
        blueVerified: Boolean(lcViewerProfile?.blueVerified || cv?.premium || dom.blueVerified),
      };
      if (merged.name || merged.avatar || merged.screenName) lcViewerProfile = merged;
      return merged;
    }

    function prefetchViewerProfile() {
      getViewerProfile();
      const fn = globalThis.XClipComposer?.api?.viewer;
      if (typeof fn === 'function') {
        Promise.resolve(fn()).then((v) => {
          if (!v) return;
          const prev = lcViewerProfile || {};
          lcViewerProfile = {
            id: String(v.id || prev.id || ''),
            name: String(v.name || prev.name || ''),
            screenName: String(v.screenName || prev.screenName || '').replace(/^@/, ''),
            avatar: String(v.avatar || prev.avatar || ''),
            blueVerified: Boolean(v.premium || prev.blueVerified),
          };
        }).catch(() => {});
      }
    }

    function closeLiveChatMenu() {
      if (lcMenuEl) { lcMenuEl.remove(); lcMenuEl = null; }
    }
    function closeLiveChatMsgMenu() {
      if (lcMsgMenuEl) {
        lcMsgMenuEl._ownerRow?.classList?.remove('is-menu-open');
        lcMsgMenuEl.remove();
        lcMsgMenuEl = null;
      }
    }
    function closeLiveChatEmojiPicker() {
      if (lcEmojiPopEl) { lcEmojiPopEl.remove(); lcEmojiPopEl = null; }
    }
    let lcResizingUntil = 0;
    function isNearBottom(el) {
      return (el.scrollHeight - el.scrollTop - el.clientHeight) < 64;
    }
    function scrollLiveChatBottom(smooth = false) {
      liveChatPinnedBottom = true;
      liveChatJumpBtn.hidden = true;
      try {
        liveChatList.scrollTo({ top: liveChatList.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
      } catch {
        liveChatList.scrollTop = liveChatList.scrollHeight;
      }
    }
    function syncNarrowInputClass() {
      const w = liveChatInputBar.clientWidth || aside.clientWidth || 0;
      if (!w) return;
      liveChatInputBar.classList.toggle('is-narrow-chat', w <= 255);
      liveChatInputBar.classList.toggle('is-xnarrow-chat', w <= 195);
    }
    function onHostResize() {
      lcResizingUntil = Date.now() + 320;
      syncNarrowInputClass();
      if (liveChatPinnedBottom && !liveChatWrap.hidden) {
        liveChatList.scrollTop = liveChatList.scrollHeight;
        liveChatJumpBtn.hidden = true;
        const raf = hostWin()?.requestAnimationFrame || globalThis.requestAnimationFrame;
        if (typeof raf === 'function') {
          raf(() => {
            if (liveChatPinnedBottom && !liveChatWrap.hidden) {
              liveChatList.scrollTop = liveChatList.scrollHeight;
              liveChatJumpBtn.hidden = true;
            }
          });
        }
      }
    }
    let lcResizeObs = null;
    if (typeof ResizeObserver === 'function') {
      try {
        lcResizeObs = new ResizeObserver(() => onHostResize());
        lcResizeObs.observe(liveChatList);
        lcResizeObs.observe(liveChatInputBar);
      } catch { /* ignore */ }
    }
    liveChatList.addEventListener('scroll', () => {
      if (Date.now() < lcResizingUntil) {
        if (liveChatPinnedBottom) {
          liveChatList.scrollTop = liveChatList.scrollHeight;
          liveChatJumpBtn.hidden = true;
        }
        return;
      }
      liveChatPinnedBottom = isNearBottom(liveChatList);
      if (liveChatPinnedBottom) liveChatJumpBtn.hidden = true;
    }, { passive: true });
    liveChatJumpBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      scrollLiveChatBottom(true);
    });

    function formatChatTime(tsMs) {
      try {
        const d = new Date(Number(tsMs) || Date.now());
        return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      } catch { return ''; }
    }

    function openLiveChatMsgMenu(anchorBtn, row, msg) {
      if (lcMsgMenuEl && lcMsgMenuEl._anchor === anchorBtn) { closeLiveChatMsgMenu(); return; }
      closeLiveChatMsgMenu();
      closeLiveChatMenu();
      const doc = hostDoc();
      const pop = doc.createElement('div');
      pop.className = 'xc-menu-pop xc-lc-msg-menu';
      pop.setAttribute('role', 'menu');
      pop.dataset.testid = 'xclipLcMsgMenu';
      pop._anchor = anchorBtn;
      pop._ownerRow = row;
      row.classList.add('is-menu-open');
      pop.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      pop.addEventListener('click', (ev) => ev.stopPropagation());

      const replyBtn = doc.createElement('button');
      replyBtn.type = 'button';
      replyBtn.className = 'xc-menu-item';
      replyBtn.setAttribute('role', 'menuitem');
      replyBtn.dataset.testid = 'xclipLcMsgReply';
      const rIco = globalThis.XC_ICONS.createIcon('comment', 15);
      replyBtn.append(doc !== document ? doc.importNode(rIco, true) : rIco, Object.assign(doc.createElement('span'), { textContent: 'Reply' }));
      replyBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        closeLiveChatMsgMenu();
        setLiveChatReplyTarget({
          ts: String(msg.ts || ''),
          userId: String(msg.user?.id || ''),
          displayName: String(msg.user?.name || msg.user?.screenName || 'Viewer'),
          username: String(msg.user?.screenName || '').replace(/^@/, ''),
          message: String(msg.text || ''),
        });
      });

      const reportBtn = doc.createElement('button');
      reportBtn.type = 'button';
      reportBtn.className = 'xc-menu-item is-danger';
      reportBtn.setAttribute('role', 'menuitem');
      reportBtn.dataset.testid = 'xclipLcMsgReport';
      const fIco = globalThis.XC_ICONS.createIcon('report', 15);
      reportBtn.append(doc !== document ? doc.importNode(fIco, true) : fIco, Object.assign(doc.createElement('span'), { textContent: 'Report' }));
      reportBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        closeLiveChatMsgMenu();
        const uid = String(msg.user?.id || '');
        const bid = liveBroadcastIdOf(currentPost);
        if (uid) {
          const url = 'https://x.com/i/safety/report_story?client_location=live_chat&reported_user_id=' + encodeURIComponent(uid) + (bid ? '&source_broadcast_id=' + encodeURIComponent(bid) : '');
          try { window.open(url, '_blank', 'noopener'); } catch { /* ignore */ }
        }
        hooks.notify?.('Reported live chat message');
      });

      pop.append(replyBtn, reportBtn);
      const rHost = hostRoot() || aside;
      rHost.appendChild(pop);
      positionAnchoredMenu(pop, anchorBtn);
      lcMsgMenuEl = pop;
      const onDown = (ev) => {
        if (!pop.isConnected) { doc.removeEventListener('pointerdown', onDown, true); return; }
        if (pop.contains(ev.target) || anchorBtn.contains(ev.target)) return;
        closeLiveChatMsgMenu();
        doc.removeEventListener('pointerdown', onDown, true);
      };
      setTimeout(() => doc.addEventListener('pointerdown', onDown, true), 0);
    }

    function buildLiveChatRow(msg) {
      const doc = hostDoc();
      const wrap = doc.createElement('div');
      wrap.className = 'xc-lc-item';
      if (msg.id) wrap.dataset.msgId = String(msg.id);

      // Item 13: Native single-line reply quote right above the commenter's row
      if (msg.replyTo && (msg.replyTo.name || msg.replyTo.screenName || msg.replyTo.message)) {
        const replyLine = doc.createElement('div');
        replyLine.className = 'xc-lc-replyto';
        replyLine.dataset.testid = 'xclipLcReplyQuote';
        const rIco = globalThis.XC_ICONS.createIcon('comment', 12);
        const rIcoNode = doc !== document ? doc.importNode(rIco, true) : rIco;
        rIcoNode.classList.add('xc-lc-replyto-ico');
        const rAuthor = doc.createElement('strong');
        rAuthor.className = 'xc-lc-replyto-name';
        rAuthor.textContent = msg.replyTo.name || (msg.replyTo.screenName ? '@' + msg.replyTo.screenName : 'Viewer');
        replyLine.append(rIcoNode, rAuthor);
        if (msg.replyTo.message) {
          const rMsg = doc.createElement('span');
          rMsg.className = 'xc-lc-replyto-msg';
          rMsg.textContent = String(msg.replyTo.message);
          replyLine.appendChild(rMsg);
        }
        wrap.appendChild(replyLine);
      }

      const row = doc.createElement('div');
      row.className = 'xc-lc-row';

      const av = doc.createElement('img');
      av.className = 'xc-lc-avatar';
      av.alt = '';
      av.referrerPolicy = 'no-referrer';
      if (msg.user?.avatar) av.src = msg.user.avatar;
      else av.classList.add('is-empty');

      const body = doc.createElement('div');
      body.className = 'xc-lc-body';

      const meta = doc.createElement('div');
      meta.className = 'xc-lc-meta';

      const name = doc.createElement('span');
      name.className = 'xc-lc-name';
      name.textContent = msg.user?.name || msg.user?.screenName || 'Viewer';
      meta.appendChild(name);

      if (msg.user?.blueVerified || msg.user?.verified) {
        const vb = globalThis.XC_ICONS.createVerifiedBadge(msg.user.verifiedType || 'Blue', 13);
        meta.appendChild(doc !== document ? doc.importNode(vb, true) : vb);
      }

      let handleEl = null;
      const cleanHandle = String(msg.user?.screenName || msg.user?.handle || '').replace(/^@/, '');
      if (cleanHandle) {
        handleEl = doc.createElement('span');
        handleEl.className = 'xc-lc-handle';
        handleEl.textContent = '@' + cleanHandle;
        meta.appendChild(handleEl);
      }

      const timeEl = doc.createElement('span');
      timeEl.className = 'xc-lc-time';
      timeEl.textContent = formatChatTime(msg.timestamp);
      meta.appendChild(timeEl);

      // Item 8: Attach profile preview hovercard to avatar, display name & @handle (both XClips & PiP)
      if (cleanHandle) {
        const userSeed = {
          id: msg.user?.id || '',
          screenName: cleanHandle,
          name: msg.user?.name || cleanHandle,
          avatar: msg.user?.avatar || '',
          blueVerified: Boolean(msg.user?.blueVerified || msg.user?.verified),
          verifiedType: msg.user?.verifiedType || null,
        };
        const hcOpts = {
          onProfileSummary: (h) => openGrokFor({ id: currentPost?.id || '', screenName: h, text: 'Summarize @' + h }),
        };
        av.classList.add('is-hoverable');
        name.classList.add('is-hoverable');
        attachHovercard(av, rootEl, userSeed, hcOpts);
        attachHovercard(name, rootEl, userSeed, hcOpts);
        if (handleEl) {
          handleEl.classList.add('is-hoverable');
          attachHovercard(handleEl, rootEl, userSeed, hcOpts);
        }
      }

      const textEl = doc.createElement('div');
      textEl.className = 'xc-lc-text';
      textEl.textContent = String(msg.text || '');

      body.append(meta, textEl);

      // Item 12: Per-message ··· button on the right (Reply + Report)
      const msgMoreBtn = doc.createElement('button');
      msgMoreBtn.type = 'button';
      msgMoreBtn.className = 'xc-lc-msg-more';
      msgMoreBtn.setAttribute('aria-label', 'More actions');
      msgMoreBtn.title = 'More';
      msgMoreBtn.dataset.testid = 'xclipLcMsgMore';
      const mIco = globalThis.XC_ICONS.createIcon('more', 14);
      msgMoreBtn.appendChild(doc !== document ? doc.importNode(mIco, true) : mIco);
      msgMoreBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openLiveChatMsgMenu(msgMoreBtn, row, msg);
      });

      row.append(av, body, msgMoreBtn);
      wrap.appendChild(row);
      return wrap;
    }

    function appendLiveChatMessage(msg, { forceScroll = false } = {}) {
      if (!msg || !msg.text) return;
      if (msg.id) {
        const mid = String(msg.id);
        if (liveChatSeenIds.has(mid)) return;
        liveChatSeenIds.add(mid);
        if (liveChatSeenIds.size > 1000) {
          const first = liveChatSeenIds.values().next().value;
          if (first) liveChatSeenIds.delete(first);
        }
      }
      liveChatList.querySelector('.xc-lc-status')?.remove();
      const shouldStick = forceScroll || liveChatPinnedBottom || isNearBottom(liveChatList);
      liveChatList.appendChild(buildLiveChatRow(msg));
      liveChatRowCount += 1;
      while (liveChatRowCount > 250 && liveChatList.firstElementChild) {
        liveChatList.firstElementChild.remove();
        liveChatRowCount -= 1;
      }
      if (shouldStick) scrollLiveChatBottom(false);
      else liveChatJumpBtn.hidden = false;
    }

    function renderLiveChatNotice(text, { showRepliesBtn = false } = {}) {
      const doc = hostDoc();
      liveChatList.innerHTML = '';
      liveChatRowCount = 0;
      const box = doc.createElement('div');
      box.className = 'xc-lc-status';
      const p = doc.createElement('div');
      p.className = 'xc-lc-status-text';
      p.textContent = text;
      box.appendChild(p);
      if (showRepliesBtn) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'xc-lc-switch-btn';
        btn.textContent = 'View Post Replies';
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          setViewMode('replies');
          loadReplies();
        });
        box.appendChild(btn);
      }
      liveChatList.appendChild(box);
    }

    function disconnectLiveChat() {
      if (liveChatConn) {
        try { liveChatConn.close(); } catch { /* ignore */ }
        liveChatConn = null;
      }
      liveChatPostKey = '';
      liveChatStatus = 'idle';
      liveChatSeenIds.clear();
      closeLiveChatMenu();
      closeLiveChatMsgMenu();
      closeLiveChatEmojiPicker();
      setLiveChatReplyTarget(null);
    }

    // v1.4.59b: resolve the real broadcast id from any field the LIVE item may carry.
    function liveBroadcastIdOf(post) {
      if (!post) return '';
      const direct = String(post.broadcastId || post._liveMeta?.broadcastId || '').trim();
      if (direct) return direct;
      for (const u of [post.shareUrl, post.permalink]) {
        const m = String(u || '').match(/\/i\/(?:broadcasts|live_video)\/([A-Za-z0-9]+)/);
        if (m) return m[1];
      }
      const id = String(post.id || '');
      return id.startsWith('live:') ? id.slice(5) : '';
    }

    function startLiveChat(post) {
      if (!post?.isLive) return;
      prefetchViewerProfile();
      const key = String(liveBroadcastIdOf(post) || post.mediaKey || post.id || '');
      if (liveChatConn && liveChatPostKey === key && liveChatStatus !== 'unavailable') return;
      disconnectLiveChat();
      liveChatPostKey = key;
      liveChatPinnedBottom = true;
      liveChatJumpBtn.hidden = true;
      const bid = liveBroadcastIdOf(post);
      const cachedMsgs = bid ? globalThis.XC_API?.getCachedLiveChatReplay?.(bid) : null;
      if (Array.isArray(cachedMsgs) && cachedMsgs.length) {
        liveChatList.innerHTML = '';
        liveChatRowCount = 0;
        liveChatSeenIds.clear();
        for (const m of cachedMsgs) appendLiveChatMessage(m, { forceScroll: true });
        liveChatStatus = 'connected';
      } else {
        renderLiveChatNotice('Connecting to live chat…');
      }
      const connect = globalThis.XC_API?.connectLiveChat;
      if (!connect) {
        liveChatStatus = 'unavailable';
        renderLiveChatNotice('Live chat is unavailable for this stream', { showRepliesBtn: true });
        return;
      }
      liveChatConn = connect({
        chatToken: post.chatToken || '',
        mediaKey: post.mediaKey || '',
        broadcastId: bid,
        shareUrl: post.shareUrl || '',
        onStatus: (st) => {
          liveChatStatus = st;
          if (st === 'unavailable') {
            renderLiveChatNotice('Live chat is unavailable for this stream', { showRepliesBtn: true });
          } else if (st === 'connected' && liveChatRowCount === 0) {
            renderLiveChatNotice('Connected to live chat');
          }
        },
        onHistory: (msgs) => {
          if (Array.isArray(msgs) && msgs.length) {
            if (liveChatRowCount === 0) {
              liveChatList.innerHTML = '';
              liveChatSeenIds.clear();
            }
            for (const m of msgs) appendLiveChatMessage(m, { forceScroll: true });
          }
        },
        onMessage: (m) => {
          appendLiveChatMessage(m);
        },
      });
    }

    function submitLiveChatMessage() {
      const txt = String(lcInput.value || '').trim();
      if (!txt) return;
      lcInput.value = '';
      closeLiveChatEmojiPicker();
      const activeReply = lcReplyTarget ? { ...lcReplyTarget } : null;
      setLiveChatReplyTarget(null);
      const me = getViewerProfile();
      const conn = liveChatConn;
      const res = conn?.send?.(txt, activeReply ? { reply: activeReply } : undefined);
      appendLiveChatMessage({
        id: res?.id || ('local-' + Date.now()),
        text: txt,
        timestamp: Date.now(),
        replyTo: activeReply ? {
          name: activeReply.displayName || activeReply.username || 'Viewer',
          screenName: activeReply.username || '',
          message: activeReply.message || '',
        } : null,
        user: {
          id: me.id || '',
          name: me.name || me.screenName || 'You',
          screenName: me.screenName || '',
          avatar: me.avatar || '',
          blueVerified: Boolean(me.blueVerified),
        },
      }, { forceScroll: true });
      Promise.resolve(res).then((r) => {
        if (!r || r.ok) return;
        if (r.reason === 'read-only') hooks.notify?.('You cannot chat in this stream');
        else hooks.notify?.('Live chat message could not be sent');
      }).catch(() => hooks.notify?.('Live chat message could not be sent'));
    }
    lcInput.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        submitLiveChatMessage();
      }
    });

    function openLiveChatEmojiPicker() {
      if (lcEmojiPopEl) { closeLiveChatEmojiPicker(); return; }
      const doc = hostDoc();
      const data = globalThis.XClipEmojiData;
      const cats = Array.isArray(data?.categories) ? data.categories : [];
      const pop = doc.createElement('div');
      pop.className = 'xc-lc-emoji-pop';
      pop.dataset.testid = 'xclipLiveChatEmojiPop';
      pop.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      pop.addEventListener('click', (ev) => ev.stopPropagation());

      const search = doc.createElement('input');
      search.type = 'text';
      search.className = 'xc-lc-emoji-search';
      search.placeholder = 'Search emojis';
      search.setAttribute('aria-label', 'Search emojis');
      search.addEventListener('keydown', (ev) => ev.stopPropagation());

      const scrollBox = doc.createElement('div');
      scrollBox.className = 'xc-lc-emoji-scroll';

      const allEmojis = cats.length
        ? cats.flatMap((c) => Array.isArray(c.emojis) ? c.emojis : []).slice(0, 260)
        : ['😀', '😂', '😍', '🫶', '🔥', '👏', '🙌', '💯', '😤', '😭', '😎', '🤯', '🎉', '❤️', '👍', '👀'];
      const namesMap = data?.names || {};

      const makeEmojiBtn = (emo) => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'xc-lc-emoji-cell';
        b.textContent = emo;
        b.addEventListener('click', (ev) => {
          ev.stopPropagation();
          insertLiveEmoji(emo);
          renderEmojis(search.value);
        });
        return b;
      };

      const renderEmojis = (q) => {
        scrollBox.textContent = '';
        const needle = String(q || '').trim().toLowerCase();
        if (!needle && lcRecentEmojis.length > 0) {
          const secHead = doc.createElement('div');
          secHead.className = 'xc-lc-emoji-sec-head';
          const title = doc.createElement('span');
          title.className = 'xc-lc-emoji-sec-title';
          title.textContent = 'Frequently Used';
          const clearBtn = doc.createElement('button');
          clearBtn.type = 'button';
          clearBtn.className = 'xc-lc-emoji-clear';
          clearBtn.dataset.testid = 'xclipLcEmojiClearAll';
          clearBtn.textContent = 'Clear all';
          clearBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            lcRecentEmojis = [];
            saveRecentLiveEmojis();
            renderQuickEmojis();
            renderEmojis(search.value);
          });
          secHead.append(title, clearBtn);
          const recentGrid = doc.createElement('div');
          recentGrid.className = 'xc-lc-emoji-grid';
          recentGrid.dataset.testid = 'xclipLcRecentEmojis';
          for (const emo of lcRecentEmojis) recentGrid.appendChild(makeEmojiBtn(emo));
          scrollBox.append(secHead, recentGrid);
        }

        const list = needle
          ? allEmojis.filter((e) => String(namesMap[e] || '').toLowerCase().includes(needle)).slice(0, 120)
          : allEmojis.slice(0, 140);
        if (!needle) {
          const allHead = doc.createElement('div');
          allHead.className = 'xc-lc-emoji-sec-head';
          const allTitle = doc.createElement('span');
          allTitle.className = 'xc-lc-emoji-sec-title';
          allTitle.textContent = 'Emojis';
          allHead.appendChild(allTitle);
          scrollBox.appendChild(allHead);
        }
        const grid = doc.createElement('div');
        grid.className = 'xc-lc-emoji-grid';
        for (const emo of list) grid.appendChild(makeEmojiBtn(emo));
        scrollBox.appendChild(grid);
      };
      renderEmojis('');
      search.addEventListener('input', () => renderEmojis(search.value));
      pop.append(search, scrollBox);
      liveChatInputBar.appendChild(pop);
      lcEmojiPopEl = pop;
      const onDown = (ev) => {
        if (!pop.isConnected) { doc.removeEventListener('pointerdown', onDown, true); return; }
        if (pop.contains(ev.target) || lcEmojiMoreBtn.contains(ev.target)) return;
        closeLiveChatEmojiPicker();
        doc.removeEventListener('pointerdown', onDown, true);
      };
      setTimeout(() => doc.addEventListener('pointerdown', onDown, true), 0);
    }
    lcEmojiMoreBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      openLiveChatEmojiPicker();
    });

    function openLiveChatMenu() {
      if (lcMenuEl) { closeLiveChatMenu(); return; }
      const doc = hostDoc();
      const pop = doc.createElement('div');
      pop.className = 'xc-menu-pop xc-livechat-menu';
      pop.setAttribute('role', 'menu');
      pop.dataset.testid = 'xclipLiveChatMenu';
      pop.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      pop.addEventListener('click', (ev) => ev.stopPropagation());

      const makeToggleRow = (label, key, testid) => {
        const row = doc.createElement('button');
        row.type = 'button';
        row.className = 'xc-menu-item xc-lc-menu-toggle';
        row.setAttribute('role', 'menuitemcheckbox');
        row.setAttribute('aria-checked', lcPrefs[key] ? 'true' : 'false');
        row.dataset.testid = testid;
        const lbl = doc.createElement('span');
        lbl.textContent = label;
        const sw = doc.createElement('span');
        sw.className = 'xc-lc-switch' + (lcPrefs[key] ? ' is-on' : '');
        row.append(lbl, sw);
        row.addEventListener('click', (ev) => {
          ev.stopPropagation();
          lcPrefs[key] = !lcPrefs[key];
          row.setAttribute('aria-checked', lcPrefs[key] ? 'true' : 'false');
          sw.classList.toggle('is-on', lcPrefs[key]);
          applyLiveChatPrefs();
          saveLiveChatPrefs();
        });
        return row;
      };

      const tsRow = makeToggleRow('Show timestamps', 'showTimestamps', 'xclipLcToggleTimestamps');
      const avRow = makeToggleRow('Show avatars', 'showAvatars', 'xclipLcToggleAvatars');
      const sep = doc.createElement('div');
      sep.className = 'xc-menu-sep';

      const repostRow = doc.createElement('button');
      repostRow.type = 'button';
      repostRow.className = 'xc-menu-item';
      repostRow.setAttribute('role', 'menuitem');
      repostRow.dataset.testid = 'xclipLcRepost';
      const rpIco = globalThis.XC_ICONS.createIcon('repost', 16);
      repostRow.append(doc !== document ? doc.importNode(rpIco, true) : rpIco, Object.assign(doc.createElement('span'), { textContent: 'Repost' }));
      repostRow.addEventListener('click', (ev) => {
        ev.stopPropagation();
        closeLiveChatMenu();
        if (typeof hooks.onOpenRepostMenu === 'function') {
          hooks.onOpenRepostMenu(liveMoreBtn, currentPost);
        } else if (typeof hooks.onRepost === 'function') {
          hooks.onRepost(currentPost);
        } else if (currentPost?.id) {
          globalThis.XC_API?.setRetweet?.(currentPost.id, true).then(() => hooks.notify?.('Reposted')).catch(() => {});
        }
      });

      pop.append(tsRow, avRow, sep, repostRow);
      const rHost = hostRoot() || aside;
      rHost.appendChild(pop);
      positionAnchoredMenu(pop, liveMoreBtn);
      lcMenuEl = pop;
      const onDown = (ev) => {
        if (!pop.isConnected) { doc.removeEventListener('pointerdown', onDown, true); return; }
        if (pop.contains(ev.target) || liveMoreBtn.contains(ev.target)) return;
        closeLiveChatMenu();
        doc.removeEventListener('pointerdown', onDown, true);
      };
      setTimeout(() => doc.addEventListener('pointerdown', onDown, true), 0);
    }
    liveMoreBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openLiveChatMenu();
    });

    liveTabBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (!currentPost?.isLive || viewMode === 'livechat') return;
      setViewMode('livechat');
      startLiveChat(currentPost);
    });
    repliesTabBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (viewMode === 'replies') return;
      setViewMode('replies');
      loadReplies();
    });

    function setViewMode(mode) {
      const wasGrok = viewMode === 'grok';
      const wasLive = viewMode === 'livechat';
      viewMode = mode;
      if (wasGrok !== (mode === 'grok')) {
        try { hooks.onGrokVisibility?.(mode === 'grok'); } catch { /* ignore */ }
      }
      if (wasLive && mode !== 'livechat') {
        disconnectLiveChat();
      }
      const inGrok = mode === 'grok';
      const inShare = mode === 'share';
      const inLiveChat = mode === 'livechat';
      const isLivePost = Boolean(currentPost?.isLive);

      header.hidden = inGrok || inShare;
      listWrap.hidden = inGrok || inShare || inLiveChat;
      composerHost.hidden = inGrok || inShare || inLiveChat;
      liveChatWrap.hidden = !inLiveChat;
      liveChatInputBar.hidden = !inLiveChat;
      grokHost.hidden = !inGrok;
      shareHost.hidden = !inShare;
      aside.classList.toggle('xc-drawer-share', inShare);
      aside.classList.toggle('xc-drawer-livechat', inLiveChat);
      if (!inGrok && grokView) grokView.hide();
      if (!inGrok && pipGrokView) pipGrokView.hide();

      liveToggleWrap.hidden = !isLivePost || mode === 'quotes' || inGrok || inShare;
      liveTabBtn.classList.toggle('is-active', inLiveChat);
      liveTabBtn.setAttribute('aria-selected', inLiveChat ? 'true' : 'false');
      repliesTabBtn.classList.toggle('is-active', mode === 'replies');
      repliesTabBtn.setAttribute('aria-selected', mode === 'replies' ? 'true' : 'false');
      liveMoreBtn.hidden = !inLiveChat;

      if (inLiveChat) {
        sortBtn.hidden = true;
        quotesBtn.hidden = true;
        titleEl.hidden = true;
      } else if (mode === 'quotes') {
        titleEl.hidden = false;
        sortBtn.hidden = true;
        quotesBtn.hidden = false;
        quotesBtn.innerHTML = '';
        quotesBtn.append(
          globalThis.XC_ICONS.createIcon('arrowLeft', 15),
          Object.assign(document.createElement('span'), { textContent: 'Replies' }),
        );
        titleEl.textContent = 'Quotes';
      } else if (mode === 'replies') {
        titleEl.hidden = isLivePost;
        sortBtn.hidden = false;
        quotesBtn.hidden = false;
        quotesBtn.innerHTML = '';
        quotesBtn.append(
          Object.assign(document.createElement('span'), { textContent: 'View quotes' }),
          globalThis.XC_ICONS.createIcon('chevronRight', 15),
        );
        updateTitleCount();
      }
    }

    function updateTitleCount() {
      const cnt = Number(currentPost?.replies || 0);
      titleEl.textContent = cnt > 0 ? 'Replies · ' + formatCount(cnt) : 'Replies';
    }

    const warmSorts = () => {
      if (!currentPost?.id) return;
      for (const opt of SORT_OPTIONS) {
        if (opt.mode !== currentSort) prefetchReplies(currentPost.id, opt.mode)?.catch?.(() => {});
      }
    };
    sortBtn.addEventListener('pointerenter', warmSorts, { passive: true });
    sortBtn.addEventListener('focus', warmSorts, { passive: true });
    quotesBtn.addEventListener('pointerenter', () => {
      if (currentPost?.id && viewMode === 'replies') prefetchQuotes(currentPost.id)?.catch?.(() => {});
    }, { passive: true });
    quotesBtn.addEventListener('focus', () => {
      if (currentPost?.id && viewMode === 'replies') prefetchQuotes(currentPost.id)?.catch?.(() => {});
    }, { passive: true });

    sortBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const old = rootEl.querySelector('.xc-sort-pop');
      if (old) { old.remove(); return; }
      const pop = document.createElement('div');
      pop.className = 'xc-menu-pop xc-sort-pop';
      for (const opt of SORT_OPTIONS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'xc-menu-item' + (opt.mode === currentSort ? ' is-active' : '');
        b.textContent = opt.label;
        b.addEventListener('click', () => {
          pop.remove();
          if (currentSort !== opt.mode) {
            currentSort = opt.mode;
            sortLbl.textContent = opt.label;
            loadReplies();
          }
        });
        pop.appendChild(b);
      }
      const curRoot = hostRoot();
      const curDoc = hostDoc();
      const curWin = hostWin();
      curRoot.appendChild(pop);
      const r = sortBtn.getBoundingClientRect();
      const pr = pop.getBoundingClientRect();
      const left = Math.max(8, Math.min(r.left, curWin.innerWidth - (pr.width || 160) - 8));
      const top = Math.max(8, Math.min(r.bottom + 6, curWin.innerHeight - (pr.height || 120) - 8));
      pop.style.left = Math.round(left) + 'px';
      pop.style.top = Math.round(top) + 'px';
      const dismiss = (ev) => {
        if (!pop.isConnected || pop.contains(ev.target) || sortBtn.contains(ev.target)) return;
        pop.remove();
        curDoc.removeEventListener('pointerdown', dismiss, true);
      };
      setTimeout(() => curDoc.addEventListener('pointerdown', dismiss, true), 0);
    });

    quotesBtn.addEventListener('click', () => {
      if (viewMode === 'quotes') {
        setViewMode('replies');
        loadReplies();
      } else {
        setViewMode('quotes');
        loadQuotes();
      }
    });

    function buildReplyCard(reply) {
      const row = document.createElement('article');
      row.className = 'xc-reply-row';

      const avBtn = document.createElement('button');
      avBtn.type = 'button';
      avBtn.className = 'xc-reply-avatar-btn';
      const avImg = document.createElement('img');
      avImg.className = 'xc-reply-avatar';
      avImg.src = reply.avatar || '';
      avImg.alt = reply.name || reply.screenName || '';
      avImg.referrerPolicy = 'no-referrer';
      avBtn.appendChild(avImg);

      const userSeed = {
        id: reply.userId || '',
        name: reply.name || reply.screenName || '',
        screenName: reply.screenName || '',
        avatar: reply.avatar || '',
        blueVerified: reply.blueVerified,
        verifiedType: reply.verifiedType,
      };
      const replyHandle = String(reply.screenName || '').replace(/^@/, '');
      const openReplyProfile = (e) => {
        if (!replyHandle) return;
        e.stopPropagation();
        dismissHovercard();
        window.open('https://x.com/' + encodeURIComponent(replyHandle), '_blank', 'noopener');
      };
      const hcOpts = {
        onProfileSummary: (h) => openGrokFor({ id: reply.id || currentPost?.id, screenName: h, text: 'Summarize @' + h }),
      };
      avBtn.addEventListener('click', openReplyProfile);
      attachHovercard(avBtn, rootEl, userSeed, hcOpts);

      const content = document.createElement('div');
      content.className = 'xc-reply-content';

      const metaRow = document.createElement('div');
      metaRow.className = 'xc-reply-meta';

      const authorWrap = document.createElement('div');
      authorWrap.className = 'xc-reply-author';

      const nameEl = document.createElement('span');
      nameEl.className = 'xc-reply-name';
      nameEl.textContent = reply.name || reply.screenName || 'User';
      nameEl.addEventListener('click', openReplyProfile);
      attachHovercard(nameEl, rootEl, userSeed, hcOpts);
      authorWrap.appendChild(nameEl);

      if (reply.blueVerified || reply.verified) {
        authorWrap.appendChild(globalThis.XC_ICONS.createVerifiedBadge(reply.verifiedType, 14));
      }
      if (reply.affiliateBadge) {
        const aff = document.createElement('img');
        aff.className = 'xc-affiliate-badge';
        aff.src = reply.affiliateBadge;
        aff.alt = '';
        aff.referrerPolicy = 'no-referrer';
        authorWrap.appendChild(aff);
      }

      const handleSpan = document.createElement('span');
      handleSpan.className = 'xc-reply-handle';
      handleSpan.textContent = (reply.screenName ? '@' + reply.screenName : '') + (!reply.isAd && reply.createdAt ? ' · ' + formatRelTime(reply.createdAt) : '');
      handleSpan.addEventListener('click', openReplyProfile);
      attachHovercard(handleSpan, rootEl, userSeed, hcOpts);
      authorWrap.appendChild(handleSpan);

      const topTools = document.createElement('div');
      topTools.className = 'xc-reply-top-tools';
      if (reply.isAd) {
        const adPill = document.createElement('span');
        adPill.className = 'xc-ad-pill';
        adPill.textContent = 'Ad';
        topTools.appendChild(adPill);
      }

      const grokBtn = document.createElement('button');
      grokBtn.type = 'button';
      grokBtn.className = 'xc-reply-icon-mini';
      grokBtn.setAttribute('aria-label', 'Ask Grok');
      grokBtn.appendChild(globalThis.XC_ICONS.createIcon('grok', 15));
      grokBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openGrokFor({ id: reply.id || currentPost?.id, screenName: reply.screenName, text: reply.text }, { from: 'replies' });
      });

      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'xc-reply-icon-mini xc-comment-more-btn';
      moreBtn.setAttribute('aria-label', 'More');
      moreBtn.appendChild(globalThis.XC_ICONS.createIcon('more', 15));
      moreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (hooks.onCommentMore) {
          hooks.onCommentMore(moreBtn, reply);
        } else {
          openCommentMoreMenu(moreBtn, reply);
        }
      });

      topTools.append(grokBtn, moreBtn);
      metaRow.append(authorWrap, topTools);

      const bodyWrap = document.createElement('div');
      bodyWrap.className = 'xc-reply-body-wrap';
      const segs = Array.isArray(reply.segments) && reply.segments.length ? reply.segments : null;
      const bodyText = reply.text || '';
      if (segs || bodyText) {
        const bodyEl = document.createElement('div');
        bodyEl.className = 'xc-reply-text';
        const LIMIT = 280;
        if (segs && segCharLen(segs) > LIMIT) {
          bodyEl.appendChild(buildSegmentsFragment(trimSegments(segs, LIMIT), bodyText));
          const moreTxt = document.createElement('button');
          moreTxt.type = 'button';
          moreTxt.className = 'xc-show-more';
          moreTxt.textContent = 'Show more';
          moreTxt.addEventListener('click', (e) => {
            e.stopPropagation();
            bodyEl?.replaceChildren(buildSegmentsFragment(segs, bodyText));
            moreTxt.remove();
          });
          bodyWrap.append(bodyEl, moreTxt);
        } else {
          bodyEl.appendChild(buildSegmentsFragment(segs, bodyText));
          bodyWrap.appendChild(bodyEl);
        }
      }
      if (reply.media?.length) bodyWrap.appendChild(buildMediaGrid(reply.media, false));
      if (reply.card) {
        const cardNode = buildCardNode(reply.card);
        if (cardNode) bodyWrap.appendChild(cardNode);
      }
      if (reply.quoted) {
        const qNode = buildQuotedNode(reply.quoted);
        if (qNode) bodyWrap.appendChild(qNode);
      }
      if (reply.madeWithAi || reply.paidPartnership) {
        const disc = document.createElement('div');
        disc.className = 'xc-reply-disclosures';
        if (reply.madeWithAi) {
          const p = document.createElement('span');
          p.className = 'xc-disclosure-pill';
          p.textContent = 'Made with AI';
          disc.appendChild(p);
        }
        if (reply.paidPartnership) {
          const p = document.createElement('span');
          p.className = 'xc-disclosure-pill';
          p.textContent = 'Paid partnership';
          disc.appendChild(p);
        }
        bodyWrap.appendChild(disc);
      }

      // 5-icon engagement row
      const actions = document.createElement('div');
      actions.className = 'xc-reply-actions';

      const makeStatBtn = (iconName, count, label, extraCls = '') => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'xc-reply-act ' + extraCls;
        b.setAttribute('aria-label', label);
        const ico = document.createElement('span');
        ico.className = 'xc-reply-act-ico';
        ico.appendChild(globalThis.XC_ICONS.createIcon(iconName, 15));
        const cnt = document.createElement('span');
        cnt.className = 'xc-reply-act-cnt';
        cnt.textContent = formatCount(count);
        b.append(ico, cnt);
        return { btn: b, ico, cnt };
      };

      const rReply = makeStatBtn('comment', reply.replies || 0, 'Reply');
      rReply.btn.addEventListener('click', (e) => {
        e.stopPropagation();
        mountComposer(reply);
        composerInstance?.focus?.();
      });

      let isRt = Boolean(reply.retweeted);
      let rtCount = Number(reply.retweets || 0);
      const rRt = makeStatBtn('repost', rtCount, 'Repost', isRt ? 'is-reposted' : '');
      const toggleCommentRt = async () => {
        if (!reply.id) return;
        isRt = !isRt;
        rtCount = Math.max(0, rtCount + (isRt ? 1 : -1));
        reply.retweeted = isRt;
        reply.retweets = rtCount;
        rRt.btn.classList.toggle('is-reposted', isRt);
        rRt.cnt.textContent = formatCount(rtCount);
        try { await globalThis.XC_API?.setRetweet?.(reply.id, isRt); } catch { /* ignore */ }
      };
      rRt.btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const existing = rootEl.querySelector('.xc-comment-repost-pop');
        if (existing) { existing.remove(); return; }
        const pop = document.createElement('div');
        pop.className = 'xc-menu-pop xc-comment-repost-pop';
        pop.setAttribute('role', 'menu');
        const b1 = document.createElement('button');
        b1.type = 'button';
        b1.className = 'xc-menu-item';
        b1.setAttribute('role', 'menuitem');
        b1.append(globalThis.XC_ICONS.createIcon('repost', 16), Object.assign(document.createElement('span'), { textContent: isRt ? 'Undo repost' : 'Repost' }));
        b1.addEventListener('click', () => { pop.remove(); toggleCommentRt(); });
        const b2 = document.createElement('button');
        b2.type = 'button';
        b2.className = 'xc-menu-item';
        b2.setAttribute('role', 'menuitem');
        b2.append(globalThis.XC_ICONS.createIcon('quote', 16), Object.assign(document.createElement('span'), { textContent: 'Quote' }));
        b2.addEventListener('click', () => { pop.remove(); hooks.onQuote?.(reply); });
        const curRoot = hostRoot();
        const curDoc = hostDoc();
        pop.append(b1, b2);
        curRoot.appendChild(pop);
        positionAnchoredMenu(pop, rRt.btn);
        const dismiss = (ev) => {
          if (!pop.isConnected || pop.contains(ev.target) || rRt.btn.contains(ev.target)) return;
          pop.remove();
          curDoc.removeEventListener('pointerdown', dismiss, true);
        };
        setTimeout(() => curDoc.addEventListener('pointerdown', dismiss, true), 0);
      });

      let isLiked = Boolean(reply.liked ?? reply.favorited);
      let likeCount = Number(reply.likes || 0);
      const rLike = makeStatBtn(isLiked ? 'heartSolid' : 'heart', likeCount, 'Like', 'xc-like-btn' + (isLiked ? ' is-liked' : ''));
      rLike.btn.addEventListener('click', async () => {
        if (!reply.id) return;
        isLiked = !isLiked;
        likeCount = Math.max(0, likeCount + (isLiked ? 1 : -1));
        rLike.btn.classList.toggle('is-liked', isLiked);
        rLike.ico.innerHTML = '';
        rLike.ico.appendChild(globalThis.XC_ICONS.createIcon(isLiked ? 'heartSolid' : 'heart', 15));
        rLike.cnt.textContent = formatCount(likeCount);
        if (isLiked) triggerHeartBurst(rLike.btn);
        try { await globalThis.XC_API?.setLike?.(reply.id, isLiked); } catch { /* ignore */ }
      });

      const rViews = makeStatBtn('views', reply.views || 0, 'Views');
      rViews.btn.disabled = true;

      const rightActs = document.createElement('div');
      rightActs.className = 'xc-reply-act-right';

      let isBm = Boolean(reply.bookmarked);
      const rBm = makeStatBtn(isBm ? 'bookmarkSolid' : 'bookmark', 0, 'Bookmark', isBm ? 'is-bookmarked' : '');
      rBm.btn.addEventListener('click', async () => {
        if (!reply.id) return;
        isBm = !isBm;
        rBm.btn.classList.toggle('is-bookmarked', isBm);
        rBm.ico.innerHTML = '';
        rBm.ico.appendChild(globalThis.XC_ICONS.createIcon(isBm ? 'bookmarkSolid' : 'bookmark', 15));
        try { await globalThis.XC_API?.setBookmark?.(reply.id, isBm); } catch { /* ignore */ }
      });

      const rShare = makeStatBtn('share', 0, 'Share');
      rShare.btn.addEventListener('click', (e) => {
        e.stopPropagation();
        globalThis.XC_SHARE?.openSharePopover(hostRoot(), rShare.btn, reply, { notify: hooks.notify });
      });

      rightActs.append(rBm.btn, rShare.btn);
      actions.append(rReply.btn, rRt.btn, rLike.btn, rViews.btn, rightActs);

      content.append(metaRow, bodyWrap, actions);
      row.append(avBtn, content);
      return row;
    }

    function openCommentMoreMenu(anchorEl, reply) {
      const existing = rootEl.querySelector('.xc-comment-more-pop');
      if (existing) { existing.remove(); return; }
      const pop = document.createElement('div');
      pop.className = 'xc-menu-pop xc-comment-more-pop';
      pop.setAttribute('role', 'menu');
      const sn = reply.screenName || 'i';
      const postPath = 'https://x.com/' + sn + '/status/' + (reply.id || '');
      const viewer = globalThis.XC_API?.viewerId?.() || '';
      const isOwn = Boolean(viewer && reply.userId && String(reply.userId) === String(viewer));
      const addRow = (iconName, label, fn, danger = false) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'xc-menu-item' + (danger ? ' is-danger' : '');
        b.setAttribute('role', 'menuitem');
        b.append(globalThis.XC_ICONS.createIcon(iconName, 17), Object.assign(document.createElement('span'), { textContent: label }));
        b.addEventListener('click', () => { pop.remove(); fn(); });
        pop.appendChild(b);
      };
      if (isOwn) {
        addRow('trash', 'Delete', async () => {
          try { await globalThis.XC_API?.deleteTweet?.(reply.id); hooks.notify?.('Reply deleted'); loadReplies(); } catch { hooks.notify?.('Could not delete'); }
        }, true);
        addRow('pin', 'Pin to your profile', async () => {
          try { await globalThis.XC_API?.setPinned?.(reply.id, true); hooks.notify?.('Pinned'); } catch { hooks.notify?.('Could not pin'); }
        });
        addRow('embed', 'Embed post', () => {
          globalThis.XC_PLAYER?.openEmbedModal?.(reply, anchorEl);
        });
        addRow('analytics', 'View post activity', () => window.open(postPath + '/quotes', '_blank', 'noopener'));
      } else {
        addRow(reply.following ? 'unfollow' : 'follow', (reply.following ? 'Unfollow @' : 'Follow @') + sn, async () => {
          if (!reply.userId) return;
          const next = !reply.following;
          reply.following = next;
          try { await globalThis.XC_API?.setFollow?.(reply.userId, next); } catch { /* ignore */ }
        });
        addRow('list', 'Add/remove from Lists', () => window.open(reply.userId ? ('https://x.com/i/lists/add_member?user_id=' + reply.userId) : ('https://x.com/' + sn + '/lists'), '_blank', 'noopener'));
        addRow(reply.muting ? 'unmute' : 'mute', (reply.muting ? 'Unmute @' : 'Mute @') + sn, async () => {
          if (!reply.userId) return;
          const next = !reply.muting;
          reply.muting = next;
          try { await globalThis.XC_API?.setMute?.(reply.userId, next); } catch { /* ignore */ }
        });
        addRow('block', (reply.blocking ? 'Unblock @' : 'Block @') + sn, async () => {
          if (!reply.userId) return;
          const next = !reply.blocking;
          reply.blocking = next;
          try { await globalThis.XC_API?.setBlock?.(reply.userId, next); } catch { /* ignore */ }
        });
        addRow('analytics', 'View post activity', () => window.open(postPath + '/quotes', '_blank', 'noopener'));
        addRow('embed', 'Embed post', () => {
          globalThis.XC_PLAYER?.openEmbedModal?.(reply, anchorEl);
        });
        addRow('report', 'Report post', () => window.open(reportPostUrl(reply.id || '', reply.userId || ''), '_blank', 'noopener'));
        addRow('note', 'Request Community Note', () => window.open('https://x.com/i/communitynotes/noterequest/' + (reply.id || ''), '_blank', 'noopener'));
      }
      const curRoot = hostRoot();
      const curDoc = hostDoc();
      curRoot.appendChild(pop);
      positionAnchoredMenu(pop, anchorEl);
      const dismiss = (ev) => {
        if (!pop.isConnected || pop.contains(ev.target) || anchorEl.contains(ev.target)) return;
        pop.remove();
        curDoc.removeEventListener('pointerdown', dismiss, true);
      };
      setTimeout(() => curDoc.addEventListener('pointerdown', dismiss, true), 0);
    }

    let replyCursor = null;
    let quoteCursor = null;
    const CACHE_TTL_MS = 180000;
    const replyCache = new Map(); // key -> { ts, items, cursor, promise }
    const quoteCache = new Map(); // tweetId -> { ts, items, cursor, promise }

    function pruneCache(map, max = 40) {
      while (map.size > max) map.delete(map.keys().next().value);
    }

    function getCached(map, key) {
      const hit = map.get(key);
      if (!hit) return null;
      if (!hit.promise && Date.now() - hit.ts > CACHE_TTL_MS) {
        map.delete(key);
        return null;
      }
      return hit;
    }

    function prefetchReplies(tweetId, sort = currentSort) {
      const id = String(tweetId || '');
      if (!id || !globalThis.XC_API?.replies) return null;
      const key = id + ':' + sort;
      const existing = getCached(replyCache, key);
      if (existing) return existing.promise || Promise.resolve(existing);
      const entry = { ts: Date.now(), items: null, cursor: null, promise: null };
      entry.promise = Promise.race([
        globalThis.XC_API.replies(id, null, sort),
        new Promise((_, rej) => setTimeout(() => rej(new Error('Timeout')), 12000)),
      ]).then((res) => {
        entry.items = Array.isArray(res?.replies) ? res.replies : (Array.isArray(res) ? res : []);
        entry.cursor = res?.cursor || null;
        entry.ts = Date.now();
        entry.promise = null;
        return entry;
      }).catch((err) => {
        if (replyCache.get(key) === entry) replyCache.delete(key);
        throw err;
      });
      replyCache.set(key, entry);
      pruneCache(replyCache);
      return entry.promise;
    }

    function prefetchQuotes(tweetId) {
      const id = String(tweetId || '');
      if (!id || !globalThis.XC_API?.quotes) return null;
      const existing = getCached(quoteCache, id);
      if (existing) return existing.promise || Promise.resolve(existing);
      const entry = { ts: Date.now(), items: null, cursor: null, promise: null };
      entry.promise = Promise.race([
        globalThis.XC_API.quotes(id, null),
        new Promise((_, rej) => setTimeout(() => rej(new Error('Timeout')), 12000)),
      ]).then((res) => {
        entry.items = Array.isArray(res?.quotes) ? res.quotes : (Array.isArray(res?.items) ? res.items : (Array.isArray(res) ? res : []));
        entry.cursor = res?.cursor || null;
        entry.ts = Date.now();
        entry.promise = null;
        return entry;
      }).catch((err) => {
        if (quoteCache.get(id) === entry) quoteCache.delete(id);
        throw err;
      });
      quoteCache.set(id, entry);
      pruneCache(quoteCache);
      return entry.promise;
    }

    function appendLoadMoreButton(label, onClick) {
      const old = listWrap.querySelector('.xc-load-more-btn');
      if (old) old.remove();
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'xc-load-more-btn';
      btn.textContent = label;
      btn.addEventListener('click', () => {
        btn.disabled = true;
        btn.textContent = 'Loading...';
        onClick();
      });
      listWrap.appendChild(btn);
    }

    function renderReplyItems(items, cursorVal, append = false) {
      if (!append) listWrap.innerHTML = '';
      else listWrap.querySelector('.xc-load-more-btn')?.remove();
      if (!append && !items.length) {
        listWrap.innerHTML = '<div class="xc-drawer-status">No replies yet.</div>';
        return;
      }
      let prefetched = 0;
      for (const r of items) {
        const ru = r.user || r;
        if (ru) {
          seedProfileCache(ru);
          const rh = ru.screenName || ru.handle;
          if (rh && !isRichProfile(profileCache.get(String(rh).toLowerCase())) && prefetched < 4) {
            prefetched++;
            prefetchProfile(rh);
          }
        }
        listWrap.appendChild(buildReplyCard(r));
      }
      if (cursorVal) appendLoadMoreButton('Show more replies', () => loadReplies(cursorVal));
      if (!append && currentPost && items.length > (currentPost.replies || 0)) {
        currentPost.replies = items.length;
        updateTitleCount();
      }
    }

    async function loadReplies(cursor = null) {
      if (!currentPost?.id) return;
      const postId = String(currentPost.id);
      const sort = currentSort;
      const seq = cursor ? loadSeq : ++loadSeq;
      if (!cursor) {
        replyCursor = null;
        const cached = getCached(replyCache, postId + ':' + sort);
        if (cached && Array.isArray(cached.items)) {
          replyCursor = cached.cursor;
          renderReplyItems(cached.items, replyCursor, false);
          return;
        }
        listWrap.innerHTML = '<div class="xc-drawer-status">Loading replies...</div>';
        try {
          const entry = await prefetchReplies(postId, sort);
          if (seq !== loadSeq) return;
          replyCursor = entry?.cursor || null;
          renderReplyItems(entry?.items || [], replyCursor, false);
          if (sort === 'Relevance') {
            setTimeout(() => {
              if (currentPost?.id && String(currentPost.id) === postId) {
                prefetchReplies(postId, 'Recency')?.catch?.(() => {});
                prefetchQuotes(postId)?.catch?.(() => {});
              }
            }, 350);
          }
        } catch {
          if (seq === loadSeq) listWrap.innerHTML = '<div class="xc-drawer-status">Could not load replies.</div>';
        }
        return;
      }
      try {
        const res = await globalThis.XC_API?.replies?.(postId, cursor, sort);
        if (seq !== loadSeq) return;
        const items = Array.isArray(res?.replies) ? res.replies : (Array.isArray(res) ? res : []);
        replyCursor = res?.cursor || null;
        renderReplyItems(items, replyCursor, true);
      } catch { /* ignore */ }
    }

    function renderQuoteItems(items, cursorVal, append = false) {
      if (!append) listWrap.innerHTML = '';
      else listWrap.querySelector('.xc-load-more-btn')?.remove();
      if (!append && !items.length) {
        listWrap.innerHTML = '<div class="xc-drawer-status">No quotes yet.</div>';
        return;
      }
      for (const q of items) listWrap.appendChild(buildReplyCard(q));
      if (cursorVal) appendLoadMoreButton('Show more quotes', () => loadQuotes(cursorVal));
    }

    async function loadQuotes(cursor = null) {
      if (!currentPost?.id) return;
      const postId = String(currentPost.id);
      const seq = cursor ? loadSeq : ++loadSeq;
      if (!cursor) {
        quoteCursor = null;
        const cached = getCached(quoteCache, postId);
        if (cached && Array.isArray(cached.items)) {
          quoteCursor = cached.cursor;
          renderQuoteItems(cached.items, quoteCursor, false);
          return;
        }
        listWrap.innerHTML = '<div class="xc-drawer-status">Loading quotes...</div>';
        try {
          const entry = await prefetchQuotes(postId);
          if (seq !== loadSeq) return;
          quoteCursor = entry?.cursor || null;
          renderQuoteItems(entry?.items || [], quoteCursor, false);
        } catch {
          if (seq === loadSeq) listWrap.innerHTML = '<div class="xc-drawer-status">Could not load quotes.</div>';
        }
        return;
      }
      try {
        const res = await globalThis.XC_API?.quotes?.(postId, cursor);
        if (seq !== loadSeq) return;
        const items = Array.isArray(res?.quotes) ? res.quotes : (Array.isArray(res?.items) ? res.items : (Array.isArray(res) ? res : []));
        quoteCursor = res?.cursor || null;
        renderQuoteItems(items, quoteCursor, true);
      } catch { /* ignore */ }
    }

    function mountComposer(replyTarget = null) {
      if (composerInstance?.close) {
        try { composerInstance.close(); } catch { /* ignore */ }
      }
      composerInstance = null;
      composerHost.innerHTML = '';
      const target = replyTarget || currentPost;
      if (!target) return;

      if (globalThis.XClipComposer?.open) {
        try {
          if (globalThis.XC_API) {
            globalThis.XClipComposer.configure({
              sign: globalThis.XC_API.sign,
              shellHtml: globalThis.XC_API.shellHtml,
            });
          }
          const cachedViewer = globalThis.XClipComposer?.api?.cachedViewer || null;
          composerInstance = globalThis.XClipComposer.open({
            mode: 'reply',
            container: composerHost,
            layer: hostRoot(),
            autofocus: Boolean(replyTarget),
            ...(cachedViewer ? { viewer: cachedViewer } : {}),
            tweet: {
              id: target.id,
              screenName: target.user?.screenName || target.screenName || '',
              name: target.user?.name || target.name || '',
              avatar: target.user?.avatar || target.avatar || '',
              text: target.text || '',
            },
            onSent: (created) => {
              if (created) {
                const empty = listWrap.querySelector('.xc-drawer-status');
                if (empty) empty.remove();
                listWrap.prepend(buildReplyCard(created));
              }
              hooks.notify?.('Reply sent');
            },
          });
          return;
        } catch { /* fallback below */ }
      }

      const form = document.createElement('form');
      form.className = 'xc-fallback-composer';
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.placeholder = 'Post your reply';
      inp.className = 'xc-fallback-input';
      const btn = document.createElement('button');
      btn.type = 'submit';
      btn.className = 'xc-fallback-send';
      btn.textContent = 'Reply';
      form.append(inp, btn);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const txt = inp.value.trim();
        if (!txt || !currentPost?.id) return;
        inp.value = '';
        try {
          const r = await globalThis.XC_API?.createReply?.(currentPost.id, txt);
          if (r) listWrap.prepend(buildReplyCard(r));
          hooks.notify?.('Reply sent');
        } catch {
          hooks.notify?.('Could not send reply');
        }
      });
      composerHost.appendChild(form);
    }

    function openGrokFor(item, opts = {}) {
      grokOpenedFrom = opts?.from || (viewMode === 'replies' || viewMode === 'quotes' ? 'replies' : 'video');
      const gv = ensureGrokView();
      if (!gv) {
        const u = 'https://x.com/i/grok?text=' + encodeURIComponent(item?.text || '');
        window.open(u, '_blank', 'noopener');
        return;
      }
      gv.setBackLabel?.(grokOpenedFrom === 'video' ? 'Back to video' : 'Back to replies');
      setViewMode('grok');
      gv.show({
        id: item?.id || currentPost?.id,
        screenName: item?.screenName || currentPost?.user?.screenName || '',
        text: item?.text || currentPost?.text || '',
      });
    }

    function setPost(post) {
      const sameLive = Boolean(
        post?.isLive &&
        currentPost?.isLive &&
        ((post.broadcastId && post.broadcastId === currentPost.broadcastId) ||
         (post.mediaKey && post.mediaKey === currentPost.mediaKey))
      );
      currentPost = post;
      if (post?.isLive) {
        if (sameLive && viewMode === 'replies') {
          updateTitleCount();
          mountComposer();
          loadReplies();
          return;
        }
        setViewMode('livechat');
        mountComposer();
        if (!sameLive || !liveChatConn || (liveChatStatus === 'unavailable' && liveBroadcastIdOf(post))) {
          startLiveChat(post);
        }
        return;
      }
      disconnectLiveChat();
      setViewMode('replies');
      updateTitleCount();
      mountComposer();
      loadReplies();
    }

    function destroy() {
      try { lcResizeObs?.disconnect?.(); } catch { /* ignore */ }
      disconnectLiveChat();
      try { lcResizeObs?.disconnect(); } catch { /* ignore */ }
      lcResizeObs = null;
      dismissHovercard();
      if (composerInstance?.close) {
        try { composerInstance.close(); } catch { /* ignore */ }
      }
      if (grokView?.destroy) {
        try { grokView.destroy(); } catch { /* ignore */ }
      }
      if (pipGrokView?.destroy) {
        try { pipGrokView.destroy(); } catch { /* ignore */ }
      }
      aside.remove();
    }

    return {
      el: aside,
      shareHost,
      showShare: () => setViewMode('share'),
      hideShare: () => { if (viewMode === 'share') setViewMode('replies'); },
      isShareShown: () => viewMode === 'share',
      isGrokShown: () => viewMode === 'grok',
      grokMenusOpen: () => Boolean(grokView?.menusOpen?.()),
      closeGrokMenus: () => grokView?.closeMenus?.(),
      showReplies: () => {
        if (currentPost?.isLive) { setViewMode('livechat'); startLiveChat(currentPost); }
        else setViewMode('replies');
      },
      showPostReplies: () => { setViewMode('replies'); loadReplies(); },
      showLiveChat: () => {
        if (currentPost?.isLive) { setViewMode('livechat'); startLiveChat(currentPost); }
        else setViewMode('replies');
      },
      disconnectLiveChat,
      onHostResize,
      getViewMode: () => viewMode,
      getSort: () => currentSort,
      prefetchReplies,
      prefetchQuotes,
      setPost,
      openGrokFor,
      focusComposer: () => composerInstance?.focus?.(),
      destroy,
    };
  }

  globalThis.XC_COMMENTS = {
    seedProfileCache,
    prefetchProfile,
    getCachedProfile,
    createDrawer,
    attachHovercard,
    renderHovercard,
    dismissHovercard,
    buildRichText,
    formatCount,
    formatRelTime,
    triggerHeartBurst,
    pulseEngagement,
  };
})();
