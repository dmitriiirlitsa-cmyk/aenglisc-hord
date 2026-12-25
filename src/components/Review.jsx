import { useEffect, useState } from 'react';
import SpeakButton from './SpeakButton.jsx';
import { LevelBadge, Markdown } from './EntryCard.jsx';
import { GRADES, buildQueue, intervalLabel, schedule, splitEntry } from '../lib/srs.js';

const tabClass = (active) =>
  `rounded-lg px-3 py-1.5 text-sm font-medium ${
    active ? 'bg-accent text-on-accent' : 'bg-surface text-muted hover:bg-subtle'
  }`;

// Повторение слов, отмеченных в «Моём словаре» кнопкой «Учить». До ответа видно только английское слово
export default function Review({ words, onSchedule, onStop }) {
  const [current, setCurrent] = useState(null); // слово на экране
  const [shown, setShown] = useState(false);
  const [extraOpen, setExtraOpen] = useState(false);
  const [undo, setUndo] = useState(null);

  const { next, counts } = buildQueue(words);
  const card = words.find((w) => w.word === current) || next;

  // запоминаем карточку, чтобы она не сменилась сама, пока вы над ней думаете
  useEffect(() => {
    if (card && card.word !== current) setCurrent(card.word);
  }, [card, current]);

  function show(word) {
    setCurrent(word);
    setShown(false);
    setExtraOpen(false);
  }

  function answer(grade) {
    setUndo({ word: card.word, srs: card.srs });
    onSchedule(card.word, schedule(card.srs, grade));
    show(null);
  }

  function undoLast() {
    onSchedule(undo.word, undo.srs);
    show(undo.word);
    setUndo(null);
  }

  function stop() {
    onStop(card.word);
    setUndo(null);
    show(null);
  }

  useEffect(() => {
    const onKey = (e) => {
      // нажатие на сфокусированной кнопке обрабатывает сама кнопка; при открытом меню клавиши не трогаем
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || !card) return;
      if (e.target.closest?.('button, input, textarea, nav')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (shown) answer(2);
        else setShown(true);
      } else if (shown && ['1', '2', '3', '4'].includes(e.key)) {
        answer(Number(e.key) - 1);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const { meanings, extra } = splitEntry(card?.entry);
  const undoButton = undo && (
    <button type="button" onClick={undoLast} className="text-sm text-muted underline-offset-4 hover:underline">
      Отменить ответ
    </button>
  );

  return (
    <div className="h-full overflow-y-auto overscroll-contain">
      <div className="mx-auto max-w-3xl px-4 py-6">
        {!card ? (
          <div className="rounded-2xl border border-dashed border-line-strong bg-surface p-8 text-center text-muted">
            <p>
              {words.length === 0
                ? 'Повторять пока нечего. Откройте «Мой словарь» и нажмите «Учить» у нужных слов.'
                : 'На сейчас всё повторено 🎉'}
            </p>
            <div className="mt-3">{undoButton}</div>
          </div>
        ) : (
          <>
            <p className="mb-3 text-sm text-muted">
              Новые: {counts.fresh} · Учатся: {counts.learning} · Повторить: {counts.review}
            </p>

            {shown && extra && (
              <div className="mb-3 flex flex-wrap gap-1">
                <button type="button" onClick={() => setExtraOpen(false)} className={tabClass(!extraOpen)}>
                  Карточка
                </button>
                <button type="button" onClick={() => setExtraOpen(true)} className={tabClass(extraOpen)}>
                  Примеры и нюансы
                </button>
              </div>
            )}

            <article className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
              {shown && extraOpen ? (
                <Markdown>{extra}</Markdown>
              ) : (
                <>
                  <div className="flex flex-col items-center gap-2 py-6 text-center">
                    <div className="text-3xl font-bold text-ink">{card.word}</div>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <SpeakButton text={card.word} size="lg" />
                      <span className="font-mono text-sm text-muted">{card.ipa}</span>
                      <LevelBadge level={card.level} approx={card.approx} />
                    </div>
                  </div>
                  {shown && (
                    <div className="border-t border-line pt-4">
                      <p className="text-center text-lg text-ink">
                        {card.pos && <em className="text-muted">{card.pos} </em>}
                        {card.translation}
                      </p>
                      {meanings && <Markdown>{meanings}</Markdown>}
                    </div>
                  )}
                </>
              )}
            </article>

            {shown ? (
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {GRADES.map((name, grade) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => answer(grade)}
                    className="rounded-xl border border-line-strong bg-surface px-3 py-2 font-medium text-ink hover:bg-subtle"
                  >
                    {name}
                    <span className="block text-xs font-normal text-muted">
                      {intervalLabel(schedule(card.srs, grade))}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShown(true)}
                className="mt-3 w-full rounded-xl bg-accent px-4 py-3 font-medium text-on-accent hover:bg-accent-hover"
              >
                Показать ответ
              </button>
            )}
            <div className="mt-4 flex flex-wrap justify-center gap-x-6 gap-y-2">
              {undoButton}
              <button
                type="button"
                onClick={stop}
                title="Слово останется в словаре"
                className="text-sm text-muted underline-offset-4 hover:underline"
              >
                Уже знаю, убрать из повторения
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
