#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const { check, warnings, InputError, maxBytes } = require('../docs/robots.js');

function read(file) {
  const fd = file === '-' ? 0 : fs.openSync(file, 'r');
  const buf = Buffer.alloc(maxBytes + 1);
  let used = 0;
  try {
    while (used < buf.length) {
      const n = fs.readSync(fd, buf, used, buf.length - used);
      if (!n) break;
      used += n;
    }
    if (used > maxBytes) throw new InputError('size', 'Файл больше 500 КиБ.');
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf.subarray(0, used)); }
    catch { throw new InputError('format', 'Сохраните файл в UTF-8.'); }
  } finally { if (fd !== 0) fs.closeSync(fd); }
}

const args = process.argv.slice(2);
const flags = new Set(args.filter(a => a.startsWith('--')));
const params = args.filter(a => !a.startsWith('--'));
const usage = 'node bin/check.cjs <file|-> <address|/path> [--json] [--fail-on-block]';
if (flags.has('--help')) { console.log(usage); process.exit(0); }
try {
  if (params.length !== 2 || [...flags].some(f => !['--json', '--fail-on-block'].includes(f)))
    throw new InputError('usage', usage);
  const out = check(read(params[0]), params[1]);
  if (flags.has('--json')) console.log(JSON.stringify(out, null, 2));
  else {
    for (const note of warnings(out)) console.error(note);
    for (const row of out.results)
      console.log([row.token, row.kind, row.blocked ? 'BLOCK' : 'OPEN', row.line ? '#' + row.line : row.reason, row.rule || ''].join('\t'));
  }
  if (out.blocked && flags.has('--fail-on-block')) process.exitCode = 1;
} catch (error) {
  const e = error instanceof InputError ? error : new InputError('read', 'Не удалось прочитать файл.');
  console.error(flags.has('--json') ? JSON.stringify({ error: e.code, line: e.line, message: e.message }) : e.message);
  process.exitCode = 2;
}
