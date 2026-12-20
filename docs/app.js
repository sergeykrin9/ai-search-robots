'use strict';
const labels = {
  "before": "Разрешить поиск в примере",
  "after": "Вернуть запрет в примере",
  "sampleLead": "В примере мастерская закрыла раздел услуг от поиска ChatGPT. Нажмите кнопку и посмотрите, что изменится в строке 5. На вашем сайте ничего не изменится.",
  "afterLead": "Запрет для поиска ChatGPT снят только в примере. Запрет для обучения остался в строке 8.",
  "block": "Запрет для этой страницы у {count} из 4 поисковых роботов",
  "free": "Для этой страницы запретов нет (проверены 4 поисковых робота)",
  "passed": "Нет запрета",
  "blocked": "Есть запрет",
  "noRule": "Правила для этого робота не запрещают читать страницу.",
  "noGroup": "Файл не задаёт правил для этого робота. Запрета нет.",
  "private": "В сообщении будут имена роботов, результат и номера строк. Адрес страницы и текст файла останутся у вас."
};
const original = "User-agent: *\nAllow: /\n\nUser-agent: OAI-SearchBot\nDisallow: /uslugi/\n\nUser-agent: GPTBot\nDisallow: /";
const corrected = "User-agent: *\nAllow: /\n\nUser-agent: OAI-SearchBot\nAllow: /uslugi/\n\nUser-agent: GPTBot\nDisallow: /";
const el = id => document.getElementById(id);
const api = globalThis.RobotsCheck;
let own = false, changed = false, current = null, fileVersion = 0;

function make(tag, text, className) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text) item.textContent = text;
  return item;
}
function line(row) {
  const card = make('div', '', 'record');
  const names = make('div', '', 'names');
  names.append(make('strong', row.name), make('code', row.token));
  if (row.kind === 'training') names.replaceChildren(make('strong', row.token));
  card.append(names, make('span', row.blocked ? labels.blocked : labels.passed, row.blocked ? 'bad state' : 'ok state'));
  if (row.line) {
    const proof = make('div', '', 'proof');
    proof.append(make('span', 'Строка ' + row.line), make('code', row.rule));
    card.append(proof);
  } else {
    const reason = row.reason === 'robots' ? 'Для самого robots.txt действует исключение.' :
      row.reason === 'no-rule' ? labels.noRule : labels.noGroup;
    card.append(make('div', reason, 'proof'));
  }
  return card;
}
function resetOutput() {
  current = null;
  el('manual').value = '';
  el('manual').hidden = true;
  el('copyNotice').textContent = labels.private;
  el('error').hidden = true;
  el('error').textContent = '';
  el('rows').replaceChildren();
  el('training').replaceChildren();
  el('resolved').hidden = true;
  el('radar').hidden = true;
  el('pending').hidden = false;
  for (const field of ['page','text']) el(field).removeAttribute('aria-invalid');
}
function render(out) {
  current = out;
  el('pending').hidden = true;
  el('resolved').hidden = false;
  el('warnings').textContent = api.warnings(out).join(' ');
  el('warnings').hidden = !el('warnings').textContent;
  el('radar').hidden = false;
  el('done').textContent = own ? 'Проверка robots.txt закончена · отдельный сервис' : 'Результат примера · дополнительный шаг';
  el('radarTitle').textContent = 'Упоминают ли нейросети вашу компанию, когда покупатель ищет вашу услугу?';
  el('scope').textContent = own ? 'По вашему файлу' : 'Результат примера';
  el('headline').textContent = out.blocked ? labels.block.replace('{count}', out.blocked) : labels.free;
  el('rows').replaceChildren(...out.results.filter(x => x.kind === 'search').map(line));
  el('training').replaceChildren(line(out.results.find(x => x.kind === 'training')));
  el('send').hidden = !own;
  el('try').hidden = own;
}
function showDemo() {
  const content = changed ? corrected : original;
  el('code').replaceChildren(...content.split('\n').map((value, index) => {
    const item = make('li', '', index === 4 ? (changed ? 'allowed' : 'denied') : '');
    item.append(make('code', value || ' '));
    return item;
  }));
  el('switch').textContent = changed ? labels.after : labels.before;
  el('explain').textContent = changed ? labels.afterLead : labels.sampleLead;
  render(api.check(content, 'https://atelier.example/uslugi/hudi/'));
}
function openLink() {
  const link = el('open');
  link.removeAttribute('href');
  link.setAttribute('aria-disabled','true');
  link.title = '';
  try {
    const url = api.page(el('page').value);
    if (url.file) {
      link.href = url.file;
      link.title = url.file;
      link.removeAttribute('aria-disabled');
    }
  } catch { /* Explain malformed addresses on submission. */ }
}
function mode(personal, scroll = true) {
  own = personal;
  el('own').setAttribute('aria-pressed', String(own));
  el('example').setAttribute('aria-pressed', String(!own));
  el('sample').hidden = own;
  el('form').hidden = !own;
  resetOutput();
  if (own) openLink();
  else showDemo();
  if (scroll) {
    document.querySelector('.controls').scrollIntoView({block:'start'});
    if (own) el('page').focus({preventScroll:true});
    else el('example').focus({preventScroll:true});
  }
}
function issue(message, field) {
  resetOutput();
  el('error').hidden = false;
  el('error').textContent = message;
  el(field).setAttribute('aria-invalid','true');
  el(field).focus();
  el('error').scrollIntoView({block:'nearest'});
}
el('own').onclick = () => !own && mode(true);
el('try').onclick = () => mode(true);
el('example').onclick = () => own && mode(false);
el('showSample').onclick = () => mode(false);
el('switch').onclick = () => { changed = !changed; showDemo(); };
el('page').oninput = () => { resetOutput(); openLink(); };
el('text').oninput = () => {
  ++fileVersion;
  resetOutput();
  el('fileLabel').textContent = '';
};
el('pick').onclick = () => el('file').click();
el('file').onchange = async () => {
  const file = el('file').files[0];
  if (!file) return;
  const version = ++fileVersion;
  el('file').value = '';
  el('fileLabel').textContent = '';
  el('text').value = '';
  resetOutput();
  if (file.size > api.maxBytes) return issue('Файл больше 500 КиБ. Выберите другой файл.', 'text');
  try {
    const data = new TextDecoder('utf-8', {fatal:true}).decode(await file.arrayBuffer());
    if (version !== fileVersion || !own) return;
    el('text').value = data;
    el('fileLabel').textContent = 'Файл загружен';
  } catch {
    if (version === fileVersion && own) issue('Не удалось прочитать файл. Сохраните его в UTF-8.', 'text');
  }
};
el('form').onreset = () => {
  ++fileVersion;
  resetOutput();
  el('fileLabel').textContent = '';
  setTimeout(openLink, 0);
};
el('form').onsubmit = event => {
  event.preventDefault();
  resetOutput();
  try {
    const addr = el('page').value;
    api.page(addr);
    render(api.check(el('text').value, addr));
    el('result').focus({preventScroll:true});
    if (matchMedia('(max-width: 800px)').matches) el('result').scrollIntoView({block:'start'});
  } catch (e) {
    issue(e instanceof api.InputError ? e.message : 'Не удалось разобрать файл. Проверьте исходный текст.', e.code === 'url' ? 'page' : 'text');
  }
};
el('edit').onclick = () => { el('page').focus(); el('form').scrollIntoView({block:'start'}); };
el('copy').onclick = async () => {
  const saved = current;
  if (!own || !saved) return;
  const text = api.report(saved);
  try {
    await navigator.clipboard.writeText(text);
    if (current === saved) el('copyNotice').textContent = 'Скопировано. Добавьте ссылку на страницу перед отправкой.';
  } catch {
    if (current !== saved) return;
    el('manual').value = text;
    el('manual').hidden = false;
    el('manual').focus();
    el('manual').select();
    el('copyNotice').textContent = 'Текст выделен. Скопируйте его вручную.';
  }
};
el('askCopy').onclick = async () => {
  const text = el('question').textContent;
  const fallback = el('askManual');
  fallback.hidden = true;
  try {
    await navigator.clipboard.writeText(text);
    el('askStatus').textContent = 'Вопрос скопирован. Перед отправкой добавьте ссылку на нужную страницу.';
  } catch {
    fallback.value = text;
    fallback.hidden = false;
    fallback.focus();
    fallback.select();
    el('askStatus').textContent = 'Текст выделен. Скопируйте его вручную.';
  }
};
mode(false, false);
