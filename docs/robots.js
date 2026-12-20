/* MIT · ABG Media. Pure local rules, shared by the demo and the CLI. */
(function (root) {
  'use strict';
  const bots = [
    ['OAI-SearchBot', 'ChatGPT', 'search'],
    ['PerplexityBot', 'Perplexity', 'search'],
    ['Googlebot', 'Google', 'search'],
    ['YandexBot', 'Яндекс', 'search'],
    ['GPTBot', 'Обучение OpenAI', 'training']
  ];
  const maxBytes = 500 * 1024;
  const bytes = new TextEncoder();

  class InputError extends Error {
    constructor(code, message, line) {
      super((line ? 'Строка ' + line + '. ' : '') + message);
      this.name = 'InputError';
      this.code = code;
      this.line = line;
    }
  }

  // Don't keep the hostname, credentials, query or path in the returned report.
  function page(input) {
    const value = String(input ?? '').trim();
    const fail = () => { throw new InputError('url', 'Укажите полный адрес страницы или путь от знака /.'); };
    if (!value || value.length > 4096 || /[\\\u0000-\u0020\u007f]/.test(value) || value.startsWith('//')) fail();
    const relative = value.startsWith('/');
    let url;
    try {
      if (relative) url = new URL(value, 'https://example.invalid/');
      else if (/^https?:\/\/[^/]/i.test(value)) url = new URL(value);
      else if (/^[^/:?#]+\.[^/:?#]+(?::[0-9]+)?(?:[/?#]|$)/.test(value)) url = new URL('https://' + value);
      else fail();
    } catch { fail(); }
    if (!url.hostname || url.username || url.password || !/^https?:$/.test(url.protocol)) fail();
    const path = url.pathname + url.search;
    if (/%(?![0-9a-f]{2})/i.test(path)) fail();
    return { path, file: relative ? null : url.origin + '/robots.txt', robots: url.pathname === '/robots.txt' && !url.search };
  }

  function normalize(s) {
    // RFC 9309 §2.2.2. Never turn %2F, %2A or %24 into path separators or operators.
    return s.replace(/%[0-9a-f]{2}|[^\x21-\x7e]/giu, part => {
      if (part.startsWith('%')) {
        const ch = String.fromCharCode(parseInt(part.slice(1), 16));
        return /[A-Za-z0-9._~-]/.test(ch) ? ch : part.toUpperCase();
      }
      return Array.from(bytes.encode(part), b => '%' + b.toString(16).toUpperCase().padStart(2, '0')).join('');
    });
  }

  // No regular expressions constructed from the user's file.
  function matches(pattern, path) {
    const end = pattern.endsWith('$');
    const pieces = (end ? pattern.slice(0, -1) : pattern).split('*');
    const first = pieces[0];
    if (!path.startsWith(first)) return false;
    if (pieces.length === 1) return !end || path.length === first.length;
    let after = first.length;
    for (let i = 1; i < pieces.length; ++i) {
      const piece = pieces[i];
      if (end && i === pieces.length - 1) return path.endsWith(piece) && after <= path.length - piece.length;
      if (!piece) continue;
      const index = path.indexOf(piece, after);
      if (index === -1) return false;
      after = index + piece.length;
    }
    return true;
  }

  function parse(text) {
    if (typeof text !== 'string' || !text.trim())
      throw new InputError('empty', 'Вставьте содержимое robots.txt или выберите файл.');
    if (text.length > maxBytes || bytes.encode(text).length > maxBytes)
      throw new InputError('size', 'Для проверки нужен файл размером до 500 КиБ. Частичный результат не показываем.');
    if (/^\s*</.test(text) || /[\0\ufffd]/.test(text))
      throw new InputError('format', 'Ожидается текст robots.txt в UTF-8. Проверьте, что открылась не страница ошибки.');
    const groups = [], skipped = [], masks = [];
    let group;
    const lines = text.replace(/^\ufeff/, '').split(/\r\n?|\n/);
    for (let index = 0; index < lines.length; index++) {
      const line = index + 1;
      const raw = lines[index].split('#', 1)[0].trim();
      if (!raw) continue;
      const colon = raw.indexOf(':');
      if (colon <= 0) throw new InputError('syntax', 'Проверьте название правила и двоеточие.', line);
      const key = raw.slice(0, colon).trim().toLowerCase();
      const arg = raw.slice(colon + 1).trim();
      if (key === 'user-agent') {
        if (!/^(?:\*|[a-z0-9_-]+(?:\/[0-9.]+|\*)?)$/i.test(arg))
          throw new InputError('agent', 'Укажите по одному имени робота в каждой строке User-agent.', line);
        if (!group || group.started) {
          group = { agents: new Set(), rules: [], started: false };
          groups.push(group);
        }
        group.agents.add(arg.toLowerCase().replace(/(?:\/[0-9.]+|(?<=.)\*)$/, ''));
        continue;
      }
      if (['sitemap', 'crawl-delay', 'clean-param', 'host', 'request-rate', 'visit-time'].includes(key)) continue;
      if (!['allow', 'disallow'].includes(key)) {
        // Extension records are not crawl rules. Keep line numbers, never values.
        // Do not silently approve a likely misspelling of an access rule.
        if (!/^[a-z][a-z0-9_-]*$/i.test(key) ||
            /^(?:disalow|dissallow|disalllow|disalloww|disallw|alow|alloww|useragent)$/.test(key))
          throw new InputError('syntax', 'Проверьте название правила и двоеточие.', line);
        skipped.push(line);
        continue;
      }
      if (!group) throw new InputError('group', 'Перед этим правилом нужна строка User-agent.', line);
      group.started = true;
      if (!arg) continue;
      if ((!arg.startsWith('/') && !arg.startsWith('*')) || /[\x00-\x1f\x7f]|%(?![0-9a-f]{2})/i.test(arg))
        throw new InputError('path', 'Проверьте начало пути в правиле. Первый знак должен быть / или *. Например, /prices/.', line);
      // A leading wildcard is an extension supported by Yandex.
      if (arg.startsWith('*')) masks.push(line);
      const pattern = normalize(arg);
      group.rules.push({ pattern, value: arg, allow: key === 'allow', line });
    }
    if (!groups.length)
      throw new InputError('group', 'Не найдено ни одной строки User-agent. Проверьте, что скопировали весь файл.');
    return { groups, skipped, masks };
  }

  function decide(groups, path, robots, [token, name, kind]) {
    const candidates = [token.toLowerCase()];
    if (token === 'YandexBot') candidates.push('yandex');
    candidates.push('*');
    const agent = candidates.find(t => groups.some(g => g.agents.has(t)));
    let best = null;
    if (agent && !robots) {
      for (const group of groups) {
        if (!group.agents.has(agent)) continue;
        for (const rule of group.rules) {
          if (!matches(rule.pattern, path)) continue;
          const size = rule.pattern.length;
          if (!best || size > best.pattern.length || (size === best.pattern.length && rule.allow && !best.allow))
            best = rule;
        }
      }
    }
    return {
      token, name, kind,
      group: agent ?? null,
      blocked: best ? !best.allow : false,
      line: best?.line ?? null,
      rule: best ? (best.allow ? 'Allow: ' : 'Disallow: ') + best.value : null,
      reason: robots ? 'robots' : best ? 'match' : agent ? 'no-rule' : 'no-group'
    };
  }

  function check(text, address) {
    const { path, robots } = page(address);
    const { groups, skipped, masks } = parse(text);
    const target = normalize(path);
    const results = bots.map(bot => decide(groups, target, robots, bot));
    return { blocked: results.filter(x => x.kind === 'search' && x.blocked).length, results, skipped, masks };
  }

  function warnings(out) {
    const notes = [];
    const numbers = lines => lines.slice(0, 8).join(', ') + (lines.length > 8 ? '…' : '');
    if (out.skipped.length) notes.push('При проверке пропустили дополнительные записи (строки {line}). Если вы хотели запретить доступ, покажите их разработчику.'.replace('{line}', numbers(out.skipped)));
    if (out.masks.length) notes.push('В файле есть правило со знаком * в начале пути вместо / (строка {line}). Яндекс понимает такую запись, но другие поисковые роботы могут обработать её иначе или пропустить. Уточните эту строку у разработчика.'.replace('строка {line}', (out.masks.length > 1 ? 'строки ' : 'строка ') + numbers(out.masks)));
    return notes;
  }

  function report(out) {
    const message = out.blocked
      ? 'Проверьте, нужно ли закрывать эту страницу от поиска. Если она публичная, проверьте указанные строки и доступ после изменения. Настройки обучения и закрытые разделы не меняйте.'
      : 'В этом тексте нет запрета для проверенных поисковых роботов. Если страница не появляется в поиске, проверьте ответ сервера и настройки индексации.';
    return ['Проверка robots.txt для одной страницы', 'Страница: (вставьте ссылку перед отправкой)', ...out.results.map(r =>
      r.token + (r.kind === 'training' ? ' (обучение)' : '') + ': ' +
      (r.blocked ? 'запрет' : 'нет запрета') + (r.line ? ', строка ' + r.line : '')),
      ...warnings(out), message, 'Адрес и содержимое файла исключены. Сам сайт не проверялся.'].join('\n');
  }
  const api = { check, page, report, warnings, maxBytes, InputError };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RobotsCheck = api;
})(globalThis);
