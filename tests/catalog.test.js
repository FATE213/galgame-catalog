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

  // 清空筛选恢复 145 条
  const rAll = items.filter((it) => core.matchesCriteria(it, null, makeCriteria(), user));
  assert.equal(rAll.length, 145);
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

  // 真实 145 条数据包含 13 条无动画年份记录，排序后它们应全部集中在末尾
  const realAnimeAsc = core.sortItems(items, 'anime-asc');
  const realAnimeDesc = core.sortItems(items, 'anime-desc');
  assert.equal(realAnimeAsc.length, 145);
  assert.equal(realAnimeDesc.length, 145);
  assert.ok(realAnimeAsc.slice(132).every((x) => x._animeYear === null));
  assert.ok(realAnimeDesc.slice(132).every((x) => x._animeYear === null));
});

test('收藏与观看状态导出、导入恢复及异常输入过滤', () => {
  const validIds = new Set(items.map((x) => x['编号']));
  const originalUser = makeUserState(['008', '001'], { '001': '看过', '008': '想看', '040': '在看' });

  const exported = core.buildExportPayload(originalUser);
  assert.equal(exported.version, 1);
  assert.deepEqual(exported.favorites, ['001', '008']);
  assert.deepEqual(exported.statuses, { '001': '看过', '008': '想看', '040': '在看' });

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
  assert.equal(flat.length, 145);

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
