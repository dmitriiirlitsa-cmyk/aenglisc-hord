import { lookupLevel } from './cefr.js';

// Список значений слова из английского Викисловаря (CC BY-SA 4.0). Модель сверяется с ним,
// чтобы не терять значения: по памяти она каждый раз вспоминает разный набор.
const API = 'https://en.wiktionary.org/api/rest_v1/page/definition/';
const TIMEOUT = 4000; // мс: словарь не ответил — статья пишется без него
const MAX_SENSES = 45; // на все части речи вместе
const MAX_LENGTH = 140;
const CACHE_SIZE = 200;
const cache = new Map(); // слово -> группы значений из pickSenses; null — слова в словаре нет

const strip = (html = '') =>
  html
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

const cut = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const SKIP = /\b(obsolete|archaic|torture|execution)\b|^Senses relating to/i;

// Из ответа Викисловаря — список { pos, senses }. Значения с примером полезнее: остальные чаще редкие
export function pickSenses(data) {
  const entries = (data?.en || []).filter((e) => e.partOfSpeech !== 'Symbol');
  const biggest = Math.max(0, ...entries.map((e) => e.definitions.length));
  const groups = entries
    // Побочные части речи (run как прилагательное — 5 значений против 72) только сбивают модель
    .filter((e) => e.definitions.length >= biggest * 0.1)
    .map((e) => {
      const seen = new Set();
      const all = e.definitions
        .map((d) => ({ text: strip(d.definition), example: Boolean(d.examples?.length) }))
        .filter((d) => d.text && !SKIP.test(d.text) && !seen.has(d.text) && seen.add(d.text));
      // Общее значение повторяет внутри себя текст вложенных — оставляем только вложенные
      const own = all.filter((d) => !all.some((x) => x !== d && x.text.length > 15 && d.text.includes(x.text)));
      const useful = own.filter((d) => d.example);
      return { pos: e.partOfSpeech, senses: useful.length >= 3 || own.length > 12 ? useful : own };
    })
    .filter((g) => g.senses.length);

  // Место делится по очереди, чтобы глагол не вытеснил существительное
  const taken = groups.map(() => 0);
  for (let left = MAX_SENSES, moved = true; left > 0 && moved; ) {
    moved = false;
    groups.forEach((g, i) => {
      if (left > 0 && taken[i] < g.senses.length) {
        taken[i]++;
        left--;
        moved = true;
      }
    });
  }
  return groups.map((g, i) => ({ pos: g.pos, senses: g.senses.slice(0, taken[i]).map((s) => cut(s.text, MAX_LENGTH)) }));
}

// Главные значения — подробно, остальные — одной строкой: точные числа модель соблюдает лучше общих слов
function task(groups) {
  const total = groups.reduce((n, g) => n + g.senses.length, 0);
  return `
### Как составить раздел «Значения» по этой справке
- Пунктов в списке — не больше ${Math.min(6, Math.max(2, total))}: только самые важные, частые в обычной жизни.
- Один пункт — одна ситуация. Не сливай в общий пункт то, что по-русски говорят разными глаголами: лишнее уходит в строку «Реже».
- Одно слово — одна статья: ${groups.map((g) => g.pos.toLowerCase()).join(' и ')} — всё в одном общем списке. Не пиши отдельную статью или второй заголовок для другой части речи.
- Порядок в справке не говорит о важности: самое частое значение может стоять в конце.
- Под каждым пунктом с новой строки и с отступом в три пробела — короткий пример курсивом и его перевод: *He grew a beard.* — Он отрастил бороду.
${total > 8 ? '- После списка с новой строки: **Реже:** ещё 3–6 живых значений через точку с запятой, каждое как «перевод (*короткое английское сочетание*)».\n' : ''}- Перевод значения должен точно соответствовать своему примеру.
- Жаргон про наркотики и криминал пропускай, если это не основное значение слова.`;
}

// «Ещё значения»: то, чего не было в статье и в прошлых ответах
function moreTask(word, given) {
  return `
### Ученик просит ЕЩЁ значения слова «${word}»
- Ответь только новыми значениями, без остальных разделов статьи и без блока lexi-meta. Начни с заголовка «## Ещё значения: ${word}».
${given.length ? `- Уже были, НЕ повторяй ни их, ни близкие по смыслу: ${given.join('; ')}.\n` : ''}- Дай до 8 следующих по важности живых значений нумерованным списком. Бери их только из справки или если твёрдо уверен, что они есть в больших словарях. Осталось одно-два — дай одно-два, не выдумывай и не дроби старые. Если не осталось — скажи это одной строкой.
- Значения, которые раньше были только названы в строке «Реже», теперь разбери подробно.
- Вид пункта: **перевод** (CEFR, часть речи по-английски) — короткое пояснение; с новой строки и с отступом в три пробела пример курсивом и его перевод: *He grew a beard.* — Он отрастил бороду.
- Перевод значения должен точно соответствовать своему примеру. Устаревшее, узкие термины и жаргон про наркотики и криминал пропускай.`;
}

const normalize = (text) =>
  text.trim().toLowerCase().replace(/’/g, "'").replace(/^to (?=\S)/, '').replace(/[.!?…]+$/, '').trim();

// Просьба вида «ещё», «ещё значения», «все значения draw», «Ещё значения: draw», «more meanings of draw».
// Возвращает { word, given } или null. history — сообщения Gemini до последнего вопроса
export function moreRequest(question, history) {
  const text = normalize(question).replace(/ё/g, 'е');
  const answers = history.filter((m) => m.role === 'model').map((m) => m.parts[0].text);
  const bare = /^(а |и |дай |давай |покажи )?(еще|больше|more)( пожалуйста| please)?$/.test(text);
  const named = /(еще|все|остальн|други|больше|редки|more|all|other).*(значени|meaning|sense)/.test(text);
  // Просто «ещё» относится к значениям, только если последним ответом были они, а не примеры или предлоги
  if (!named && !(bare && /^##\s+(Ещё з|З)начения/m.test(answers.at(-1) || ''))) return null;

  const wordOf = (answer) => (answer.match(/^#\s+(.+?)\s*\[/m) || answer.match(/^##\s+Ещё значения:\s*(.+)$/m))?.[1];
  const asked = (named ? text : '')
    .replace(/^.*(значени[а-я]*|meanings?|senses?)/, '')
    .replace(/^\s*(:|of |for |слова |у )\s*/, '')
    .match(/[a-z][a-z' -]*/)?.[0]
    .trim();
  const word = normalize((asked || answers.map(wordOf).filter(Boolean).at(-1) || '').replace(/[*_]/g, ''));
  if (!word) return null;

  const given = answers
    .filter((a) => normalize((wordOf(a) || '').replace(/[*_]/g, '')) === word)
    .flatMap((a) => (a.match(/^##\s+(?:Ещё з|З)начения[\s\S]*?(?=\n## |$(?![\s\S]))/m)?.[0] || '').match(/^\d+\.\s+\*\*.+?\*\*/gm) || [])
    .map((x) => x.replace(/^\d+\.\s+|\*\*/g, ''));
  return { word, given: [...new Set(given)] };
}

// Одна статья Викисловаря: группы значений, null — английской статьи нет, undefined — словарь не ответил
async function fetchSenses(title) {
  try {
    const res = await fetch(API + encodeURIComponent(title.replace(/ /g, '_')), {
      headers: { 'User-Agent': 'dictionary-site/1.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (res.status === 404) return null;
    if (!res.ok) return undefined;
    const data = await res.json();
    return data.en?.length ? pickSenses(data) : null;
  } catch {
    return undefined;
  }
}

// word — в нижнем регистре
async function loadSenses(word) {
  if (cache.has(word)) return cache.get(word);
  let groups = await fetchSenses(word);
  // Имена, названия и сокращения записаны с большой буквы: London, Monday, NASA
  if (groups === null) {
    const variants = [word.replace(/(^|[ -])[a-z]/g, (c) => c.toUpperCase()), ...(word.length <= 6 ? [word.toUpperCase()] : [])];
    const found = await Promise.all(variants.map(fetchSenses));
    groups = found.find(Boolean) || (found.includes(undefined) ? undefined : null);
  }
  if (groups === undefined) return undefined; // временный сбой не запоминаем
  if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value);
  cache.set(word, groups);
  return groups;
}

const WORD = /^[a-z][a-z'-]*( [a-z'-]+){0,3}$/;

// Слова нет в словаре — главный источник выдумок: модель охотно сочиняет статью по звучанию
function missingHint(word) {
  return word.includes(' ')
    ? `## Проверка по словарю: «${word}»
Отдельной статьи о таком выражении в словаре нет. Скорее всего, это обычное сочетание слов, фраза или ошибка.
- НЕ выдавай его за идиому, фразовый глагол или устойчивое выражение и не придумывай ему особого значения.
- Если это понятное сочетание или предложение — коротко объясни буквальный смысл и проверь, естественно ли оно звучит. Если похоже на искажённую идиому — назови настоящую.
- Статью об одном из слов этой фразы не пиши, если о нём не спрашивали.
- Если это предложение (есть, кто и что делает, пусть и с ошибками) — просто проверь его и исправь. Про поиск информации и словарь ничего не пиши.
- Иначе, если фраза выглядит как идиома или смысла не видно, начни дословно: «Не удалось найти информацию по фразе «${word}».»
- Фраз «я не знаю» и «я не уверен» не пиши.`
    : `## Проверка по словарю: «${word}»
Слова «${word}» в словаре НЕТ.
- НЕ пиши о нём словарную статью, перевод, транскрипцию, уровень, примеры, предлоги и блок lexi-meta. Не выводи значение из звучания или частей слова. Не утверждай, что оно «встречается в сленге» или в интернете, — ты этого не знаешь.
- Если это явная опечатка (переставлена, пропущена или лишняя одна-две буквы) — напиши «Не удалось найти информацию по слову «${word}». Вероятно, вы имели в виду …» и сразу, не дожидаясь подтверждения, дай обычный полный ответ про правильное слово (с блоком lexi-meta для него).
- Иначе ответь в 2–3 строки. Начни дословно: «Не удалось найти информацию по слову «${word}».» Затем предложи до трёх похожих по написанию настоящих слов и попроси прислать предложение, где оно встретилось.`;
}

// Словарь не ответил: проверить слово нечем, поэтому просим модель быть осторожнее
const uncheckedHint = (word) => `## Проверка по словарю: «${word}»
Словарь сейчас недоступен. Если ты не уверен, что «${word}» существует, ответь: «Не удалось найти информацию по ${word.includes(' ') ? 'фразе' : 'слову'} «${word}».» — и не придумывай значение.`;

// Английские слова внутри вопроса на русском: «что значит X», «Предлоги: X», «разница между X и Y»
const englishParts = (text) => [...new Set((text.match(/[a-z][a-z'-]*(?: [a-z][a-z'-]*)*/g) || []).map((x) => x.trim()))].slice(0, 3);

// Справка для модели к последнему вопросу; more — результат moreRequest
export async function sensesHint(question, more = null) {
  const text = normalize(question).replace(/^(compare with|difference between) /, '');
  // «что значит draw» — такая же просьба о статье, как просто «draw»
  const asked = text.match(/^(?:что (?:значит|означает|такое)|значение(?: слова)?|перевод(?: слова)?|переведи)\s*:?\s*([a-z][a-z' -]*)$/)?.[1];
  const word = more ? more.word : asked || text;

  if (!WORD.test(word)) {
    if (!/[а-яё]/.test(text)) return more ? moreTask(word, more.given) : '';
    const parts = englishParts(text).filter((p) => WORD.test(p));
    const found = await Promise.all(parts.map(loadSenses));
    return parts.filter((_, i) => found[i] === null && !lookupLevel(parts[i])).map(missingHint).join('\n\n');
  }

  const groups = await loadSenses(word);
  if (!groups && !lookupLevel(word)) {
    if (groups === null) return missingHint(word);
    if (!more) return uncheckedHint(word);
  }
  const list = groups?.length
    ? `## Справка: значения «${word}» из словаря\n${groups
        .map((g) => `${g.pos}:\n${g.senses.map((s) => `- ${s}`).join('\n')}`)
        .join('\n')}\n`
    : '';
  if (more) return list + moreTask(word, more.given); // просьбу выполняем и без словаря
  return list && list + task(groups);
}
