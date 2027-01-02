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
const OUT_PATH = path.join(ROOT_DIR, 'synopses.json');
const REPORT_PATH = path.join(ROOT_DIR, 'synopsis-audit-report.md');
const CACHE_PATH = path.join(__dirname, '.synopsis-cache.json');

const USER_AGENT = 'FATE213/galgame-catalog/5.0 (https://github.com/FATE213/galgame-catalog)';
const REQUEST_DELAY_MS = 180;
const CONCURRENCY = 4;

const args = new Set(process.argv.slice(2));
const REFRESH_CACHE = args.has('--refresh');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function getProxyUrl() {
  return process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || '';
}

async function requestHttp(targetUrl, method = 'GET', bodyObj = null) {
  const payload = bodyObj ? JSON.stringify(bodyObj) : null;
  const headers = {
    'Accept': 'application/json',
    'User-Agent': USER_AGENT,
    ...(payload ? { 'Content-Type': 'application/json' } : {}),
  };
  const proxyStr = getProxyUrl();

  if (!proxyStr || process.env.NODE_USE_ENV_PROXY === '1') {
    const res = await fetch(targetUrl, {
      method,
      headers,
      ...(payload ? { body: payload } : {}),
      signal: AbortSignal.timeout(10000),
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
          method,
          headers: {
            ...headers,
            ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
          },
          createConnection: () => tlsSocket,
        },
        (httpsRes) => {
          const chunks = [];
          httpsRes.on('data', (c) => chunks.push(c));
          httpsRes.on('end', () => {
            done(null, { status: httpsRes.statusCode || 0, text: Buffer.concat(chunks).toString('utf-8') });
          });
        },
      );
      req.on('error', (e) => done(e));
      if (payload) req.write(payload);
      req.end();
    });
    connectReq.end();
  });
}

async function fetchWithRetry(cache, cacheKey, targetUrl, method = 'GET', bodyObj = null) {
  if (!REFRESH_CACHE && cache[cacheKey]) {
    return cache[cacheKey];
  }
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await sleep(REQUEST_DELAY_MS * (attempt + 1));
      const { status, text } = await requestHttp(targetUrl, method, bodyObj);
      if (status === 429 || status >= 500) {
        lastErr = new Error(`HTTP ${status}`);
        await sleep(800 * (attempt + 1));
        continue;
      }
      if (status === 404) {
        const emptyObj = { _notFound: true };
        cache[cacheKey] = emptyObj;
        return emptyObj;
      }
      if (status < 200 || status >= 300) {
        throw new Error(`HTTP ${status}: ${text.slice(0, 120)}`);
      }
      const parsed = JSON.parse(text);
      cache[cacheKey] = parsed;
      return parsed;
    } catch (err) {
      lastErr = err;
      await sleep(600 * (attempt + 1));
    }
  }
  throw lastErr || new Error('Request failed');
}

function splitTitles(raw) {
  return String(raw || '')
    .split('／')
    .map((s) => s.trim())
    .filter(Boolean);
}

function cleanRawMarkup(text) {
  if (!text) return '';
  let s = String(text);
  // Remove BBCode blocks & tags
  s = s.replace(/\[spoiler\][\s\S]*?\[\/spoiler\]/gi, ' ');
  s = s.replace(/\[url=([^\]]+)\]([\s\S]*?)\[\/url\]/gi, '$2');
  s = s.replace(/\[\/?(?:b|i|u|s|quote|code|raw|url)\]/gi, '');
  // Remove HTML tags
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<\/?[^>]+>/g, '');
  // Decode basic entities
  s = s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;/gi, "'");
  // Drop trailing "(From VNDB)" / "[Source: ...]" / "[Synopsis from ...]" boilerplate
  s = s.replace(/\[\s*(?:Synopsis\s+from|From|Source:?)\s+[^\]]+\]\s*$/i, '');
  s = s.replace(/\(\s*(?:Synopsis\s+from|From|Source:?)\s+[^)]+\)\s*$/i, '');
  // Normalize whitespace/newlines into tidy paragraphs
  s = s.replace(/\r\n/g, '\n');
  s = s.replace(/[ \t]+\n/g, '\n').replace(/\n{2,}/g, '\n');
  s = s.replace(/\n+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  return s;
}

// Moderate explicit sexual sentences on Ch.16 descriptions while preserving plot premise
const EXPLICIT_CLAUSE_RE = /(?:强奸|轮奸|凌辱|调教|性交|交媾|口交|肉棒|精液|高潮|潮吹|兽交|触手|猥亵|侵犯女性|下半身の情熱|female\s+musicians.*?moans|nymphomaniac|sexually\s+defiling|blackmail.*?performances|orgy\s+of\s+depravity|sexual\s+torments?|fucked|fucking|fuck\b|puddles\s+of\s+cum|\bcum(?:ming)?\b|ahegao|hardcore\s+hentai|new\s+life\s+of\s+sex|sexual\s+acts?|rape[sd]?|gangbang|tentacle\s+sex|sex\s+slave|sexual\s+assault|bdsm|explicit\s+sex)/i;

function moderateAdultText(text, isCh16) {
  if (!isCh16 || !text) return { text, moderated: false };
  const sentences = text.match(/[^。！？.!?]+[。！？.!?]?/g) || [text];
  const kept = [];
  let changed = false;
  for (const sent of sentences) {
    if (EXPLICIT_CLAUSE_RE.test(sent)) {
      changed = true;
      continue;
    }
    kept.push(sent.trim());
  }
  if (!changed) return { text, moderated: false };
  const result = kept.join(' ').replace(/\s{2,}/g, ' ').trim();
  return { text: result || text, moderated: result.length > 0 };
}

function truncateAtSentence(text, maxLen = 300) {
  if (!text) return '';
  if (text.length <= maxLen) return text;

  // Prefer last sentence terminator within [80, maxLen]
  const slice = text.slice(0, maxLen);
  let lastEnd = -1;
  const endRe = /[。！？.!?](?=\s|$|["”’」』）)])/g;
  let m;
  while ((m = endRe.exec(slice)) !== null) {
    lastEnd = m.index + 1;
  }
  if (lastEnd >= 80) {
    return slice.slice(0, lastEnd).trim();
  }

  // Fallback: extend slightly up to 340 chars to finish the current sentence cleanly
  const ext = text.slice(0, Math.min(text.length, maxLen + 45));
  const nextEnd = ext.slice(maxLen).search(/[。！？.!?]/);
  if (nextEnd !== -1 && maxLen + nextEnd + 1 <= maxLen + 45) {
    return ext.slice(0, maxLen + nextEnd + 1).trim();
  }

  // Final fallback on word/comma boundary
  const commaIdx = Math.max(slice.lastIndexOf('，'), slice.lastIndexOf(','), slice.lastIndexOf(' '));
  if (commaIdx >= 120) {
    return `${slice.slice(0, commaIdx).trim()}……`;
  }
  return `${slice.trim()}……`;
}

function normalizeTitleKey(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[\s\-_~～!！?？:：;；'"“”‘’()（）\[\]【】.。,，/／·†☆♥♡]+/g, '');
}

function scoreVndbCandidate(item, cand) {
  if (!cand || !cand.description) return -1;
  const titles = splitTitles(item['作品（中/日/英）']).map(normalizeTitleKey).filter(Boolean);
  const candTitles = [cand.title, cand.alttitle].map(normalizeTitleKey).filter(Boolean);
  let score = 0;
  for (const t of titles) {
    for (const ct of candTitles) {
      if (t === ct) score = Math.max(score, 100);
      else if (t.length >= 3 && (ct.includes(t) || t.includes(ct))) score = Math.max(score, 65);
    }
  }
  const origMatch = String(item['原作首发'] || '').match(/(19|20)\d{2}/);
  const relMatch = String(cand.released || '').match(/(19|20)\d{2}/);
  if (origMatch && relMatch) {
    const diff = Math.abs(parseInt(origMatch[0], 10) - parseInt(relMatch[0], 10));
    if (diff === 0) score += 20;
    else if (diff <= 1) score += 10;
    else if (diff > 4) score -= 35;
  }
  return score;
}

async function resolveSynopsis(item, coverEntry, cache) {
  const id = item['编号'];
  const isCh16 = String(item['章节'] || '').startsWith('16｜');
  const isAppendix = String(item['章节'] || '').includes('附录');
  const titles = splitTitles(item['作品（中/日/英）']);
  const zhTitle = titles[0] || '';
  const jaTitle = titles[1] || zhTitle;
  const enTitle = titles[2] || titles[1] || zhTitle;

  let rawText = '';
  let source = null;
  let sourceId = null;
  let sourceUrl = null;
  let lang = null;

  // 1. Primary: existing Bangumi match ID from covers.json (unless appendix)
  if (!isAppendix && coverEntry && coverEntry.source === 'bangumi' && coverEntry.source_id) {
    const bgmId = String(coverEntry.source_id);
    try {
      const subject = await fetchWithRetry(
        cache,
        `bgm:subject:${bgmId}`,
        `https://api.bgm.tv/v0/subjects/${encodeURIComponent(bgmId)}`,
        'GET',
      );
      if (subject && !subject._notFound && typeof subject.summary === 'string' && subject.summary.trim().length > 12) {
        rawText = subject.summary;
        source = 'bangumi';
        sourceId = bgmId;
        sourceUrl = `https://bgm.tv/subject/${bgmId}`;
        lang = 'zh';
      }
    } catch (err) {
      console.warn(`[${id}] Bangumi subject ${bgmId} failed: ${err.message}`);
    }
  }

  // 2. Fallback: VNDB known ID from covers.json
  if (!rawText && coverEntry && coverEntry.source === 'vndb' && coverEntry.source_id) {
    const vndbId = String(coverEntry.source_id);
    try {
      const res = await fetchWithRetry(
        cache,
        `vndb:id:${vndbId}`,
        'https://api.vndb.org/kana/vn',
        'POST',
        { filters: ['id', '=', vndbId], fields: 'id,title,alttitle,released,description', results: 1 },
      );
      const vn = res && Array.isArray(res.results) ? res.results[0] : null;
      if (vn && typeof vn.description === 'string' && vn.description.trim().length > 15) {
        rawText = vn.description;
        source = 'vndb';
        sourceId = vn.id;
        sourceUrl = `https://vndb.org/${vn.id}`;
        lang = 'en';
      }
    } catch (err) {
      console.warn(`[${id}] VNDB id ${vndbId} failed: ${err.message}`);
    }
  }

  // 3. Fallback search on VNDB by title when Bangumi had no summary or cover was Bangumi/missing
  if (!rawText) {
    const queries = Array.from(new Set([jaTitle, enTitle, zhTitle].filter((q) => q && q.length >= 2)));
    let bestCand = null;
    let bestScore = -1;
    for (const q of queries) {
      try {
        const res = await fetchWithRetry(
          cache,
          `vndb:search:${q}`,
          'https://api.vndb.org/kana/vn',
          'POST',
          {
            filters: ['search', '=', q],
            fields: 'id,title,alttitle,released,description',
            sort: 'searchrank',
            results: 6,
          },
        );
        for (const cand of res?.results || []) {
          const sc = scoreVndbCandidate(item, cand);
          if (sc > bestScore) {
            bestScore = sc;
            bestCand = cand;
          }
        }
        if (bestScore >= 100) break;
      } catch (err) {
        console.warn(`[${id}] VNDB search (${q}) failed: ${err.message}`);
      }
    }
    if (bestCand && bestScore >= 65 && bestCand.description) {
      rawText = bestCand.description;
      source = 'vndb';
      sourceId = bestCand.id;
      sourceUrl = `https://vndb.org/${bestCand.id}`;
      lang = 'en';
    }
  }

  if (!rawText) {
    return {
      record: { id, synopsis: null, source: null, source_id: null, source_url: null, lang: null },
      moderated: false,
      title: zhTitle,
    };
  }

  let cleaned = cleanRawMarkup(rawText);
  const modRes = moderateAdultText(cleaned, isCh16);
  cleaned = modRes.text;
  const maxChars = lang === 'en' ? 320 : 300;
  const finalSynopsis = truncateAtSentence(cleaned, maxChars);

  return {
    record: {
      id,
      synopsis: finalSynopsis || null,
      source: finalSynopsis ? source : null,
      source_id: finalSynopsis ? sourceId : null,
      source_url: finalSynopsis ? sourceUrl : null,
      lang: finalSynopsis ? lang : null,
    },
    moderated: modRes.moderated,
    title: zhTitle,
  };
}

async function main() {
  const [rawDataText, rawCoversText] = await Promise.all([
    fs.readFile(DATA_PATH, 'utf-8'),
    fs.readFile(COVERS_PATH, 'utf-8'),
  ]);
  const data = JSON.parse(rawDataText);
  const covers = JSON.parse(rawCoversText);
  const coverById = new Map(covers.map((c) => [c['编号'], c]));

  let cache = {};
  try {
    cache = JSON.parse(await fs.readFile(CACHE_PATH, 'utf-8'));
  } catch (_) {}

  const outResults = new Array(data.length);
  const moderatedItems = [];
  let idx = 0;

  async function worker() {
    while (idx < data.length) {
      const myIdx = idx;
      idx += 1;
      const item = data[myIdx];
      const coverEntry = coverById.get(item['编号']) || null;
      const res = await resolveSynopsis(item, coverEntry, cache);
      outResults[myIdx] = res.record;
      if (res.moderated) {
        moderatedItems.push({ id: res.record.id, title: res.title, source: res.record.source, source_url: res.record.source_url });
      }
      if ((myIdx + 1) % 20 === 0 || myIdx + 1 === data.length) {
        console.log(`Processed ${myIdx + 1} / ${data.length}`);
        await fs.writeFile(CACHE_PATH, JSON.stringify(cache), 'utf-8');
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  // 人工汉化覆盖优先，避免重跑时被英文原文覆盖
  try {
    const overrides = JSON.parse(await fs.readFile(path.join(ROOT_DIR, 'scripts', 'synopsis-overrides.json'), 'utf-8'));
    for (const rec of outResults) {
      if (rec && overrides[rec.id]) {
        rec.synopsis = overrides[rec.id];
        rec.lang = 'zh';
        const c = coverMap.get(rec.id);
        if (!rec.source && c && c.source) {
          rec.source = c.source;
          rec.source_id = String(c.source_id || '');
          rec.source_url = c.source_page_url || null;
        }
      }
    }
  } catch (_) {}
  await fs.writeFile(CACHE_PATH, JSON.stringify(cache), 'utf-8');
  await fs.writeFile(OUT_PATH, JSON.stringify(outResults, null, 2) + '\n', 'utf-8');

  // Generate synopsis-audit-report.md
  const zhCount = outResults.filter((r) => r.lang === 'zh').length;
  const enCount = outResults.filter((r) => r.lang === 'en').length;
  const matched = zhCount + enCount;
  const missing = outResults.filter((r) => !r.synopsis);
  const titleById = new Map(data.map((it) => [it['编号'], splitTitles(it['作品（中/日/英）'])[0]]));

  const lines = [
    '# 剧情简介抓取核对报告（v5）',
    '',
    `- 生成时间：${new Date().toISOString()}`,
    `- 总条目数：${outResults.length}`,
    `- 成功获取：${matched} / ${outResults.length}（覆盖率 **${((matched / outResults.length) * 100).toFixed(1)}%**）`,
    `  - 中文简介（Bangumi ` + '`summary`' + `）：${zhCount} 条`,
    `  - 英文兜底简介（VNDB ` + '`description`' + `）：${enCount} 条`,
    `- 缺失留空：${missing.length} 条`,
    '',
    '## 缺失留空清单',
    '',
  ];

  if (missing.length === 0) {
    lines.push(`无缺失条目（${outResults.length}/${outResults.length} 全部成功获取）。`);
  } else {
    lines.push('| 编号 | 作品 | 原因说明 |');
    lines.push('| :--- | :--- | :--- |');
    for (const m of missing) {
      lines.push(`| ${m.id} | ${titleById.get(m.id) || '—'} | Bangumi summary 与 VNDB description 均无匹配或为空 |`);
    }
  }

  lines.push('', '## 第 16 章成人向简介适度删节记录', '');
  if (moderatedItems.length === 0) {
    lines.push('本次抓到的第 16 章条目原简介均为剧情概要，无需删节。');
  } else {
    lines.push('以下条目原 API 描述中含过细行为词汇，已过滤对应句子以仅保留剧情背景设定：');
    lines.push('');
    for (const mod of moderatedItems) {
      lines.push(`- **${mod.id}**《${mod.title}》（来源：[${mod.source}](${mod.source_url})）`);
    }
  }

  lines.push('', `## 全表简介索引（${outResults.length} 条）`, '');
  lines.push('| 编号 | 作品 | 来源 | 语言 | 长度 | 链接 |');
  lines.push('| :--- | :--- | :--- | :--- | :--- | :--- |');
  for (const r of outResults) {
    const len = r.synopsis ? r.synopsis.length : 0;
    const link = r.source_url ? `[${r.source_id}](${r.source_url})` : '—';
    lines.push(`| ${r.id} | ${titleById.get(r.id) || '—'} | ${r.source || '—'} | ${r.lang || '—'} | ${len} | ${link} |`);
  }

  await fs.writeFile(REPORT_PATH, lines.join('\n') + '\n', 'utf-8');
  console.log(`Done. Matched=${matched}/${outResults.length} (zh=${zhCount}, en=${enCount}, missing=${missing.length}, moderated=${moderatedItems.length})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
