(() => {
  'use strict';

  const DATA_URL = './galgame-catalog-data.json';
  const USER_STATE_KEY = 'galgame_catalog_user_state_v1';
  const THEME_KEY = 'galgame_catalog_theme_v1';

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

  const state = {
    raw: [],
    items: [],
    filtered: [],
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
    activeDetailId: null,
    lastFocusedEl: null,
    user: {
      favorites: new Set(),
      statuses: {},
    },
  };

  const els = {};

  function $(id) {
    return document.getElementById(id);
  }

  function displayVal(val) {
    if (val === undefined || val === null) return '—';
    const str = String(val).trim();
    return str === '' ? '—' : str;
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

  function getMonogram(zhTitle) {
    if (!zhTitle || zhTitle === '—') return '?';
    const cleaned = zhTitle.replace(/^[《「【(]+/, '');
    return cleaned.charAt(0).toUpperCase() || '?';
  }

  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      els.toast.hidden = true;
    }, 2400);
  }

  function loadTheme() {
    let saved = 'dark';
    try {
      const t = localStorage.getItem(THEME_KEY);
      if (t === 'light' || t === 'dark') saved = t;
    } catch (_) {}
    applyTheme(saved, false);
  }

  function applyTheme(theme, save = true) {
    document.documentElement.setAttribute('data-theme', theme);
    els.themeToggle.textContent = theme === 'dark' ? '浅色模式' : '深色模式';
    if (save) {
      try {
        localStorage.setItem(THEME_KEY, theme);
      } catch (_) {}
    }
  }

  function loadUserState() {
    try {
      const raw = localStorage.getItem(USER_STATE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.favorites)) {
        state.user.favorites = new Set(parsed.favorites.map(String));
      }
      if (parsed.statuses && typeof parsed.statuses === 'object') {
        const clean = {};
        for (const [k, v] of Object.entries(parsed.statuses)) {
          if (['想看', '在看', '看过'].includes(v)) {
            clean[String(k)] = v;
          }
        }
        state.user.statuses = clean;
      }
    } catch (_) {}
  }

  function saveUserState() {
    try {
      localStorage.setItem(
        USER_STATE_KEY,
        JSON.stringify({
          version: 1,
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
    els.statFavs.textContent = String(favCount);
    els.favOnlyCount.textContent = String(favCount);
  }

  function readUrlParams() {
    const sp = new URLSearchParams(window.location.search);
    state.query = sp.get('q') || '';
    state.chapter = sp.get('chapter') || '';
    state.vendor = sp.get('vendor') || '';
    state.format = sp.get('format') || '';
    state.type = sp.get('type') || '';
    state.tag = sp.get('tag') || '';
    state.decade = sp.get('decade') || '';
    state.appendix = sp.get('appendix') || '';
    state.favOnly = sp.get('fav') === '1';
    state.watchStatus = sp.get('status') || '';
    state.sort = sp.get('sort') || 'id-asc';
    const rawView = sp.get('view');
    state.view = rawView === 'table' || rawView === 'timeline' ? rawView : 'card';
    state.tab = sp.get('tab') === 'stats' ? 'stats' : 'catalog';

    els.searchInput.value = state.query;
    els.filterFavOnly.checked = state.favOnly;
    els.sortSelect.value = state.sort;
  }

  function syncUrlParams() {
    const sp = new URLSearchParams();
    if (state.query) sp.set('q', state.query);
    if (state.chapter) sp.set('chapter', state.chapter);
    if (state.vendor) sp.set('vendor', state.vendor);
    if (state.format) sp.set('format', state.format);
    if (state.type) sp.set('type', state.type);
    if (state.tag) sp.set('tag', state.tag);
    if (state.decade) sp.set('decade', state.decade);
    if (state.appendix) sp.set('appendix', state.appendix);
    if (state.favOnly) sp.set('fav', '1');
    if (state.watchStatus) sp.set('status', state.watchStatus);
    if (state.sort !== 'id-asc') sp.set('sort', state.sort);
    if (state.view !== 'card') sp.set('view', state.view);
    if (state.tab !== 'catalog') sp.set('tab', state.tab);

    const qs = sp.toString();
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
      el.textContent = `${opt.label} (${opt.count})`;
      selectEl.appendChild(el);
    }
    selectEl.value = currentVal;
  }

  function updateFilterOptions() {
    // 1. Appendix
    const appBase = state.items.filter((it) => matchesCriteria(it, 'appendix'));
    const mainCnt = appBase.filter((it) => !it._isAppendix).length;
    const appCnt = appBase.filter((it) => it._isAppendix).length;
    populateSelect(
      els.filterAppendix,
      `全部 (${appBase.length})`,
      [
        { value: 'main', label: '仅正表（正式动画化/衍生）', count: mainCnt },
        { value: 'appendix', label: '仅附录（未动画化/待观察）', count: appCnt },
      ],
      state.appendix,
    );

    // 2. Chapter (preserve original chapter order)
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
      `全部章节 (${chBase.length})`,
      Array.from(chMap.entries()).map(([k, c]) => ({ value: k, label: k, count: c })),
      state.chapter,
    );

    // 3. Vendor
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
    populateSelect(els.filterVendor, `全部厂商 (${vBase.length})`, vOpts, state.vendor);

    // 4. Format (token based)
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
    populateSelect(els.filterFormat, `全部形式 (${fBase.length})`, fOpts, state.format);

    // 5. Type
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
    populateSelect(els.filterType, `全部类型 (${tBase.length})`, tOpts, state.type);

    // 6. Tag (token based)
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
    populateSelect(els.filterTag, `全部标签 (${tagBase.length})`, tagOpts, state.tag);

    // 7. Decade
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
    populateSelect(els.filterDecade, `全部年代 (${dBase.length})`, dOpts, state.decade);

    // 8. Watch status
    const wBase = state.items.filter((it) => matchesCriteria(it, 'watchStatus'));
    const wCounts = { 想看: 0, 在看: 0, 看过: 0, __unmarked__: 0 };
    for (const it of wBase) {
      const st = state.user.statuses[it['编号']] || '';
      if (st) wCounts[st] = (wCounts[st] || 0) + 1;
      else wCounts.__unmarked__ += 1;
    }
    populateSelect(
      els.filterWatchStatus,
      `全部观看状态 (${wBase.length})`,
      [
        { value: '想看', label: '想看', count: wCounts['想看'] },
        { value: '在看', label: '在看', count: wCounts['在看'] },
        { value: '看过', label: '看过', count: wCounts['看过'] },
        { value: '__unmarked__', label: '未标记', count: wCounts.__unmarked__ },
      ],
      state.watchStatus,
    );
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

  function renderCards(items) {
    els.cardGrid.innerHTML = '';
    const frag = document.createDocumentFragment();

    for (const item of items) {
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

      const topRight = document.createElement('div');
      topRight.className = 'cover-top-right';
      const idPill = document.createElement('span');
      idPill.className = 'cover-id';
      idPill.textContent = `#${id}`;
      topRight.appendChild(idPill);

      if (item._isAppendix) {
        const appPill = document.createElement('span');
        appPill.className = 'cover-appendix';
        appPill.textContent = '附录待观察';
        topRight.appendChild(appPill);
      }

      cover.append(mono, topRight);

      const body = document.createElement('div');
      body.className = 'card-body';

      const title = document.createElement('h3');
      title.className = 'card-title';
      title.textContent = item._title.zh;
      body.appendChild(title);

      if (item._title.subs.length > 0) {
        const sub = document.createElement('p');
        sub.className = 'card-subtitle';
        sub.textContent = item._title.subs.join(' ／ ');
        body.appendChild(sub);
      }

      const meta = document.createElement('div');
      meta.className = 'card-meta';
      const metaVals = [
        displayVal(item['原作厂商']),
        `首播: ${displayVal(item['动画首播'])}`,
        `形式: ${displayVal(item['动画形式'])}`,
        `集数: ${displayVal(item['集数'])}`,
      ];
      for (const mv of metaVals) {
        const span = document.createElement('span');
        span.className = 'meta-badge';
        span.textContent = mv;
        meta.appendChild(span);
      }
      body.appendChild(meta);

      const tagsWrap = document.createElement('div');
      tagsWrap.className = 'card-tags';
      for (const tag of item._tagTokens) {
        const tp = document.createElement('span');
        tp.className = 'tag-pill';
        tp.textContent = tag;
        tagsWrap.appendChild(tp);
      }
      body.appendChild(tagsWrap);

      const footer = document.createElement('div');
      footer.className = 'card-footer';

      const favBtn = document.createElement('button');
      favBtn.type = 'button';
      favBtn.className = `mini-fav-btn${isFav ? ' is-fav' : ''}`;
      favBtn.textContent = isFav ? '已收藏' : '收藏';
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

      frag.appendChild(card);
    }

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

      const tdId = document.createElement('td');
      tdId.textContent = id;
      tr.appendChild(tdId);

      const tdTitle = document.createElement('td');
      const tMain = document.createElement('div');
      tMain.className = 'table-title-main';
      tMain.textContent = item._title.zh;
      tdTitle.appendChild(tMain);
      if (item._title.subs.length > 0) {
        const tSub = document.createElement('div');
        tSub.className = 'table-title-sub';
        tSub.textContent = item._title.subs.join(' ／ ');
        tdTitle.appendChild(tSub);
      }
      tr.appendChild(tdTitle);

      for (const field of ['原作厂商', '原作首发', '动画首播', '动画形式', '集数', '原作类型', '主要标签', '剧情关系']) {
        const td = document.createElement('td');
        td.textContent = displayVal(item[field]);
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
    const rightSpan = document.createElement('span');
    rightSpan.textContent = '点击任意作品查看详情';
    els.timelineBanner.append(leftSpan, rightSpan);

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

        const textWrap = document.createElement('span');
        textWrap.className = 'timeline-item-text';

        const titleSpan = document.createElement('span');
        titleSpan.className = 'timeline-item-title';
        titleSpan.textContent = item._title.zh;

        const metaSpan = document.createElement('span');
        metaSpan.className = 'timeline-item-meta';
        metaSpan.textContent = `${displayVal(item['原作厂商'])} · ${displayVal(item['动画形式'])}`;

        textWrap.append(titleSpan, metaSpan);
        btn.append(idSpan, textWrap);
        btn.addEventListener('click', () => openDetail(id));
        itemsWrap.appendChild(btn);
      }

      section.appendChild(itemsWrap);
      frag.appendChild(section);
    }

    els.timelineList.appendChild(frag);
  }

  function applyFiltersAndRender() {
    const matched = state.items.filter((it) => matchesCriteria(it, null));
    let timelineData = null;
    if (state.view === 'timeline') {
      timelineData = buildTimelineGroups(matched);
      state.filtered = timelineData.flat;
    } else {
      state.filtered = sortItems(matched);
    }

    updateFilterOptions();
    renderActiveChips();

    const total = state.items.length;
    const shown = state.filtered.length;
    els.resultSummary.textContent = `显示 ${shown} / ${total} 条记录`;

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

    if (state.activeDetailId) {
      updateDrawerNav(state.activeDetailId);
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
      nav.index >= 0 ? `第 ${nav.index + 1} / ${nav.list.length} 条` : `共 ${nav.list.length} 条`;
  }

  function navigateDetail(delta) {
    if (!state.activeDetailId) return;
    const nav = getAdjacentDetail(state.activeDetailId);
    const target = delta < 0 ? nav.prev : nav.next;
    if (target) {
      openDetail(target['编号'], { preserveFocus: true });
    }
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
    els.detailCover.style.background = item._gradient;
    els.detailCoverChar.textContent = item._monogram;
    els.detailCoverCode.textContent = `#${id}`;
    els.detailTitle.textContent = item._title.zh;
    els.detailSubtitles.textContent =
      item._title.subs.length > 0 ? item._title.subs.join(' ／ ') : '—';

    updateDrawerUserState(id);
    updateDrawerNav(id);

    els.detailFields.innerHTML = '';
    for (const field of ALL_FIELDS) {
      const dt = document.createElement('dt');
      dt.textContent = field;
      const dd = document.createElement('dd');
      dd.textContent = displayVal(item[field]);
      els.detailFields.append(dt, dd);
    }

    els.detailBackdrop.hidden = false;
    els.detailDrawer.hidden = false;
    if (!opts.preserveFocus) {
      els.drawerCloseBtn.focus();
    }
  }

  function closeDetail() {
    state.activeDetailId = null;
    els.detailDrawer.hidden = true;
    els.detailBackdrop.hidden = true;
    if (state.lastFocusedEl && typeof state.lastFocusedEl.focus === 'function') {
      state.lastFocusedEl.focus();
      state.lastFocusedEl = null;
    }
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

  function switchTab(tabName) {
    state.tab = tabName === 'stats' ? 'stats' : 'catalog';
    els.catalogView.hidden = state.tab !== 'catalog';
    els.statsView.hidden = state.tab !== 'stats';

    for (const btn of document.querySelectorAll('.tab-btn')) {
      const active = btn.dataset.tab === state.tab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    }

    if (state.tab === 'stats') {
      renderStatsCharts();
    }
    if (state.activeDetailId) {
      updateDrawerNav(state.activeDetailId);
    }
    syncUrlParams();
  }

  function clearSearchOnly() {
    state.query = '';
    els.searchInput.value = '';
    applyFiltersAndRender();
    els.searchInput.focus();
  }

  function renderBarChart(container, entries, filterKey) {
    container.innerHTML = '';
    if (entries.length === 0) {
      container.textContent = '暂无数据';
      return;
    }
    const maxVal = Math.max(...entries.map((e) => e[1]), 1);
    for (const [label, count] of entries) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bar-row';
      btn.title = `点击筛选：${label} (${count})`;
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
      num.textContent = String(count);

      btn.append(lbl, track, num);
      btn.addEventListener('click', () => {
        clearAllFilters();
        state[filterKey] = label;
        switchTab('catalog');
        applyFiltersAndRender();
      });

      container.appendChild(btn);
    }
  }

  function renderStatsCharts() {
    // 1. Decade
    const decMap = new Map();
    for (const it of state.items) {
      decMap.set(it._decade, (decMap.get(it._decade) || 0) + 1);
    }
    const decEntries = Array.from(decMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    renderBarChart(els.chartDecade, decEntries, 'decade');

    // 2. Vendor Top 10
    const vMap = new Map();
    for (const it of state.items) {
      const v = displayVal(it['原作厂商']);
      vMap.set(v, (vMap.get(v) || 0) + 1);
    }
    const vEntries = Array.from(vMap.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
      .slice(0, 10);
    renderBarChart(els.chartVendor, vEntries, 'vendor');

    // 3. Format
    const fMap = new Map();
    for (const it of state.items) {
      for (const tok of new Set(it._formatTokens)) {
        fMap.set(tok, (fMap.get(tok) || 0) + 1);
      }
    }
    const fEntries = Array.from(fMap.entries()).sort((a, b) => b[1] - a[1]);
    renderBarChart(els.chartFormat, fEntries, 'format');

    // 4. Tag Top 15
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
      version: 1,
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
        if (validIds.has(String(id))) newFavs.add(String(id));
      }
    }
    const newStatuses = {};
    if (parsed.statuses && typeof parsed.statuses === 'object') {
      for (const [id, st] of Object.entries(parsed.statuses)) {
        if (validIds.has(String(id)) && ['想看', '在看', '看过'].includes(st)) {
          newStatuses[String(id)] = st;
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
        _searchText: searchParts,
      };
    });
  }

  function renderTopStats() {
    const total = state.items.length;
    const appendixCount = state.items.filter((it) => it._isAppendix).length;
    const mainCount = total - appendixCount;
    const vendorCount = new Set(state.items.map((it) => displayVal(it['原作厂商']))).size;

    els.statTotal.textContent = String(total);
    els.statMain.textContent = String(mainCount);
    els.statAppendix.textContent = String(appendixCount);
    els.statVendors.textContent = String(vendorCount);
    updateUserStats();
  }

  async function loadCatalogData() {
    els.loadError.hidden = true;
    try {
      const res = await fetch(DATA_URL, { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      const data = await res.json();
      if (!Array.isArray(data)) {
        throw new Error('JSON 根节点必须为数组');
      }
      state.raw = data;
      state.items = hydrateItems(data);
      renderTopStats();
      applyFiltersAndRender();
      if (state.tab === 'stats') renderStatsCharts();
    } catch (err) {
      els.loadErrorMsg.textContent = `无法读取同目录的 galgame-catalog-data.json（${err.message}）。请通过静态 HTTP 服务器访问，勿直接用 file:// 协议打开。`;
      els.loadError.hidden = false;
      els.resultSummary.textContent = '数据加载失败';
      els.cardGrid.innerHTML = '';
      els.tableBody.innerHTML = '';
    }
  }

  function bindEvents() {
    els.themeToggle.addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme');
      applyTheme(cur === 'dark' ? 'light' : 'dark');
    });

    els.retryLoadBtn.addEventListener('click', loadCatalogData);

    els.searchInput.addEventListener('input', (e) => {
      state.query = e.target.value;
      applyFiltersAndRender();
    });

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

    els.exportUserBtn.addEventListener('click', exportUserBackup);
    els.importUserBtn.addEventListener('click', () => els.importUserFile.click());
    els.importUserFile.addEventListener('change', (e) => {
      importUserBackup(e.target.files?.[0]);
    });

    els.mobileFilterToggle.addEventListener('click', openMobileFilters);
    els.closeMobileFilters.addEventListener('click', closeMobileFilters);
    els.mobileFilterBackdrop.addEventListener('click', closeMobileFilters);

    document.addEventListener('keydown', (e) => {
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
    els.themeToggle = $('theme-toggle');
    els.randomBtn = $('random-btn');
    els.statTotal = $('stat-total');
    els.statMain = $('stat-main');
    els.statAppendix = $('stat-appendix');
    els.statVendors = $('stat-vendors');
    els.statFavs = $('stat-favs');
    els.loadError = $('load-error');
    els.loadErrorMsg = $('load-error-msg');
    els.retryLoadBtn = $('retry-load-btn');
    els.catalogView = $('catalog-view');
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
    els.favOnlyCount = $('fav-only-count');
    els.filterWatchStatus = $('filter-watch-status');
    els.exportUserBtn = $('export-user-btn');
    els.importUserBtn = $('import-user-btn');
    els.importUserFile = $('import-user-file');
    els.searchInput = $('search-input');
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
    els.chartDecade = $('chart-decade');
    els.chartVendor = $('chart-vendor');
    els.chartFormat = $('chart-format');
    els.chartTag = $('chart-tag');
    els.detailBackdrop = $('detail-backdrop');
    els.detailDrawer = $('detail-drawer');
    els.detailId = $('detail-id');
    els.detailAppendixTag = $('detail-appendix-tag');
    els.drawerRandomBtn = $('drawer-random-btn');
    els.drawerPrevBtn = $('drawer-prev-btn');
    els.drawerNextBtn = $('drawer-next-btn');
    els.drawerPos = $('drawer-pos');
    els.drawerCloseBtn = $('drawer-close-btn');
    els.detailCover = $('detail-cover');
    els.detailCoverChar = $('detail-cover-char');
    els.detailCoverCode = $('detail-cover-code');
    els.detailTitle = $('detail-title');
    els.detailSubtitles = $('detail-subtitles');
    els.detailFavBtn = $('detail-fav-btn');
    els.detailFields = $('detail-fields');
    els.toast = $('toast');
  }

  function init() {
    cacheElements();
    loadTheme();
    loadUserState();
    readUrlParams();
    bindEvents();
    switchTab(state.tab);
    loadCatalogData();
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', init);
  }

  const core = {
    ALL_FIELDS,
    displayVal,
    splitTitle,
    splitTokens,
    parseYear,
    getDecade,
    isAppendix,
    hydrateItems,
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
