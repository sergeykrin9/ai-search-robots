/* MIT · ABG Media. Zero-dep Nginx/Apache/Caddy combined access.log parser for AI crawlers. */
'use strict';

// Order matters: match YandexAdditional before YandexBot, OAI-SearchBot before general patterns.
const BOT_PATTERNS = [
  { name: 'OAI-SearchBot', kind: 'search', regex: /\bOAI-SearchBot\b/i },
  { name: 'ChatGPT-User', kind: 'user-fetch', regex: /\bChatGPT-User\b/i },
  { name: 'GPTBot', kind: 'training', regex: /\bGPTBot\b/i },
  { name: 'PerplexityBot', kind: 'search', regex: /\bPerplexityBot\b/i },
  { name: 'ClaudeBot', kind: 'training', regex: /\bClaudeBot\b/i },
  { name: 'YandexAdditional', kind: 'ai-search', regex: /\bYandexAdditional(?:Bot)?\b/i },
  { name: 'YandexBot', kind: 'search', regex: /\bYandexBot\b/i }
];

const MONTHS = {
  Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
  Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11
};

// Standard Nginx / Apache combined log format:
// 1.2.3.4 - - [30/Dec/2026:12:00:00 +0300] "GET /path HTTP/1.1" 200 1234 "ref" "ua"
const COMBINED_RE = /^(\S+)\s+\S+\s+\S+\s+\[([^\]]+)\]\s+"([A-Z]+)\s+(\S+)(?:\s+[^"]*)?"\s+(\d{3})\s+(\S+)(?:\s+"([^"]*)"\s+"([^"]*)")?/;

function parseClfTimestamp(raw) {
  const m = String(raw ?? '').match(/^(\d{2})\/([A-Za-z]{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2})\s+([+-]\d{4})$/);
  if (!m) return null;
  const month = MONTHS[m[2]];
  if (month == null) return null;
  const utcBase = Date.UTC(Number(m[3]), month, Number(m[1]), Number(m[4]), Number(m[5]), Number(m[6]));
  const tzSign = m[7][0] === '+' ? 1 : -1;
  const tzHours = Number(m[7].slice(1, 3));
  const tzMins = Number(m[7].slice(3, 5));
  return utcBase - tzSign * (tzHours * 60 + tzMins) * 60 * 1000;
}

function detectBot(userAgent) {
  if (!userAgent) return null;
  for (const bot of BOT_PATTERNS) {
    if (bot.regex.test(userAgent)) return bot;
  }
  return null;
}

function normalizePath(rawPath) {
  const s = String(rawPath ?? '');
  try {
    if (/^https?:\/\//i.test(s)) {
      const u = new URL(s);
      return u.pathname;
    }
  } catch {
    // Fallback to raw strip
  }
  return s.split(/[?#]/, 1)[0] || '/';
}

function parseLogLine(line) {
  const trimmed = String(line ?? '').trim();
  if (!trimmed) return null;

  // Support Caddy JSON access logs.
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed);
      const req = obj.request || {};
      const headers = req.headers || {};
      const uaList = headers['User-Agent'] || headers['user-agent'] || [];
      const userAgent = Array.isArray(uaList) ? String(uaList[0] || '') : String(uaList || obj.user_agent || '');
      const rawIp = String(req.remote_ip || req.client_ip || obj.remote_ip || '');
      const ip = rawIp.replace(/:\d+$/, '');
      const tsNum = typeof obj.ts === 'number' ? Math.round(obj.ts * 1000) : (obj.ts ? Date.parse(obj.ts) : null);
      const status = Number(obj.status || 0);
      if (!ip || !status) return null;
      return {
        format: 'caddy-json',
        ip,
        timestampMs: Number.isFinite(tsNum) ? tsNum : null,
        method: String(req.method || 'GET'),
        path: normalizePath(req.uri || '/'),
        status,
        userAgent
      };
    } catch {
      return null;
    }
  }

  const m = trimmed.match(COMBINED_RE);
  if (!m) return null;
  return {
    format: 'combined',
    ip: m[1],
    timestampMs: parseClfTimestamp(m[2]),
    method: m[3],
    path: normalizePath(m[4]),
    status: Number(m[5]),
    userAgent: m[8] || ''
  };
}

function detectBursts(events, burstCount, burstWindowSeconds) {
  const windowMs = burstWindowSeconds * 1000;
  const byKey = new Map();
  for (const ev of events) {
    if (ev.timestampMs == null) continue;
    const key = `${ev.ip}\t${ev.bot}`;
    let list = byKey.get(key);
    if (!list) {
      list = [];
      byKey.set(key, list);
    }
    list.push(ev);
  }

  const alerts = [];
  for (const [key, list] of byKey.entries()) {
    list.sort((a, b) => a.timestampMs - b.timestampMs);
    let left = 0;
    let peak = null;
    for (let right = 0; right < list.length; right += 1) {
      while (list[right].timestampMs - list[left].timestampMs > windowMs) left += 1;
      const count = right - left + 1;
      if (count >= burstCount && (!peak || count > peak.count)) {
        peak = {
          count,
          firstSeen: new Date(list[left].timestampMs).toISOString(),
          lastSeen: new Date(list[right].timestampMs).toISOString()
        };
      }
    }
    if (peak) {
      const [ip, bot] = key.split('\t');
      alerts.push({
        ip,
        bot,
        count: peak.count,
        windowSeconds: burstWindowSeconds,
        firstSeen: peak.firstSeen,
        lastSeen: peak.lastSeen
      });
    }
  }
  alerts.sort((a, b) => b.count - a.count);
  return alerts;
}

function parseAiLogs(logText, options = {}) {
  const burstCount = Number.isInteger(options.burstCount) && options.burstCount >= 2 ? options.burstCount : 10;
  const burstWindowSeconds = Number.isInteger(options.burstWindowSeconds) && options.burstWindowSeconds >= 1
    ? options.burstWindowSeconds
    : 10;
  const topN = Number.isInteger(options.topN) && options.topN >= 1 ? options.topN : 5;

  const bots = {};
  for (const def of BOT_PATTERNS) {
    bots[def.name] = {
      kind: def.kind,
      hits: 0,
      uniqueIps: new Set(),
      statusClasses: { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0, other: 0 },
      paths: new Map()
    };
  }

  const llms = { total: 0, byAiBots: 0, status404: 0, status200: 0 };
  const aiEvents = [];
  let totalLines = 0;
  let parsedLines = 0;
  let unparsedLines = 0;
  let aiHits = 0;

  const lines = String(logText ?? '').split(/\r?\n/);
  for (const line of lines) {
    if (!line.trim()) continue;
    totalLines += 1;
    const entry = parseLogLine(line);
    if (!entry) {
      unparsedLines += 1;
      continue;
    }
    parsedLines += 1;

    const bot = detectBot(entry.userAgent);
    const isLlms = entry.path === '/llms.txt';
    if (isLlms) {
      llms.total += 1;
      if (bot) llms.byAiBots += 1;
      if (entry.status === 404) llms.status404 += 1;
      if (entry.status === 200) llms.status200 += 1;
    }

    if (!bot) continue;
    aiHits += 1;
    const rec = bots[bot.name];
    rec.hits += 1;
    rec.uniqueIps.add(entry.ip);
    const cls = entry.status >= 200 && entry.status < 300 ? '2xx'
      : entry.status >= 300 && entry.status < 400 ? '3xx'
        : entry.status >= 400 && entry.status < 500 ? '4xx'
          : entry.status >= 500 && entry.status < 600 ? '5xx'
            : 'other';
    rec.statusClasses[cls] += 1;
    rec.paths.set(entry.path, (rec.paths.get(entry.path) || 0) + 1);
    aiEvents.push({ ip: entry.ip, bot: bot.name, timestampMs: entry.timestampMs, path: entry.path, status: entry.status });
  }

  const bursts = detectBursts(aiEvents, burstCount, burstWindowSeconds);
  const summaryBots = {};
  for (const def of BOT_PATTERNS) {
    const rec = bots[def.name];
    const topPaths = [...rec.paths.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, topN)
      .map(([path, hits]) => ({ path, hits }));
    summaryBots[def.name] = {
      kind: rec.kind,
      hits: rec.hits,
      uniqueIps: rec.uniqueIps.size,
      statusClasses: rec.statusClasses,
      topPaths
    };
  }

  return {
    totalLines,
    parsedLines,
    unparsedLines,
    aiHits,
    burstRule: { count: burstCount, windowSeconds: burstWindowSeconds },
    bots: summaryBots,
    llmsTxt: llms,
    bursts,
    note: 'User-Agent можно подделать: для строгой проверки сверяйте IP с официальными диапазонами ботов и reverse DNS.'
  };
}

module.exports = {
  BOT_PATTERNS,
  parseClfTimestamp,
  detectBot,
  parseLogLine,
  parseAiLogs
};
