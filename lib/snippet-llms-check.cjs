/* MIT · ABG Media. Zero-dep checks for <title>, first 200 chars after <h1>, JSON-LD and /llms.txt. */
'use strict';

const DEFAULT_MAX_TITLE = 120;
const DEFAULT_SNIPPET_LENGTH = 200;
const DEFAULT_MIN_SNIPPET = 60;
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_LLMS_BYTES = 512 * 1024;

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  laquo: '«',
  raquo: '»',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  copy: '©',
  reg: '®',
  trade: '™',
  rub: '₽',
  rarr: '→',
  larr: '←',
  middot: '·',
  bull: '•'
};

function decodeEntities(input) {
  return String(input ?? '').replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (match, code) => {
    const lower = code.toLowerCase();
    if (lower.startsWith('#x')) {
      const cp = parseInt(lower.slice(2), 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match;
    }
    if (lower.startsWith('#')) {
      const cp = parseInt(lower.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match;
    }
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, lower) ? NAMED_ENTITIES[lower] : match;
  });
}

function collapseText(input) {
  return decodeEntities(input)
    .replace(/\u2060|\u200b|\ufeff/g, '')
    .replace(/[\u00a0\s]+/g, ' ')
    .trim();
}

function stripNonVisible(html) {
  return String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|template|head)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
}

function stripTags(html) {
  return collapseText(stripNonVisible(html).replace(/<[^>]+>/g, ' '));
}

function checkTitle(html, maxTitle = DEFAULT_MAX_TITLE) {
  const match = String(html ?? '').match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (!match) {
    return { ok: false, present: false, text: '', length: 0, maxLength: maxTitle, issue: 'missing' };
  }
  const text = collapseText(match[1].replace(/<[^>]+>/g, ' '));
  const length = Array.from(text).length;
  if (!length) {
    return { ok: false, present: true, text: '', length: 0, maxLength: maxTitle, issue: 'empty' };
  }
  const ok = length <= maxTitle;
  return { ok, present: true, text, length, maxLength: maxTitle, issue: ok ? null : 'too-long' };
}

function checkH1Snippet(html, options = {}) {
  const snippetLength = Number.isInteger(options.snippetLength) && options.snippetLength > 0
    ? options.snippetLength
    : DEFAULT_SNIPPET_LENGTH;
  const minSnippet = Number.isInteger(options.minSnippet) && options.minSnippet >= 0
    ? options.minSnippet
    : DEFAULT_MIN_SNIPPET;

  const cleaned = String(html ?? '').replace(/<!--[\s\S]*?-->/g, ' ');
  const h1Regex = /<h1\b[^>]*>([\s\S]*?)<\/h1>/gi;
  const matches = [];
  let m;
  while ((m = h1Regex.exec(cleaned)) !== null) {
    matches.push({ start: m.index, end: h1Regex.lastIndex, inner: m[1] });
  }

  if (!matches.length) {
    return {
      ok: false,
      h1Count: 0,
      h1Text: '',
      snippet: '',
      length: 0,
      targetLength: snippetLength,
      hasDigits: false,
      hasPriceCue: false,
      brandMatched: options.brand ? false : null,
      issues: ['missing-h1']
    };
  }

  const first = matches[0];
  const h1Text = stripTags(first.inner);
  const afterHtml = cleaned.slice(first.end);
  const afterVisible = stripTags(afterHtml);
  const snippet = Array.from(afterVisible).slice(0, snippetLength).join('');
  const length = Array.from(snippet).length;
  const hasDigits = /\d/.test(snippet);
  const hasPriceCue = /(?:₽|руб|\bRUB\b|\bUSD\b|\$|€|\bдн(?:ей|я|ь)?\b|\bсек(?:унд|\.)?\b|\bмес\b)/i.test(snippet);
  const brandMatched = options.brand
    ? snippet.toLowerCase().includes(String(options.brand).toLowerCase()) ||
      h1Text.toLowerCase().includes(String(options.brand).toLowerCase())
    : null;

  const issues = [];
  if (matches.length > 1) issues.push('multiple-h1');
  if (!h1Text) issues.push('empty-h1');
  if (length < minSnippet) issues.push('snippet-too-short');
  if (options.brand && !brandMatched) issues.push('brand-not-found');

  return {
    ok: !issues.includes('empty-h1') && !issues.includes('snippet-too-short') && !issues.includes('brand-not-found'),
    h1Count: matches.length,
    h1Text,
    snippet,
    length,
    targetLength: snippetLength,
    hasDigits,
    hasPriceCue,
    brandMatched,
    issues
  };
}

function collectJsonLdTypes(node, out) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectJsonLdTypes(item, out);
    return;
  }
  if (node['@type']) {
    const types = Array.isArray(node['@type']) ? node['@type'] : [node['@type']];
    for (const t of types) {
      if (typeof t === 'string' && t.trim()) out.add(t.trim());
    }
  }
  if (Array.isArray(node['@graph'])) collectJsonLdTypes(node['@graph'], out);
}

function checkJsonLd(html) {
  const regex = /<script\b[^>]*type\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json'|application\/ld\+json)(?=[\s>/])[^>]*>([\s\S]*?)<\/script>/gi;
  const blocks = [];
  const types = new Set();
  let m;
  let index = 0;

  while ((m = regex.exec(String(html ?? ''))) !== null) {
    index += 1;
    const raw = m[1].trim();
    if (!raw) {
      blocks.push({ index, valid: false, error: 'Empty JSON-LD block', types: [] });
      continue;
    }
    try {
      const parsed = JSON.parse(raw);
      const blockTypes = new Set();
      collectJsonLdTypes(parsed, blockTypes);
      for (const t of blockTypes) types.add(t);
      blocks.push({ index, valid: true, error: null, types: [...blockTypes] });
    } catch (err) {
      blocks.push({ index, valid: false, error: err.message, types: [] });
    }
  }

  const validCount = blocks.filter(b => b.valid).length;
  const invalidCount = blocks.length - validCount;
  const issue = blocks.length === 0 ? 'missing' : invalidCount > 0 ? 'invalid-json' : null;

  return {
    ok: validCount > 0 && invalidCount === 0,
    total: blocks.length,
    validCount,
    invalidCount,
    types: [...types],
    blocks,
    issue
  };
}

function evaluateLlmsTxt(input) {
  if (!input || input.status == null) {
    return { ok: false, verdict: 'not-checked', status: null, contentType: '', looksLikeHtml: false, bytes: 0, lines: 0 };
  }
  const status = Number(input.status);
  const contentType = String(input.contentType ?? '').trim().toLowerCase();
  const body = String(input.body ?? '');
  const trimmed = body.replace(/^\ufeff/, '').trim();
  const bytes = Buffer.byteLength(body, 'utf8');
  const lines = trimmed ? trimmed.split(/\r?\n/).length : 0;
  const looksLikeHtml = /^(?:<!doctype\s+html|<html\b|<head\b|<body\b)/i.test(trimmed) ||
    /<html\b[^>]*>/i.test(trimmed.slice(0, 500));
  const mime = contentType.split(';', 1)[0].trim();

  if (status >= 300 && status < 400) {
    return { ok: false, verdict: 'redirect', status, contentType, looksLikeHtml, bytes, lines };
  }
  if (status === 404 || status === 410) {
    return { ok: false, verdict: 'missing', status, contentType, looksLikeHtml, bytes, lines };
  }
  if (status !== 200) {
    return { ok: false, verdict: 'http-error', status, contentType, looksLikeHtml, bytes, lines };
  }
  if (mime === 'text/html' || mime === 'application/xhtml+xml' || looksLikeHtml) {
    return { ok: false, verdict: 'fake-spa-fallback', status, contentType, looksLikeHtml: true, bytes, lines };
  }
  if (!trimmed) {
    return { ok: false, verdict: 'empty', status, contentType, looksLikeHtml: false, bytes, lines };
  }
  if (mime && mime !== 'text/plain' && mime !== 'text/markdown' && mime !== 'text/x-markdown') {
    return { ok: false, verdict: 'wrong-content-type', status, contentType, looksLikeHtml: false, bytes, lines };
  }
  if (!mime) {
    return { ok: false, verdict: 'missing-content-type', status, contentType, looksLikeHtml: false, bytes, lines };
  }
  return { ok: true, verdict: 'ok', status, contentType, looksLikeHtml: false, bytes, lines };
}

function analyzeSnippetAndLlms(html, options = {}) {
  const title = checkTitle(html, options.maxTitle ?? DEFAULT_MAX_TITLE);
  const h1Snippet = checkH1Snippet(html, {
    snippetLength: options.snippetLength ?? DEFAULT_SNIPPET_LENGTH,
    minSnippet: options.minSnippet ?? DEFAULT_MIN_SNIPPET,
    brand: options.brand ?? null
  });
  const jsonLd = checkJsonLd(html);
  const llmsTxt = options.llms ? evaluateLlmsTxt(options.llms) : null;

  const warnings = [];
  if (!title.ok) {
    if (title.issue === 'missing') warnings.push('Отсутствует тег <title>.');
    else if (title.issue === 'empty') warnings.push('Тег <title> пустой.');
    else warnings.push(`Длина <title> (${title.length} зн.) превышает лимит ${title.maxLength} зн.`);
  }
  if (h1Snippet.issues.includes('missing-h1')) warnings.push('На странице не найден <h1>.');
  if (h1Snippet.issues.includes('multiple-h1')) warnings.push(`Найдено несколько <h1> (${h1Snippet.h1Count}).`);
  if (h1Snippet.issues.includes('empty-h1')) warnings.push('Тег <h1> пустой.');
  if (h1Snippet.issues.includes('snippet-too-short')) warnings.push(`Первые знаки после <h1> слишком короткие (${h1Snippet.length} зн.).`);
  if (h1Snippet.issues.includes('brand-not-found')) warnings.push(`В <h1> и первых ${h1Snippet.targetLength} знаках не найден бренд "${options.brand}".`);
  if (!jsonLd.ok) {
    if (jsonLd.issue === 'missing') warnings.push('Не найден блок <script type="application/ld+json">.');
    else warnings.push(`Ошибки JSON-LD: ${jsonLd.invalidCount} из ${jsonLd.total} блоков не парсятся.`);
  }
  if (llmsTxt && !llmsTxt.ok) {
    const map = {
      'fake-spa-fallback': `Ложный /llms.txt: HTTP ${llmsTxt.status} вернул HTML (SPA fallback, Content-Type: ${llmsTxt.contentType || 'none'}).`,
      'wrong-content-type': `Неверный Content-Type для /llms.txt: "${llmsTxt.contentType}" (ожидается text/plain).`,
      'missing-content-type': 'Отсутствует заголовок Content-Type для /llms.txt.',
      missing: `/llms.txt отсутствует (HTTP ${llmsTxt.status}).`,
      redirect: `/llms.txt возвращает редирект (HTTP ${llmsTxt.status}).`,
      empty: '/llms.txt пустой (HTTP 200).',
      'http-error': `Ошибка загрузки /llms.txt (HTTP ${llmsTxt.status}).`
    };
    warnings.push(map[llmsTxt.verdict] || `Проблема с /llms.txt (${llmsTxt.verdict}).`);
  }

  const ok = title.ok && h1Snippet.ok && jsonLd.ok && (!llmsTxt || llmsTxt.ok) && !h1Snippet.issues.includes('multiple-h1');
  return { ok, title, h1Snippet, jsonLd, llmsTxt, warnings };
}

async function readLimitedText(response, maxBytes) {
  const buf = Buffer.from(await response.arrayBuffer());
  if (buf.length > maxBytes) {
    throw new Error(`Response body exceeds ${maxBytes} bytes`);
  }
  return buf.toString('utf8');
}

async function fetchUrlAudit(targetUrl, options = {}) {
  const parsed = new URL(targetUrl);
  if (!/^https?:$/.test(parsed.protocol)) {
    throw new Error('Only http:// and https:// URLs are supported');
  }
  const timeoutMs = Number.isInteger(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 10000;
  const fetchFn = options.fetchImpl || globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new Error('Global fetch is unavailable (Node.js 22+ required)');
  }

  const pageRes = await fetchFn(parsed.toString(), {
    method: 'GET',
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'User-Agent': 'ai-search-robots/1.1 (+https://github.com/sergeykrin9/ai-search-robots)' }
  });
  const html = await readLimitedText(pageRes, MAX_HTML_BYTES);

  const llmsUrl = new URL('/llms.txt', parsed.origin).toString();
  let llms;
  try {
    const llmsRes = await fetchFn(llmsUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'User-Agent': 'ai-search-robots/1.1 (+https://github.com/sergeykrin9/ai-search-robots)' }
    });
    const llmsBody = llmsRes.status >= 300 && llmsRes.status < 400 ? '' : await readLimitedText(llmsRes, MAX_LLMS_BYTES);
    llms = {
      url: llmsUrl,
      status: llmsRes.status,
      contentType: llmsRes.headers.get('content-type') || '',
      body: llmsBody
    };
  } catch (err) {
    llms = { url: llmsUrl, status: 0, contentType: '', body: '', error: err.message };
  }

  const result = analyzeSnippetAndLlms(html, { ...options, llms });
  return {
    url: parsed.toString(),
    httpStatus: pageRes.status,
    llmsUrl,
    ...result
  };
}

module.exports = {
  DEFAULT_MAX_TITLE,
  DEFAULT_SNIPPET_LENGTH,
  DEFAULT_MIN_SNIPPET,
  MAX_HTML_BYTES,
  MAX_LLMS_BYTES,
  decodeEntities,
  checkTitle,
  checkH1Snippet,
  checkJsonLd,
  evaluateLlmsTxt,
  analyzeSnippetAndLlms,
  fetchUrlAudit
};
