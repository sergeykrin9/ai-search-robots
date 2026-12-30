# Открыта ли ваша страница для поиска ChatGPT, Perplexity, Google и Яндекса? (`v1.1.0`)

Набор **zero-dep** утилит (MIT, Node.js 22+, без внешних зависимостей и ключей):
1. Проверка правил **`robots.txt`** для `OAI-SearchBot`, `PerplexityBot`, `Googlebot`, `YandexBot` и `GPTBot` (в браузере и CLI).
2. **`snippet-llms-check`** *(новое в v1.1)* — проверка `<title>` (`<= 120` знаков), первых 200 видимых знаков сразу после `<h1>`, валидности `application/ld+json` и честная проверка `/llms.txt` (`HTTP 200` + `text/plain` против ложного `200 text/html` SPA fallback).
3. **`ai-log-parser`** *(новое в v1.1)* — CLI-парсер `access.log` (Nginx / Apache / Caddy combined и Caddy JSON), считающий визиты `OAI-SearchBot`, `GPTBot`, `ChatGPT-User`, `PerplexityBot`, `ClaudeBot`, `YandexAdditional` и `YandexBot` + детектор подозрительных burst-запросов.

**[Открыть проверку robots.txt в браузере →](https://sergeykrin9.github.io/ai-search-robots/)** · [Без интернета](#offline) · [CLI v1.1](#cli) · [Публичный MCP ABG Media](#mcp) · [Индекс видимости ИИ — РФ 2027](https://1000print.ru/index/)

## Мастерская шьёт худи. Почему её страница закрыта для поиска ChatGPT?

Нажмите «Разрешить поиск в примере». В строке 5 изменится правило для поиска ChatGPT. В строке 8 останется запрет для обучения OpenAI. В примере использован вымышленный адрес `atelier.example/uslugi/hudi/`.

| Что проверили | [Исходный файл](examples/atelier.txt) | [После одной правки](examples/atelier-open.txt) |
| --- | --- | --- |
| Поиск ChatGPT · OAI-SearchBot | Запрет, строка 5 | Нет запрета |
| PerplexityBot, Googlebot, YandexBot | Нет запрета | Нет запрета |
| Сбор для обучения OpenAI · GPTBot | Запрет, строка 8 | Запрет, строка 8 |

Два робота OpenAI отвечают за разные задачи. В примере меняется **только** правило поиска для раздела услуг. Менять правила на своём сайте стоит после проверки того, какие страницы должны быть доступны всем.

## Как проверить свою страницу (`robots.txt`)

С телефона можно сразу открыть раздел «Как попросить разработчика проверить страницу?», скопировать вопрос и добавить ссылку перед отправкой.

1. В [демо](https://sergeykrin9.github.io/ai-search-robots/) выберите **«Проверить свой сайт»** и вставьте адрес страницы товара или услуги.
2. Откройте предложенную ссылку на `robots.txt` этого сайта. Вернитесь в демо и вставьте содержимое. Можно выбрать текстовый файл с устройства.
3. Нажмите **«Проверить правила»**. Под каждым результатом указано, какая строка сработала или почему запрета нет.
4. Нажмите **«Скопировать для разработчика»**. В сообщение попадут результаты и номера строк. Вы сами решаете, передавать ли адрес и исходный текст отдельно.

Ввод разбирается на устройстве. Сама проверка не запрашивает сайт и не отправляет текст файла. Кнопка открытия файла ведёт на указанный сайт в новой вкладке. В демо нет аналитики, внешних шрифтов или сохранения ввода в хранилище браузера.

<a id="offline"></a>
## Без интернета

[Скачайте архив](https://github.com/sergeykrin9/ai-search-robots/archive/refs/heads/main.zip), распакуйте и откройте `docs/index.html` в современном браузере. Для проверки нужен уже сохранённый текст правил. Переходы на сайты требуют сети.

<a id="cli"></a>
## Версия для терминала (`v1.1.0`, zero-dep)

Node.js 22 или новее. Установка зависимостей и API-ключи не нужны. Команды запускаются из корня проекта.

### 1. Проверка `robots.txt`

```sh
node bin/check.cjs examples/atelier.txt /uslugi/hudi/
node bin/check.cjs examples/atelier-open.txt /uslugi/hudi/ --json
node bin/check.cjs examples/atelier.txt /uslugi/hudi/ --fail-on-block
```

| Параметр | Результат |
| --- | --- |
| `--json` | Строка, текст правила, группа и результат по каждому роботу. Перед публикацией журнала удалите чувствительные пути. |
| `--fail-on-block` | Код 1 при запрете для любого из четырёх поисковых роботов. Один запрет для GPTBot не вызывает ошибку. |
| Без флагов | Таблица в терминале. Код 0 после проверки, код 2 при ошибке ввода в любом режиме. |

### 2. Новое в v1.1: `snippet-llms-check` (`<title>`, 200 знаков после `<h1>`, JSON-LD и `/llms.txt`)

Зачем: в быстром режиме ответы часто строятся по `<title>` (`<= 120` знаков) и первым 200 видимым знакам после `<h1>`, а на SPA-сайтах `/llms.txt` нередко отдаёт ложный `HTTP 200` с `Content-Type: text/html`.

```sh
# Локальный HTML (полностью офлайн)
node bin/check-snippet.cjs examples/sample-page.html --brand "Atelier Example"
node bin/check-snippet.cjs examples/sample-page.html --json --fail-on-warn

# Проверка локального llms.txt (например, симуляция SPA fallback)
node bin/check-snippet.cjs examples/sample-page.html --llms-file ./llms.txt --llms-status 200 --llms-content-type text/plain

# Живой URL (встроенный fetch Node 22+, автоматически проверяет <origin>/llms.txt)
node bin/check-snippet.cjs https://1000print.ru/ --brand "ABG Media" --json
```

| Вердикт `/llms.txt` | Что означает |
| --- | --- |
| `ok` | `HTTP 200` и `text/plain` (или `text/markdown`), тело не HTML и не пустое. |
| `fake-spa-fallback` | `HTTP 200`, но вернулся `text/html` или разметка `<!doctype html>`/`<html>` (ложноположительный SPA fallback). |
| `wrong-content-type` | `HTTP 200`, но неверный MIME-тип (например, `application/json`). |
| `missing` | `HTTP 404` или `410`. |
| `redirect` / `empty` / `http-error` | Редирект, пустой файл или ошибка сервера. |

Программный импорт: `const { analyzeSnippetAndLlms, evaluateLlmsTxt } = require('./lib/snippet-llms-check.cjs');`.

### 3. Новое в v1.1: `ai-log-parser` (реальные визиты ИИ-ботов в `access.log`)

Парсит стандартный формат Nginx / Apache combined log и JSON-логи Caddy. Отдельно учитывает `YandexAdditional` (не смешивает с `YandexBot`), `OAI-SearchBot`, `GPTBot`, `ChatGPT-User`, `PerplexityBot`, `ClaudeBot`, обращения к `/llms.txt` и подозрительные всплески запросов (burst) с одного IP.

```sh
node bin/parse-ai-logs.cjs examples/sample-access.log --burst-count 5 --burst-window 10
node bin/parse-ai-logs.cjs /var/log/nginx/access.log --json --top 10
cat /var/log/nginx/access.log | node bin/parse-ai-logs.cjs - --burst-count 15 --burst-window 10
```

> **Честная оговорка:** User-Agent легко подделать. Для строгой проверки реальных краулеров сверяйте IP из логов с официальными диапазонами провайдеров и reverse DNS.

### Тесты

```sh
npm test
# или: node --test
```

<a id="mcp"></a>
## Живой публичный MCP-сервер ABG Media: `https://1000print.ru/api/mcp`

У ABG Media (`1000print.ru`) работает открытый **Streamable HTTP** MCP-сервер **без API-ключа** (read-only, протокол `2025-11-25`):

- **Endpoint:** `https://1000print.ru/api/mcp`
- **Документация:** [https://1000print.ru/agents/](https://1000print.ru/agents/)
- **Инструменты (read-only):**
  - `get_services` — услуги ABG Media, прозрачные цены и объём работ;
  - `get_public_examples` — ссылки на опубликованные разборы и [Индекс видимости в ИИ — РФ 2027](https://1000print.ru/index/);
  - `get_radar_link` — ссылка на экран бесплатной проверки домена в AI-Радаре (запуск всегда подтверждается человеком).

### Готовый JSON-сниппет для регистрации в MCP Registry (`mcp/server.json`)

```json
{
  "$schema": "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json",
  "name": "io.github.sergeykrin9/abg-media",
  "title": "ABG Media",
  "description": "Read-only GEO service catalog, RUB pricing, public benchmarks, and AI Radar links for 1000print.ru.",
  "repository": {
    "url": "https://github.com/sergeykrin9/ai-search-robots",
    "source": "github"
  },
  "version": "1.0.0",
  "websiteUrl": "https://1000print.ru/agents/",
  "remotes": [
    {
      "type": "streamable-http",
      "url": "https://1000print.ru/api/mcp"
    }
  ]
}
```

Для публикации под доменным namespace `ru.1000print/abg-media` (после добавления DNS TXT `v=MCPv1` на apex `1000print.ru` или файла `/.well-known/mcp-registry-auth`) замените `name` на `"ru.1000print/abg-media"`. Лимит поля `description` в официальном реестре — 100 символов.

### Подключение в `awesome-mcp-servers` / клиентском конфиге (`mcpServers`)

```json
{
  "mcpServers": {
    "abg-media": {
      "url": "https://1000print.ru/api/mcp"
    }
  }
}
```

## Что означает результат `robots.txt`

Проверка показывает **правила для одной страницы**. Она не устанавливает факт посещения, попадания в индекс, показа в ответе или рекомендации компании. Googlebot и YandexBot здесь означают обход для поиска. У генеративных функций могут быть дополнительные настройки.

- Берём группы по имени робота, для Яндекса также учитываем `Yandex`. Если подходящих групп нет, используем `*`. Одинаковые группы объединяем.
- Сопоставляем путь с параметрами запроса, без фрагмента после `#`. Учитываем регистр пути, `*`, конечный `$`, комментарии и кодирование символов. Сравниваем длину нормализованных шаблонов. При равной длине отдаём приоритет `Allow`.
- Поддерживаем маски с начальной `*` по [правилам Яндекса](https://yandex.ru/support/webmaster/ru/error-dictionary/robots-txt). В стандарте RFC 9309 путь начинается с `/`. Если есть маска с начальной звёздочкой, показываем предупреждение.
- Это локальная модель общих правил. У конкретных роботов могут отличаться обработка нестандартного синтаксиса и выбор между пересекающимися шаблонами. Мы не интерпретируем `Sitemap`, `Clean-param` и ограничения частоты обхода как запреты.
- Неизвестные дополнительные записи пропускаем с указанием номера строки. При пустом файле, отсутствии группы User-agent, странице ошибки или явной ошибке записи основного правила проверка останавливается. Нужен UTF-8, максимум 500 КиБ.

[Стандарт RFC 9309](https://www.rfc-editor.org/rfc/rfc9309.html) · [OpenAI](https://developers.openai.com/api/docs/bots) · [Perplexity](https://docs.perplexity.ai/docs/resources/perplexity-crawlers) · [Google](https://developers.google.com/crawling/docs/robots-txt/robots-txt-spec) · [Яндекс](https://yandex.ru/support/webmaster/ru/robot-workings/user-agent)

## Упоминают ли нейросети вашу компанию, когда покупатель ищет вашу услугу?

- **Публичный бенчмарк:** [Индекс видимости в ИИ — РФ 2027](https://1000print.ru/index/) (обезличенные замеры по Яндексу с ИИ, ChatGPT и Gemini).
- **Эталон отчёта:** [Открытый пример на 90 ответов](https://1000print.ru/example-report/).
- **Бесплатная проверка за 25 сек:** [Открыть AI-Радар ABG Media ↗](https://1000print.ru/scan/?utm_source=github&utm_medium=referral&utm_campaign=ai_search_robots&utm_content=readme)

Открытый инструмент ABG Media · [Лицензия MIT](LICENSE)
