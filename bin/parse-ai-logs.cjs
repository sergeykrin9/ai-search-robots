#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const { parseAiLogs } = require('../lib/ai-log-parser.cjs');

const usage = [
  'Использование:',
  '  node bin/parse-ai-logs.cjs <access.log|-> [опции]',
  'Опции:',
  '  --json                  Вывод в формате JSON',
  '  --burst-count <N>       Порог burst-запросов с 1 IP (по умолчанию 10)',
  '  --burst-window <sec>    Окно burst в секундах (по умолчанию 10)',
  '  --top <N>               Сколько популярных путей показать на бота (по умолчанию 5)'
].join('\n');

function parseArgs(argv) {
  const opts = { json: false, burstCount: 10, burstWindowSeconds: 10, topN: 5, help: false };
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--burst-count') opts.burstCount = Number(argv[++i]);
    else if (a === '--burst-window') opts.burstWindowSeconds = Number(argv[++i]);
    else if (a === '--top') opts.topN = Number(argv[++i]);
    else if (a.startsWith('--')) throw new Error(`Неизвестный флаг: ${a}`);
    else positional.push(a);
  }
  return { opts, positional };
}

try {
  const { opts, positional } = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(usage);
    process.exit(0);
  }
  if (positional.length !== 1) {
    console.error(usage);
    process.exit(2);
  }
  const file = positional[0];
  const content = file === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(file, 'utf8');
  const report = parseAiLogs(content, opts);

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Строк: ${report.totalLines} (разобрано ${report.parsedLines}, пропущено ${report.unparsedLines}, ИИ-ботов: ${report.aiHits})`);
    console.log('БОТ\tТИП\tХИТЫ\tIP\t2xx\t4xx');
    for (const [name, data] of Object.entries(report.bots)) {
      console.log([name, data.kind, data.hits, data.uniqueIps, data.statusClasses['2xx'], data.statusClasses['4xx']].join('\t'));
    }
    console.log(`/llms.txt\ttotal=${report.llmsTxt.total}\tai_bots=${report.llmsTxt.byAiBots}\t200=${report.llmsTxt.status200}\t404=${report.llmsTxt.status404}`);
    if (report.bursts.length) {
      console.log('ПОДОЗРИТЕЛЬНЫЕ BURST-ЗАПРОСЫ:');
      for (const b of report.bursts) {
        console.log(`  BURST\t${b.bot}\t${b.ip}\t${b.count} req / ${b.windowSeconds}s\t${b.firstSeen}..${b.lastSeen}`);
      }
    } else {
      console.log(`Подозрительных burst (>=${report.burstRule.count} за ${report.burstRule.windowSeconds}s): нет`);
    }
    console.error(report.note);
  }
} catch (err) {
  console.error(err.message);
  process.exit(2);
}
