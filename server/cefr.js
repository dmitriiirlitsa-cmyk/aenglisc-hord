// Сверка уровней CEFR со списками слов (server/cefr-data.js). Модель ставит уровни по памяти и ошибается,
// поэтому уровень из списка всегда важнее. Если слова в списках нет, уровень модели остаётся с пометкой «≈».
import LEVELS from './cefr-data.js';

// Часть речи из ответа модели (по-русски или по-английски) → коды из cefr-data.js
export function posCodes(text = '') {
  const t = String(text).toLowerCase();
  const codes = new Set();
  if (/сущ|\bnoun|\bn\./.test(t)) codes.add('n');
  if (/глаг|\bverb|\bmodal|\bv\./.test(t)) codes.add('v');
  if (/прил|прич|\badj|\bparticiple/.test(t)) codes.add('a');
  if (/нареч|\badv/.test(t)) codes.add('r');
  if (/предлог|союз|местоим|числ|междом|артикл|определит|\bprep|\bconj|\bpron|\bdet|\bnum|\binterj|\barticle/.test(t)) codes.add('o');
  return codes;
}

const clean = (word) =>
  String(word).toLowerCase().replace(/[*_`"“”]/g, '').replace(/’/g, "'").replace(/\s+/g, ' ').trim().replace(/^to (?=\S)/, '');

function entryOf(word) {
  const key = clean(word);
  if (!Object.hasOwn(LEVELS, key)) return null;
  return LEVELS[key].split(',').map((x) => ({ pos: x[0], level: x.slice(1) }));
}

const lowest = (items) => items.map((x) => x.level).sort()[0];

// Уровень слова по спискам или null. Если у частей речи разные уровни, а какая нужна — неясно,
// берётся вариант модели, когда он есть в списке, иначе самый низкий
export function lookupLevel(word, pos = '', guess = '') {
  const entry = entryOf(word);
  if (!entry) return null;
  const codes = posCodes(pos);
  if (codes.size) {
    const exact = entry.filter((x) => codes.has(x.pos));
    return exact.length ? lowest(exact) : null;
  }
  return entry.some((x) => x.level === guess) ? guess : lowest(entry);
}

const LVL = '(?:≈\\s*)?([ABC][12])(?:\\s*[–-]\\s*[ABC][12])?';
const HEADING = new RegExp(`^(#{1,4}\\s+)(.+?)(\\s*\\[[^\\]]+\\]\\s*·\\s*)${LVL}`);
const TABLE_ROW = new RegExp(`^(\\|\\s*)([^|]+?)(\\s*\\|\\s*\\[[^\\]]+\\]\\s*·\\s*)${LVL}`);
const BOLD = new RegExp(`(\\*\\*)([^*]+?)(\\*\\*\\s*\\[[^\\]]+\\]\\s*·\\s*)${LVL}(\\s*\\(([^)]*)\\))?`, 'g');
const META = /```lexi-meta\s*([\s\S]*?)```/g;

// Исправляет уровни в готовом ответе модели: в служебных блоках, заголовке, списках и таблицах.
// Уровни отдельных значений («**значение** (B2)») остаются за моделью: в списках их нет
export function applyCefr(text) {
  const metas = [];
  const out = text.replace(META, (block, json) => {
    try {
      const data = JSON.parse(json.trim());
      const fix = (m) => {
        const { approx, ...rest } = m;
        const level = lookupLevel(m.word, m.pos, m.level);
        const fixed = level ? { ...rest, level } : { ...rest, approx: true };
        metas.push(fixed);
        return fixed;
      };
      return `\`\`\`lexi-meta\n${JSON.stringify(Array.isArray(data) ? data.map(fix) : fix(data))}\n\`\`\``;
    } catch {
      return block; // битый блок пропускает и фронтенд
    }
  });

  // Разбираемое слово: уровень такой же, как в шапке карточки. Синонимы — обычно та же часть речи
  const posOf = (word) => metas.find((m) => clean(m.word) === clean(word))?.pos;
  const level = (word, pos, guess) => lookupLevel(word, pos, guess) || `≈${guess}`;

  return out
    .split('\n')
    .map((line, i, lines) => {
      if (HEADING.test(line)) {
        const nextLine = lines.slice(i + 1, i + 4).find((l) => l.trim()) || '';
        const pos = nextLine.match(/^\*([^*]+)\*/)?.[1];
        return line.replace(HEADING, (_, a, word, b, lvl) => a + word + b + level(word, posOf(word) || pos, lvl));
      }
      if (TABLE_ROW.test(line)) {
        return line.replace(TABLE_ROW, (_, a, word, b, lvl) => a + word + b + level(word, posOf(word) || metas[0]?.pos, lvl));
      }
      return line.replace(BOLD, (_, a, word, b, lvl, tail = '', note) => {
        const pos = posCodes(note).size ? note : posOf(word);
        return a + word + b + level(word, pos, lvl) + tail;
      });
    })
    .join('\n');
}

const NAMES = { n: 'noun', v: 'verb', a: 'adjective', r: 'adverb', o: 'other' };

// Справка для модели: уровни английских слов из вопроса. От них она отсчитывает уровни отдельных значений
export function cefrHint(question) {
  const found = [];
  const whole = clean(question);
  const tokens = entryOf(whole) ? [whole] : [...new Set(whole.match(/[a-z][a-z'-]*/g) || [])];
  for (const word of tokens.slice(0, 8)) {
    const entry = entryOf(word);
    if (entry) found.push(`${word}: ${entry.map((x) => `${NAMES[x.pos]} ${x.level}`).join(', ')}`);
  }
  return found.length ? `## Справка: уровни CEFR из словарного списка\n${found.join('\n')}` : '';
}
