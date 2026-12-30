'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { join } = require('node:path');
const { parseAiLogs, detectBot, parseClfTimestamp } = require('../lib/ai-log-parser.cjs');

test('detectBot matches YandexAdditional before YandexBot and distinguishes OpenAI bots', () => {
  assert.equal(detectBot('Mozilla/5.0 (compatible; YandexAdditional/1.0; +http://yandex.com/bots) YandexBot/3.0').name, 'YandexAdditional');
  assert.equal(detectBot('Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)').name, 'YandexBot');
  assert.equal(detectBot('Mozilla/5.0 (compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)').name, 'OAI-SearchBot');
  assert.equal(detectBot('Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)').name, 'GPTBot');
  assert.equal(detectBot('ChatGPT-User/1.0').name, 'ChatGPT-User');
  assert.equal(detectBot('Mozilla/5.0 (compatible; PerplexityBot/1.0)').name, 'PerplexityBot');
  assert.equal(detectBot('ClaudeBot/1.0 (+mailto:claudebot@anthropic.com)').name, 'ClaudeBot');
  assert.equal(detectBot('Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36'), null);
});

test('parseClfTimestamp converts Nginx timezone offsets accurately', () => {
  const ts = parseClfTimestamp('30/Dec/2026:15:00:00 +0300');
  assert.equal(new Date(ts).toISOString(), '2026-12-30T12:00:00.000Z');
});

test('parseAiLogs parses Nginx combined logs and Caddy JSON logs, tracks /llms.txt and bursts', () => {
  const lines = [
    '203.0.113.10 - - [30/Dec/2026:12:00:00 +0000] "GET /services/ HTTP/1.1" 200 4123 "-" "Mozilla/5.0 (compatible; OAI-SearchBot/1.0)"',
    '203.0.113.11 - - [30/Dec/2026:12:00:02 +0000] "GET /llms.txt HTTP/1.1" 200 980 "-" "ClaudeBot/1.0"',
    '203.0.113.12 - - [30/Dec/2026:12:00:03 +0000] "GET /llms.txt HTTP/1.1" 404 150 "-" "Mozilla/5.0 Chrome/131.0"',
    '203.0.113.13 - - [30/Dec/2026:12:00:04 +0000] "GET /pricing/ HTTP/1.1" 200 2048 "-" "PerplexityBot/1.0"',
    '203.0.113.14 - - [30/Dec/2026:12:00:05 +0000] "GET /blog/ HTTP/1.1" 200 3100 "-" "YandexAdditional/1.0"',
    '203.0.113.15 - - [30/Dec/2026:12:00:06 +0000] "GET / HTTP/1.1" 200 5000 "-" "YandexBot/3.0"',
    JSON.stringify({
      ts: 1798632010,
      request: { remote_ip: '198.51.100.7:54321', method: 'GET', uri: '/guide/?utm=1', headers: { 'User-Agent': ['ChatGPT-User/1.0'] } },
      status: 200
    }),
    'invalid unparseable line'
  ];

  // Add a suspicious burst of 12 GPTBot hits from one IP within 5 seconds.
  for (let i = 0; i < 12; i += 1) {
    const sec = String(i % 5).padStart(2, '0');
    lines.push(`192.0.2.55 - - [30/Dec/2026:12:01:${sec} +0000] "GET /page-${i}/ HTTP/1.1" 200 512 "-" "GPTBot/1.2"`);
  }

  const report = parseAiLogs(lines.join('\n'), { burstCount: 10, burstWindowSeconds: 10 });
  assert.equal(report.totalLines, 20);
  assert.equal(report.parsedLines, 19);
  assert.equal(report.unparsedLines, 1);
  assert.equal(report.aiHits, 18);

  assert.equal(report.bots['OAI-SearchBot'].hits, 1);
  assert.equal(report.bots.GPTBot.hits, 12);
  assert.equal(report.bots['ChatGPT-User'].hits, 1);
  assert.equal(report.bots['ChatGPT-User'].topPaths[0].path, '/guide/');
  assert.equal(report.bots.PerplexityBot.hits, 1);
  assert.equal(report.bots.ClaudeBot.hits, 1);
  assert.equal(report.bots.YandexAdditional.hits, 1);
  assert.equal(report.bots.YandexBot.hits, 1);

  assert.deepEqual(report.llmsTxt, { total: 2, byAiBots: 1, status404: 1, status200: 1 });
  assert.equal(report.bursts.length, 1);
  assert.equal(report.bursts[0].ip, '192.0.2.55');
  assert.equal(report.bursts[0].bot, 'GPTBot');
  assert.equal(report.bursts[0].count, 12);
});

test('parse-ai-logs CLI outputs JSON report for sample log', () => {
  const bin = join(__dirname, '../bin/parse-ai-logs.cjs');
  const logPath = join(__dirname, '../examples/sample-access.log');
  const p = spawnSync(process.execPath, [bin, logPath, '--json', '--burst-count', '5', '--burst-window', '10'], { encoding: 'utf8' });
  assert.equal(p.status, 0);
  const report = JSON.parse(p.stdout);
  assert.ok(report.aiHits >= 7);
  assert.equal(report.bursts.length, 1);
});
