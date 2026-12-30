#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const {
  DEFAULT_MAX_TITLE,
  MAX_HTML_BYTES,
  analyzeSnippetAndLlms,
  fetchUrlAudit
} = require('../lib/snippet-llms-check.cjs');

const usage = [
  'Использование:',
  '  node bin/check-snippet.cjs <page.html|-|https://example.com/> [опции]',
  'Опции:',
  '  --json                        Вывод в формате JSON',
  '  --fail-on-warn                Код выхода 1 при любом предупреждении',
  '  --max-title <N>               Лимит длины <title> (по умолчанию 120)',
  '  --brand <name>                Проверить наличие бренда в H1 / первых 200 знаках',
  '  --llms-file <path>            Проверить локальный файл llms.txt',
  '  --llms-status <N>             HTTP-статус для --llms-file (по умолчанию 200)',
  '  --llms-content-type <mime>    Content-Type для --llms-file (по умолчанию text/plain)',
  '  --timeout <ms>                Таймаут HTTP-запроса для URL (по умолчанию 10000)'
].join('\n');

function readFileUtf8(filePath) {
  const fd = filePath === '-' ? 0 : fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(MAX_HTML_BYTES + 1);
  let used = 0;
  try {
    while (used < buf.length) {
      const n = fs.readSync(fd, buf, used, buf.length - used);
      if (!n) break;
      used += n;
    }
    if (used > MAX_HTML_BYTES) throw new Error('Файл больше 2 МиБ.');
    return new TextDecoder('utf-8', { fatal: true }).decode(buf.subarray(0, used));
  } finally {
    if (fd !== 0) fs.closeSync(fd);
  }
}

function parseArgs(argv) {
  const opts = {
    json: false,
    failOnWarn: false,
    maxTitle: DEFAULT_MAX_TITLE,
    brand: null,
    llmsFile: null,
    llmsStatus: 200,
    llmsContentType: 'text/plain; charset=utf-8',
    timeoutMs: 10000,
    help: false
  };
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--fail-on-warn') opts.failOnWarn = true;
    else if (a === '--max-title') opts.maxTitle = Number(argv[++i]);
    else if (a === '--brand') opts.brand = argv[++i];
    else if (a === '--llms-file') opts.llmsFile = argv[++i];
    else if (a === '--llms-status') opts.llmsStatus = Number(argv[++i]);
    else if (a === '--llms-content-type') opts.llmsContentType = argv[++i];
    else if (a === '--timeout') opts.timeoutMs = Number(argv[++i]);
    else if (a.startsWith('--')) throw new Error(`Неизвестный флаг: ${a}`);
    else positional.push(a);
  }
  return { opts, positional };
}

function printHuman(result) {
  console.log(`title\t${result.title.ok ? 'OK' : 'WARN'}\t${result.title.length}/${result.title.maxLength}\t${result.title.text || '(пусто)'}`);
  console.log(`h1+200\t${result.h1Snippet.ok ? 'OK' : 'WARN'}\t${result.h1Snippet.length}/${result.h1Snippet.targetLength}\t${result.h1Snippet.snippet || '(пусто)'}`);
  console.log(`json-ld\t${result.jsonLd.ok ? 'OK' : 'WARN'}\t${result.jsonLd.validCount}/${result.jsonLd.total}\t${result.jsonLd.types.join(', ') || '(нет)'}`);
  if (result.llmsTxt) {
    console.log(`llms.txt\t${result.llmsTxt.ok ? 'OK' : 'WARN'}\tHTTP ${result.llmsTxt.status}\t${result.llmsTxt.verdict}\t${result.llmsTxt.contentType || '(no Content-Type)'}`);
  }
  for (const w of result.warnings) console.error('WARN:', w);
}

(async () => {
  let opts;
  let positional;
  try {
    ({ opts, positional } = parseArgs(process.argv.slice(2)));
  } catch (err) {
    console.error(err.message);
    process.exit(2);
  }

  if (opts.help) {
    console.log(usage);
    process.exit(0);
  }
  if (positional.length !== 1 || !Number.isInteger(opts.maxTitle) || opts.maxTitle <= 0) {
    console.error(usage);
    process.exit(2);
  }

  const target = positional[0];
  try {
    let result;
    if (/^https?:\/\//i.test(target)) {
      result = await fetchUrlAudit(target, {
        maxTitle: opts.maxTitle,
        brand: opts.brand,
        timeoutMs: opts.timeoutMs
      });
    } else {
      const html = readFileUtf8(target);
      const llms = opts.llmsFile
        ? {
            status: opts.llmsStatus,
            contentType: opts.llmsContentType,
            body: readFileUtf8(opts.llmsFile)
          }
        : null;
      result = analyzeSnippetAndLlms(html, {
        maxTitle: opts.maxTitle,
        brand: opts.brand,
        llms
      });
    }

    if (opts.json) console.log(JSON.stringify(result, null, 2));
    else printHuman(result);

    if (!result.ok && opts.failOnWarn) process.exitCode = 1;
  } catch (err) {
    console.error(opts.json ? JSON.stringify({ error: err.message }) : err.message);
    process.exitCode = 2;
  }
})();
