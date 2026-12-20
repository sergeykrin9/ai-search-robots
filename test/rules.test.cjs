const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const { join } = require('node:path');
const { check, page, report, maxBytes, InputError } = require('../docs/robots.js');

const read = file => readFileSync(join(__dirname, '../examples', file), 'utf8');
const result = (text, path = '/', index = 0) => check(text, path).results[index];
const blocked = (rules, path) => result('User-agent: *\n' + rules, path).blocked;

test('The sample changes search only', () => {
  const a = check(read('atelier.txt'), '/uslugi/hudi/');
  const b = check(read('atelier-open.txt'), '/uslugi/hudi/');
  assert.equal(a.blocked, 1);
  assert.equal(a.results[0].line, 5);
  assert.equal(b.blocked, 0);
  assert.deepEqual(a.results.slice(1), b.results.slice(1));
  assert.equal(b.results[4].line, 8);
  assert.ok(b.results[4].blocked);
});
test('An explicit group does not inherit global rules', () => {
  const out = check('User-Agent: *\nDisallow: /\nUser-agent: oaI-SearchBot\nAllow: /news', 'https://example.org/');
  assert.equal(out.blocked, 3);
  assert.equal(out.results[0].reason, 'no-rule');
});
test('Blank rules have no effect and start a new group', () => {
  const a = check('User-agent: *\nDisallow:\nUser-agent: GPTBot\nDisallow: /', '/');
  assert.equal(a.blocked, 0);
  assert.ok(a.results[4].blocked);
});
test('A single rule can cover multiple agents', () => {
  const text = '\ufeffUser-agent: Googlebot\r\nUser-agent: PerplexityBot\r\nDisallow: /x  # note';
  assert.deepEqual(check(text, '/x').results.map(x => x.line), [null,3,3,null,null]);
});
test('Multiple matching groups and names with versions', () => {
  const input = 'USER-agent: oai-searchbot/1.1\nDisallow: /\nUser-agent: OAI-SEARCHBOT\nAllow: /store';
  assert.equal(result(input, '/').line, 2);
  assert.equal(result(input, '/store').line, 4);
});
test('YandexBot overrides Yandex, then falls back to *', () => {
  let text = 'User-agent: *\nDisallow: /\nUser-agent: Yandex\nAllow: /\nClean-param: ref /';
  assert.equal(result(text, '/', 3).group, 'yandex');
  text += '\nUser-agent: YandexBot\nDisallow: /shop';
  assert.equal(result(text, '/shop', 3).line, 7);
  assert.equal(result(text, '/', 3).blocked, false);
});
test('Path uses the origin and ignores the fragment', () => {
  assert.deepEqual(page('https://example.org:8090/catalog?foo=1#no'), {path:'/catalog?foo=1',file:'https://example.org:8090/robots.txt',robots:false});
  assert.equal(page('пример.рф/цена').file, 'https://xn--e1afmkfd.xn--p1ai/robots.txt');
  assert.equal(page('/x').file, null);
});
test('A copied report contains no URLs, query strings or verbatim rules', () => {
  const r = report(check('User-agent: *\nDisallow: /private', 'https://example.org/private?q=never'));
  assert.match(r, /строка 2/);
  assert.doesNotMatch(r, /example|private|Disallow|never/);
});
const cases = [
  ['longest prefix wins', 'Allow: /x/y\nDisallow: /x', '/x/y', false],
  ['equal length favours Allow', 'Allow: /x\nDisallow: /x', '/x', false],
  ['capitalization matters', 'Disallow: /Store', '/store', false],
  ['query counts', 'Disallow: /*?promo=*', '/x?promo=test', true],
  ['literal path end', 'Disallow: /a$', '/a?x=1', false],
  ['star can be empty', 'Disallow: /a*b$', '/ab', true],
  ['no overlap for stars', 'Disallow: /abc*bc$', '/abc', false],
  ['suffix match', 'Disallow: /*.png$', '/a/b.png#asset', true],
  ['anchored beginning', 'Disallow: /a', '/b/a', false],
  ['regex punctuation is literal', 'Disallow: /[a].+', '/aZ', false],
  ['unicode', 'Disallow: /цены', '/%d1%86%D0%B5%D0%BD%D1%8B', true],
  ['unreserved escape', 'Disallow: /ab%63', '/abc', true],
  ['preserve encoded slash', 'Disallow: /a/b', '/a%2fb', false],
  ['escaped wildcard stays escaped', 'Disallow: /x%2A', '/xabc', false],
  ['encoded hash is not a comment', 'Disallow: /a%23b', '/a%23b', true],
  ['robots.txt is implicitly accessible', 'Disallow: /', '/robots.txt', false],
  ['comment after an empty rule', 'Disallow: # test', '/x', false],
  ['many wildcards do not trigger regex backtracking', 'Disallow: /' + 'a*'.repeat(1600) + 'b$', '/' + 'a'.repeat(1800), false]
];
for (const [name, rules, path, expected] of cases) test(name, () => assert.equal(blocked(rules, path), expected));

for (const [i, value] of ['', 'javascript:confirm(1)', '//shop.test', 'ftp://example.org/', 'https://me:pw@example.org', '/bad%a', '/a b', '/a\\b'].entries())
  test('Invalid address ' + i, () => assert.throws(() => page(value), InputError));
for (const [i, value] of ['', '# comment', '<html>404</html>', 'User-agent: *\nDisalow: /', 'Allow: /', 'User-agent: *\nDisallow: nope', 'User-agent: \nAllow: /', 'a'.repeat(maxBytes+1)].entries())
  test('Invalid input ' + i, () => assert.throws(() => check(value, '/'), InputError));

const run = (args, input) => spawnSync(process.execPath, [join(__dirname, '../bin/check.cjs'), ...args], {input, encoding:'utf8'});
test('JSON and exit code when search is blocked', () => {
  const p = run(['-', '/uslugi/', '--json', '--fail-on-block'], read('atelier.txt'));
  assert.equal(p.status, 1);
  assert.equal(JSON.parse(p.stdout).blocked, 1);
});
test('Closed GPTBot alone does not fail a search test', () => {
  const p = run(['-', '/uslugi/', '--fail-on-block'], read('atelier-open.txt'));
  assert.equal(p.status, 0);
  assert.match(p.stdout, /GPTBot\ttraining\tBLOCK/);
});
test('Malformed input is distinct from a restriction', () => {
  const p = run(['-', '/', '--json'], Buffer.from([0xff,0x00]));
  assert.equal(p.status, 2);
  assert.equal(JSON.parse(p.stderr).error, 'format');
});

test('Content-Signal and custom records do not obscure a valid rule', () => {
  const data = 'User-agent: *\nContent-Signal: search=yes, ai-train=no\nContent-Usage: x\nNoindex: /print\nDisallow: /closed';
  const checked = check(data, '/closed');
  assert.equal(checked.blocked, 4);
  assert.equal(checked.results[0].line, 5);
  assert.deepEqual(checked.skipped, [2, 3, 4]);
  assert.equal(check(data, '/print').blocked, 0);
});
test('Extension between user agents preserves both members of a group', () => {
  const data = 'User-agent: Googlebot\nOther-Record: x\nUser-agent: Yandex\nDisallow: /x';
  assert.deepEqual(check(data, '/x').results.map(r => r.line), [null,null,4,4,null]);
});
test('Content directives do not grant or refuse GPTBot access', () => {
  const data = 'User-agent: *\nContent-Signal: search=yes, ai-train=no\nAllow: /';
  assert.equal(result(data, '/', 4).blocked, false);
  assert.equal(result(data + '\nUser-agent: GPTBot\nDisallow: /','/',4).blocked, true);
});
test('No agent, malformed keys and HTML still fail', () => {
  for (const data of ['Content-Signal: search=yes', 'User-agent: *\nnot a key: /', '<html>\nUser-agent: *\nAllow: /', 'User-agent: *\nDissallow: /'])
    assert.throws(() => check(data, '/'), InputError);
});
test('Initial wildcard for Yandex matches a query but not a fragment', () => {
  const data = 'User-agent: Yandex\nDisallow: *?utm_';
  const out = check(data, '/shop?utm_source=test');
  assert.equal(out.blocked, 1);
  assert.equal(out.results[3].line, 2);
  assert.equal(out.results[0].blocked, false);
  assert.equal(check(data, '/shop#?utm_source=test').blocked, 0);
  assert.deepEqual(out.masks, [2]);
});
test('Leading wildcard with and without a terminal anchor', () => {
  assert.ok(blocked('Disallow: *.pdf', '/folder/guide.pdf?view=1'));
  assert.ok(blocked('Disallow: *.pdf$', '/guide.pdf'));
  assert.ok(!blocked('Disallow: *.pdf$', '/guide.pdf?view=1'));
  assert.ok(!blocked('Disallow: *.pdf', '/guide.PDF'));
});
test('Specific allow wins over an initial wildcard', () => {
  assert.equal(blocked('Disallow: *.pdf$\nAllow: /public/guide.pdf$', '/public/guide.pdf'), false);
});
test('Report has a placeholder without copying file, unknown fields or URL', () => {
  const text = report(check('User-agent: *\nOther: secret\nDisallow: *.pdf', 'https://example.org/private.pdf'));
  assert.match(text, /Страница: \(вставьте ссылку перед отправкой\)/);
  assert.doesNotMatch(text, /example|private|secret|Other|\.pdf/);
});
