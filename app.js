(() => {
  'use strict';

  const DATA_URL = './galgame-catalog-data.json';
  const COVERS_URL = './covers.json';
  const SYNOPSES_URL = './synopses.json';
  const USER_STATE_KEY = 'galgame_catalog_user_state_v1';
  const LEGACY_KEYS = ['galgame_catalog_user_state', 'galgame_favorites', 'galgame_statuses'];
  const RECENT_SEARCH_KEY = 'galgame_catalog_recent_searches_v1';
  const THEME_KEY = 'galgame_catalog_theme_v1';
  const BLUR_NSFW_KEY = 'galgame_catalog_blur_nsfw_v1';
  const TIMELINE_THUMB_KEY = 'galgame_catalog_timeline_thumb_v1';
  const CARD_DENSITY_KEY = 'galgame_catalog_card_density_v1';
  const AUTOPLAY_INTERVAL_MS = 4500;

  const COVER_GRADIENTS = [
    ['#1e1b4b', '#ec4899'],
    ['#1e293b', '#6366f1'],
    ['#312e81', '#db2777'],
    ['#0f172a', '#818cf8'],
    ['#2e1065', '#f472b6'],
    ['#172554', '#a855f7'],
    ['#1f2937', '#f43f5e'],
    ['#1e3a5f', '#6366f1'],
  ];

  const ALL_FIELDS = [
    '编号',
    '作品（中/日/英）',
    '原作厂商',
    '原作首发',
    '动画首播',
    '动画形式',
    '集数',
    '原作类型',
    '主要标签',
    '剧情关系',
    '备注',
    '章节',
  ];

  const VALID_STATUSES = new Set(['想看', '在看', '看过']);

  const state = {
    raw: [],
    items: [],
    filtered: [],
    isFuzzyFallback: false,
    query: '',
    chapter: '',
    vendor: '',
    format: '',
    type: '',
    tag: '',
    decade: '',
    appendix: '',
    favOnly: false,
    watchStatus: '',
    sort: 'id-asc',
    view: 'card',
    tab: 'catalog',
    vendorSpotlight: '',
    recommendOffset: 0,
    activeDetailId: null,
    lastFocusedEl: null,
    recentSearches: [],
    coversMap: new Map(),
    blurNsfw: true,
    showTimelineThumb: false,
    compactCards: false,
    autoplay: false,
    revealedNsfwIds: new Set(),
    user: {
      favorites: new Set(),
      statuses: {},
    },
  };

  const els = {};
  let waitingSwWorker = null;
  let recentSearchTimer = null;
  let autoplayTimer = null;

  function $(id) {
    return document.getElementById(id);
  }

  function displayVal(val) {
    if (val === undefined || val === null) return '—';
    const str = String(val).trim();
    return str === '' ? '—' : str;
  }

  function normalizeId(rawId) {
    if (rawId === undefined || rawId === null) return '';
    const str = String(rawId).trim();
    if (!str) return '';
    if (/^\d+$/.test(str) && str.length < 3) {
      return str.padStart(3, '0');
    }
    return str;
  }

  function splitTitle(rawTitle) {
    const raw = displayVal(rawTitle);
    if (raw === '—') return { zh: '—', subs: [], raw: '—' };
    const parts = raw.split('／').map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) {
      return { zh: parts[0], subs: parts.slice(1), raw };
    }
    return { zh: raw, subs: [], raw };
  }

  function splitTokens(val) {
    const str = displayVal(val);
    if (str === '—') return ['—'];
    return str.split('/').map((s) => s.trim()).filter(Boolean);
  }

  function parseYear(val) {
    const str = displayVal(val);
    const m = str.match(/(\d{4})/);
    return m ? Number(m[1]) : null;
  }

  function getDecade(animeYearVal) {
    const y = parseYear(animeYearVal);
    if (y === null) return '未动画化 / 无年份';
    const dec = Math.floor(y / 10) * 10;
    return `${dec}s`;
  }

  function isAppendix(item) {
    return String(item['章节'] || '').includes('附录');
  }

  function getCoverGradient(item) {
    const num = parseInt(item['编号'], 10);
    const idx = Number.isFinite(num) ? num % COVER_GRADIENTS.length : 0;
    const [c1, c2] = COVER_GRADIENTS[idx];
    return `linear-gradient(135deg, ${c1} 0%, ${c2} 100%)`;
  }

  function getCoverPalette(item) {
    const num = parseInt(item['编号'], 10);
    const idx = Number.isFinite(num) ? num % COVER_GRADIENTS.length : 0;
    const [c1, c2] = COVER_GRADIENTS[idx];
    return [c1.toUpperCase(), '#818CF8', c2.toUpperCase()];
  }

  function getMonogram(zhTitle) {
    if (!zhTitle || zhTitle === '—') return '?';
    const cleaned = zhTitle.replace(/^[《「【(]+/, '');
    return cleaned.charAt(0).toUpperCase() || '?';
  }

  function showToast(msg) {
    if (!els.toast) return;
    els.toast.textContent = msg;
    els.toast.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      els.toast.hidden = true;
    }, 2400);
  }

  // Safe DOM text highlight (never uses innerHTML)
  function appendHighlightedText(container, text, query) {
    const str = String(text ?? '');
    const q = String(query ?? '').trim();
    if (!q || !str) {
      container.textContent = str;
      return;
    }
    const lowerStr = str.toLowerCase();
    const lowerQ = q.toLowerCase();
    let idx = lowerStr.indexOf(lowerQ);
    if (idx === -1) {
      container.textContent = str;
      return;
    }
    container.textContent = '';
    let pos = 0;
    while (idx !== -1) {
      if (idx > pos) {
        container.appendChild(document.createTextNode(str.slice(pos, idx)));
      }
      const mark = document.createElement('mark');
      mark.className = 'search-hl';
      mark.textContent = str.slice(idx, idx + q.length);
      container.appendChild(mark);
      pos = idx + q.length;
      idx = lowerStr.indexOf(lowerQ, pos);
    }
    if (pos < str.length) {
      container.appendChild(document.createTextNode(str.slice(pos)));
    }
  }

  function levenshtein(a, b) {
    const m = a.length;
    const n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;
    if (Math.abs(m - n) > 3) return Math.abs(m - n);
    let prev = new Array(n + 1);
    let curr = new Array(n + 1);
    for (let j = 0; j <= n; j += 1) prev[j] = j;
    for (let i = 1; i <= m; i += 1) {
      curr[0] = i;
      for (let j = 1; j <= n; j += 1) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      }
      const tmp = prev;
      prev = curr;
      curr = tmp;
    }
    return prev[n];
  }

  function fuzzyMatchesQuery(item, query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return true;
    if (item._searchText.includes(q)) return true;
    if (q.length < 3) return false;

    const maxDist = q.length >= 6 ? 2 : 1;
    const qCompact = q.replace(/[\s\-_.;:'"!?()（）/／]/g, '');
    for (const tok of item._fuzzyTokens || []) {
      if (tok.includes(q) || (qCompact.length >= 3 && tok.includes(qCompact))) return true;
      if (Math.abs(tok.length - qCompact.length) <= maxDist) {
        if (levenshtein(qCompact, tok) <= maxDist) return true;
      }
      if (Math.abs(tok.length - q.length) <= maxDist) {
        if (levenshtein(q, tok) <= maxDist) return true;
      }
    }
    return false;
  }

  function loadTheme() {
    let saved = 'dark';
    try {
      const t = localStorage.getItem(THEME_KEY);
      if (t === 'light' || t === 'dark') saved = t;
    } catch (_) {}
    applyTheme(saved, false);
  }

  const WHALE_ASSETS = {
    idle: './assets/whale/whale-idle.webp',
    on: './assets/whale/whale-light-on.webp',
    off: './assets/whale/whale-light-off.webp',
  };

  function preloadWhaleThemeSprites() {
    if (typeof Image === 'undefined') return;
    for (const src of Object.values(WHALE_ASSETS)) {
      const img = new Image();
      img.src = src;
    }
  }

  function applyTheme(theme, save = true) {
    document.documentElement.setAttribute('data-theme', theme);
    if (els.themeToggle) {
      els.themeToggle.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
    }
    if (!els.themeToggle || !els.themeToggle.classList.contains('is-animating')) {
      if (els.themeToggleLabel) {
        els.themeToggleLabel.textContent = theme === 'dark' ? '点击开灯' : '点击关灯';
      } else if (els.themeToggle) {
        els.themeToggle.textContent = theme === 'dark' ? '点击开灯' : '点击关灯';
      }
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#0b0e18' : '#f6f7fb');
    }
    if (save) {
      try {
        localStorage.setItem(THEME_KEY, theme);
      } catch (_) {}
    }
    if (state.tab === 'report' && state.items.length > 0) {
      renderReportView();
    }
  }

  function isNsfwCover(item) {
    if (!item) return false;
    const ch = String(item['章节'] || '');
    if (ch.startsWith('16｜') || ch.includes('成人向')) return true;
    const sexual = item._cover && item._cover.sexual;
    return typeof sexual === 'number' && sexual >= 1;
  }

  function shouldBlurCover(item, blurEnabled = state.blurNsfw, revealedSet = state.revealedNsfwIds) {
    if (!blurEnabled) return false;
    if (!item || !item._cover || !item._cover.cover_url) return false;
    if (!isNsfwCover(item)) return false;
    if (revealedSet && revealedSet.has(item['编号'])) return false;
    return true;
  }

  function attachCovers(items, coversList) {
    const map = new Map();
    if (Array.isArray(coversList)) {
      for (const entry of coversList) {
        if (!entry || typeof entry !== 'object') continue;
        const nid = normalizeId(entry['编号']);
        if (nid) map.set(nid, entry);
      }
    }
    for (const item of items) {
      const cov = map.get(normalizeId(item['编号']));
      item._cover = cov && cov.cover_url ? cov : null;
    }
    return items;
  }

  function attachSynopses(items, synopsesList) {
    const map = new Map();
    if (Array.isArray(synopsesList)) {
      for (const entry of synopsesList) {
        if (!entry || typeof entry !== 'object') continue;
        const nid = normalizeId(entry.id ?? entry['编号']);
        if (nid) map.set(nid, entry);
      }
    }
    for (const item of items) {
      const syn = map.get(normalizeId(item['编号']));
      const hasText = Boolean(syn && typeof syn.synopsis === 'string' && syn.synopsis.trim() !== '');
      item._synopsis = hasText ? syn : null;
      const base = item._baseSearchText !== undefined ? item._baseSearchText : item._searchText || '';
      item._searchText = hasText ? `${base} ${syn.synopsis.trim().toLowerCase()}` : base;
    }
    return items;
  }

  function loadDisplayPrefs() {
    let blur = true;
    let tlThumb = false;
    let compact = false;
    try {
      const rawBlur = localStorage.getItem(BLUR_NSFW_KEY);
      if (rawBlur === 'false') blur = false;
      else if (rawBlur === 'true') blur = true;
      const rawTl = localStorage.getItem(TIMELINE_THUMB_KEY);
      if (rawTl === 'true') tlThumb = true;
      const rawCompact = localStorage.getItem(CARD_DENSITY_KEY);
      if (rawCompact === 'true') compact = true;
    } catch (_) {}
    state.blurNsfw = blur;
    state.showTimelineThumb = tlThumb;
    state.compactCards = compact;
    if (els.settingBlurNsfw) {
      els.settingBlurNsfw.checked = blur;
    }
    applyCardDensityUi();
  }

  function saveCardDensityPref(val) {
    state.compactCards = Boolean(val);
    try {
      localStorage.setItem(CARD_DENSITY_KEY, state.compactCards ? 'true' : 'false');
    } catch (_) {}
    applyCardDensityUi();
  }

  function applyCardDensityUi() {
    if (els.cardGrid) {
      els.cardGrid.classList.toggle('is-compact-cards', state.compactCards);
    }
    if (els.cardDensityBtn) {
      els.cardDensityBtn.classList.toggle('is-active', state.compactCards);
      els.cardDensityBtn.setAttribute('aria-pressed', String(state.compactCards));
      els.cardDensityBtn.hidden = state.view !== 'card';
    }
  }

  function saveBlurNsfwPref(val) {
    state.blurNsfw = Boolean(val);
    try {
      localStorage.setItem(BLUR_NSFW_KEY, state.blurNsfw ? 'true' : 'false');
    } catch (_) {}
  }

  function saveTimelineThumbPref(val) {
    state.showTimelineThumb = Boolean(val);
    try {
      localStorage.setItem(TIMELINE_THUMB_KEY, state.showTimelineThumb ? 'true' : 'false');
    } catch (_) {}
  }

  function loadAndMigrateUserState(storage, validIds = null) {
    const result = {
      favorites: new Set(),
      statuses: {},
      migrated: false,
    };
    if (!storage || typeof storage.getItem !== 'function') return result;

    const absorbFavList = (rawFavs) => {
      if (Array.isArray(rawFavs)) {
        for (const rawId of rawFavs) {
          const nid = normalizeId(rawId);
          if (nid && (!validIds || validIds.has(nid))) result.favorites.add(nid);
        }
      } else if (rawFavs && typeof rawFavs === 'object') {
        for (const [k, v] of Object.entries(rawFavs)) {
          if (v) {
            const nid = normalizeId(k);
            if (nid && (!validIds || validIds.has(nid))) result.favorites.add(nid);
          }
        }
      }
    };

    const absorbStatusMap = (rawSt) => {
      if (!rawSt || typeof rawSt !== 'object') return;
      for (const [k, v] of Object.entries(rawSt)) {
        const nid = normalizeId(k);
        if (nid && VALID_STATUSES.has(v) && (!validIds || validIds.has(nid))) {
          result.statuses[nid] = v;
        }
      }
    };

    try {
      const rawV1 = storage.getItem(USER_STATE_KEY);
      if (rawV1) {
        const parsed = JSON.parse(rawV1);
        if (parsed && typeof parsed === 'object') {
          absorbFavList(parsed.favorites);
          absorbStatusMap(parsed.statuses);
          if (parsed.version !== 2) {
            result.migrated = true;
          }
        }
      } else {
        // Legacy fallback keys
        const legacyObjRaw = storage.getItem(LEGACY_KEYS[0]);
        if (legacyObjRaw) {
          const parsed = JSON.parse(legacyObjRaw);
          if (parsed && typeof parsed === 'object') {
            absorbFavList(parsed.favorites);
            absorbStatusMap(parsed.statuses);
            result.migrated = true;
          }
        }
        const legacyFavRaw = storage.getItem(LEGACY_KEYS[1]);
        if (legacyFavRaw) {
          absorbFavList(JSON.parse(legacyFavRaw));
          result.migrated = true;
        }
        const legacyStRaw = storage.getItem(LEGACY_KEYS[2]);
        if (legacyStRaw) {
          absorbStatusMap(JSON.parse(legacyStRaw));
          result.migrated = true;
        }
      }

      if (result.migrated && typeof storage.setItem === 'function') {
        storage.setItem(
          USER_STATE_KEY,
          JSON.stringify({
            version: 2,
            updatedAt: new Date().toISOString(),
            favorites: Array.from(result.favorites).sort(),
            statuses: result.statuses,
          }),
        );
      }
    } catch (_) {}

    return result;
  }

  function loadUserState() {
    try {
      const res = loadAndMigrateUserState(window.localStorage, null);
      state.user.favorites = res.favorites;
      state.user.statuses = res.statuses;
    } catch (_) {}
  }

  function saveUserState() {
    try {
      localStorage.setItem(
        USER_STATE_KEY,
        JSON.stringify({
          version: 2,
          updatedAt: new Date().toISOString(),
          favorites: Array.from(state.user.favorites).sort(),
          statuses: state.user.statuses,
        }),
      );
    } catch (_) {}
    updateUserStats();
  }

  function updateUserStats() {
    const favCount = state.user.favorites.size;
    if (els.statFavs) els.statFavs.textContent = String(favCount);
    if (els.favOnlyCount) els.favOnlyCount.textContent = String(favCount);
  }

  function loadRecentSearches() {
    try {
      const raw = localStorage.getItem(RECENT_SEARCH_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        state.recentSearches = parsed.map((s) => String(s).trim()).filter(Boolean).slice(0, 8);
      }
    } catch (_) {}
  }

  function saveRecentSearch(term) {
    const clean = String(term || '').trim();
    if (clean.length < 1) return;
    state.recentSearches = [clean, ...state.recentSearches.filter((x) => x !== clean)].slice(0, 8);
    try {
      localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(state.recentSearches));
    } catch (_) {}
    renderRecentSearches();
  }

  function clearRecentSearches() {
    state.recentSearches = [];
    try {
      localStorage.removeItem(RECENT_SEARCH_KEY);
    } catch (_) {}
    renderRecentSearches();
  }

  function parseUrlState(searchStr) {
    const sp = new URLSearchParams(searchStr || '');
    const rawView = sp.get('view');
    const rawTab = sp.get('tab');
    const validTabs = new Set(['catalog', 'recommend', 'report', 'stats', 'vendor']);
    return {
      query: sp.get('q') || '',
      chapter: sp.get('chapter') || '',
      vendor: sp.get('vendor') || '',
      format: sp.get('format') || '',
      type: sp.get('type') || '',
      tag: sp.get('tag') || '',
      decade: sp.get('decade') || '',
      appendix: sp.get('appendix') || '',
      favOnly: sp.get('fav') === '1',
      watchStatus: sp.get('status') || '',
      sort: sp.get('sort') || 'id-asc',
      view: rawView === 'table' || rawView === 'timeline' ? rawView : 'card',
      tab: validTabs.has(rawTab) ? rawTab : 'catalog',
      id: normalizeId(sp.get('id') || ''),
    };
  }

  function readUrlParams() {
    const parsed = parseUrlState(window.location.search);
    state.query = parsed.query;
    state.chapter = parsed.chapter;
    state.vendor = parsed.tab === 'vendor' ? '' : parsed.vendor;
    state.vendorSpotlight = parsed.tab === 'vendor' ? parsed.vendor : '';
    state.format = parsed.format;
    state.type = parsed.type;
    state.tag = parsed.tag;
    state.decade = parsed.decade;
    state.appendix = parsed.appendix;
    state.favOnly = parsed.favOnly;
    state.watchStatus = parsed.watchStatus;
    state.sort = parsed.sort;
    state.view = parsed.view;
    state.tab = parsed.tab;
    state.activeDetailId = parsed.id || null;

    els.searchInput.value = state.query;
    els.filterFavOnly.checked = state.favOnly;
    els.sortSelect.value = state.sort;
  }

  function buildUrlQuery(st) {
    const sp = new URLSearchParams();
    if (st.query) sp.set('q', st.query);
    if (st.chapter) sp.set('chapter', st.chapter);
    if (st.tab === 'vendor' && st.vendorSpotlight) {
      sp.set('vendor', st.vendorSpotlight);
    } else if (st.vendor) {
      sp.set('vendor', st.vendor);
    }
    if (st.format) sp.set('format', st.format);
    if (st.type) sp.set('type', st.type);
    if (st.tag) sp.set('tag', st.tag);
    if (st.decade) sp.set('decade', st.decade);
    if (st.appendix) sp.set('appendix', st.appendix);
    if (st.favOnly) sp.set('fav', '1');
    if (st.watchStatus) sp.set('status', st.watchStatus);
    if (st.sort !== 'id-asc') sp.set('sort', st.sort);
    if (st.view !== 'card') sp.set('view', st.view);
    if (st.tab !== 'catalog') sp.set('tab', st.tab);
    if (st.activeDetailId) sp.set('id', st.activeDetailId);
    return sp.toString();
  }

  function syncUrlParams() {
    const qs = buildUrlQuery(state);
    const newUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, '', newUrl);
  }

  function matchesCriteria(item, excludeKey = null, criteria = state, userState = state.user) {
    if (excludeKey !== 'query' && criteria.query) {
      const q = criteria.query.trim().toLowerCase();
      if (q && !item._searchText.includes(q)) return false;
    }
    if (excludeKey !== 'appendix' && criteria.appendix) {
      if (criteria.appendix === 'main' && item._isAppendix) return false;
      if (criteria.appendix === 'appendix' && !item._isAppendix) return false;
    }
    if (excludeKey !== 'chapter' && criteria.chapter && item['章节'] !== criteria.chapter) {
      return false;
    }
    if (excludeKey !== 'vendor' && criteria.vendor && displayVal(item['原作厂商']) !== criteria.vendor) {
      return false;
    }
    if (excludeKey !== 'format' && criteria.format && !item._formatTokens.includes(criteria.format)) {
      return false;
    }
    if (excludeKey !== 'type' && criteria.type && displayVal(item['原作类型']) !== criteria.type) {
      return false;
    }
    if (excludeKey !== 'tag' && criteria.tag && !item._tagTokens.includes(criteria.tag)) {
      return false;
    }
    if (excludeKey !== 'decade' && criteria.decade && item._decade !== criteria.decade) {
      return false;
    }
    if (excludeKey !== 'favOnly' && criteria.favOnly && !userState.favorites.has(item['编号'])) {
      return false;
    }
    if (excludeKey !== 'watchStatus' && criteria.watchStatus) {
      const st = userState.statuses[item['编号']] || '';
      if (criteria.watchStatus === '__unmarked__') {
        if (st !== '') return false;
      } else if (st !== criteria.watchStatus) {
        return false;
      }
    }
    return true;
  }

  function filterItemsWithFuzzy(list, criteria = state, userState = state.user) {
    const exact = list.filter((it) => matchesCriteria(it, null, criteria, userState));
    const q = String(criteria.query || '').trim();
    if (exact.length > 0 || q.length < 3) {
      return { items: exact, isFuzzyFallback: false };
    }
    const fuzzy = list.filter(
      (it) => matchesCriteria(it, 'query', criteria, userState) && fuzzyMatchesQuery(it, q),
    );
    return { items: fuzzy, isFuzzyFallback: fuzzy.length > 0 };
  }

  function sortItems(list, sortKey = state.sort) {
    const arr = [...list];
    const [field, dir] = sortKey.split('-');
    const asc = dir === 'asc';

    arr.sort((a, b) => {
      if (field === 'id') {
        const na = parseInt(a['编号'], 10) || 0;
        const nb = parseInt(b['编号'], 10) || 0;
        return asc ? na - nb : nb - na;
      }
      const ya = field === 'orig' ? a._origYear : a._animeYear;
      const yb = field === 'orig' ? b._origYear : b._animeYear;
      if (ya === null && yb === null) {
        return (parseInt(a['编号'], 10) || 0) - (parseInt(b['编号'], 10) || 0);
      }
      if (ya === null) return 1;
      if (yb === null) return -1;
      if (ya === yb) {
        return (parseInt(a['编号'], 10) || 0) - (parseInt(b['编号'], 10) || 0);
      }
      return asc ? ya - yb : yb - ya;
    });
    return arr;
  }

  function populateSelect(selectEl, allLabel, options, currentVal) {
    selectEl.innerHTML = '';
    const firstOpt = document.createElement('option');
    firstOpt.value = '';
    firstOpt.textContent = allLabel;
    selectEl.appendChild(firstOpt);

    for (const opt of options) {
      const el = document.createElement('option');
      el.value = opt.value;
      el.textContent = `${opt.label}（${opt.count} 部）`;
      selectEl.appendChild(el);
    }
    selectEl.value = currentVal;
  }

  function updateFilterOptions() {
    const appBase = state.items.filter((it) => matchesCriteria(it, 'appendix'));
    const mainCnt = appBase.filter((it) => !it._isAppendix).length;
    const appCnt = appBase.filter((it) => it._isAppendix).length;
    populateSelect(
      els.filterAppendix,
      '全部',
      [
        { value: 'main', label: '仅正表（正式动画化/衍生）', count: mainCnt },
        { value: 'appendix', label: '仅附录（未动画化/待观察）', count: appCnt },
      ],
      state.appendix,
    );

    const chBase = state.items.filter((it) => matchesCriteria(it, 'chapter'));
    const chMap = new Map();
    for (const it of state.items) {
      if (!chMap.has(it['章节'])) chMap.set(it['章节'], 0);
    }
    for (const it of chBase) {
      chMap.set(it['章节'], (chMap.get(it['章节']) || 0) + 1);
    }
    populateSelect(
      els.filterChapter,
      '全部章节',
      Array.from(chMap.entries()).map(([k, c]) => ({ value: k, label: k, count: c })),
      state.chapter,
    );

    const vBase = state.items.filter((it) => matchesCriteria(it, 'vendor'));
    const vMap = new Map();
    for (const it of state.items) {
      const k = displayVal(it['原作厂商']);
      if (!vMap.has(k)) vMap.set(k, 0);
    }
    for (const it of vBase) {
      const k = displayVal(it['原作厂商']);
      vMap.set(k, (vMap.get(k) || 0) + 1);
    }
    const vOpts = Array.from(vMap.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
      .map(([k, c]) => ({ value: k, label: k, count: c }));
    populateSelect(els.filterVendor, '全部厂商', vOpts, state.vendor);

    const fBase = state.items.filter((it) => matchesCriteria(it, 'format'));
    const fMap = new Map();
    for (const it of state.items) {
      for (const tok of it._formatTokens) {
        if (!fMap.has(tok)) fMap.set(tok, 0);
      }
    }
    for (const it of fBase) {
      for (const tok of new Set(it._formatTokens)) {
        fMap.set(tok, (fMap.get(tok) || 0) + 1);
      }
    }
    const fOpts = Array.from(fMap.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
      .map(([k, c]) => ({ value: k, label: k, count: c }));
    populateSelect(els.filterFormat, '全部形式', fOpts, state.format);

    const tBase = state.items.filter((it) => matchesCriteria(it, 'type'));
    const tMap = new Map();
    for (const it of state.items) {
      const k = displayVal(it['原作类型']);
      if (!tMap.has(k)) tMap.set(k, 0);
    }
    for (const it of tBase) {
      const k = displayVal(it['原作类型']);
      tMap.set(k, (tMap.get(k) || 0) + 1);
    }
    const tOpts = Array.from(tMap.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
      .map(([k, c]) => ({ value: k, label: k, count: c }));
    populateSelect(els.filterType, '全部类型', tOpts, state.type);

    const tagBase = state.items.filter((it) => matchesCriteria(it, 'tag'));
    const tagMap = new Map();
    for (const it of state.items) {
      for (const tok of it._tagTokens) {
        if (!tagMap.has(tok)) tagMap.set(tok, 0);
      }
    }
    for (const it of tagBase) {
      for (const tok of new Set(it._tagTokens)) {
        tagMap.set(tok, (tagMap.get(tok) || 0) + 1);
      }
    }
    const tagOpts = Array.from(tagMap.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
      .map(([k, c]) => ({ value: k, label: k, count: c }));
    populateSelect(els.filterTag, '全部标签', tagOpts, state.tag);

    const dBase = state.items.filter((it) => matchesCriteria(it, 'decade'));
    const dMap = new Map();
    for (const it of state.items) {
      if (!dMap.has(it._decade)) dMap.set(it._decade, 0);
    }
    for (const it of dBase) {
      dMap.set(it._decade, (dMap.get(it._decade) || 0) + 1);
    }
    const dOpts = Array.from(dMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([k, c]) => ({ value: k, label: k, count: c }));
    populateSelect(els.filterDecade, '全部年代', dOpts, state.decade);

    const wBase = state.items.filter((it) => matchesCriteria(it, 'watchStatus'));
    const wCounts = { 想看: 0, 在看: 0, 看过: 0, __unmarked__: 0 };
    for (const it of wBase) {
      const st = state.user.statuses[it['编号']] || '';
      if (st) wCounts[st] = (wCounts[st] || 0) + 1;
      else wCounts.__unmarked__ += 1;
    }
    populateSelect(
      els.filterWatchStatus,
      '全部观看状态',
      [
        { value: '想看', label: '想看', count: wCounts['想看'] },
        { value: '在看', label: '在看', count: wCounts['在看'] },
        { value: '看过', label: '看过', count: wCounts['看过'] },
        { value: '__unmarked__', label: '未标记', count: wCounts.__unmarked__ },
      ],
      state.watchStatus,
    );
  }

  function renderHotTags() {
    if (!els.hotTagsList) return;
    const tMap = new Map();
    for (const it of state.items) {
      for (const tok of new Set(it._tagTokens)) {
        if (tok === '—') continue;
        tMap.set(tok, (tMap.get(tok) || 0) + 1);
      }
    }
    const topTags = Array.from(tMap.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
      .slice(0, 8);

    els.hotTagsList.innerHTML = '';
    for (const [tag, count] of topTags) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `quick-chip${state.tag === tag ? ' is-active' : ''}`;
      btn.textContent = `${tag}（${count} 部）`;
      btn.setAttribute('aria-label', `快捷筛选标签 ${tag}`);
      btn.setAttribute('aria-pressed', String(state.tag === tag));
      btn.addEventListener('click', () => {
        state.tag = state.tag === tag ? '' : tag;
        applyFiltersAndRender();
      });
      els.hotTagsList.appendChild(btn);
    }
  }

  function renderRecentSearches() {
    if (!els.recentSearchesRow || !els.recentSearchesList) return;
    els.recentSearchesRow.hidden = state.recentSearches.length === 0;
    els.recentSearchesList.innerHTML = '';
    for (const term of state.recentSearches) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `quick-chip${state.query === term ? ' is-active' : ''}`;
      btn.textContent = term;
      btn.setAttribute('aria-label', `使用最近搜索词 ${term}`);
      btn.addEventListener('click', () => {
        state.query = term;
        els.searchInput.value = term;
        applyFiltersAndRender();
      });
      els.recentSearchesList.appendChild(btn);
    }
  }

  function renderActiveChips() {
    const chips = [];
    if (state.query) chips.push({ key: 'query', label: `搜索: ${state.query}` });
    if (state.appendix === 'main') chips.push({ key: 'appendix', label: '范围: 仅正表' });
    if (state.appendix === 'appendix') chips.push({ key: 'appendix', label: '范围: 仅附录' });
    if (state.chapter) chips.push({ key: 'chapter', label: `章节: ${state.chapter}` });
    if (state.vendor) chips.push({ key: 'vendor', label: `厂商: ${state.vendor}` });
    if (state.format) chips.push({ key: 'format', label: `形式: ${state.format}` });
    if (state.type) chips.push({ key: 'type', label: `类型: ${state.type}` });
    if (state.tag) chips.push({ key: 'tag', label: `标签: ${state.tag}` });
    if (state.decade) chips.push({ key: 'decade', label: `年代: ${state.decade}` });
    if (state.favOnly) chips.push({ key: 'favOnly', label: '只看收藏' });
    if (state.watchStatus) {
      const lbl = state.watchStatus === '__unmarked__' ? '未标记' : state.watchStatus;
      chips.push({ key: 'watchStatus', label: `状态: ${lbl}` });
    }

    els.activeFilterBadge.hidden = chips.length === 0;
    els.activeFilterBadge.textContent = String(chips.length);

    els.activeChips.innerHTML = '';
    for (const c of chips) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'filter-chip';
      btn.textContent = `${c.label} ×`;
      btn.setAttribute('aria-label', `移除条件：${c.label}`);
      btn.addEventListener('click', () => {
        if (c.key === 'query') {
          state.query = '';
          els.searchInput.value = '';
        } else if (c.key === 'favOnly') {
          state.favOnly = false;
          els.filterFavOnly.checked = false;
        } else {
          state[c.key] = '';
        }
        applyFiltersAndRender();
      });
      els.activeChips.appendChild(btn);
    }
  }

  function createNsfwMaskButton(item, compact = false, onReveal) {
    const btn = document.createElement('button');
    btn.type = 'button';
    if (compact) {
      btn.className = 'nsfw-thumb-mask';
      btn.textContent = '18+';
      btn.setAttribute('aria-label', `点击显示《${item._title.zh}》的成人向封面`);
    } else {
      btn.className = 'nsfw-cover-mask';
      const titleSpan = document.createElement('span');
      titleSpan.textContent = '成人向封面，点击显示';
      const subSpan = document.createElement('span');
      subSpan.className = 'nsfw-mask-sub';
      subSpan.textContent = '已启用默认模糊保护';
      btn.append(titleSpan, subSpan);
      btn.setAttribute('aria-label', `成人向封面，点击显示《${item._title.zh}》`);
    }
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (typeof onReveal === 'function') {
        onReveal();
      } else {
        revealNsfwCover(item['编号']);
      }
    });
    return btn;
  }

  function syncCoverContainerBlur(containerEl, item, compact = false) {
    if (!containerEl) return;
    const oldMask = containerEl.querySelector('.nsfw-cover-mask, .nsfw-thumb-mask');
    if (oldMask) oldMask.remove();
    const imgFailed = containerEl.dataset.imgFailed === 'true';
    const blurred = !imgFailed && shouldBlurCover(item);
    containerEl.classList.toggle('is-nsfw-blurred', blurred);
    if (blurred) {
      containerEl.appendChild(createNsfwMaskButton(item, compact));
    }
  }

  function revealNsfwCover(id) {
    if (!id) return;
    state.revealedNsfwIds.add(id);
    const itemsById = state.items.find((it) => it['编号'] === id);
    if (!itemsById) return;
    for (const el of document.querySelectorAll(`[data-cover-id="${id}"]`)) {
      syncCoverContainerBlur(el, itemsById, el.dataset.coverCompact === 'true');
    }
    if (state.activeDetailId === id) {
      renderDetailCoverSource(itemsById);
    }
  }

  function hideNsfwCover(id) {
    if (!id) return;
    state.revealedNsfwIds.delete(id);
    const itemsById = state.items.find((it) => it['编号'] === id);
    if (!itemsById) return;
    for (const el of document.querySelectorAll(`[data-cover-id="${id}"]`)) {
      syncCoverContainerBlur(el, itemsById, el.dataset.coverCompact === 'true');
    }
    if (state.activeDetailId === id) {
      renderDetailCoverSource(itemsById);
    }
  }

  function syncAllNsfwMasks() {
    const byId = new Map(state.items.map((it) => [it['编号'], it]));
    for (const el of document.querySelectorAll('[data-cover-id]')) {
      const item = byId.get(el.dataset.coverId);
      if (item) {
        syncCoverContainerBlur(el, item, el.dataset.coverCompact === 'true');
      }
    }
    if (state.activeDetailId) {
      const cur = byId.get(state.activeDetailId);
      if (cur) renderDetailCoverSource(cur);
    }
  }

  function attachCoverVisual(containerEl, item, opts = {}) {
    const {
      imgClass = 'card-cover-img',
      compact = false,
      lazy = true,
      withBackdrop = false,
    } = opts;

    containerEl.dataset.coverId = item['编号'];
    containerEl.dataset.coverCompact = compact ? 'true' : 'false';
    containerEl.dataset.imgFailed = 'false';

    const cov = item._cover;
    if (!cov || !cov.cover_url) {
      containerEl.classList.remove('has-img', 'is-nsfw-blurred');
      return;
    }

    let backdropImg = null;
    if (withBackdrop) {
      backdropImg = document.createElement('img');
      backdropImg.className = imgClass === 'detail-cover-img' ? 'detail-cover-backdrop' : 'card-cover-backdrop';
      backdropImg.alt = '';
      backdropImg.setAttribute('aria-hidden', 'true');
      backdropImg.decoding = 'async';
      backdropImg.referrerPolicy = 'no-referrer';
      if (lazy) {
        backdropImg.loading = 'lazy';
      }
      backdropImg.addEventListener('error', () => backdropImg.remove());
      backdropImg.src = cov.cover_url;
      containerEl.appendChild(backdropImg);
    }

    const img = document.createElement('img');
    img.className = imgClass;
    img.alt = `${item._title.zh} 封面`;
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    if (lazy) {
      img.loading = 'lazy';
    }

    img.addEventListener('load', () => {
      if (img.naturalWidth > 0) {
        containerEl.classList.add('has-img');
      }
    });
    img.addEventListener('error', () => {
      containerEl.dataset.imgFailed = 'true';
      containerEl.classList.remove('has-img', 'is-nsfw-blurred');
      if (backdropImg && backdropImg.parentNode) backdropImg.remove();
      const mask = containerEl.querySelector('.nsfw-cover-mask, .nsfw-thumb-mask');
      if (mask) mask.remove();
      img.remove();
    });

    img.src = cov.cover_url;
    containerEl.appendChild(img);
    if (img.complete && img.naturalWidth > 0) {
      containerEl.classList.add('has-img');
    }

    syncCoverContainerBlur(containerEl, item, compact);
  }

  function createWorkCardElement(item, options = {}) {
    const { query = '', reasonText = '', openOnVendorClick = true } = options;
    const id = item['编号'];
    const isFav = state.user.favorites.has(id);
    const wStatus = state.user.statuses[id] || '';

    const card = document.createElement('article');
    card.className = 'work-card';
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', `查看《${item._title.zh}》详情（编号 ${id}）`);
    card.dataset.id = id;

    const cover = document.createElement('div');
    cover.className = 'card-cover';
    cover.style.background = item._gradient;

    const mono = document.createElement('span');
    mono.className = 'cover-monogram';
    mono.textContent = item._monogram;

    const topLeft = document.createElement('div');
    topLeft.className = 'cover-top-left';
    const idPill = document.createElement('span');
    idPill.className = 'cover-id';
    idPill.textContent = `#${id}`;
    topLeft.appendChild(idPill);

    const topRight = document.createElement('div');
    topRight.className = 'cover-top-right';
    if (item._isAppendix) {
      const appPill = document.createElement('span');
      appPill.className = 'cover-appendix';
      appPill.textContent = '附录';
      appPill.title = '附录待观察';
      topRight.appendChild(appPill);
    }

    cover.append(mono, topLeft, topRight);
    attachCoverVisual(cover, item, { imgClass: 'card-cover-img', compact: false, lazy: true, withBackdrop: true });

    const body = document.createElement('div');
    body.className = 'card-body';

    const title = document.createElement('h3');
    title.className = 'card-title';
    appendHighlightedText(title, item._title.zh, query);
    body.appendChild(title);

    if (item._title.subs.length > 0) {
      const sub = document.createElement('p');
      sub.className = 'card-subtitle';
      appendHighlightedText(sub, item._title.subs.join(' ／ '), query);
      body.appendChild(sub);
    }

    if (reasonText) {
      const reason = document.createElement('div');
      reason.className = 'rec-reason-pill';
      reason.textContent = reasonText;
      body.appendChild(reason);
    }

    const meta = document.createElement('div');
    meta.className = 'card-meta';

    const vendorName = displayVal(item['原作厂商']);
    if (openOnVendorClick && vendorName !== '—') {
      const vBtn = document.createElement('button');
      vBtn.type = 'button';
      vBtn.className = 'vendor-link-btn';
      appendHighlightedText(vBtn, vendorName, query);
      vBtn.setAttribute('aria-label', `打开厂商专题：${vendorName}`);
      vBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openVendorPage(vendorName);
      });
      meta.appendChild(vBtn);
    } else {
      const vSpan = document.createElement('span');
      vSpan.className = 'meta-badge';
      appendHighlightedText(vSpan, vendorName, query);
      meta.appendChild(vSpan);
    }

    const metaVals = [
      displayVal(item['动画首播']),
      displayVal(item['动画形式']),
    ];
    for (const mv of metaVals) {
      if (mv === '—') continue;
      const span = document.createElement('span');
      span.className = 'meta-badge';
      span.textContent = mv;
      meta.appendChild(span);
    }
    body.appendChild(meta);

    const tagsWrap = document.createElement('div');
    tagsWrap.className = 'card-tags';
    const qLower = String(query || '').trim().toLowerCase();
    const sortedTags = qLower
      ? [...item._tagTokens].sort((a, b) => (b.toLowerCase().includes(qLower) ? 1 : 0) - (a.toLowerCase().includes(qLower) ? 1 : 0))
      : item._tagTokens;
    const maxTags = sortedTags.slice(0, 3);
    for (const tag of maxTags) {
      const tp = document.createElement('span');
      tp.className = 'tag-pill';
      appendHighlightedText(tp, tag, query);
      tagsWrap.appendChild(tp);
    }
    if (sortedTags.length > 3) {
      const more = document.createElement('span');
      more.className = 'tag-pill tag-pill-more';
      more.textContent = `+${sortedTags.length - 3}`;
      tagsWrap.appendChild(more);
    }
    body.appendChild(tagsWrap);

    const footer = document.createElement('div');
    footer.className = 'card-footer';

    const favBtn = document.createElement('button');
    favBtn.type = 'button';
    favBtn.className = `mini-fav-btn${isFav ? ' is-fav' : ''}`;
    const heartSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    heartSvg.setAttribute('viewBox', '0 0 24 24');
    heartSvg.setAttribute('width', '13');
    heartSvg.setAttribute('height', '13');
    heartSvg.setAttribute('aria-hidden', 'true');
    heartSvg.setAttribute('fill', isFav ? 'currentColor' : 'none');
    heartSvg.setAttribute('stroke', 'currentColor');
    heartSvg.setAttribute('stroke-width', '2');
    const heartPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    heartPath.setAttribute('d', 'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z');
    heartSvg.appendChild(heartPath);
    const favTxt = document.createElement('span');
    favTxt.textContent = isFav ? '已收藏' : '收藏';
    favBtn.append(heartSvg, favTxt);
    favBtn.setAttribute('aria-label', `${isFav ? '取消收藏' : '收藏'}《${item._title.zh}》`);
    favBtn.setAttribute('aria-pressed', String(isFav));
    favBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleFavorite(id);
    });

    const statusSel = document.createElement('select');
    statusSel.className = 'mini-status-select';
    statusSel.setAttribute('aria-label', `${item._title.zh} 观看状态`);
    for (const optVal of ['', '想看', '在看', '看过']) {
      const opt = document.createElement('option');
      opt.value = optVal;
      opt.textContent = optVal || '未标记';
      statusSel.appendChild(opt);
    }
    statusSel.value = wStatus;
    statusSel.addEventListener('click', (e) => e.stopPropagation());
    statusSel.addEventListener('change', (e) => {
      e.stopPropagation();
      setWatchStatus(id, e.target.value);
    });

    footer.append(favBtn, statusSel);

    card.append(cover, body, footer);
    card.addEventListener('click', () => openDetail(id));
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openDetail(id);
      }
    });

    return card;
  }

  function renderCards(items) {
    els.cardGrid.innerHTML = '';
    const frag = document.createDocumentFragment();
    items.forEach((item, idx) => {
      const el = createWorkCardElement(item, { query: state.query });
      el.style.setProperty('--stagger', String(Math.min(idx, 11)));
      frag.appendChild(el);
    });
    els.cardGrid.appendChild(frag);
  }

  function renderTable(items) {
    els.tableBody.innerHTML = '';
    const frag = document.createDocumentFragment();

    for (const item of items) {
      const id = item['编号'];
      const isFav = state.user.favorites.has(id);
      const wStatus = state.user.statuses[id] || '';

      const tr = document.createElement('tr');
      tr.dataset.id = id;
      tr.tabIndex = 0;
      tr.setAttribute('role', 'button');
      tr.setAttribute('aria-label', `查看《${item._title.zh}》详情（编号 ${id}）`);

      const tdCover = document.createElement('td');
      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'table-thumb';
      thumbWrap.style.background = item._gradient;
      const thumbChar = document.createElement('span');
      thumbChar.className = 'table-thumb-char';
      thumbChar.textContent = item._monogram;
      thumbWrap.appendChild(thumbChar);
      attachCoverVisual(thumbWrap, item, { imgClass: 'table-thumb-img', compact: true, lazy: true });
      tdCover.appendChild(thumbWrap);
      tr.appendChild(tdCover);

      const tdId = document.createElement('td');
      appendHighlightedText(tdId, id, state.query);
      tr.appendChild(tdId);

      const tdTitle = document.createElement('td');
      const tMain = document.createElement('div');
      tMain.className = 'table-title-main';
      appendHighlightedText(tMain, item._title.zh, state.query);
      tdTitle.appendChild(tMain);
      if (item._title.subs.length > 0) {
        const tSub = document.createElement('div');
        tSub.className = 'table-title-sub';
        appendHighlightedText(tSub, item._title.subs.join(' ／ '), state.query);
        tdTitle.appendChild(tSub);
      }
      tr.appendChild(tdTitle);

      const tdVendor = document.createElement('td');
      const vName = displayVal(item['原作厂商']);
      if (vName !== '—') {
        const vBtn = document.createElement('button');
        vBtn.type = 'button';
        vBtn.className = 'vendor-link-btn';
        appendHighlightedText(vBtn, vName, state.query);
        vBtn.setAttribute('aria-label', `打开厂商专题：${vName}`);
        vBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          openVendorPage(vName);
        });
        tdVendor.appendChild(vBtn);
      } else {
        tdVendor.textContent = '—';
      }
      tr.appendChild(tdVendor);

      for (const field of ['原作首发', '动画首播', '动画形式', '集数', '原作类型', '主要标签', '剧情关系']) {
        const td = document.createElement('td');
        if (field === '主要标签') {
          appendHighlightedText(td, displayVal(item[field]), state.query);
        } else {
          td.textContent = displayVal(item[field]);
        }
        tr.appendChild(td);
      }

      const tdUser = document.createElement('td');
      const favTxt = isFav ? '已收藏' : '未收藏';
      const stTxt = wStatus || '未标记';
      tdUser.textContent = `${favTxt} · ${stTxt}`;
      tr.appendChild(tdUser);

      tr.addEventListener('click', () => openDetail(id));
      tr.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openDetail(id);
        }
      });
      frag.appendChild(tr);
    }

    els.tableBody.appendChild(frag);
  }

  function buildTimelineGroups(list) {
    const byYear = new Map();
    const mainUndated = [];
    const appendixList = [];

    for (const item of list) {
      if (item._isAppendix) {
        appendixList.push(item);
      } else if (item._animeYear !== null) {
        if (!byYear.has(item._animeYear)) byYear.set(item._animeYear, []);
        byYear.get(item._animeYear).push(item);
      } else {
        mainUndated.push(item);
      }
    }

    const byIdAsc = (a, b) => (parseInt(a['编号'], 10) || 0) - (parseInt(b['编号'], 10) || 0);
    const groups = [];
    const flat = [];

    const sortedYears = Array.from(byYear.keys()).sort((a, b) => a - b);
    for (const y of sortedYears) {
      const grpItems = [...byYear.get(y)].sort(byIdAsc);
      groups.push({ key: String(y), label: `${y} 年`, isAppendix: false, items: grpItems });
      flat.push(...grpItems);
    }

    if (mainUndated.length > 0) {
      const undatedSorted = [...mainUndated].sort(byIdAsc);
      groups.push({
        key: 'undated',
        label: '无独立动画首播年份（正表关联作）',
        isAppendix: false,
        items: undatedSorted,
      });
      flat.push(...undatedSorted);
    }

    if (appendixList.length > 0) {
      const appSorted = [...appendixList].sort(byIdAsc);
      groups.push({
        key: 'appendix',
        label: '附录｜未动画化 / 待观察作品',
        isAppendix: true,
        items: appSorted,
      });
      flat.push(...appSorted);
    }

    return { groups, flat };
  }

  function renderTimeline(timelineData) {
    const { groups, flat } = timelineData;
    const yearGrpCount = groups.filter((g) => !g.isAppendix && g.key !== 'undated').length;

    els.timelineBanner.innerHTML = '';
    const leftSpan = document.createElement('span');
    if (state.vendor) {
      const strong = document.createElement('strong');
      strong.textContent = state.vendor;
      leftSpan.append('单厂商时间线：', strong, `（共 ${flat.length} 部，跨越 ${yearGrpCount} 个年份节点）`);
    } else {
      leftSpan.textContent = `按动画首播年份从早到晚排列（共 ${flat.length} 部 · ${yearGrpCount} 个年份节点 · 附录单独置底）`;
    }
    const rightWrap = document.createElement('div');
    rightWrap.className = 'timeline-banner-right';

    const toggleLbl = document.createElement('label');
    toggleLbl.className = 'timeline-thumb-toggle';
    const toggleCb = document.createElement('input');
    toggleCb.type = 'checkbox';
    toggleCb.id = 'timeline-thumb-toggle';
    toggleCb.checked = state.showTimelineThumb;
    toggleCb.setAttribute('aria-label', '在时间线中显示小封面');
    toggleCb.addEventListener('change', (e) => {
      saveTimelineThumbPref(e.target.checked);
      renderTimeline(timelineData);
    });
    const toggleTxt = document.createElement('span');
    toggleTxt.textContent = '显示小封面';
    toggleLbl.append(toggleCb, toggleTxt);

    const rightSpan = document.createElement('span');
    rightSpan.textContent = '点击任意作品查看详情';
    rightWrap.append(toggleLbl, rightSpan);
    els.timelineBanner.append(leftSpan, rightWrap);

    els.timelineList.innerHTML = '';
    const frag = document.createDocumentFragment();

    for (const grp of groups) {
      const section = document.createElement('article');
      section.className = `timeline-group${grp.isAppendix ? ' is-appendix' : ''}`;

      const dot = document.createElement('span');
      dot.className = 'timeline-node-dot';
      dot.setAttribute('aria-hidden', 'true');
      section.appendChild(dot);

      const head = document.createElement('div');
      head.className = 'timeline-year-row';

      const yBadge = document.createElement('h3');
      yBadge.className = 'timeline-year-badge';
      yBadge.textContent = grp.label;

      const yCount = document.createElement('span');
      yCount.className = 'timeline-year-count';
      yCount.textContent = `${grp.items.length} 部`;

      head.append(yBadge, yCount);
      section.appendChild(head);

      const itemsWrap = document.createElement('div');
      itemsWrap.className = 'timeline-items';

      for (const item of grp.items) {
        const id = item['编号'];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'timeline-item';
        btn.dataset.id = id;
        btn.setAttribute('aria-label', `查看 ${grp.label} 作品《${item._title.zh}》（编号 ${id}）详情`);

        const idSpan = document.createElement('span');
        idSpan.className = 'timeline-item-id';
        idSpan.textContent = `#${id}`;

        if (state.showTimelineThumb) {
          const tlThumb = document.createElement('span');
          tlThumb.className = 'timeline-thumb';
          tlThumb.style.background = item._gradient;
          const tlChar = document.createElement('span');
          tlChar.className = 'timeline-thumb-char';
          tlChar.textContent = item._monogram;
          tlThumb.appendChild(tlChar);
          attachCoverVisual(tlThumb, item, { imgClass: 'timeline-thumb-img', compact: true, lazy: true });
          btn.append(tlThumb, idSpan);
        } else {
          btn.appendChild(idSpan);
        }

        const textWrap = document.createElement('span');
        textWrap.className = 'timeline-item-text';

        const titleSpan = document.createElement('span');
        titleSpan.className = 'timeline-item-title';
        appendHighlightedText(titleSpan, item._title.zh, state.query);

        const metaSpan = document.createElement('span');
        metaSpan.className = 'timeline-item-meta';
        metaSpan.textContent = `${displayVal(item['原作厂商'])} · ${displayVal(item['动画形式'])}`;

        textWrap.append(titleSpan, metaSpan);
        btn.appendChild(textWrap);
        btn.addEventListener('click', () => openDetail(id));
        itemsWrap.appendChild(btn);
      }

      section.appendChild(itemsWrap);
      frag.appendChild(section);
    }

    els.timelineList.appendChild(frag);
  }

  function applyFiltersAndRender() {
    const searchRes = filterItemsWithFuzzy(state.items, state, state.user);
    state.isFuzzyFallback = searchRes.isFuzzyFallback;

    let timelineData = null;
    if (state.view === 'timeline') {
      timelineData = buildTimelineGroups(searchRes.items);
      state.filtered = timelineData.flat;
    } else {
      state.filtered = sortItems(searchRes.items);
    }

    updateFilterOptions();
    renderHotTags();
    renderRecentSearches();
    renderActiveChips();

    if (els.fuzzyNotice) {
      els.fuzzyNotice.hidden = !state.isFuzzyFallback;
      if (state.isFuzzyFallback) {
        els.fuzzyNotice.textContent = `未找到精确匹配「${state.query.trim()}」，已为你容错匹配以下 ${state.filtered.length} 条近似结果。`;
      }
    }

    const total = state.items.length;
    const shown = state.filtered.length;
    els.resultSummary.textContent = `显示 ${shown} / ${total} 部作品`;
    if (els.skeletonGrid) els.skeletonGrid.hidden = true;

    const isEmpty = shown === 0;
    els.emptyState.hidden = !isEmpty;
    if (isEmpty) {
      const hasQuery = state.query.trim() !== '';
      els.emptyClearSearchBtn.hidden = !hasQuery;
      els.emptyStateDesc.textContent = hasQuery
        ? `未找到与「${state.query.trim()}」匹配的作品，可清空搜索词或重置全部筛选条件。`
        : '当前筛选条件过于严格，可以尝试放宽条件或清空重置。';
    }

    if (isEmpty) {
      els.cardGrid.hidden = true;
      els.tableWrap.hidden = true;
      els.timelineWrap.hidden = true;
    } else if (state.view === 'table') {
      els.cardGrid.hidden = true;
      els.timelineWrap.hidden = true;
      els.tableWrap.hidden = false;
      renderTable(state.filtered);
    } else if (state.view === 'timeline') {
      els.cardGrid.hidden = true;
      els.tableWrap.hidden = true;
      els.timelineWrap.hidden = false;
      renderTimeline(timelineData);
    } else {
      els.tableWrap.hidden = true;
      els.timelineWrap.hidden = true;
      els.cardGrid.hidden = false;
      renderCards(state.filtered);
    }

    for (const btn of document.querySelectorAll('.view-btn')) {
      const active = btn.dataset.view === state.view;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    applyCardDensityUi();

    if (state.activeDetailId) {
      updateDrawerNav(state.activeDetailId);
    }
    if (state.tab === 'vendor' && state.vendorSpotlight) {
      renderVendorView();
    } else if (state.tab === 'recommend') {
      renderRecommendView();
    } else if (state.tab === 'report') {
      renderReportView();
    }
    syncUrlParams();
  }

  function clearSearchOnly() {
    state.query = '';
    els.searchInput.value = '';
    applyFiltersAndRender();
    els.searchInput.focus();
  }

  function clearAllFilters() {
    state.query = '';
    state.chapter = '';
    state.vendor = '';
    state.format = '';
    state.type = '';
    state.tag = '';
    state.decade = '';
    state.appendix = '';
    state.favOnly = false;
    state.watchStatus = '';
    els.searchInput.value = '';
    els.filterFavOnly.checked = false;
    applyFiltersAndRender();
  }

  function toggleFavorite(id) {
    if (state.user.favorites.has(id)) {
      state.user.favorites.delete(id);
    } else {
      state.user.favorites.add(id);
    }
    saveUserState();
    applyFiltersAndRender();
    if (state.activeDetailId === id) {
      updateDrawerUserState(id);
    }
  }

  function setWatchStatus(id, status) {
    if (!status) {
      delete state.user.statuses[id];
    } else {
      state.user.statuses[id] = status;
    }
    saveUserState();
    applyFiltersAndRender();
    if (state.activeDetailId === id) {
      updateDrawerUserState(id);
    }
  }

  function buildExternalSearchLinks(item) {
    const subs = item._title ? item._title.subs : splitTitle(item['作品（中/日/英）']).subs;
    const zh = item._title ? item._title.zh : splitTitle(item['作品（中/日/英）']).zh;
    const jaTitle = subs[0] || zh;
    const enOrJa = subs[1] || subs[0] || zh;
    return {
      vndb: `https://vndb.org/v?q=${encodeURIComponent(enOrJa)}`,
      bangumi: `https://bgm.tv/subject_search/${encodeURIComponent(jaTitle)}?cat=all`,
      anidb: `https://anidb.net/perl-bin/animedb.pl?show=animelist&adb.search=${encodeURIComponent(enOrJa)}&do.search=search`,
    };
  }

  function updateDrawerUserState(id) {
    const isFav = state.user.favorites.has(id);
    const st = state.user.statuses[id] || '';
    els.detailFavBtn.classList.toggle('is-fav', isFav);
    els.detailFavBtn.textContent = isFav ? '已收藏' : '收藏';
    els.detailFavBtn.setAttribute('aria-pressed', String(isFav));
    for (const btn of document.querySelectorAll('[data-set-status]')) {
      const active = btn.dataset.setStatus === st;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  function getAdjacentDetail(id, pool = state.filtered) {
    const list = pool.length > 0 ? pool : state.items;
    const idx = list.findIndex((it) => it['编号'] === id);
    return {
      list,
      index: idx,
      prev: idx > 0 ? list[idx - 1] : null,
      next: idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null,
    };
  }

  function updateDrawerNav(id) {
    const nav = getAdjacentDetail(id);
    els.drawerPrevBtn.disabled = !nav.prev;
    els.drawerNextBtn.disabled = !nav.next;
    els.drawerPos.textContent =
      nav.index >= 0 ? `第 ${nav.index + 1} / ${nav.list.length} 部` : `共 ${nav.list.length} 部`;
  }

  function navigateDetail(delta) {
    if (!state.activeDetailId) return;
    const nav = getAdjacentDetail(state.activeDetailId);
    const target = delta < 0 ? nav.prev : nav.next;
    if (target) {
      openDetail(target['编号'], { preserveFocus: true });
      if (state.autoplay) scheduleAutoplayStep();
    }
  }

  function stopAutoplay() {
    state.autoplay = false;
    clearTimeout(autoplayTimer);
    autoplayTimer = null;
    if (els.drawerAutoplayBtn) {
      els.drawerAutoplayBtn.classList.remove('is-active');
      els.drawerAutoplayBtn.setAttribute('aria-pressed', 'false');
      els.drawerAutoplayBtn.textContent = '自动放映';
    }
  }

  function scheduleAutoplayStep() {
    clearTimeout(autoplayTimer);
    if (!state.autoplay || !state.activeDetailId || els.detailDrawer.hidden) return;
    autoplayTimer = setTimeout(() => {
      if (!state.autoplay || !state.activeDetailId || els.detailDrawer.hidden) return;
      const pool = state.filtered.length > 0 ? state.filtered : state.items;
      if (pool.length <= 1) {
        stopAutoplay();
        return;
      }
      const idx = pool.findIndex((it) => it['编号'] === state.activeDetailId);
      const nextItem = pool[(idx + 1) % pool.length];
      if (nextItem) {
        openDetail(nextItem['编号'], { preserveFocus: true });
      }
      scheduleAutoplayStep();
    }, AUTOPLAY_INTERVAL_MS);
  }

  function toggleAutoplay() {
    if (state.autoplay) {
      stopAutoplay();
      return;
    }
    const pool = state.filtered.length > 0 ? state.filtered : state.items;
    if (pool.length <= 1) {
      showToast('当前列表仅 1 部作品，无法自动放映');
      return;
    }
    state.autoplay = true;
    if (els.drawerAutoplayBtn) {
      els.drawerAutoplayBtn.classList.add('is-active');
      els.drawerAutoplayBtn.setAttribute('aria-pressed', 'true');
      els.drawerAutoplayBtn.textContent = '暂停放映';
    }
    scheduleAutoplayStep();
  }

  function getSimilarWorks(item, allItems = state.items, limit = 4) {
    if (!item || !Array.isArray(allItems) || allItems.length <= 1) return [];
    const targetVendor = displayVal(item['原作厂商']);
    const targetTags = new Set(item._tagTokens.filter((t) => t !== '—'));
    const targetFormats = new Set(item._formatTokens.filter((f) => f !== '—'));

    const scored = [];
    for (const cand of allItems) {
      if (cand['编号'] === item['编号']) continue;
      let score = 0;
      const reasons = [];

      const candVendor = displayVal(cand['原作厂商']);
      if (targetVendor !== '—' && candVendor === targetVendor) {
        score += 4;
        reasons.push(candVendor);
      }

      const sharedTags = [];
      for (const tok of new Set(cand._tagTokens)) {
        if (targetTags.has(tok)) {
          score += 2.5;
          sharedTags.push(tok);
        }
      }
      if (sharedTags.length > 0) {
        reasons.push(sharedTags.slice(0, 2).join('/'));
      }

      if (cand._decade && cand._decade === item._decade) {
        score += 1;
      }

      for (const fmt of new Set(cand._formatTokens)) {
        if (targetFormats.has(fmt)) {
          score += 0.6;
          break;
        }
      }

      if (!item._isAppendix && cand._isAppendix) {
        score -= 2.5;
      }

      if (score > 0) {
        scored.push({
          item: cand,
          score,
          reason: reasons.slice(0, 2).join(' · ') || cand._decade,
        });
      }
    }

    scored.sort(
      (a, b) =>
        b.score - a.score ||
        (parseInt(a.item['编号'], 10) || 0) - (parseInt(b.item['编号'], 10) || 0),
    );
    return scored.slice(0, limit);
  }

  function renderDetailPalette(item) {
    if (!els.detailPalette) return;
    els.detailPalette.innerHTML = '';
    const palette = getCoverPalette(item);
    const badge = document.createElement('span');
    badge.className = 'palette-kicker';
    badge.textContent = '色标';
    els.detailPalette.appendChild(badge);
    for (const hex of palette) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'palette-swatch';
      btn.style.background = hex;
      btn.title = `复制色值 ${hex}`;
      btn.setAttribute('aria-label', `复制作品主题色值 ${hex}`);
      btn.addEventListener('click', async () => {
        const ok = await copyTextToClipboard(hex);
        showToast(ok ? `已复制色值 ${hex}` : hex);
      });
      els.detailPalette.appendChild(btn);
    }
    const hexLabel = document.createElement('span');
    hexLabel.className = 'palette-hex';
    hexLabel.textContent = palette[2];
    els.detailPalette.appendChild(hexLabel);
  }

  function renderDetailSimilar(item) {
    if (!els.detailSimilarBox || !els.detailSimilarGrid) return;
    const simList = getSimilarWorks(item, state.items, 4);
    els.detailSimilarGrid.innerHTML = '';
    if (simList.length === 0) {
      els.detailSimilarBox.hidden = true;
      return;
    }
    els.detailSimilarBox.hidden = false;
    const frag = document.createDocumentFragment();
    for (const { item: sim, reason } of simList) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'similar-card';
      btn.setAttribute('aria-label', `查看相似作品《${sim._title.zh}》`);

      const poster = document.createElement('span');
      poster.className = 'similar-poster';
      poster.style.background = sim._gradient;
      const mono = document.createElement('span');
      mono.className = 'similar-poster-char';
      mono.textContent = sim._monogram;
      poster.appendChild(mono);
      attachCoverVisual(poster, sim, { imgClass: 'similar-poster-img', compact: true, lazy: true });

      const title = document.createElement('span');
      title.className = 'similar-title';
      title.textContent = sim._title.zh;

      const reasonEl = document.createElement('span');
      reasonEl.className = 'similar-reason';
      reasonEl.textContent = reason;

      btn.append(poster, title, reasonEl);
      btn.addEventListener('click', () => {
        openDetail(sim['编号'], { preserveFocus: true });
        if (state.autoplay) scheduleAutoplayStep();
      });
      frag.appendChild(btn);
    }
    els.detailSimilarGrid.appendChild(frag);
  }

  function renderDetailCoverSource(item) {
    if (!els.detailCoverSource) return;
    els.detailCoverSource.innerHTML = '';
    const cov = item._cover;
    if (!cov || !cov.cover_url) {
      const span = document.createElement('span');
      span.textContent = '暂无匹配外链封面（使用渐变首字占位）';
      els.detailCoverSource.appendChild(span);
      return;
    }

    const left = document.createElement('div');
    left.className = 'detail-cover-source-meta';
    const srcName = cov.source === 'bangumi' ? 'Bangumi' : 'VNDB';
    const link = document.createElement('a');
    link.className = 'cover-source-link';
    link.href = cov.source_page_url || '#';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = `封面来源：${srcName} (${cov.source_id}) ↗`;
    link.setAttribute('aria-label', `前往 ${srcName} 查看《${item._title.zh}》原始条目`);
    left.appendChild(link);
    els.detailCoverSource.appendChild(left);

    const right = document.createElement('div');
    right.className = 'detail-cover-source-actions';
    if (typeof cov.confidence === 'number') {
      const conf = document.createElement('span');
      conf.textContent = `匹配置信度 ${cov.confidence}%`;
      right.appendChild(conf);
    }
    if (state.blurNsfw && isNsfwCover(item) && state.revealedNsfwIds.has(item['编号'])) {
      const rehideBtn = document.createElement('button');
      rehideBtn.type = 'button';
      rehideBtn.className = 'nsfw-rehide-btn';
      rehideBtn.textContent = '重新遮盖';
      rehideBtn.addEventListener('click', () => hideNsfwCover(item['编号']));
      right.appendChild(rehideBtn);
    }
    els.detailCoverSource.appendChild(right);
  }

  function openDetail(id, opts = {}) {
    const item = state.items.find((it) => it['编号'] === id);
    if (!item) return;
    if (!opts.preserveFocus && els.detailDrawer.hidden) {
      state.lastFocusedEl = document.activeElement;
    }
    state.activeDetailId = id;

    els.detailId.textContent = `#${id}`;
    els.detailAppendixTag.hidden = !item._isAppendix;
    for (const stale of els.detailCover.querySelectorAll('.detail-cover-backdrop, .detail-cover-img, .nsfw-cover-mask')) {
      stale.remove();
    }
    els.detailCover.classList.remove('has-img', 'is-nsfw-blurred');
    els.detailCover.style.background = item._gradient;
    els.detailCoverChar.textContent = item._monogram;
    els.detailCoverCode.textContent = `#${id}`;
    attachCoverVisual(els.detailCover, item, {
      imgClass: 'detail-cover-img',
      compact: false,
      lazy: false,
      withBackdrop: true,
    });
    renderDetailCoverSource(item);
    renderDetailPalette(item);

    els.detailTitle.textContent = item._title.zh;
    els.detailSubtitles.textContent =
      item._title.subs.length > 0 ? item._title.subs.join(' ／ ') : '—';

    if (els.detailSynopsisBox) {
      const syn = item._synopsis;
      if (syn && syn.synopsis) {
        const srcName = syn.source === 'bangumi' ? 'Bangumi' : 'VNDB';
        const langTag = syn.lang === 'en' ? ' (EN)' : '';
        els.detailSynopsisText.textContent = syn.synopsis;
        els.detailSynopsisSource.textContent = `简介来源：${srcName}${langTag} ↗`;
        els.detailSynopsisSource.href = syn.source_url || '#';
        els.detailSynopsisSource.setAttribute('aria-label', `前往 ${srcName} 查看《${item._title.zh}》简介来源页`);
        els.detailSynopsisBox.hidden = false;
      } else {
        els.detailSynopsisText.textContent = '';
        els.detailSynopsisBox.hidden = true;
      }
    }

    if (els.drawerBody) {
      els.drawerBody.scrollTop = 0;
    }

    updateDrawerUserState(id);
    updateDrawerNav(id);

    els.detailFields.innerHTML = '';
    for (const field of ALL_FIELDS.filter((f) => f !== '编号' && f !== '作品（中/日/英）')) {
      const dt = document.createElement('dt');
      dt.textContent = field;
      const dd = document.createElement('dd');
      const val = displayVal(item[field]);
      if (field === '原作厂商' && val !== '—') {
        const vBtn = document.createElement('button');
        vBtn.type = 'button';
        vBtn.className = 'vendor-link-btn';
        vBtn.textContent = `${val} → 查看厂商专题`;
        vBtn.setAttribute('aria-label', `进入 ${val} 厂商专题`);
        vBtn.addEventListener('click', () => {
          closeDetail();
          openVendorPage(val);
        });
        dd.appendChild(vBtn);
      } else {
        dd.textContent = val;
      }
      els.detailFields.append(dt, dd);
    }

    // Similar works embedded inside detail modal
    renderDetailSimilar(item);

    // External search links
    const ext = buildExternalSearchLinks(item);
    els.detailExternalLinks.innerHTML = '';
    for (const [label, href] of [
      ['VNDB 检索 ↗', ext.vndb],
      ['Bangumi 检索 ↗', ext.bangumi],
      ['AniDB 检索 ↗', ext.anidb],
    ]) {
      const a = document.createElement('a');
      a.className = 'ext-link-btn';
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = label;
      a.setAttribute('aria-label', `在新标签页用 ${label.replace(' ↗', '')} 搜索 ${item._title.zh}`);
      els.detailExternalLinks.appendChild(a);
    }

    els.detailBackdrop.hidden = false;
    els.detailDrawer.hidden = false;
    if (!opts.skipUrlSync) {
      syncUrlParams();
    }
    if (!opts.preserveFocus) {
      els.drawerCloseBtn.focus();
    }
  }

  function closeDetail() {
    stopAutoplay();
    state.activeDetailId = null;
    els.detailDrawer.hidden = true;
    els.detailBackdrop.hidden = true;
    syncUrlParams();
    if (state.lastFocusedEl && typeof state.lastFocusedEl.focus === 'function') {
      state.lastFocusedEl.focus();
      state.lastFocusedEl = null;
    }
  }

  async function copyTextToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {}
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (_) {
      return false;
    }
  }

  async function copyDetailLink() {
    if (!state.activeDetailId) return;
    syncUrlParams();
    const ok = await copyTextToClipboard(window.location.href);
    showToast(ok ? `已复制 #${state.activeDetailId} 分享链接` : '复制失败，请从地址栏手动复制');
  }

  async function shareDetail() {
    if (!state.activeDetailId) return;
    const item = state.items.find((it) => it['编号'] === state.activeDetailId);
    if (!item) return;
    syncUrlParams();
    const shareData = {
      title: `${item._title.zh} (#${item['编号']}) · Galgame 动画化大全`,
      text: `${item['作品（中/日/英）']}｜${displayVal(item['原作厂商'])}｜动画首播 ${displayVal(item['动画首播'])}`,
      url: window.location.href,
    };
    if (navigator.share && typeof navigator.share === 'function') {
      try {
        await navigator.share(shareData);
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    await copyDetailLink();
  }

  function pickRandomWork() {
    const pool = state.filtered.length > 0 ? state.filtered : state.items;
    if (pool.length === 0) return;
    let candidate = pool[Math.floor(Math.random() * pool.length)];
    if (pool.length > 1 && candidate['编号'] === state.activeDetailId) {
      const others = pool.filter((it) => it['编号'] !== state.activeDetailId);
      candidate = others[Math.floor(Math.random() * others.length)];
    }
    openDetail(candidate['编号']);
  }

  // Vendor Spotlight
  function buildVendorProfile(vendorName, allItems) {
    const works = allItems
      .filter((it) => displayVal(it['原作厂商']) === vendorName)
      .sort((a, b) => (parseInt(a['编号'], 10) || 0) - (parseInt(b['编号'], 10) || 0));

    const appendixCount = works.filter((w) => w._isAppendix).length;
    const mainCount = works.length - appendixCount;

    const origYears = works.map((w) => w._origYear).filter((y) => y !== null);
    const animeYears = works.map((w) => w._animeYear).filter((y) => y !== null);
    const formatSpan = (arr) => {
      if (arr.length === 0) return '—';
      const min = Math.min(...arr);
      const max = Math.max(...arr);
      return min === max ? String(min) : `${min}–${max}`;
    };

    const fMap = new Map();
    const tMap = new Map();
    for (const w of works) {
      for (const tok of new Set(w._formatTokens)) {
        fMap.set(tok, (fMap.get(tok) || 0) + 1);
      }
      for (const tok of new Set(w._tagTokens)) {
        if (tok === '—') continue;
        tMap.set(tok, (tMap.get(tok) || 0) + 1);
      }
    }

    return {
      vendor: vendorName,
      total: works.length,
      mainCount,
      appendixCount,
      origSpan: formatSpan(origYears),
      animeSpan: formatSpan(animeYears),
      formatCounts: Array.from(fMap.entries()).sort((a, b) => b[1] - a[1]),
      topTags: Array.from(tMap.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN')),
      works,
    };
  }

  function openVendorPage(vendorName) {
    if (!vendorName || vendorName === '—') return;
    state.vendorSpotlight = vendorName;
    switchTab('vendor');
  }

  function renderVendorView() {
    if (!state.vendorSpotlight || state.items.length === 0) return;
    const profile = buildVendorProfile(state.vendorSpotlight, state.items);

    els.vendorHero.innerHTML = '';
    const h2 = document.createElement('h2');
    h2.textContent = profile.vendor;
    const desc = document.createElement('p');
    desc.textContent = `共收录 ${profile.total} 部作品（正表 ${profile.mainCount} 部，附录待观察 ${profile.appendixCount} 部）`;
    els.vendorHero.append(h2, desc);

    els.vendorKpis.innerHTML = '';
    for (const [label, val] of [
      ['作品总数', String(profile.total)],
      ['正表 / 附录', `${profile.mainCount} / ${profile.appendixCount}`],
      ['原作年份跨度', profile.origSpan],
      ['动画首播跨度', profile.animeSpan],
    ]) {
      const card = document.createElement('div');
      card.className = 'kpi-card';
      const lbl = document.createElement('span');
      lbl.className = 'kpi-card-label';
      lbl.textContent = label;
      const num = document.createElement('strong');
      num.className = 'kpi-card-value';
      num.textContent = val;
      card.append(lbl, num);
      els.vendorKpis.appendChild(card);
    }

    renderBarChart(els.vendorFormatChart, profile.formatCounts, (fmt) => {
      clearAllFilters();
      state.vendor = profile.vendor;
      state.format = fmt;
      switchTab('catalog');
      applyFiltersAndRender();
    });

    els.vendorTagsCloud.innerHTML = '';
    if (profile.topTags.length === 0) {
      els.vendorTagsCloud.textContent = '暂无标签';
    } else {
      for (const [tag, cnt] of profile.topTags) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'quick-chip';
        btn.textContent = `${tag} (${cnt})`;
        btn.setAttribute('aria-label', `在目录中筛选 ${profile.vendor} 的 ${tag} 作品`);
        btn.addEventListener('click', () => {
          clearAllFilters();
          state.vendor = profile.vendor;
          state.tag = tag;
          switchTab('catalog');
          applyFiltersAndRender();
        });
        els.vendorTagsCloud.appendChild(btn);
      }
    }

    els.vendorWorksGrid.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (const item of profile.works) {
      frag.appendChild(createWorkCardElement(item, { openOnVendorClick: false }));
    }
    els.vendorWorksGrid.appendChild(frag);
  }

  // Personalized Recommendations
  function buildRecommendations(allItems, userState, opts = {}) {
    const { offset = 0, limit = 6 } = opts;
    const tagWeights = new Map();
    const tagCounts = new Map();
    const vendorWeights = new Map();
    const vendorCounts = new Map();
    let seedItemCount = 0;

    for (const item of allItems) {
      const id = item['编号'];
      const isFav = userState.favorites.has(id);
      const st = userState.statuses[id] || '';
      let w = 0;
      if (isFav) w += 3;
      if (st === '看过') w += 2.5;
      else if (st === '在看') w += 2;
      else if (st === '想看') w += 1;

      if (w > 0) {
        seedItemCount += 1;
        const v = displayVal(item['原作厂商']);
        if (v !== '—') {
          vendorWeights.set(v, (vendorWeights.get(v) || 0) + w);
          vendorCounts.set(v, (vendorCounts.get(v) || 0) + 1);
        }
        for (const tok of new Set(item._tagTokens)) {
          if (tok === '—') continue;
          tagWeights.set(tok, (tagWeights.get(tok) || 0) + w);
          tagCounts.set(tok, (tagCounts.get(tok) || 0) + 1);
        }
      }
    }

    const unmarked = allItems.filter(
      (it) => !userState.favorites.has(it['编号']) && !userState.statuses[it['编号']],
    );

    if (seedItemCount === 0) {
      // Cold-start fallback: rank by global tag frequency
      const globalTagFreq = new Map();
      for (const it of allItems) {
        for (const tok of new Set(it._tagTokens)) {
          if (tok === '—') continue;
          globalTagFreq.set(tok, (globalTagFreq.get(tok) || 0) + 1);
        }
      }

      const scored = unmarked.map((item) => {
        let score = item._isAppendix ? -20 : 0;
        let topTag = '';
        let topFreq = 0;
        for (const tok of new Set(item._tagTokens)) {
          const f = globalTagFreq.get(tok) || 0;
          score += f;
          if (f > topFreq) {
            topFreq = f;
            topTag = tok;
          }
        }
        if (item._animeYear !== null) score += 5;
        return {
          item,
          score,
          reason: topTag
            ? `热门标签精选 ·「${topTag}」系（${topFreq} 部）`
            : '全库精选推荐作品',
        };
      });

      scored.sort(
        (a, b) =>
          b.score - a.score ||
          (parseInt(a.item['编号'], 10) || 0) - (parseInt(b.item['编号'], 10) || 0),
      );
      const pool = scored.slice(0, Math.min(24, scored.length));
      const picked = [];
      for (let i = 0; i < Math.min(limit, pool.length); i += 1) {
        picked.push(pool[(offset + i) % pool.length]);
      }
      return {
        mode: 'popular',
        items: picked,
        totalPool: pool.length,
      };
    }

    const scored = unmarked.map((item) => {
      let score = item._isAppendix ? -8 : 0;
      let bestTag = '';
      let bestTagScore = 0;
      for (const tok of new Set(item._tagTokens)) {
        const tw = tagWeights.get(tok) || 0;
        score += tw;
        if (tw > bestTagScore) {
          bestTagScore = tw;
          bestTag = tok;
        }
      }
      const v = displayVal(item['原作厂商']);
      const vw = vendorWeights.get(v) || 0;
      score += vw * 1.1;

      const reasons = [];
      if (bestTag && bestTagScore > 0) {
        reasons.push(`因为你收藏/标记了 ${tagCounts.get(bestTag)} 部「${bestTag}」`);
      }
      if (vw > 0) {
        reasons.push(`同厂偏好：${v}（已标记 ${vendorCounts.get(v)} 部）`);
      }
      if (reasons.length === 0) {
        reasons.push('高匹配冷门遗珠推荐');
      }

      return {
        item,
        score,
        reason: reasons.join(' · '),
      };
    });

    scored.sort(
      (a, b) =>
        b.score - a.score ||
        (parseInt(a.item['编号'], 10) || 0) - (parseInt(b.item['编号'], 10) || 0),
    );
    const pool = scored.slice(0, Math.min(24, scored.length));
    const picked = [];
    for (let i = 0; i < Math.min(limit, pool.length); i += 1) {
      picked.push(pool[(offset + i) % pool.length]);
    }
    return {
      mode: 'personalized',
      items: picked,
      totalPool: pool.length,
    };
  }

  function renderRecommendView() {
    if (!els.recommendGrid || state.items.length === 0) return;
    const rec = buildRecommendations(state.items, state.user, {
      offset: state.recommendOffset,
      limit: 6,
    });

    els.recommendSubtitle.textContent =
      rec.mode === 'personalized'
        ? '个性化推荐：已根据你的收藏与「看过 / 在看 / 想看」偏好动态打分，仅展示尚未标记的作品。'
        : '暂无个人收藏记录，当前为你按热门标签热度精选代表作；标几部「收藏」或「看过」后将自动切换为专属推荐。';

    els.recommendGrid.innerHTML = '';
    if (rec.items.length === 0) {
      const msg = document.createElement('p');
      msg.textContent = '你已标记全部作品！';
      els.recommendGrid.appendChild(msg);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const entry of rec.items) {
      frag.appendChild(createWorkCardElement(entry.item, { reasonText: entry.reason }));
    }
    els.recommendGrid.appendChild(frag);
  }

  // Personal Collection Report & Canvas Share Card
  function buildCollectionReport(allItems, userState) {
    const statusCounts = { 想看: 0, 在看: 0, 看过: 0 };
    const vendorMap = new Map();
    const tagMap = new Map();
    const decadeMap = new Map();
    const markedWorks = [];

    for (const item of allItems) {
      const id = item['编号'];
      const isFav = userState.favorites.has(id);
      const st = userState.statuses[id] || '';
      if (st && statusCounts[st] !== undefined) {
        statusCounts[st] += 1;
      }
      if (isFav || st) {
        markedWorks.push({ item, isFav, st });
        const v = displayVal(item['原作厂商']);
        if (v !== '—') vendorMap.set(v, (vendorMap.get(v) || 0) + 1);
        for (const tok of new Set(item._tagTokens)) {
          if (tok === '—') continue;
          tagMap.set(tok, (tagMap.get(tok) || 0) + 1);
        }
        decadeMap.set(item._decade, (decadeMap.get(item._decade) || 0) + 1);
      }
    }

    const total = allItems.length;
    const watchedCount = statusCounts['看过'];
    const completionPct = total > 0 ? Math.round((watchedCount / total) * 1000) / 10 : 0;

    return {
      total,
      favCount: userState.favorites.size,
      markedCount: markedWorks.length,
      statusCounts,
      completionPct,
      topVendors: Array.from(vendorMap.entries())
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
        .slice(0, 5),
      topTags: Array.from(tagMap.entries())
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
        .slice(0, 8),
      decadeCounts: Array.from(decadeMap.entries()).sort((a, b) => a[0].localeCompare(b[0])),
      highlightedWorks: markedWorks
        .sort((a, b) => (b.isFav ? 1 : 0) - (a.isFav ? 1 : 0))
        .slice(0, 4)
        .map((x) => x.item),
    };
  }

  function renderReportShareCard(canvas, report) {
    if (!canvas || typeof canvas.getContext !== 'function') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = canvas.width;
    const H = canvas.height;

    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#0d111d');
    bg.addColorStop(0.55, '#1e1b4b');
    bg.addColorStop(1, '#4c1d4b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle decorative circles
    ctx.fillStyle = 'rgba(244, 114, 182, 0.14)';
    ctx.beginPath();
    ctx.arc(W - 110, 140, 180, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(129, 140, 248, 0.16)';
    ctx.beginPath();
    ctx.arc(120, H - 140, 210, 0, Math.PI * 2);
    ctx.fill();

    // Header
    ctx.fillStyle = '#f472b6';
    ctx.font = 'bold 24px "Microsoft YaHei", sans-serif';
    ctx.fillText('GALGAME ANIME CATALOG · v2', 56, 82);

    ctx.fillStyle = '#eef2ff';
    ctx.font = 'bold 46px "Microsoft YaHei", sans-serif';
    ctx.fillText('我的 Galgame 动画化收藏报告', 56, 142);

    ctx.fillStyle = '#a6b2d1';
    ctx.font = '22px "Microsoft YaHei", sans-serif';
    ctx.fillText(`生成日期：${new Date().toISOString().slice(0, 10)} · 总馆藏 ${report.total} 部`, 56, 186);

    // KPI boxes
    const kpis = [
      ['个人收藏', `${report.favCount} 部`],
      ['已看过', `${report.statusCounts['看过']} 部`],
      ['在看 / 想看', `${report.statusCounts['在看']} / ${report.statusCounts['想看']}`],
      ['通关进度', `${report.completionPct}%`],
    ];
    const boxW = (W - 112 - 36) / 2;
    const boxH = 122;
    kpis.forEach(([lbl, val], i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = 56 + col * (boxW + 36);
      const y = 230 + row * (boxH + 22);
      ctx.fillStyle = 'rgba(21, 27, 46, 0.85)';
      ctx.strokeStyle = 'rgba(129, 140, 248, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x, y, boxW, boxH, 16);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#a6b2d1';
      ctx.font = '22px "Microsoft YaHei", sans-serif';
      ctx.fillText(lbl, x + 24, y + 44);

      ctx.fillStyle = i === 0 || i === 3 ? '#f472b6' : '#818cf8';
      ctx.font = 'bold 38px "Microsoft YaHei", sans-serif';
      ctx.fillText(val, x + 24, y + 96);
    });

    // Progress bar
    const py = 524;
    ctx.fillStyle = '#eef2ff';
    ctx.font = 'bold 24px "Microsoft YaHei", sans-serif';
    ctx.fillText(`观看完成度：${report.statusCounts['看过']} / ${report.total} (${report.completionPct}%)`, 56, py);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.beginPath();
    ctx.roundRect(56, py + 18, W - 112, 20, 10);
    ctx.fill();

    const fillW = Math.max(16, ((W - 112) * report.completionPct) / 100);
    const pGrad = ctx.createLinearGradient(56, 0, 56 + fillW, 0);
    pGrad.addColorStop(0, '#6366f1');
    pGrad.addColorStop(1, '#ec4899');
    ctx.fillStyle = pGrad;
    ctx.beginPath();
    ctx.roundRect(56, py + 18, fillW, 20, 10);
    ctx.fill();

    // Favorite vendors & tags
    let curY = 620;
    ctx.fillStyle = '#eef2ff';
    ctx.font = 'bold 26px "Microsoft YaHei", sans-serif';
    ctx.fillText('最爱原作厂商 Top 5', 56, curY);
    curY += 42;
    ctx.fillStyle = '#cbd5f5';
    ctx.font = '23px "Microsoft YaHei", sans-serif';
    if (report.topVendors.length === 0) {
      ctx.fillText('暂未标记作品，快去目录标几部最爱吧', 56, curY);
      curY += 42;
    } else {
      for (const [v, cnt] of report.topVendors) {
        ctx.fillText(`• ${v}（${cnt} 部）`, 66, curY);
        curY += 36;
      }
    }

    curY += 22;
    ctx.fillStyle = '#eef2ff';
    ctx.font = 'bold 26px "Microsoft YaHei", sans-serif';
    ctx.fillText('偏好标签 Top 8', 56, curY);
    curY += 42;
    ctx.fillStyle = '#fbcfe8';
    ctx.font = '23px "Microsoft YaHei", sans-serif';
    if (report.topTags.length === 0) {
      ctx.fillText('—', 66, curY);
    } else {
      const tagStr = report.topTags.map(([t, c]) => `#${t}(${c})`).join('   ');
      // Wrap manually at 28 chars
      let line = '';
      for (const part of tagStr.split('   ')) {
        if ((line + '  ' + part).length > 34) {
          ctx.fillText(line, 66, curY);
          curY += 34;
          line = part;
        } else {
          line = line ? `${line}   ${part}` : part;
        }
      }
      if (line) {
        ctx.fillText(line, 66, curY);
        curY += 34;
      }
    }

    // Highlighted works
    curY += 24;
    ctx.fillStyle = '#eef2ff';
    ctx.font = 'bold 26px "Microsoft YaHei", sans-serif';
    ctx.fillText('精选足迹', 56, curY);
    curY += 38;
    ctx.fillStyle = '#cbd5f5';
    ctx.font = '22px "Microsoft YaHei", sans-serif';
    if (report.highlightedWorks.length === 0) {
      ctx.fillText('暂无已收藏或已标记作品', 66, curY);
    } else {
      for (const w of report.highlightedWorks) {
        ctx.fillText(`#${w['编号']} ${w._title.zh} — ${displayVal(w['原作厂商'])}`, 66, curY);
        curY += 34;
      }
    }

    ctx.fillStyle = '#8d9bbf';
    ctx.font = '19px "Microsoft YaHei", sans-serif';
    ctx.fillText('https://fate213.github.io/galgame-catalog/', 56, H - 46);
  }

  function renderReportView() {
    if (!els.reportKpis || state.items.length === 0) return;
    const report = buildCollectionReport(state.items, state.user);

    els.reportSubtitle.textContent =
      report.markedCount > 0
        ? `你已记录 ${report.markedCount} 部作品（收藏 ${report.favCount} 部），完成度 ${report.completionPct}%。`
        : '你尚未标记任何作品；在目录中点击「收藏」或「想看 / 在看 / 看过」即可生成专属报告。';

    els.reportKpis.innerHTML = '';
    const kpiData = [
      ['个人收藏', `${report.favCount} 部`, false],
      ['已看过 / 总进度', `${report.statusCounts['看过']} / ${report.total} (${report.completionPct}%)`, true],
      ['在看', `${report.statusCounts['在看']} 部`, false],
      ['想看', `${report.statusCounts['想看']} 部`, false],
    ];
    for (const [label, val, hasBar] of kpiData) {
      const card = document.createElement('div');
      card.className = 'kpi-card';
      const lbl = document.createElement('span');
      lbl.className = 'kpi-card-label';
      lbl.textContent = label;
      const num = document.createElement('strong');
      num.className = 'kpi-card-value';
      num.textContent = val;
      card.append(lbl, num);
      if (hasBar) {
        const bar = document.createElement('div');
        bar.className = 'report-progress-bar';
        const fill = document.createElement('div');
        fill.className = 'report-progress-fill';
        fill.style.width = `${Math.min(100, report.completionPct)}%`;
        bar.appendChild(fill);
        card.appendChild(bar);
      }
      els.reportKpis.appendChild(card);
    }

    renderBarChart(els.reportVendorsChart, report.topVendors, (v) => {
      openVendorPage(v);
    });
    renderBarChart(els.reportTagsChart, report.topTags, (tag) => {
      clearAllFilters();
      state.tag = tag;
      switchTab('catalog');
      applyFiltersAndRender();
    });
    renderBarChart(els.reportDecadesChart, report.decadeCounts, (dec) => {
      clearAllFilters();
      state.decade = dec;
      switchTab('catalog');
      applyFiltersAndRender();
    });

    renderReportShareCard(els.reportShareCanvas, report);
  }

  function downloadReportCardPng() {
    if (!els.reportShareCanvas) return;
    const report = buildCollectionReport(state.items, state.user);
    renderReportShareCard(els.reportShareCanvas, report);
    try {
      const url = els.reportShareCanvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `galgame-collection-report-${new Date().toISOString().slice(0, 10)}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast('已生成并下载收藏报告分享图 PNG');
    } catch (err) {
      showToast(`生成图片失败：${err.message || 'Canvas 导出错误'}`);
    }
  }

  function switchTab(tabName) {
    const validTabs = new Set(['catalog', 'recommend', 'report', 'stats', 'vendor']);
    state.tab = validTabs.has(tabName) ? tabName : 'catalog';

    const hero = document.querySelector('.hero-banner');
    if (hero) hero.hidden = state.tab !== 'catalog';
    els.catalogView.hidden = state.tab !== 'catalog';
    els.vendorView.hidden = state.tab !== 'vendor';
    els.recommendView.hidden = state.tab !== 'recommend';
    els.reportView.hidden = state.tab !== 'report';
    els.statsView.hidden = state.tab !== 'stats';

    for (const btn of document.querySelectorAll('.tab-btn')) {
      const active = btn.dataset.tab === state.tab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    }

    if (state.tab === 'stats' && state.items.length > 0) {
      renderStatsCharts();
    } else if (state.tab === 'vendor' && state.items.length > 0) {
      renderVendorView();
    } else if (state.tab === 'recommend' && state.items.length > 0) {
      renderRecommendView();
    } else if (state.tab === 'report' && state.items.length > 0) {
      renderReportView();
    }
    syncUrlParams();
  }

  function renderBarChart(container, entries, onBarClick) {
    container.innerHTML = '';
    if (!entries || entries.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'section-desc';
      empty.textContent = '暂无数据';
      container.appendChild(empty);
      return;
    }
    const maxVal = Math.max(...entries.map((e) => e[1]), 1);
    for (const [label, count] of entries) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bar-row';
      btn.title = `点击查看：${label}（${count} 部）`;
      btn.setAttribute('aria-label', `筛选 ${label}，共 ${count} 条`);

      const lbl = document.createElement('span');
      lbl.className = 'bar-label';
      lbl.textContent = label;

      const track = document.createElement('span');
      track.className = 'bar-track';
      const fill = document.createElement('span');
      fill.className = 'bar-fill';
      fill.style.width = `${Math.max(4, (count / maxVal) * 100)}%`;
      track.appendChild(fill);

      const num = document.createElement('span');
      num.className = 'bar-count';
      num.textContent = `${count} 部`;

      btn.append(lbl, track, num);
      btn.addEventListener('click', () => {
        if (typeof onBarClick === 'function') {
          onBarClick(label);
        } else {
          clearAllFilters();
          state[onBarClick] = label;
          switchTab('catalog');
          applyFiltersAndRender();
        }
      });

      container.appendChild(btn);
    }
  }

  function renderStatsCharts() {
    const decMap = new Map();
    for (const it of state.items) {
      decMap.set(it._decade, (decMap.get(it._decade) || 0) + 1);
    }
    const decEntries = Array.from(decMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    renderBarChart(els.chartDecade, decEntries, 'decade');

    const vMap = new Map();
    for (const it of state.items) {
      const v = displayVal(it['原作厂商']);
      vMap.set(v, (vMap.get(v) || 0) + 1);
    }
    const vEntries = Array.from(vMap.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
      .slice(0, 10);
    renderBarChart(els.chartVendor, vEntries, 'vendor');

    const fMap = new Map();
    for (const it of state.items) {
      for (const tok of new Set(it._formatTokens)) {
        fMap.set(tok, (fMap.get(tok) || 0) + 1);
      }
    }
    const fEntries = Array.from(fMap.entries()).sort((a, b) => b[1] - a[1]);
    renderBarChart(els.chartFormat, fEntries, 'format');

    const tMap = new Map();
    for (const it of state.items) {
      for (const tok of new Set(it._tagTokens)) {
        if (tok === '—') continue;
        tMap.set(tok, (tMap.get(tok) || 0) + 1);
      }
    }
    const tEntries = Array.from(tMap.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
      .slice(0, 15);
    renderBarChart(els.chartTag, tEntries, 'tag');
  }

  function buildExportPayload(userState = state.user) {
    return {
      version: 2,
      exportedAt: new Date().toISOString(),
      favorites: Array.from(userState.favorites).sort(),
      statuses: { ...userState.statuses },
    };
  }

  function parseImportPayload(rawText, validIds) {
    const parsed = JSON.parse(String(rawText));
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      (!Array.isArray(parsed.favorites) && (typeof parsed.statuses !== 'object' || parsed.statuses === null))
    ) {
      throw new Error('备份文件格式无效');
    }
    const newFavs = new Set();
    if (Array.isArray(parsed.favorites)) {
      for (const id of parsed.favorites) {
        const nid = normalizeId(id);
        if (validIds.has(nid)) newFavs.add(nid);
      }
    }
    const newStatuses = {};
    if (parsed.statuses && typeof parsed.statuses === 'object') {
      for (const [id, st] of Object.entries(parsed.statuses)) {
        const nid = normalizeId(id);
        if (validIds.has(nid) && VALID_STATUSES.has(st)) {
          newStatuses[nid] = st;
        }
      }
    }
    return { favorites: newFavs, statuses: newStatuses };
  }

  function exportUserBackup() {
    const payload = buildExportPayload(state.user);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `galgame-catalog-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('已导出收藏与状态备份 JSON');
  }

  function importUserBackup(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const validIds = new Set(state.items.map((it) => it['编号']));
        const restored = parseImportPayload(reader.result, validIds);
        state.user.favorites = restored.favorites;
        state.user.statuses = restored.statuses;
        saveUserState();
        applyFiltersAndRender();
        if (state.activeDetailId) updateDrawerUserState(state.activeDetailId);
        showToast(`导入成功：${restored.favorites.size} 条收藏，${Object.keys(restored.statuses).length} 条状态`);
      } catch (err) {
        showToast(`导入失败：${err.message || 'JSON 解析错误'}`);
      } finally {
        els.importUserFile.value = '';
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  function openMobileFilters() {
    els.filterPanel.classList.add('is-open');
    els.mobileFilterBackdrop.hidden = false;
    els.mobileFilterToggle.setAttribute('aria-expanded', 'true');
    els.closeMobileFilters.focus();
  }

  function closeMobileFilters() {
    els.filterPanel.classList.remove('is-open');
    els.mobileFilterBackdrop.hidden = true;
    els.mobileFilterToggle.setAttribute('aria-expanded', 'false');
    els.mobileFilterToggle.focus();
  }

  function hydrateItems(rawList) {
    return rawList.map((item) => {
      const title = splitTitle(item['作品（中/日/英）']);
      const vendor = displayVal(item['原作厂商']);
      const tags = splitTokens(item['主要标签']);
      const formats = splitTokens(item['动画形式']);
      const appendixFlag = isAppendix(item);
      const searchParts = [
        item['编号'],
        item['作品（中/日/英）'],
        title.zh,
        ...title.subs,
        vendor,
        ...tags,
        item['备注'],
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      const rawTokenPool = [
        item['编号'],
        title.zh,
        ...title.subs,
        vendor,
        ...tags,
      ];
      const fuzzyTokens = new Set();
      for (const rawStr of rawTokenPool) {
        const lower = String(rawStr || '').toLowerCase();
        if (!lower || lower === '—') continue;
        const compact = lower.replace(/[\s\-_.;:'"!?()（）/／]/g, '');
        if (compact.length >= 2) fuzzyTokens.add(compact);
        for (const piece of lower.split(/[\s\-_.;:'"!?()（）/／]+/)) {
          if (piece.length >= 2) fuzzyTokens.add(piece);
        }
      }

      return {
        ...item,
        _title: title,
        _isAppendix: appendixFlag,
        _origYear: parseYear(item['原作首发']),
        _animeYear: parseYear(item['动画首播']),
        _decade: getDecade(item['动画首播']),
        _formatTokens: formats,
        _tagTokens: tags,
        _gradient: getCoverGradient(item),
        _monogram: getMonogram(title.zh),
        _cover: null,
        _synopsis: null,
        _baseSearchText: searchParts,
        _searchText: searchParts,
        _fuzzyTokens: Array.from(fuzzyTokens),
      };
    });
  }

  function renderHeroCollage(items) {
    if (!els.heroCollage) return;
    els.heroCollage.innerHTML = '';
    // Only non-NSFW covers enter the hero collage
    const safeItems = items.filter((it) => !isNsfwCover(it) && it._cover && it._cover.cover_url);
    if (safeItems.length === 0) return;

    const targetCount = Math.min(14, safeItems.length);
    const step = Math.max(1, Math.floor(safeItems.length / targetCount));
    const frag = document.createDocumentFragment();
    for (let i = 0; i < targetCount; i += 1) {
      const item = safeItems[(i * step) % safeItems.length];
      const img = document.createElement('img');
      img.className = 'hero-collage-img';
      img.alt = '';
      img.setAttribute('aria-hidden', 'true');
      img.loading = 'eager';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => img.remove());
      img.src = item._cover.cover_url;
      frag.appendChild(img);
    }
    els.heroCollage.appendChild(frag);
  }

  function renderTopStats() {
    const total = state.items.length;
    const appendixCount = state.items.filter((it) => it._isAppendix).length;
    const mainCount = total - appendixCount;
    const vendorCount = new Set(state.items.map((it) => displayVal(it['原作厂商']))).size;
    const animeYears = state.items.map((it) => it._animeYear).filter((y) => y !== null);

    els.statTotal.textContent = String(total);
    els.statMain.textContent = String(mainCount);
    els.statAppendix.textContent = String(appendixCount);
    els.statVendors.textContent = String(vendorCount);
    if (els.statSpan && animeYears.length > 0) {
      els.statSpan.textContent = `${Math.min(...animeYears)}–${Math.max(...animeYears)}`;
    }
    updateUserStats();
  }

  async function loadCatalogData() {
    els.loadError.hidden = true;
    try {
      const [res, coversRes, synopsesRes] = await Promise.all([
        fetch(DATA_URL, { cache: 'no-store' }),
        fetch(COVERS_URL).catch(() => null),
        fetch(SYNOPSES_URL).catch(() => null),
      ]);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      const data = await res.json();
      if (!Array.isArray(data)) {
        throw new Error('JSON 根节点必须为数组');
      }
      let coversList = [];
      if (coversRes && coversRes.ok) {
        try {
          const parsedCovers = await coversRes.json();
          if (Array.isArray(parsedCovers)) coversList = parsedCovers;
        } catch (_) {}
      }
      let synopsesList = [];
      if (synopsesRes && synopsesRes.ok) {
        try {
          const parsedSyn = await synopsesRes.json();
          if (Array.isArray(parsedSyn)) synopsesList = parsedSyn;
        } catch (_) {}
      }
      state.raw = data;
      state.items = attachSynopses(attachCovers(hydrateItems(data), coversList), synopsesList);

      // Re-run migration/cleanup once valid IDs are known
      const validIds = new Set(state.items.map((it) => it['编号']));
      const migrated = loadAndMigrateUserState(window.localStorage, validIds);
      state.user.favorites = migrated.favorites;
      state.user.statuses = migrated.statuses;

      renderTopStats();
      renderHeroCollage(state.items);
      applyFiltersAndRender();
      switchTab(state.tab);

      if (state.activeDetailId && validIds.has(state.activeDetailId)) {
        openDetail(state.activeDetailId, { skipUrlSync: true });
      } else {
        state.activeDetailId = null;
      }
    } catch (err) {
      if (els.skeletonGrid) els.skeletonGrid.hidden = true;
      els.loadErrorMsg.textContent = `无法读取同目录的 galgame-catalog-data.json（${err.message}）。请通过静态 HTTP 服务器访问，勿直接用 file:// 协议打开。`;
      els.loadError.hidden = false;
      els.resultSummary.textContent = '数据加载失败';
      els.cardGrid.innerHTML = '';
      els.tableBody.innerHTML = '';
    }
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('./sw.js', { scope: './' })
        .then((reg) => {
          if (reg.waiting) {
            waitingSwWorker = reg.waiting;
            els.swUpdateBanner.hidden = false;
          }
          reg.addEventListener('updatefound', () => {
            const newWorker = reg.installing;
            if (!newWorker) return;
            newWorker.addEventListener('statechange', () => {
              if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                waitingSwWorker = newWorker;
                els.swUpdateBanner.hidden = false;
              }
            });
          });
        })
        .catch(() => {});
    });
  }

  function handleDrawerFocusTrap(e) {
    if (els.detailDrawer.hidden || e.key !== 'Tab') return;
    const focusables = [...els.detailDrawer.querySelectorAll('button:not([disabled]), a[href], select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((el) => !el.hidden && el.offsetParent !== null);
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey) {
      if (document.activeElement === first || !els.detailDrawer.contains(document.activeElement)) {
        e.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last || !els.detailDrawer.contains(document.activeElement)) {
      e.preventDefault();
      first.focus();
    }
  }

  function bindEvents() {
    window.addEventListener('load', preloadWhaleThemeSprites, { once: true });

    els.themeToggle.addEventListener('click', () => {
      if (els.themeToggle.classList.contains('is-animating')) return;
      const cur = document.documentElement.getAttribute('data-theme') || 'dark';
      const next = cur === 'dark' ? 'light' : 'dark';
      const reducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (reducedMotion) {
        applyTheme(next);
        return;
      }

      els.themeToggle.classList.add('is-animating');
      els.themeToggle.setAttribute('aria-busy', 'true');
      if (els.themeToggleLabel) {
        els.themeToggleLabel.textContent = next === 'light' ? '正在开灯…' : '正在关灯…';
      }
      if (els.whaleThemeCharacter) {
        els.whaleThemeCharacter.src = next === 'light' ? WHALE_ASSETS.on : WHALE_ASSETS.off;
      }

      if (els.themeLightWave) {
        const rect = els.themeToggle.getBoundingClientRect();
        els.themeLightWave.style.setProperty('--wave-x', `${Math.round(rect.left + rect.width / 2)}px`);
        els.themeLightWave.style.setProperty('--wave-y', `${Math.round(rect.top + rect.height / 2)}px`);
        els.themeLightWave.classList.toggle('is-dark-wave', next === 'dark');
        els.themeLightWave.classList.remove('is-playing');
        void els.themeLightWave.offsetWidth;
        els.themeLightWave.classList.add('is-playing');
      }

      window.setTimeout(() => {
        applyTheme(next);
      }, 220);

      window.setTimeout(() => {
        els.themeToggle.classList.remove('is-animating');
        els.themeToggle.removeAttribute('aria-busy');
        if (els.whaleThemeCharacter) {
          els.whaleThemeCharacter.src = WHALE_ASSETS.idle;
        }
        applyTheme(next, false);
        if (els.themeLightWave) {
          els.themeLightWave.classList.remove('is-playing');
        }
      }, 480);
    });

    els.swReloadBtn.addEventListener('click', () => {
      if (waitingSwWorker) {
        waitingSwWorker.postMessage({ type: 'SKIP_WAITING' });
      } else {
        window.location.reload();
      }
    });
    els.swDismissBtn.addEventListener('click', () => {
      els.swUpdateBanner.hidden = true;
    });

    els.retryLoadBtn.addEventListener('click', loadCatalogData);

    els.searchInput.addEventListener('input', (e) => {
      state.query = e.target.value;
      applyFiltersAndRender();
      clearTimeout(recentSearchTimer);
      const val = state.query.trim();
      if (val.length >= 2) {
        recentSearchTimer = setTimeout(() => saveRecentSearch(val), 800);
      }
    });
    els.searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && state.query.trim()) {
        clearTimeout(recentSearchTimer);
        saveRecentSearch(state.query.trim());
      }
    });
    els.clearRecentBtn.addEventListener('click', clearRecentSearches);

    const filterBindings = [
      [els.filterAppendix, 'appendix'],
      [els.filterChapter, 'chapter'],
      [els.filterVendor, 'vendor'],
      [els.filterFormat, 'format'],
      [els.filterType, 'type'],
      [els.filterTag, 'tag'],
      [els.filterDecade, 'decade'],
      [els.filterWatchStatus, 'watchStatus'],
    ];
    for (const [el, key] of filterBindings) {
      el.addEventListener('change', (e) => {
        state[key] = e.target.value;
        applyFiltersAndRender();
      });
    }

    els.filterFavOnly.addEventListener('change', (e) => {
      state.favOnly = e.target.checked;
      applyFiltersAndRender();
    });

    if (els.settingBlurNsfw) {
      els.settingBlurNsfw.addEventListener('change', (e) => {
        saveBlurNsfwPref(e.target.checked);
        syncAllNsfwMasks();
        showToast(state.blurNsfw ? '已开启成人向封面默认模糊保护' : '已关闭成人向封面默认模糊保护');
      });
    }

    els.sortSelect.addEventListener('change', (e) => {
      state.sort = e.target.value;
      applyFiltersAndRender();
    });

    for (const btn of document.querySelectorAll('.view-btn')) {
      btn.addEventListener('click', () => {
        state.view = btn.dataset.view;
        applyFiltersAndRender();
      });
    }

    for (const btn of document.querySelectorAll('.tab-btn')) {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    }

    els.clearFiltersBtn.addEventListener('click', clearAllFilters);
    els.emptyClearBtn.addEventListener('click', clearAllFilters);
    els.emptyClearSearchBtn.addEventListener('click', clearSearchOnly);

    els.randomBtn.addEventListener('click', pickRandomWork);
    els.drawerRandomBtn.addEventListener('click', pickRandomWork);
    els.drawerPrevBtn.addEventListener('click', () => navigateDetail(-1));
    els.drawerNextBtn.addEventListener('click', () => navigateDetail(1));
    if (els.drawerAutoplayBtn) {
      els.drawerAutoplayBtn.addEventListener('click', toggleAutoplay);
    }
    if (els.cardDensityBtn) {
      els.cardDensityBtn.addEventListener('click', () => {
        saveCardDensityPref(!state.compactCards);
      });
    }

    els.detailCopyLinkBtn.addEventListener('click', copyDetailLink);
    els.detailShareBtn.addEventListener('click', shareDetail);
    els.drawerCloseBtn.addEventListener('click', closeDetail);
    els.detailBackdrop.addEventListener('click', closeDetail);

    els.detailFavBtn.addEventListener('click', () => {
      if (state.activeDetailId) toggleFavorite(state.activeDetailId);
    });

    for (const btn of document.querySelectorAll('[data-set-status]')) {
      btn.addEventListener('click', () => {
        if (state.activeDetailId) {
          setWatchStatus(state.activeDetailId, btn.dataset.setStatus);
        }
      });
    }

    els.vendorBackBtn.addEventListener('click', () => {
      state.vendorSpotlight = '';
      switchTab('catalog');
    });
    els.vendorCopyLinkBtn.addEventListener('click', async () => {
      syncUrlParams();
      const ok = await copyTextToClipboard(window.location.href);
      showToast(ok ? '已复制厂商专题链接' : '复制失败');
    });
    els.vendorOpenCatalogBtn.addEventListener('click', () => {
      clearAllFilters();
      state.vendor = state.vendorSpotlight;
      switchTab('catalog');
      applyFiltersAndRender();
    });

    els.refreshRecommendBtn.addEventListener('click', () => {
      state.recommendOffset += 6;
      renderRecommendView();
    });

    els.downloadReportBtn.addEventListener('click', downloadReportCardPng);

    els.exportUserBtn.addEventListener('click', exportUserBackup);
    els.importUserBtn.addEventListener('click', () => els.importUserFile.click());
    els.importUserFile.addEventListener('change', (e) => {
      importUserBackup(e.target.files?.[0]);
    });

    els.mobileFilterToggle.addEventListener('click', openMobileFilters);
    els.closeMobileFilters.addEventListener('click', closeMobileFilters);
    els.mobileFilterBackdrop.addEventListener('click', closeMobileFilters);

    if (els.siteHeader || els.backToTopBtn) {
      const onScroll = () => {
        const y = window.scrollY;
        if (els.siteHeader) {
          els.siteHeader.classList.toggle('is-scrolled', y > 24);
        }
        if (els.backToTopBtn) {
          const showTop = y > 600;
          els.backToTopBtn.hidden = !showTop;
          els.backToTopBtn.classList.toggle('is-visible', showTop);
        }
      };
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    }

    if (els.backToTopBtn) {
      els.backToTopBtn.addEventListener('click', () => {
        const reduceMotion =
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
      });
    }

    document.addEventListener('keydown', (e) => {
      handleDrawerFocusTrap(e);

      if (e.key === 'Escape') {
        if (!els.detailDrawer.hidden) {
          closeDetail();
        } else if (els.filterPanel.classList.contains('is-open')) {
          closeMobileFilters();
        }
        return;
      }

      if (!els.detailDrawer.hidden && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        const tag = document.activeElement?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
          e.preventDefault();
          navigateDetail(e.key === 'ArrowLeft' ? -1 : 1);
          return;
        }
      }

      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (!els.detailDrawer.hidden) closeDetail();
        if (state.tab !== 'catalog') switchTab('catalog');
        els.searchInput.focus();
        els.searchInput.select();
        return;
      }

      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = document.activeElement?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
          e.preventDefault();
          if (state.tab !== 'catalog') switchTab('catalog');
          els.searchInput.focus();
          els.searchInput.select();
        }
      }
    });
  }

  function cacheElements() {
    els.swUpdateBanner = $('sw-update-banner');
    els.swReloadBtn = $('sw-reload-btn');
    els.swDismissBtn = $('sw-dismiss-btn');
    els.siteHeader = $('site-header');
    els.themeToggle = $('theme-toggle');
    els.themeToggleLabel = $('theme-toggle-label');
    els.whaleThemeCharacter = $('whale-theme-character');
    els.themeLightWave = $('theme-light-wave');
    els.randomBtn = $('random-btn');
    els.heroCollage = $('hero-collage');
    els.statTotal = $('stat-total');
    els.statMain = $('stat-main');
    els.statAppendix = $('stat-appendix');
    els.statVendors = $('stat-vendors');
    els.statSpan = $('stat-span');
    els.statFavs = $('stat-favs');
    els.skeletonGrid = $('skeleton-grid');
    els.loadError = $('load-error');
    els.loadErrorMsg = $('load-error-msg');
    els.retryLoadBtn = $('retry-load-btn');
    els.catalogView = $('catalog-view');
    els.vendorView = $('vendor-view');
    els.recommendView = $('recommend-view');
    els.reportView = $('report-view');
    els.statsView = $('stats-view');
    els.filterPanel = $('filter-panel');
    els.mobileFilterBackdrop = $('mobile-filter-backdrop');
    els.mobileFilterToggle = $('mobile-filter-toggle');
    els.closeMobileFilters = $('close-mobile-filters');
    els.activeFilterBadge = $('active-filter-badge');
    els.clearFiltersBtn = $('clear-filters-btn');
    els.emptyClearBtn = $('empty-clear-btn');
    els.emptyClearSearchBtn = $('empty-clear-search-btn');
    els.emptyStateDesc = $('empty-state-desc');
    els.filterAppendix = $('filter-appendix');
    els.filterChapter = $('filter-chapter');
    els.filterVendor = $('filter-vendor');
    els.filterFormat = $('filter-format');
    els.filterType = $('filter-type');
    els.filterTag = $('filter-tag');
    els.filterDecade = $('filter-decade');
    els.filterFavOnly = $('filter-fav-only');
    els.settingBlurNsfw = $('setting-blur-nsfw');
    els.favOnlyCount = $('fav-only-count');
    els.filterWatchStatus = $('filter-watch-status');
    els.exportUserBtn = $('export-user-btn');
    els.importUserBtn = $('import-user-btn');
    els.importUserFile = $('import-user-file');
    els.searchInput = $('search-input');
    els.hotTagsList = $('hot-tags-list');
    els.recentSearchesRow = $('recent-searches-row');
    els.recentSearchesList = $('recent-searches-list');
    els.clearRecentBtn = $('clear-recent-btn');
    els.fuzzyNotice = $('fuzzy-notice');
    els.sortSelect = $('sort-select');
    els.resultSummary = $('result-summary');
    els.activeChips = $('active-chips');
    els.cardGrid = $('card-grid');
    els.tableWrap = $('table-wrap');
    els.tableBody = $('table-body');
    els.timelineWrap = $('timeline-wrap');
    els.timelineBanner = $('timeline-banner');
    els.timelineList = $('timeline-list');
    els.emptyState = $('empty-state');
    els.vendorBackBtn = $('vendor-back-btn');
    els.vendorCopyLinkBtn = $('vendor-copy-link-btn');
    els.vendorOpenCatalogBtn = $('vendor-open-catalog-btn');
    els.vendorHero = $('vendor-hero');
    els.vendorKpis = $('vendor-kpis');
    els.vendorFormatChart = $('vendor-format-chart');
    els.vendorTagsCloud = $('vendor-tags-cloud');
    els.vendorWorksGrid = $('vendor-works-grid');
    els.recommendSubtitle = $('recommend-subtitle');
    els.refreshRecommendBtn = $('refresh-recommend-btn');
    els.recommendGrid = $('recommend-grid');
    els.reportSubtitle = $('report-subtitle');
    els.downloadReportBtn = $('download-report-btn');
    els.reportKpis = $('report-kpis');
    els.reportVendorsChart = $('report-vendors-chart');
    els.reportTagsChart = $('report-tags-chart');
    els.reportDecadesChart = $('report-decades-chart');
    els.reportShareCanvas = $('report-share-canvas');
    els.chartDecade = $('chart-decade');
    els.chartVendor = $('chart-vendor');
    els.chartFormat = $('chart-format');
    els.chartTag = $('chart-tag');
    els.detailBackdrop = $('detail-backdrop');
    els.detailDrawer = $('detail-drawer');
    els.drawerBody = els.detailDrawer ? els.detailDrawer.querySelector('.drawer-body') : null;
    els.backToTopBtn = $('back-to-top-btn');
    els.detailSynopsisBox = $('detail-synopsis-box');
    els.detailSynopsisSource = $('detail-synopsis-source');
    els.detailSynopsisText = $('detail-synopsis-text');
    els.detailId = $('detail-id');
    els.detailAppendixTag = $('detail-appendix-tag');
    els.drawerRandomBtn = $('drawer-random-btn');
    els.drawerPrevBtn = $('drawer-prev-btn');
    els.drawerNextBtn = $('drawer-next-btn');
    els.drawerAutoplayBtn = $('drawer-autoplay-btn');
    els.drawerPos = $('drawer-pos');
    els.drawerCloseBtn = $('drawer-close-btn');
    els.cardDensityBtn = $('card-density-btn');
    els.detailCover = $('detail-cover');
    els.detailCoverSource = $('detail-cover-source');
    els.detailPalette = $('detail-palette');
    els.detailSimilarBox = $('detail-similar-box');
    els.detailSimilarGrid = $('detail-similar-grid');
    els.detailCoverChar = $('detail-cover-char');
    els.detailCoverCode = $('detail-cover-code');
    els.detailTitle = $('detail-title');
    els.detailSubtitles = $('detail-subtitles');
    els.detailCopyLinkBtn = $('detail-copy-link-btn');
    els.detailShareBtn = $('detail-share-btn');
    els.detailFavBtn = $('detail-fav-btn');
    els.detailFields = $('detail-fields');
    els.detailExternalLinks = $('detail-external-links');
    els.toast = $('toast');
  }

  function init() {
    cacheElements();
    loadTheme();
    loadDisplayPrefs();
    loadUserState();
    loadRecentSearches();
    readUrlParams();
    bindEvents();
    registerServiceWorker();
    switchTab(state.tab);
    loadCatalogData();
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', init);
  }

  const core = {
    ALL_FIELDS,
    USER_STATE_KEY,
    displayVal,
    normalizeId,
    splitTitle,
    splitTokens,
    parseYear,
    getDecade,
    isAppendix,
    levenshtein,
    fuzzyMatchesQuery,
    filterItemsWithFuzzy,
    loadAndMigrateUserState,
    parseUrlState,
    buildUrlQuery,
    buildExternalSearchLinks,
    buildVendorProfile,
    buildRecommendations,
    getSimilarWorks,
    getCoverPalette,
    buildCollectionReport,
    hydrateItems,
    attachCovers,
    attachSynopses,
    isNsfwCover,
    shouldBlurCover,
    matchesCriteria,
    sortItems,
    buildTimelineGroups,
    getAdjacentDetail,
    buildExportPayload,
    parseImportPayload,
  };

  if (typeof window !== 'undefined') {
    window.GalgameCatalogCore = core;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = core;
  }
})();
