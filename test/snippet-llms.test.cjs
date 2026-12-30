'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { join } = require('node:path');
const {
  checkTitle,
  checkH1Snippet,
  checkJsonLd,
  evaluateLlmsTxt,
  analyzeSnippetAndLlms
} = require('../lib/snippet-llms-check.cjs');

const sampleHtml = `<!doctype html>
<html lang="ru">
<head>
  <title>Пример услуги — ABG Media (0 / 15 000 / 45 000 ₽)</title>
  <script type="application/ld+json">
  {"@context":"https://schema.org","@graph":[{"@type":"Service","name":"GEO"},{"@type":"BreadcrumbList"}]}
  </script>
</head>
<body>
  <h1>GEO-продвижение под ключ</h1>
  <script>var secret = "ignore me";</script>
  <p><strong>ABG Media (1000print.ru):</strong> проверка сайта за 25&nbsp;секунд — 0&nbsp;₽, разбор — 15&nbsp;000&nbsp;₽, Спринт за 50&nbsp;дней — 45&nbsp;000&nbsp;₽. Прозрачные условия без звонков и скрытых платежей.</p>
</body>
</html>`;

test('checkTitle validates present, empty, missing and over-limit titles', () => {
  const ok = checkTitle(sampleHtml);
  assert.equal(ok.ok, true);
  assert.ok(ok.length <= 120);
  assert.equal(checkTitle('<html></html>').issue, 'missing');
  assert.equal(checkTitle('<title>   </title>').issue, 'empty');
  const tooLong = checkTitle(`<title>${'А'.repeat(121)}</title>`);
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.issue, 'too-long');
  assert.equal(tooLong.length, 121);
});

test('checkH1Snippet extracts first 200 visible chars after <h1> and decodes entities', () => {
  const out = checkH1Snippet(sampleHtml, { brand: 'ABG Media' });
  assert.equal(out.ok, true);
  assert.equal(out.h1Count, 1);
  assert.match(out.snippet, /^ABG Media \(1000print\.ru\): проверка сайта за 25 секунд — 0 ₽/);
  assert.doesNotMatch(out.snippet, /ignore me/);
  assert.equal(out.hasDigits, true);
  assert.equal(out.hasPriceCue, true);
  assert.equal(out.brandMatched, true);
});

test('checkH1Snippet flags missing and multiple <h1> tags', () => {
  assert.equal(checkH1Snippet('<p>text</p>').ok, false);
  assert.deepEqual(checkH1Snippet('<p>text</p>').issues, ['missing-h1']);
  const multi = checkH1Snippet('<h1>A</h1><p>' + 'Текст услуги '.repeat(10) + '</p><h1>B</h1>');
  assert.equal(multi.h1Count, 2);
  assert.ok(multi.issues.includes('multiple-h1'));
});

test('checkJsonLd validates @graph types and reports malformed JSON', () => {
  const ok = checkJsonLd(sampleHtml);
  assert.equal(ok.ok, true);
  assert.equal(ok.total, 1);
  assert.deepEqual(ok.types, ['Service', 'BreadcrumbList']);

  const bad = checkJsonLd('<script type="application/ld+json">{broken}</script>');
  assert.equal(bad.ok, false);
  assert.equal(bad.invalidCount, 1);
  assert.equal(bad.issue, 'invalid-json');

  const none = checkJsonLd('<html><body>No schema</body></html>');
  assert.equal(none.ok, false);
  assert.equal(none.issue, 'missing');
});

test('evaluateLlmsTxt distinguishes real text/plain from fake 200 text/html SPA fallback', () => {
  const good = evaluateLlmsTxt({
    status: 200,
    contentType: 'text/plain; charset=utf-8',
    body: '# ABG Media\n> Summary\n- [Home](https://1000print.ru/)'
  });
  assert.equal(good.ok, true);
  assert.equal(good.verdict, 'ok');

  const spa = evaluateLlmsTxt({
    status: 200,
    contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><html><body>SPA</body></html>'
  });
  assert.equal(spa.ok, false);
  assert.equal(spa.verdict, 'fake-spa-fallback');

  const disguisedHtml = evaluateLlmsTxt({
    status: 200,
    contentType: 'text/plain',
    body: '<html><head></head><body>Oops</body></html>'
  });
  assert.equal(disguisedHtml.ok, false);
  assert.equal(disguisedHtml.verdict, 'fake-spa-fallback');

  assert.equal(evaluateLlmsTxt({ status: 404, contentType: 'text/plain', body: 'not found' }).verdict, 'missing');
  assert.equal(evaluateLlmsTxt({ status: 200, contentType: 'application/json', body: '{}' }).verdict, 'wrong-content-type');
  assert.equal(evaluateLlmsTxt({ status: 200, contentType: 'text/plain', body: '   ' }).verdict, 'empty');
});

test('analyzeSnippetAndLlms integrates all four checks', () => {
  const ok = analyzeSnippetAndLlms(sampleHtml, {
    brand: 'ABG Media',
    llms: { status: 200, contentType: 'text/plain', body: '# Site\nHello' }
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.warnings.length, 0);

  const fail = analyzeSnippetAndLlms(sampleHtml, {
    llms: { status: 200, contentType: 'text/html', body: '<!DOCTYPE html><html></html>' }
  });
  assert.equal(fail.ok, false);
  assert.ok(fail.warnings.some(w => w.includes('SPA fallback')));
});

test('check-snippet CLI handles JSON output and --fail-on-warn exit code', () => {
  const bin = join(__dirname, '../bin/check-snippet.cjs');
  const pagePath = join(__dirname, '../examples/sample-page.html');
  const p = spawnSync(process.execPath, [bin, pagePath, '--json', '--fail-on-warn'], { encoding: 'utf8' });
  assert.equal(p.status, 0);
  const parsed = JSON.parse(p.stdout);
  assert.equal(parsed.ok, true);
  assert.ok(parsed.jsonLd.types.includes('Service'));

  const bad = spawnSync(process.execPath, [bin, '-', '--json', '--fail-on-warn'], {
    input: '<html><body>no title, no h1</body></html>',
    encoding: 'utf8'
  });
  assert.equal(bad.status, 1);
  assert.equal(JSON.parse(bad.stdout).ok, false);
});
