// Интервальное повторение по образцу Anki (вариант SM-2).
// Состояние слова лежит в поле word.srs; у нового слова этого поля нет.
const MINUTE = 60_000;
const DAY = 86_400_000;
const ROLLOVER = 4 * 3_600_000; // новые сутки начинаются в 4 утра, как в Anki
const LEARN_STEPS = [1, 10]; // минуты
const RELEARN_STEPS = [10];
const NEW_PER_DAY = 20;

export const GRADES = ['Снова', 'Трудно', 'Хорошо', 'Легко'];

// В повторение попадают только слова, отмеченные кнопкой «Учить».
// Слова, которые начали повторять до её появления, остаются в повторении
export const isStudied = (word) => word.study ?? Boolean(word.srs);

export function dayStart(time) {
  const d = new Date(time - ROLLOVER);
  d.setHours(0, 0, 0, 0);
  return d.getTime() + ROLLOVER;
}

// Возвращает новое состояние после ответа; grade: 0 «Снова» … 3 «Легко»
export function schedule(srs, grade, now = Date.now()) {
  const card = srs || { state: 'new', step: 0, interval: 0, ease: 2.5, due: now, reps: 0, lapses: 0, firstAt: now };
  const next = { ...card, reps: card.reps + 1 };
  const toReview = (days) =>
    Object.assign(next, { state: 'review', step: 0, interval: days, due: dayStart(now) + days * DAY });
  const toStep = (state, step, minutes) => Object.assign(next, { state, step, due: now + minutes * MINUTE });

  if (card.state === 'review') {
    if (grade === 0) {
      next.lapses += 1;
      next.ease = Math.max(1.3, card.ease - 0.2);
      next.interval = 1;
      return toStep('relearn', 0, RELEARN_STEPS[0]);
    }
    const hard = Math.max(card.interval + 1, Math.round(card.interval * 1.2));
    const good = Math.max(hard + 1, Math.round(card.interval * card.ease));
    const easy = Math.max(good + 1, Math.round(card.interval * card.ease * 1.3));
    next.ease = Math.max(1.3, card.ease + [-0.15, 0, 0.15][grade - 1]);
    return toReview([hard, good, easy][grade - 1]);
  }

  const relearn = card.state === 'relearn';
  const state = relearn ? 'relearn' : 'learn';
  const steps = relearn ? RELEARN_STEPS : LEARN_STEPS;
  const step = Math.min(card.step, steps.length - 1);
  if (grade === 0) return toStep(state, 0, steps[0]);
  if (grade === 1) {
    const minutes = step ? steps[step] : steps.length > 1 ? (steps[0] + steps[1]) / 2 : steps[0] * 1.5;
    return toStep(state, step, minutes);
  }
  if (grade === 2 && step + 1 < steps.length) return toStep(state, step + 1, steps[step + 1]);
  if (relearn) return toReview(card.interval + (grade === 3 ? 1 : 0));
  return toReview(grade === 3 ? 4 : 1);
}

export function intervalLabel(srs, now = Date.now()) {
  return srs.state === 'review' ? `${srs.interval} дн.` : `${Math.round((srs.due - now) / MINUTE)} мин`;
}

// Очередь на сейчас: сначала заученное в этом сеансе, потом повторение, потом новые слова
export function buildQueue(words, now = Date.now()) {
  const byDue = (a, b) => a.srs.due - b.srs.due;
  const learning = words.filter((w) => w.srs?.state === 'learn' || w.srs?.state === 'relearn').sort(byDue);
  const review = words.filter((w) => w.srs?.state === 'review' && w.srs.due <= now).sort(byDue);
  const startedToday = words.filter((w) => w.srs?.firstAt >= dayStart(now)).length;
  const fresh = words
    .filter((w) => !w.srs)
    .sort((a, b) => a.savedAt - b.savedAt)
    .slice(0, Math.max(0, NEW_PER_DAY - startedToday));
  const ready = learning.filter((w) => w.srs.due <= now);
  // как в Anki: шаг обучения можно показать до 20 минут раньше срока
  const ahead = learning.filter((w) => w.srs.due > now && w.srs.due <= now + 20 * MINUTE);
  return {
    next: ready[0] || review[0] || fresh[0] || ahead[0] || null,
    counts: { fresh: fresh.length, learning: ready.length + ahead.length, review: review.length },
  };
}

// Делит словарную статью: значения остаются на карточке, остальное — на страницу «Примеры и нюансы».
// Транскрипция и перевод показываются отдельно, поэтому заголовок статьи отбрасывается.
export function splitEntry(entry = '') {
  const parts = entry.split(/^(?=## )/m);
  const meanings = parts.find((p) => /^## Значени/i.test(p)) || '';
  const sections = parts.filter((p) => p.startsWith('## ') && p !== meanings);
  // статью без разделов (например, сравнение слов) показываем целиком
  if (!meanings && sections.length === 0) return { meanings: '', extra: entry.trim() };
  return { meanings: meanings.trim(), extra: sections.join('').trim() };
}
