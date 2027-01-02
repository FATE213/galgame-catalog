#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DATA_PATH = path.resolve(__dirname, '..', 'galgame-catalog-data.json');

const EXPECTED_FIELDS = [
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

const CANONICAL_RELATIONS = new Set(['同剧情', '原创剧情', '分线改编', '仅衍生', '—']);
// 经人工核验的跨媒介逆向条目（如先有同 IP 漫画改编动画，后发售合作 Galgame）
const REVERSE_MEDIA_IDS = new Set(['146']);

function main() {
  const rawText = fs.readFileSync(DATA_PATH, 'utf-8');
  const data = JSON.parse(rawText);

  const errors = [];
  const warnings = [];

  // 1. Total count check
  if (!Array.isArray(data)) {
    console.error('ERROR: 根节点不是数组');
    process.exit(1);
  }
  if (data.length !== 146) {
    errors.push(`总条数异常：期望 146 条，实际 ${data.length} 条`);
  }

  // 2. ID 001-146 check (missing / duplicate / format)
  const idCount = new Map();
  for (let i = 0; i < data.length; i += 1) {
    const id = String(data[i]['编号'] ?? '');
    idCount.set(id, (idCount.get(id) || 0) + 1);
  }
  const duplicates = [];
  for (const [id, cnt] of idCount.entries()) {
    if (cnt > 1) duplicates.push(`${id} (×${cnt})`);
  }
  if (duplicates.length > 0) {
    errors.push(`存在重复编号：${duplicates.join(', ')}`);
  }

  const missingIds = [];
  const extraIds = [];
  const expectedSet = new Set();
  for (let n = 1; n <= 146; n += 1) {
    const s = String(n).padStart(3, '0');
    expectedSet.add(s);
    if (!idCount.has(s)) missingIds.push(s);
  }
  for (const id of idCount.keys()) {
    if (!expectedSet.has(id)) extraIds.push(id);
  }
  if (missingIds.length > 0) {
    errors.push(`缺失编号：${missingIds.join(', ')}`);
  }
  if (extraIds.length > 0) {
    errors.push(`超出 001–146 范围的编号：${extraIds.join(', ')}`);
  }

  // 3. Field completeness, empty strings, year formats, tag delimiters, consistency
  const emptyRemarks = [];
  const nonThreeTitle = [];
  const badTagDelimiters = [];
  const badFormatDelimiters = [];
  const badOrigYears = [];
  const badAnimeYears = [];
  const yearOrderIssues = [];
  const nonCanonicalRelations = [];
  const vendorVariants = new Map();
  const typeVariants = new Map();
  const appendixItems = [];

  for (let idx = 0; idx < data.length; idx += 1) {
    const item = data[idx];
    const id = item['编号'] || `#index-${idx}`;
    const keys = Object.keys(item);
    const missingFields = EXPECTED_FIELDS.filter((k) => !keys.includes(k));
    const extraFields = keys.filter((k) => !EXPECTED_FIELDS.includes(k));
    if (missingFields.length > 0) {
      errors.push(`[${id}] 缺少字段：${missingFields.join(', ')}`);
    }
    if (extraFields.length > 0) {
      warnings.push(`[${id}] 存在额外字段：${extraFields.join(', ')}`);
    }

    // Empty string check across fields
    for (const f of EXPECTED_FIELDS) {
      const v = item[f];
      if (v === undefined || v === null) {
        errors.push(`[${id}] 字段 "${f}" 为 null/undefined`);
      } else if (String(v).trim() === '') {
        if (f === '备注') {
          emptyRemarks.push(id);
        } else {
          errors.push(`[${id}] 关键字段 "${f}" 为空字符串`);
        }
      }
    }

    // Title check: 3-part split by full-width ／
    const titleStr = String(item['作品（中/日/英）'] || '');
    const titleParts = titleStr.split('／');
    if (titleParts.length !== 3 || titleParts.some((p) => p.trim() === '')) {
      nonThreeTitle.push(`${id} (${titleStr})`);
    }

    // Year check
    const origY = String(item['原作首发'] ?? '').trim();
    const animeY = String(item['动画首播'] ?? '').trim();
    const yearRegex = /^(19\d{2}|20[0-2]\d)$/;

    if (!yearRegex.test(origY)) {
      badOrigYears.push(`${id}: "${origY}"`);
    }
    if (animeY !== '—' && !yearRegex.test(animeY)) {
      badAnimeYears.push(`${id}: "${animeY}"`);
    }
    if (yearRegex.test(origY) && yearRegex.test(animeY) && Number(animeY) < Number(origY) && !REVERSE_MEDIA_IDS.has(id)) {
      yearOrderIssues.push(`${id}: 原作=${origY} > 动画=${animeY}`);
    }

    // Tag delimiter check (should use single '/' without spaces, 、, ，, or trailing '/')
    const tags = String(item['主要标签'] ?? '');
    if (tags !== '—') {
      if (/[、，,;；\s]/.test(tags) || tags.startsWith('/') || tags.endsWith('/') || tags.includes('//')) {
        badTagDelimiters.push(`${id}: "${tags}"`);
      }
      const tagTokens = tags.split('/');
      const uniq = new Set(tagTokens);
      if (uniq.size !== tagTokens.length) {
        warnings.push(`[${id}] 主要标签存在重复项："${tags}"`);
      }
    }

    // Animation format delimiter check
    const fmt = String(item['动画形式'] ?? '');
    if (fmt !== '—' && (fmt.includes('／') || fmt.includes('、') || fmt.startsWith('/') || fmt.endsWith('/'))) {
      badFormatDelimiters.push(`${id}: "${fmt}"`);
    }

    // Plot relation check
    const rel = String(item['剧情关系'] ?? '').trim();
    if (!CANONICAL_RELATIONS.has(rel)) {
      nonCanonicalRelations.push(`${id}: "${rel}"`);
    }

    // Track normalization variants (fullwidth vs halfwidth parens or spaces)
    const vendor = String(item['原作厂商'] ?? '').trim();
    const vNorm = vendor.replace(/[（）()\s]/g, '').toLowerCase();
    if (!vendorVariants.has(vNorm)) vendorVariants.set(vNorm, new Set());
    vendorVariants.get(vNorm).add(vendor);

    const oType = String(item['原作类型'] ?? '').trim();
    const tNorm = oType.replace(/\s+/g, '').toLowerCase();
    if (!typeVariants.has(tNorm)) typeVariants.set(tNorm, new Set());
    typeVariants.get(tNorm).add(oType);

    if (String(item['章节'] ?? '').includes('附录')) {
      appendixItems.push(id);
    }
  }

  if (nonThreeTitle.length > 0) {
    errors.push(`作品（中/日/英）非标准三段「／」分隔 (${nonThreeTitle.length} 条)：${nonThreeTitle.join('; ')}`);
  }
  if (badOrigYears.length > 0) {
    errors.push(`原作首发年份格式异常 (${badOrigYears.length} 条)：${badOrigYears.join(', ')}`);
  }
  if (badAnimeYears.length > 0) {
    errors.push(`动画首播年份格式异常 (${badAnimeYears.length} 条)：${badAnimeYears.join(', ')}`);
  }
  if (yearOrderIssues.length > 0) {
    errors.push(`动画首播早于原作首发 (${yearOrderIssues.length} 条)：${yearOrderIssues.join(', ')}`);
  }
  if (badTagDelimiters.length > 0) {
    warnings.push(`主要标签分隔符不规范 (${badTagDelimiters.length} 条)：${badTagDelimiters.join('; ')}`);
  }
  if (badFormatDelimiters.length > 0) {
    warnings.push(`动画形式分隔符不规范 (${badFormatDelimiters.length} 条)：${badFormatDelimiters.join('; ')}`);
  }
  if (nonCanonicalRelations.length > 0) {
    warnings.push(`剧情关系存在非标准枚举值 (${nonCanonicalRelations.length} 条)：${nonCanonicalRelations.join(', ')}`);
  }

  const vendorDiffs = [];
  for (const set of vendorVariants.values()) {
    if (set.size > 1) vendorDiffs.push(Array.from(set).join(' vs '));
  }
  if (vendorDiffs.length > 0) {
    warnings.push(`原作厂商全角/半角或空格书写不统一 (${vendorDiffs.length} 组)：${vendorDiffs.join(' | ')}`);
  }

  const typeDiffs = [];
  for (const set of typeVariants.values()) {
    if (set.size > 1) typeDiffs.push(Array.from(set).join(' vs '));
  }
  if (typeDiffs.length > 0) {
    warnings.push(`原作类型空格书写不统一 (${typeDiffs.length} 组)：${typeDiffs.join(' | ')}`);
  }

  if (emptyRemarks.length > 0) {
    warnings.push(`备注字段为空字符串 "" 而非 "—" (${emptyRemarks.length} 条)：${emptyRemarks.join(', ')}`);
  }

  const report = {
    dataPath: DATA_PATH,
    totalRecords: data.length,
    mainRecords: data.length - appendixItems.length,
    appendixRecords: appendixItems.length,
    uniqueIds: idCount.size,
    hardErrors: errors,
    warnings,
    passedCoreChecks: errors.length === 0,
  };

  console.log(JSON.stringify(report, null, 2));
  process.exit(errors.length > 0 ? 1 : 0);
}

main();
