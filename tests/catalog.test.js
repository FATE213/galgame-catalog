'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const core = require('../app.js');

const DATA_PATH = path.resolve(__dirname, '..', 'galgame-catalog-data.json');
const rawData = JSON.parse(fs.readFileSync(DATA_PATH, 'utf-8'));
const items = core.hydrateItems(rawData);

function makeCriteria(overrides = {}) {
  return {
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
    ...overrides,
  };
}

function makeUserState(favs = [], statuses = {}) {
  return {
    favorites: new Set(favs),
    statuses: { ...statuses },
  };
}

test('三语标题拆分、兜底显示与空字段处理', () => {
  const normal = core.splitTitle('星之梦／プラネタリアン／Planetarian');
  assert.equal(normal.zh, '星之梦');
  assert.deepEqual(normal.subs, ['プラネタリアン', 'Planetarian']);

  const broken = core.splitTitle('单语未分隔标题');
  assert.equal(broken.zh, '单语未分隔标题');
  assert.deepEqual(broken.subs, []);
  assert.equal(broken.raw, '单语未分隔标题');

  assert.equal(core.displayVal(''), '—');
  assert.equal(core.displayVal(null), '—');
  assert.equal(core.displayVal('  '), '—');
});

test('搜索三语标题、厂商、标签与编号', () => {
  const emptyUser = makeUserState();

  // 中文标题
  const zhHits = items.filter((it) => core.matchesCriteria(it, null, makeCriteria({ query: '星之梦' }), emptyUser));
  assert.deepEqual(zhHits.map((x) => x['编号']), ['005']);

  // 日文标题
  const jaHits = items.filter((it) => core.matchesCriteria(it, null, makeCriteria({ query: 'カノン' }), emptyUser));
  assert.deepEqual(jaHits.map((x) => x['编号']), ['001']);

  // 英文标题（大小写不敏感）
  const enHits = items.filter((it) => core.matchesCriteria(it, null, makeCriteria({ query: 'steins;gate' }), emptyUser));
  assert.deepEqual(enHits.map((x) => x['编号']), ['036', '037']);

  // 原作厂商
  const vendorHits = items.filter((it) => core.matchesCriteria(it, null, makeCriteria({ query: 'Key' }), emptyUser));
  assert.equal(vendorHits.length, 10);

  // 标签
  const tagHits = items.filter((it) => core.matchesCriteria(it, null, makeCriteria({ query: '泣系' }), emptyUser));
  assert.deepEqual(tagHits.map((x) => x['编号']), ['001', '002', '003', '004', '005', '008', '127', '135']);

  // 编号
  const idHits = items.filter((it) => core.matchesCriteria(it, null, makeCriteria({ query: '145' }), emptyUser));
  assert.deepEqual(idHits.map((x) => x['编号']), ['145']);
});

test('多维度叠加筛选（年代 + 标签 + 附录/厂商 + 个人收藏状态）与清空恢复', () => {
  const user = makeUserState(['001', '003', '116'], { '001': '看过', '003': '在看', '116': '想看' });

  // 2000s + 泣系
  const c1 = makeCriteria({ decade: '2000s', tag: '泣系' });
  const r1 = items.filter((it) => core.matchesCriteria(it, null, c1, user));
  assert.deepEqual(r1.map((x) => x['编号']), ['001', '002', '003', '127', '135']);

  // 再叠加 favOnly + watchStatus='看过'
  const c2 = makeCriteria({ decade: '2000s', tag: '泣系', favOnly: true, watchStatus: '看过' });
  const r2 = items.filter((it) => core.matchesCriteria(it, null, c2, user));
  assert.deepEqual(r2.map((x) => x['编号']), ['001']);

  // 仅附录 + 厂商 HOOKSOFT
  const c3 = makeCriteria({ appendix: 'appendix', vendor: 'HOOKSOFT' });
  const r3 = items.filter((it) => core.matchesCriteria(it, null, c3, user));
  assert.deepEqual(r3.map((x) => x['编号']), ['115', '116']);

  // 清空筛选恢复 146 条
  const rAll = items.filter((it) => core.matchesCriteria(it, null, makeCriteria(), user));
  assert.equal(rAll.length, 146);
});

test('排序含异常/非纯数字年份时稳定将无法解析年份排至末尾且不报错', () => {
  const synthetic = core.hydrateItems([
    {
      编号: '901',
      '作品（中/日/英）': 'A／A／A',
      原作厂商: 'V',
      原作首发: '—',
      动画首播: '—',
      动画形式: 'TV',
      集数: '12',
      原作类型: 'VN',
      主要标签: '校园',
      剧情关系: '同剧情',
      备注: '',
      章节: '01',
    },
    {
      编号: '902',
      '作品（中/日/英）': 'B／B／B',
      原作厂商: 'V',
      原作首发: '2010年',
      动画首播: '2012-2013',
      动画形式: 'TV',
      集数: '12',
      原作类型: 'VN',
      主要标签: '校园',
      剧情关系: '同剧情',
      备注: '',
      章节: '01',
    },
    {
      编号: '903',
      '作品（中/日/英）': 'C／C／C',
      原作厂商: 'V',
      原作首发: '待定',
      动画首播: '',
      动画形式: 'TV',
      集数: '12',
      原作类型: 'VN',
      主要标签: '校园',
      剧情关系: '同剧情',
      备注: '',
      章节: '01',
    },
    {
      编号: '904',
      '作品（中/日/英）': 'D／D／D',
      原作厂商: 'V',
      原作首发: '2005',
      动画首播: '2008',
      动画形式: 'TV',
      集数: '12',
      原作类型: 'VN',
      主要标签: '校园',
      剧情关系: '同剧情',
      备注: '',
      章节: '01',
    },
  ]);

  // 动画首播升序：2008 (904) -> 2012 (902) -> 无法解析 901, 903 在末尾
  const animeAsc = core.sortItems(synthetic, 'anime-asc').map((x) => x['编号']);
  assert.deepEqual(animeAsc, ['904', '902', '901', '903']);

  // 动画首播降序：2012 (902) -> 2008 (904) -> 无法解析 901, 903 仍在末尾
  const animeDesc = core.sortItems(synthetic, 'anime-desc').map((x) => x['编号']);
  assert.deepEqual(animeDesc, ['902', '904', '901', '903']);

  // 原作首发升序/降序
  assert.deepEqual(core.sortItems(synthetic, 'orig-asc').map((x) => x['编号']), ['904', '902', '901', '903']);
  assert.deepEqual(core.sortItems(synthetic, 'orig-desc').map((x) => x['编号']), ['902', '904', '901', '903']);

  // 真实 146 条数据包含 13 条无动画年份记录，排序后它们应全部集中在末尾
  const realAnimeAsc = core.sortItems(items, 'anime-asc');
  const realAnimeDesc = core.sortItems(items, 'anime-desc');
  assert.equal(realAnimeAsc.length, 146);
  assert.equal(realAnimeDesc.length, 146);
  assert.ok(realAnimeAsc.slice(133).every((x) => x._animeYear === null));
  assert.ok(realAnimeDesc.slice(133).every((x) => x._animeYear === null));
});

test('收藏与观看状态导出、导入恢复及异常输入过滤', () => {
  const validIds = new Set(items.map((x) => x['编号']));
  const originalUser = makeUserState(['008', '001'], { '001': '看过', '008': '想看', '040': '在看' });

  const exported = core.buildExportPayload(originalUser);
  assert.equal(exported.version, 2);
  assert.deepEqual(exported.favorites, ['001', '008']);
  assert.deepEqual(exported.statuses, { '001': '看过', '008': '想看', '040': '在看' });

  // 兼容导入 v1 格式备份
  const v1Backup = JSON.stringify({ version: 1, favorites: ['001'], statuses: { '001': '看过' } });
  const restoredV1 = core.parseImportPayload(v1Backup, validIds);
  assert.deepEqual(Array.from(restoredV1.favorites), ['001']);
  assert.deepEqual(restoredV1.statuses, { '001': '看过' });

  // 导入还原
  const restored = core.parseImportPayload(JSON.stringify(exported), validIds);
  assert.deepEqual(Array.from(restored.favorites).sort(), ['001', '008']);
  assert.deepEqual(restored.statuses, { '001': '看过', '008': '想看', '040': '在看' });

  // 自动过滤不存在的编号与非法状态值
  const dirtyPayload = JSON.stringify({
    favorites: ['001', '999', 'invalid'],
    statuses: { '001': '看过', '002': '已弃番', '999': '想看' },
  });
  const sanitized = core.parseImportPayload(dirtyPayload, validIds);
  assert.deepEqual(Array.from(sanitized.favorites), ['001']);
  assert.deepEqual(sanitized.statuses, { '001': '看过' });

  // 损坏或非备份结构应抛出明确错误
  assert.throws(() => core.parseImportPayload('{bad json', validIds));
  assert.throws(() => core.parseImportPayload('{"hello":"world"}', validIds), /格式无效/);
});

test('详情上下条导航按当前筛选结果顺序切换并处理首尾边界', () => {
  const filteredPool = items.filter((it) => ['001', '003', '008'].includes(it['编号']));
  const navFirst = core.getAdjacentDetail('001', filteredPool);
  assert.equal(navFirst.index, 0);
  assert.equal(navFirst.prev, null);
  assert.equal(navFirst.next['编号'], '003');

  const navMid = core.getAdjacentDetail('003', filteredPool);
  assert.equal(navMid.index, 1);
  assert.equal(navMid.prev['编号'], '001');
  assert.equal(navMid.next['编号'], '008');

  const navLast = core.getAdjacentDetail('008', filteredPool);
  assert.equal(navLast.index, 2);
  assert.equal(navLast.prev['编号'], '003');
  assert.equal(navLast.next, null);
});

test('时间线分组按动画首播年份升序排列、附录置底且支持单厂商时间线', () => {
  const { groups, flat } = core.buildTimelineGroups(items);
  assert.equal(flat.length, 146);

  // 最后一个分组必须为附录且包含 10 条
  const lastGroup = groups[groups.length - 1];
  assert.equal(lastGroup.isAppendix, true);
  assert.equal(lastGroup.items.length, 10);
  assert.deepEqual(
    lastGroup.items.map((x) => x['编号']),
    ['040', '114', '115', '116', '117', '118', '119', '121', '122', '124'],
  );

  // 纯年份分组严格递增（1994 -> ... -> 2026）
  const yearKeys = groups.filter((g) => !g.isAppendix && g.key !== 'undated').map((g) => Number(g.key));
  assert.equal(yearKeys[0], 1994);
  assert.equal(yearKeys[yearKeys.length - 1], 2026);
  for (let i = 1; i < yearKeys.length; i += 1) {
    assert.ok(yearKeys[i] > yearKeys[i - 1]);
  }

  // 单厂商时间线（以 Circus 为例：2003, 2005, 2007, 2008, 2013）
  const circusItems = items.filter((it) => it['原作厂商'] === 'Circus');
  const circusTl = core.buildTimelineGroups(circusItems);
  assert.deepEqual(
    circusTl.groups.map((g) => g.key),
    ['2003', '2005', '2007', '2008', '2013'],
  );
  assert.deepEqual(
    circusTl.flat.map((x) => x['编号']),
    ['009', '010', '011', '012', '013'],
  );
});

test('v2 个性化推荐打分、冷启动降级与换一批分页', () => {
  const validUser = makeUserState(['001', '002', '003'], { '001': '看过', '002': '看过', '003': '在看' });
  const rec = core.buildRecommendations(items, validUser, { offset: 0, limit: 6 });
  assert.equal(rec.mode, 'personalized');
  assert.equal(rec.items.length, 6);
  // 已收藏或已标记的作品绝不能出现在推荐列表中
  for (const r of rec.items) {
    assert.ok(!validUser.favorites.has(r.item['编号']));
    assert.ok(!validUser.statuses[r.item['编号']]);
    assert.ok(r.reason.length > 0);
  }
  // 应优先推荐 Key 社或泣系高匹配作品（如 004 Little Busters! / 005 星之梦 / 008 Summer Pockets）
  const topIds = rec.items.map((r) => r.item['编号']);
  assert.ok(topIds.includes('004') || topIds.includes('005') || topIds.includes('008'));

  // 换一批应翻页返回不同序列
  const recPage2 = core.buildRecommendations(items, validUser, { offset: 6, limit: 6 });
  assert.equal(recPage2.items.length, 6);
  assert.notDeepEqual(
    rec.items.map((x) => x.item['编号']),
    recPage2.items.map((x) => x.item['编号']),
  );

  // 冷启动降级（无任何收藏或状态）
  const cold = core.buildRecommendations(items, makeUserState(), { offset: 0, limit: 6 });
  assert.equal(cold.mode, 'popular');
  assert.equal(cold.items.length, 6);
  assert.ok(cold.items[0].reason.includes('热门标签精选'));
});

test('v2 详情深链与视图 URL 解析及序列化', () => {
  const parsedDetail = core.parseUrlState('?id=1&tag=%E6%B3%A3%E7%B3%BB&view=timeline');
  assert.equal(parsedDetail.id, '001');
  assert.equal(parsedDetail.tag, '泣系');
  assert.equal(parsedDetail.view, 'timeline');

  const parsedVendor = core.parseUrlState('?tab=vendor&vendor=August');
  assert.equal(parsedVendor.tab, 'vendor');
  assert.equal(parsedVendor.vendor, 'August');

  const qs = core.buildUrlQuery({
    query: '',
    chapter: '',
    vendor: '',
    vendorSpotlight: 'August',
    format: '',
    type: '',
    tag: '',
    decade: '',
    appendix: '',
    favOnly: false,
    watchStatus: '',
    sort: 'id-asc',
    view: 'card',
    tab: 'vendor',
    activeDetailId: '055',
  });
  assert.equal(qs, 'vendor=August&tab=vendor&id=055');
});

test('v2 旧版 localStorage 收藏数据无损兼容与自动迁移', () => {
  function makeMockStorage(initial) {
    const map = new Map(Object.entries(initial));
    return {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      _raw: map,
    };
  }

  const validIds = new Set(items.map((it) => it['编号']));

  // 场景 A：v1 键名 + version: 1 + 数字编号格式混杂
  const s1 = makeMockStorage({
    [core.USER_STATE_KEY]: JSON.stringify({
      version: 1,
      favorites: ['001', 3],
      statuses: { 1: '看过', '008': '想看', '040': '无效状态' },
    }),
  });
  const m1 = core.loadAndMigrateUserState(s1, validIds);
  assert.equal(m1.migrated, true);
  assert.deepEqual(Array.from(m1.favorites).sort(), ['001', '003']);
  assert.deepEqual(m1.statuses, { '001': '看过', '008': '想看' });
  const upgraded = JSON.parse(s1.getItem(core.USER_STATE_KEY));
  assert.equal(upgraded.version, 2);

  // 场景 B：更早的分离式 legacy keys（galgame_favorites + galgame_statuses）
  const s2 = makeMockStorage({
    galgame_favorites: JSON.stringify({ '002': true, 5: true, 999: true }),
    galgame_statuses: JSON.stringify({ 2: '在看' }),
  });
  const m2 = core.loadAndMigrateUserState(s2, validIds);
  assert.equal(m2.migrated, true);
  assert.deepEqual(Array.from(m2.favorites).sort(), ['002', '005']);
  assert.deepEqual(m2.statuses, { '002': '在看' });
});

test('v2 厂商专题统计、拼写容错搜索、外链生成与收藏报告', () => {
  // 厂商专题统计
  const keyProfile = core.buildVendorProfile("Key（Visual Art's）", items);
  assert.equal(keyProfile.total, 9);
  assert.equal(keyProfile.mainCount, 9);
  assert.equal(keyProfile.appendixCount, 0);
  assert.equal(keyProfile.origSpan, '1999–2018');
  assert.equal(keyProfile.animeSpan, '2002–2025');

  // 拼写容错搜索：精确命中优先，拼写错误自动容错
  const exactRes = core.filterItemsWithFuzzy(items, { query: 'Kanon' }, makeUserState());
  assert.equal(exactRes.isFuzzyFallback, false);
  assert.deepEqual(exactRes.items.map((x) => x['编号']), ['001']);

  const typoRes = core.filterItemsWithFuzzy(items, { query: 'Kanom' }, makeUserState());
  assert.equal(typoRes.isFuzzyFallback, true);
  assert.ok(typoRes.items.some((x) => x['编号'] === '001'));

  // 外部检索链接编码
  const kanon = items.find((x) => x['编号'] === '001');
  const links = core.buildExternalSearchLinks(kanon);
  assert.equal(links.vndb, 'https://vndb.org/v?q=Kanon');
  assert.equal(links.bangumi, 'https://bgm.tv/subject_search/%E3%82%AB%E3%83%8E%E3%83%B3?cat=all');
  assert.equal(links.anidb, 'https://anidb.net/perl-bin/animedb.pl?show=animelist&adb.search=Kanon&do.search=search');

  // 收藏报告统计
  const report = core.buildCollectionReport(items, makeUserState(['001', '002'], { '001': '看过', '003': '在看' }));
  assert.equal(report.total, 146);
  assert.equal(report.favCount, 2);
  assert.equal(report.markedCount, 3);
  assert.equal(report.statusCounts['看过'], 1);
  assert.equal(report.statusCounts['在看'], 1);
  assert.equal(report.topVendors[0][0], "Key（Visual Art's）");
  assert.equal(report.topVendors[0][1], 3);
});

test('v3 covers.json 结构完整性与合法性校验', () => {
  const coversPath = path.resolve(__dirname, '..', 'covers.json');
  assert.ok(fs.existsSync(coversPath), 'covers.json 必须存在');
  const covers = JSON.parse(fs.readFileSync(coversPath, 'utf-8'));
  assert.ok(Array.isArray(covers), 'covers.json 根节点必须是数组');
  assert.equal(covers.length, 146, 'covers.json 必须包含 146 条记录');

  const expectedKeys = ['编号', 'cover_url', 'source', 'source_id', 'source_page_url', 'sexual', 'confidence'];
  const seenIds = new Set();
  const itemById = new Map(items.map((it) => [it['编号'], it]));

  let matchedCount = 0;
  for (const row of covers) {
    for (const k of expectedKeys) {
      assert.ok(Object.prototype.hasOwnProperty.call(row, k), `记录 ${row['编号']} 缺少字段 ${k}`);
    }
    assert.ok(itemById.has(row['编号']), `未知编号 ${row['编号']}`);
    assert.ok(!seenIds.has(row['编号']), `重复编号 ${row['编号']}`);
    seenIds.add(row['编号']);

    assert.equal(typeof row.confidence, 'number');
    if (row.cover_url !== null) {
      matchedCount += 1;
      assert.ok(/^https:\/\//.test(row.cover_url), `无效封面 URL: ${row.cover_url}`);
      assert.ok(row.source === 'bangumi' || row.source === 'vndb', `未知来源: ${row.source}`);
      assert.ok(row.source_id, `缺少 source_id: ${row['编号']}`);
      assert.ok(/^https:\/\//.test(row.source_page_url), `无效来源页 URL: ${row.source_page_url}`);
      assert.ok(row.confidence >= 55, `已匹配条目置信度过低: ${row['编号']} -> ${row.confidence}`);
      const item = itemById.get(row['编号']);
      if (item._isAppendix) {
        assert.equal(row.source, 'vndb', `附录条目 ${row['编号']} 应使用 VNDB`);
      }
    } else {
      assert.equal(row.source, null);
      assert.equal(row.source_id, null);
      assert.equal(row.source_page_url, null);
    }
  }
  assert.equal(seenIds.size, 146);
  assert.ok(matchedCount >= 131, `匹配覆盖率过低: ${matchedCount}/146`);
});

test('v3 封面附加与无封面回退逻辑', () => {
  const cloned = core.hydrateItems(rawData);
  // 缺失/空 coversList 回退为 null
  core.attachCovers(cloned, null);
  assert.equal(cloned[0]._cover, null);

  // 部分匹配与空封面字段
  core.attachCovers(cloned, [
    {
      编号: '001',
      cover_url: 'https://lain.bgm.tv/pic/cover/c/example.jpg',
      source: 'bangumi',
      source_id: 1077,
      source_page_url: 'https://bgm.tv/subject/1077',
      sexual: null,
      confidence: 100,
    },
    {
      编号: '049',
      cover_url: null,
      source: null,
      source_id: null,
      source_page_url: null,
      sexual: null,
      confidence: 27,
    },
  ]);

  const kanon = cloned.find((x) => x['编号'] === '001');
  const kara = cloned.find((x) => x['编号'] === '049');
  const air = cloned.find((x) => x['编号'] === '002');
  assert.equal(kanon._cover.source, 'bangumi');
  assert.equal(kara._cover, null, 'cover_url 为 null 时应回退占位图');
  assert.equal(air._cover, null, '未包含在 covers 中的条目应回退占位图');
});

test('v3 成人向封面检测、全局开关与单条解锁逻辑', () => {
  const cloned = core.hydrateItems(rawData);
  core.attachCovers(cloned, [
    { 编号: '001', cover_url: 'https://example.com/1.jpg', source: 'bangumi', source_id: 1, source_page_url: 'https://bgm.tv/subject/1', sexual: null, confidence: 100 },
    { 编号: '105', cover_url: 'https://example.com/105.jpg', source: 'vndb', source_id: 'v9', source_page_url: 'https://vndb.org/v9', sexual: 2, confidence: 88 },
    { 编号: '107', cover_url: 'https://example.com/107.jpg', source: 'bangumi', source_id: 37994, source_page_url: 'https://bgm.tv/subject/37994', sexual: null, confidence: 90 },
    { 编号: '124', cover_url: 'https://example.com/124.jpg', source: 'vndb', source_id: 'v2087', source_page_url: 'https://vndb.org/v2087', sexual: 0.15, confidence: 100 },
    { 编号: '144', cover_url: null, source: null, source_id: null, source_page_url: null, sexual: null, confidence: 35 },
  ]);

  const kanon = cloned.find((x) => x['编号'] === '001');
  const bibleBlack = cloned.find((x) => x['编号'] === '105'); // Ch.16 + sexual=2
  const yakin = cloned.find((x) => x['编号'] === '107'); // Ch.16 + bangumi (sexual=null)
  const cafe = cloned.find((x) => x['编号'] === '124'); // Appendix + sexual=0.15
  const rance = cloned.find((x) => x['编号'] === '144'); // Ch.16 但无封面

  assert.equal(core.isNsfwCover(kanon), false);
  assert.equal(core.isNsfwCover(bibleBlack), true);
  assert.equal(core.isNsfwCover(yakin), true, '第 16 章来源即使 Bangumi sexual=null 也应视为成人向');
  assert.equal(core.isNsfwCover(cafe), false, 'VNDB sexual < 1 且非第 16 章不应误判');

  assert.equal(core.shouldBlurCover(kanon, true, new Set()), false);
  assert.equal(core.shouldBlurCover(bibleBlack, true, new Set()), true);
  assert.equal(core.shouldBlurCover(yakin, true, new Set()), true);
  assert.equal(core.shouldBlurCover(rance, true, new Set()), false, '无封面时不加遮罩，直接走占位图');

  // 单条解锁只影响该条目
  const revealed = new Set(['105']);
  assert.equal(core.shouldBlurCover(bibleBlack, true, revealed), false);
  assert.equal(core.shouldBlurCover(yakin, true, revealed), true);

  // 关闭全局开关后全部不模糊
  assert.equal(core.shouldBlurCover(bibleBlack, false, new Set()), false);
  assert.equal(core.shouldBlurCover(yakin, false, new Set()), false);
});

test('v5 synopses.json 结构完整性、清洗合规与全覆盖校验', () => {
  const synPath = path.resolve(__dirname, '..', 'synopses.json');
  assert.ok(fs.existsSync(synPath), 'synopses.json 必须存在');
  const synopses = JSON.parse(fs.readFileSync(synPath, 'utf-8'));
  assert.ok(Array.isArray(synopses), 'synopses.json 根节点必须是数组');
  assert.equal(synopses.length, 146, 'synopses.json 必须包含 146 条记录');

  const expectedKeys = ['id', 'synopsis', 'source', 'source_id', 'source_url', 'lang'];
  const seen = new Set();
  const validIds = new Set(items.map((it) => it['编号']));

  for (const row of synopses) {
    for (const k of expectedKeys) {
      assert.ok(Object.prototype.hasOwnProperty.call(row, k), `简介记录 ${row.id} 缺少字段 ${k}`);
    }
    assert.ok(validIds.has(row.id), `未知编号 ${row.id}`);
    assert.ok(!seen.has(row.id), `重复编号 ${row.id}`);
    seen.add(row.id);

    if (row.synopsis !== null) {
      assert.equal(typeof row.synopsis, 'string');
      assert.ok(row.synopsis.trim().length > 0);
      assert.ok(row.synopsis.length <= 360, `简介过长未合理截断: ${row.id} (${row.synopsis.length})`);
      assert.ok(!/<\/?[a-z]+>/i.test(row.synopsis), `残留 HTML 标签: ${row.id}`);
      assert.ok(!/\[\/?(?:url|spoiler|b|i|quote)\]/i.test(row.synopsis), `残留 BBCode: ${row.id}`);
      assert.ok(row.source === 'bangumi' || row.source === 'vndb', `未知简介来源: ${row.source}`);
      assert.ok(row.lang === 'zh' || row.lang === 'en', `未知语言标识: ${row.lang}`);
      assert.ok(/^https:\/\//.test(row.source_url), `无效来源链接: ${row.source_url}`);
    }
  }
  assert.equal(seen.size, 146);
});

test('v5 剧情简介挂载与搜索索引联动', () => {
  const cloned = core.hydrateItems(rawData);
  core.attachSynopses(cloned, null);
  assert.equal(cloned[0]._synopsis, null);

  core.attachSynopses(cloned, [
    {
      id: '041',
      synopsis: '围绕七位魔术师与英灵争夺万能许愿机“圣杯”的故事。',
      source: 'bangumi',
      source_id: '290',
      source_url: 'https://bgm.tv/subject/290',
      lang: 'zh',
    },
    {
      id: '114',
      synopsis: 'Kadokura Kou investigates Gray Christmas inside a virtual battlefield.',
      source: 'vndb',
      source_id: 'v1913',
      source_url: 'https://vndb.org/v1913',
      lang: 'en',
    },
  ]);

  const fate = cloned.find((x) => x['编号'] === '041');
  const baldr = cloned.find((x) => x['编号'] === '114');
  const air = cloned.find((x) => x['编号'] === '002');
  assert.equal(fate._synopsis.source, 'bangumi');
  assert.equal(air._synopsis, null);

  // 搜索简介中的关键词能命中对应作品
  const hitZh = core.filterItemsWithFuzzy(cloned, makeCriteria({ query: '英灵争夺万能许愿机' }), {
    favorites: new Set(),
    statuses: {},
  });
  assert.deepEqual(hitZh.items.map((x) => x['编号']), ['041']);

  const hitEn = core.filterItemsWithFuzzy(cloned, makeCriteria({ query: 'Gray Christmas' }), {
    favorites: new Set(),
    statuses: {},
  });
  assert.ok(hitEn.items.some((x) => x['编号'] === '114'));
});

test('v5 居中详情浮层、回到顶部按钮与 PWA 缓存清单配置校验', () => {
  const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf-8');
  const css = fs.readFileSync(path.resolve(__dirname, '..', 'styles.css'), 'utf-8');
  const sw = fs.readFileSync(path.resolve(__dirname, '..', 'sw.js'), 'utf-8');

  assert.ok(html.includes('id="back-to-top-btn"'), 'index.html 缺少回到顶部按钮');
  assert.ok(html.includes('id="detail-synopsis-box"'), 'index.html 缺少剧情简介区块');
  assert.ok(html.includes('class="detail-hero-grid"'), 'index.html 缺少分栏详情头图容器');
  assert.ok(css.includes('transform: translate(-50%, -50%)'), 'styles.css 详情弹窗未居中');
  assert.ok(css.includes('.back-to-top-btn'), 'styles.css 缺少回到顶部样式');
  assert.ok(sw.includes('./synopses.json'), 'sw.js 未缓存 synopses.json');
  assert.ok(/galgame-catalog-v5\./.test(sw), 'sw.js 缓存版本号未升级至 v5');
});

test('v5.1 详情内嵌相似推荐、主题色标与极简画廊/自动放映融合校验', () => {
  const kanon = items.find((x) => x['编号'] === '001');
  const sim = core.getSimilarWorks(kanon, items, 4);
  assert.equal(sim.length, 4);
  assert.ok(sim.every((entry) => entry.item['编号'] !== '001'), '相似推荐不能包含自身');
  assert.ok(sim.some((entry) => entry.item['原作厂商'] === "Key（Visual Art's）"), '应优先推荐同厂作品');

  const pal = core.getCoverPalette(kanon);
  assert.equal(pal.length, 3);
  assert.ok(pal.every((hex) => /^#[0-9A-F]{6}$/.test(hex)), '色标应为 3 个十六进制颜色');

  const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf-8');
  const js = fs.readFileSync(path.resolve(__dirname, '..', 'app.js'), 'utf-8');
  assert.ok(html.includes('id="card-density-btn"'), '缺少极简纯享视图开关');
  assert.ok(html.includes('id="drawer-autoplay-btn"'), '缺少详情自动放映按钮');
  assert.ok(html.includes('id="detail-similar-box"'), '缺少详情相似推荐区块');
  assert.ok(html.includes('id="detail-palette"'), '缺少作品主题色标');
  assert.ok(js.includes("e.key.toLowerCase() === 'k'"), '缺少 Ctrl+K 快捷搜索映射');
});

test('新增条目 #146（女仆教育 / 第16章）数据、封面模糊保护与简介校验', () => {
  const covers = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'covers.json'), 'utf-8'));
  const synopses = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'synopses.json'), 'utf-8'));
  const cloned = core.hydrateItems(rawData);
  core.attachCovers(cloned, covers);
  core.attachSynopses(cloned, synopses);

  const entry146 = cloned.find((x) => x['编号'] === '146');
  assert.ok(entry146, '必须包含 #146 条目');
  assert.equal(entry146['原作厂商'], 'Purple software');
  assert.equal(entry146['章节'].startsWith('16｜'), true);
  assert.equal(entry146._cover.source_id, 'v60096');
  assert.ok(entry146._synopsis && entry146._synopsis.lang === 'zh');
  assert.equal(core.isNsfwCover(entry146), true);
  assert.equal(core.shouldBlurCover(entry146, true, new Set()), true);

  const jaHits = cloned.filter((it) => core.matchesCriteria(it, null, makeCriteria({ query: 'メイド教育' }), makeUserState()));
  assert.deepEqual(jaHits.map((x) => x['编号']), ['146']);

  const purpleProfile = core.buildVendorProfile('Purple software', cloned);
  assert.equal(purpleProfile.total, 2);
  assert.deepEqual(purpleProfile.works.map((x) => x['编号']), ['070', '146']);

  const sim146 = core.getSimilarWorks(entry146, cloned, 4);
  assert.equal(sim146.length, 4);
  assert.ok(sim146.every((entry) => entry.item['编号'] !== '146'));
});
