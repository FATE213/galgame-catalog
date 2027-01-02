#!/usr/bin/env node
'use strict';

import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_PATH = path.join(ROOT_DIR, 'galgame-catalog-data.json');
const COVERS_PATH = path.join(ROOT_DIR, 'covers.json');
const REPORT_PATH = path.join(ROOT_DIR, 'cover-audit-report.md');
const CACHE_PATH = path.join(__dirname, '.cover-cache.json');
const OVERRIDES_PATH = path.join(__dirname, 'cover-overrides.json');

const USER_AGENT = 'FATE213/galgame-catalog/3.0 (https://github.com/FATE213/galgame-catalog)';
const REQUEST_DELAY_MS = 180;
const MIN_CONFIDENCE = 58;
const EARLY_STOP_SCORE = 75;

const args = new Set(process.argv.slice(2));
const REFRESH_CACHE = args.has('--refresh');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function getProxyUrl() {
  return process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || '';
}

// Zero-dependency HTTPS POST JSON helper supporting native fetch (with NODE_USE_ENV_PROXY) or CONNECT tunnel with strict hard timeout
async function postJson(targetUrl, bodyObj, extraHeaders = {}) {
  const payload = JSON.stringify(bodyObj);
  const headers = {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
    'User-Agent': USER_AGENT,
    ...extraHeaders,
  };
  const proxyStr = getProxyUrl();

  if (!proxyStr || process.env.NODE_USE_ENV_PROXY === '1') {
    const res = await fetch(targetUrl, {
      method: 'POST',
      headers,
      body: payload,
      signal: AbortSignal.timeout(8000),
    });
    const text = await res.text();
    return { status: res.status, text };
  }

  const url = new URL(targetUrl);
  const proxyUrl = new URL(proxyStr);
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      if (err) reject(err);
      else resolve(val);
    };
    const hardTimer = setTimeout(() => {
      try { connectReq.destroy(); } catch (_) {}
      done(new Error('Hard timeout 12s'));
    }, 12000);

    const connectReq = http.request({
      host: proxyUrl.hostname,
      port: Number(proxyUrl.port) || 8080,
      method: 'CONNECT',
      path: `${url.hostname}:${url.port || 443}`,
    });
    connectReq.on('error', (e) => done(e));
    connectReq.on('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        done(new Error(`Proxy CONNECT failed: ${res.statusCode}`));
        return;
      }
      const tlsSocket = tls.connect({ socket, servername: url.hostname });
      tlsSocket.setTimeout(12000, () => {
        tlsSocket.destroy();
        done(new Error('TLS socket timeout'));
      });
      const req = https.request(
        {
          hostname: url.hostname,
          port: url.port || 443,
          path: url.pathname + url.search,
          method: 'POST',
          headers: { ...headers, 'Content-Length': Buffer.byteLength(payload) },
          createConnection: () => tlsSocket,
        },
        (httpsRes) => {
          const chunks = [];
          httpsRes.on('data', (c) => chunks.push(c));
          httpsRes.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf-8');
            done(null, { status: httpsRes.statusCode || 0, text });
          });
        },
      );
      req.on('error', (e) => done(e));
      req.write(payload);
      req.end();
    });
    connectReq.end();
  });
}

async function postJsonWithRetry(url, bodyObj, cache, cacheKey) {
  if (!REFRESH_CACHE && cache[cacheKey]) {
    return cache[cacheKey];
  }
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await sleep(REQUEST_DELAY_MS + attempt * 500);
      const res = await postJson(url, bodyObj);
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`HTTP ${res.status}`);
        await sleep(1000 * (attempt + 1));
        continue;
      }
      if (res.status < 200 || res.status >= 300) {
        throw new Error(`HTTP ${res.status}: ${res.text.slice(0, 120)}`);
      }
      const json = JSON.parse(res.text);
      cache[cacheKey] = json;
      return json;
    } catch (err) {
      lastErr = err;
      console.warn(`Retry ${attempt + 1} for ${cacheKey}: ${err.message}`);
      await sleep(600 * (attempt + 1));
    }
  }
  throw lastErr || new Error('API request failed');
}

function normStr(s) {
  return String(s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\-_.;:'"!?！？：；、,，。~～・･·/／\\()（）[\]【】「」『』†☆♪]+/g, '');
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (Math.abs(m - n) > 4) return Math.abs(m - n);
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

function computeTitleScore(itemTitles, candTitles) {
  let best = 0;
  for (const rawItemT of itemTitles) {
    const it = normStr(rawItemT);
    if (!it) continue;
    for (const rawCandT of candTitles) {
      const ct = normStr(rawCandT);
      if (!ct) continue;
      if (it === ct) return 60;
      const minLen = Math.min(it.length, ct.length);
      const maxLen = Math.max(it.length, ct.length);
      if (minLen >= 3 && (ct.includes(it) || it.includes(ct))) {
        const ratio = minLen / maxLen;
        if (ratio >= 0.6) best = Math.max(best, 50);
        else if (ratio >= 0.35) best = Math.max(best, 40);
        else if (minLen >= 5) best = Math.max(best, 30);
      } else if (minLen >= 5 && Math.abs(it.length - ct.length) <= 2) {
        if (levenshtein(it, ct) <= 2) best = Math.max(best, 34);
      }
    }
  }
  return best;
}

function extractYears(str) {
  const matches = String(str || '').match(/\b(19\d{2}|20[0-2]\d)\b/g);
  return matches ? matches.map(Number) : [];
}

function extractVendorKeywords(vendor) {
  const v = String(vendor || '').trim();
  const out = new Set();
  for (const part of v.split(/[()（）/、\s]+/)) {
    const clean = part.trim().toLowerCase();
    if (clean.length >= 2) out.add(clean);
  }
  // Common Japanese/English aliases for vendor hints
  if (v.includes('枕')) out.add('makura');
  if (v.includes('戲画') || v.includes('戯画')) out.add('giga');
  if (v.includes('ブロッコリー')) out.add('broccoli');
  if (v.includes('オトメイト')) out.add('otomate');
  if (v.includes('コーエー')) out.add('koei');
  if (v.includes('ぱれっと')) out.add('palette');
  if (v.includes('みなとそふと')) out.add('minatosoft');
  if (v.includes('まどそふと')) out.add('madosoft');
  if (v.includes('ういんどみる')) out.add('windmill');
  if (v.includes('キャラメル')) out.add('caramel');
  if (v.includes('ねこねこ')) out.add('nekoneko');
  if (v.includes('すたじお緑茶')) out.add('緑茶');
  return Array.from(out);
}

function scoreBangumiCandidate(item, cand) {
  const imgUrl = cand.images?.common || cand.images?.large || '';
  if (!imgUrl) return { score: -1, year: null };

  const titleParts = String(item['作品（中/日/英）'] || '').split('／').map((s) => s.trim()).filter(Boolean);
  const titleScore = computeTitleScore(titleParts, [cand.name, cand.name_cn]);
  if (titleScore === 0) return { score: 0, year: null };

  let score = titleScore;

  // Year matching
  const candYears = extractYears(cand.date);
  const candYear = candYears[0] || null;
  const targetYear = extractYears(item['动画首播'])[0] || null;
  const remarkYears = extractYears(item['备注']);

  if (candYear && targetYear) {
    const diff = Math.abs(candYear - targetYear);
    if (diff === 0) score += 30;
    else if (diff === 1) score += 22;
    else if (remarkYears.some((ry) => Math.abs(candYear - ry) <= 1)) score += 18;
    else if (diff === 2) score += 10;
    else if (diff >= 4) score -= 28;
  } else if (candYear && remarkYears.length > 0) {
    if (remarkYears.some((ry) => Math.abs(candYear - ry) <= 1)) score += 16;
  }

  // Vendor hint in summary / tags / infobox
  const vendorKeys = extractVendorKeywords(item['原作厂商']);
  const blob = [
    cand.summary || '',
    ...(cand.tags || []).map((t) => t.name || ''),
    JSON.stringify(cand.infobox || ''),
  ]
    .join(' ')
    .toLowerCase();

  if (vendorKeys.some((vk) => blob.includes(vk))) {
    score += 15;
  }

  return { score: Math.max(0, Math.min(100, score)), year: candYear };
}

function scoreVndbCandidate(item, cand) {
  const imgUrl = cand.image?.url || '';
  if (!imgUrl) return { score: -1, year: null };

  const titleParts = String(item['作品（中/日/英）'] || '').split('／').map((s) => s.trim()).filter(Boolean);
  const titleScore = computeTitleScore(titleParts, [cand.title, cand.alttitle]);
  if (titleScore === 0) return { score: 0, year: null };

  let score = titleScore;

  const candYear = extractYears(cand.released)[0] || null;
  const targetYear = extractYears(item['原作首发'])[0] || null;

  if (candYear && targetYear) {
    const diff = Math.abs(candYear - targetYear);
    if (diff === 0) score += 30;
    else if (diff === 1) score += 22;
    else if (diff === 2) score += 10;
    else if (diff >= 4) score -= 25;
  }

  const vendorKeys = extractVendorKeywords(item['原作厂商']);
  const devBlob = (cand.developers || []).map((d) => d.name || '').join(' ').toLowerCase();
  if (vendorKeys.some((vk) => devBlob.includes(vk))) {
    score += 18;
  }

  return { score: Math.max(0, Math.min(100, score)), year: candYear };
}

function buildSearchKeywords(item) {
  const parts = String(item['作品（中/日/英）'] || '').split('／').map((s) => s.trim()).filter(Boolean);
  const zh = parts[0] || '';
  const ja = parts[1] || '';
  const en = parts[2] || '';

  const kws = [];
  const push = (s) => {
    const clean = String(s || '').trim();
    if (clean && !kws.includes(clean)) kws.push(clean);
  };

  // Order: Japanese -> English -> Chinese -> stripped subtitle variants
  push(ja);
  push(en);
  push(zh);

  // Clean common suffixes/subtitles for stubborn matches
  for (const base of [ja, en, zh]) {
    if (!base) continue;
    if (base.includes('～') && !base.startsWith('～')) {
      push(base.split('～')[0].trim());
    }
    if (base.includes('THE ANIMATION')) {
      push(base.replace('THE ANIMATION', '').trim());
    }
    if (base.includes('动画系列')) {
      push(base.replace('动画系列', '').trim());
    }
  }
  return kws;
}

async function searchBangumi(keyword, cache) {
  const key = `bgm:${keyword}`;
  const res = await postJsonWithRetry(
    'https://api.bgm.tv/v0/search/subjects?limit=8',
    { keyword, filter: { type: [2] }, sort: 'match' },
    cache,
    key,
  );
  return Array.isArray(res?.data) ? res.data : [];
}

async function searchVndb(keyword, cache) {
  const key = `vndb:${keyword}`;
  const res = await postJsonWithRetry(
    'https://api.vndb.org/kana/vn',
    {
      filters: ['search', '=', keyword],
      fields: 'id,title,alttitle,released,image.url,image.sexual,image.violence,developers.name',
      results: 8,
    },
    cache,
    key,
  );
  return Array.isArray(res?.results) ? res.results : [];
}

async function matchItemCover(item, cache) {
  const isApp = String(item['章节'] || '').includes('附录');
  const animePremiere = String(item['动画首播'] || '').trim();
  const vndbOnly = isApp || animePremiere === '—';
  const keywords = buildSearchKeywords(item);

  let bestBgm = null;

  if (!vndbOnly) {
    const seenIds = new Set();
    for (const kw of keywords.slice(0, 3)) {
      try {
        const list = await searchBangumi(kw, cache);
        for (const cand of list) {
          if (seenIds.has(cand.id)) continue;
          seenIds.add(cand.id);
          const { score, year } = scoreBangumiCandidate(item, cand);
          if (!bestBgm || score > bestBgm.score) {
            bestBgm = {
              source: 'bangumi',
              source_id: String(cand.id),
              cover_url: cand.images?.common || cand.images?.large || null,
              source_page_url: `https://bgm.tv/subject/${cand.id}`,
              sexual: cand.nsfw ? 1 : null,
              confidence: score,
              score,
              matched_title: cand.name_cn || cand.name || '',
              matched_year: year,
            };
          }
        }
        if (bestBgm && bestBgm.score >= EARLY_STOP_SCORE) break;
      } catch (err) {
        console.warn(`[${item['编号']}] BGM error (${kw}): ${err.message}`);
      }
    }
    if (bestBgm && bestBgm.score >= MIN_CONFIDENCE && bestBgm.cover_url) {
      return bestBgm;
    }
  }

  // Fallback or primary VNDB search
  let bestVndb = null;
  const seenVndb = new Set();
  for (const kw of keywords.slice(0, 3)) {
    try {
      const list = await searchVndb(kw, cache);
      for (const cand of list) {
        if (seenVndb.has(cand.id)) continue;
        seenVndb.add(cand.id);
        const { score, year } = scoreVndbCandidate(item, cand);
        if (!bestVndb || score > bestVndb.score) {
          bestVndb = {
            source: 'vndb',
            source_id: String(cand.id),
            cover_url: cand.image?.url || null,
            source_page_url: `https://vndb.org/${cand.id}`,
            sexual: typeof cand.image?.sexual === 'number' ? cand.image.sexual : 0,
            confidence: score,
            score,
            matched_title: cand.title || cand.alttitle || '',
            matched_year: year,
          };
        }
      }
      if (bestVndb && bestVndb.score >= EARLY_STOP_SCORE) break;
    } catch (err) {
      console.warn(`[${item['编号']}] VNDB error (${kw}): ${err.message}`);
    }
  }

  if (bestVndb && bestVndb.score >= MIN_CONFIDENCE && bestVndb.cover_url) {
    return bestVndb;
  }

  // Return unmatched with diagnostic reason
  const bestAttempt = [bestBgm, bestVndb].filter(Boolean).sort((a, b) => b.score - a.score)[0];
  return {
    source: null,
    source_id: null,
    cover_url: null,
    source_page_url: null,
    sexual: null,
    confidence: bestAttempt ? bestAttempt.score : 0,
    matched_title: bestAttempt ? `候选置信度过低: ${bestAttempt.matched_title} (${bestAttempt.source})` : '无匹配候选',
    matched_year: bestAttempt ? bestAttempt.matched_year : null,
  };
}

async function main() {
  const rawText = await fs.readFile(DATA_PATH, 'utf-8');
  const items = JSON.parse(rawText);

  let cache = {};
  try {
    cache = JSON.parse(await fs.readFile(CACHE_PATH, 'utf-8'));
  } catch (_) {}

  const covers = new Array(items.length);
  let nextIdx = 0;
  let completed = 0;
  const CONCURRENCY = 3;

  async function worker() {
    while (true) {
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= items.length) break;
      const item = items[idx];
      const m = await matchItemCover(item, cache);
      covers[idx] = {
        编号: item['编号'],
        cover_url: m.cover_url,
        source: m.source,
        source_id: m.source_id,
        source_page_url: m.source_page_url,
        sexual: m.sexual,
        confidence: m.confidence,
        matched_title: m.matched_title,
        matched_year: m.matched_year,
      };
      completed += 1;
      if (completed % 10 === 0 || completed === items.length) {
        await fs.writeFile(CACHE_PATH, JSON.stringify(cache), 'utf-8');
        console.log(`Processed ${completed} / ${items.length} (last: ${item['编号']} -> ${m.source || 'none'} score=${m.confidence})`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  await fs.writeFile(CACHE_PATH, JSON.stringify(cache), 'utf-8');

  // Apply manual overrides (hand-verified matches the scorer missed)
  try {
    const overrides = JSON.parse(await fs.readFile(OVERRIDES_PATH, 'utf-8'));
    const byId = new Map(overrides.map((o) => [o['编号'], o]));
    for (let i = 0; i < covers.length; i++) {
      const o = byId.get(covers[i]['编号']);
      if (o) covers[i] = o;
    }
  } catch { /* no overrides file */ }

  await fs.writeFile(COVERS_PATH, JSON.stringify(covers, null, 2), 'utf-8');

  // Generate audit report Markdown
  const matched = covers.filter((c) => Boolean(c.cover_url));
  const bgmCount = matched.filter((c) => c.source === 'bangumi').length;
  const vndbCount = matched.filter((c) => c.source === 'vndb').length;
  const unmatched = covers.filter((c) => !c.cover_url);
  const pct = ((matched.length / covers.length) * 100).toFixed(1);

  const lines = [
    '# 封面匹配核对报告（v3）',
    '',
    `- 生成时间：${new Date().toISOString()}`,
    `- 总条目数：${covers.length}`,
    `- 成功匹配：${matched.length} / ${covers.length}（覆盖率 **${pct}%**）`,
    `  - Bangumi（动画封面）：${bgmCount} 条`,
    `  - VNDB（原作游戏封面）：${vndbCount} 条`,
    `- 未匹配 / 留空：${unmatched.length} 条`,
    '',
    '## 未匹配 / 低置信度留空清单',
    '',
  ];

  if (unmatched.length === 0) {
    lines.push('全部条目均已达到置信度阈值并匹配成功。');
  } else {
    lines.push('| 编号 | 作品 | 原作/动画年份 | 最高候选与原因 | 置信度 |');
    lines.push('| :--- | :--- | :--- | :--- | :--- |');
    for (const u of unmatched) {
      const item = items.find((x) => x['编号'] === u['编号']);
      lines.push(
        `| ${u['编号']} | ${item['作品（中/日/英）']} | ${item['原作首发']} / ${item['动画首播']} | ${u.matched_title} | ${u.confidence} |`,
      );
    }
  }

  lines.push('', `## 全表封面匹配明细（${covers.length} 条）`, '');
  lines.push('| 编号 | 作品中文名 | 来源 | 匹配标题 | 年份 | sexual | 置信度 | 链接 |');
  lines.push('| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |');

  for (const c of covers) {
    const item = items.find((x) => x['编号'] === c['编号']);
    const zh = String(item['作品（中/日/英）']).split('／')[0];
    const link = c.source_page_url ? `[${c.source_id}](${c.source_page_url})` : '—';
    lines.push(
      `| ${c['编号']} | ${zh} | ${c.source || '—'} | ${c.matched_title || '—'} | ${c.matched_year || '—'} | ${c.sexual === null ? 'null' : c.sexual} | ${c.confidence} | ${link} |`,
    );
  }

  await fs.writeFile(REPORT_PATH, lines.join('\n'), 'utf-8');
  console.log(`Done. Matched ${matched.length}/${covers.length} (${pct}%). Bangumi=${bgmCount}, VNDB=${vndbCount}, Unmatched=${unmatched.length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
