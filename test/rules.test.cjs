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
