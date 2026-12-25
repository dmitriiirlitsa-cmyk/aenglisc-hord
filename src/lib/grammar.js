// Темы раздела «Грамматика» — Markdown-файлы в content/grammar, которые пишутся через админку /admin.
// Сайт читает их прямо из репозитория GitHub при открытии, поэтому публикация темы
// не требует пересборки. Если GitHub недоступен, показываем статьи, сохранённые в браузере,
// а если их нет — копию из последней сборки (grammar-bundled.js).
import { useEffect, useState } from 'react';
import { parse } from 'yaml';

const REPO = 'dmitriiirlitsa-cmyk/aenglisc-hord'; // совпадает с backend.repo в public/admin/config.yml
const BRANCH = 'main';
const DIR = 'content/grammar';
const RAW = `https://raw.githubusercontent.com/${REPO}/${BRANCH}`;

// Порядок категорий на сайте; тот же список — в поле category в public/admin/config.yml
const CATEGORIES = [
  'Настоящее время',
  'Прошедшее время',
  'Present Perfect',
  'Будущее время',
  'Модальные глаголы',
  'Вопросы и отрицания',
  'Пассивный залог',
  'Инфинитив и -ing',
  'Частые глаголы',
  'Фразовые глаголы',
  'Существительные и артикли',
  'Местоимения',
  'Прилагательные и наречия',
  'Предлоги',
  'Порядок слов',
  'Сложные предложения',
];
const NO_CATEGORY = 'Другие темы';

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

// Картинки из админки лежат в public/uploads репозитория: берём их оттуда же, без пересборки сайта
const withRepoImages = (markdown) => markdown.replace(/(\]\(|src=["'])\/uploads\//g, `$1${RAW}/public/uploads/`);

function parseTopic(path, raw) {
  const match = raw.match(FRONTMATTER);
  let data = {};
  try {
    data = match ? parse(match[1]) || {} : {};
  } catch {
    data = {};
  }
  return {
    id: path.split('/').pop().replace(/\.md$/, ''),
    title: data.title || 'Без названия',
    category: data.category || NO_CATEGORY,
    level: data.level || '',
    order: Number.isFinite(Number(data.order)) ? Number(data.order) : 999,
    summary: data.summary || '',
    draft: Boolean(data.draft),
    body: withRepoImages((match ? match[2] : raw).trim()),
  };
}

const publish = (topics) =>
  topics.filter((t) => !t.draft).sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, 'ru'));

// Темы по категориям: [{ name, topics }]. Пустые категории не попадают, темы без категории — в конце
export function groupByCategory(topics) {
  const rank = (name) => {
    if (name === NO_CATEGORY) return CATEGORIES.length + 1;
    const i = CATEGORIES.indexOf(name);
    return i === -1 ? CATEGORIES.length : i;
  };
  return [...new Set(topics.map((t) => t.category))]
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'ru'))
    .map((name) => ({ name, topics: topics.filter((t) => t.category === name) }));
}

async function bundledTopics() {
  const { default: files } = await import('./grammar-bundled.js');
  return publish(Object.entries(files).map(([path, raw]) => parseTopic(path, raw)));
}

// Скачанные статьи храним в браузере: { путь: { sha, raw } }. Без доступа к хранилищу просто качаем каждый раз
const CACHE_KEY = 'aenglisc.grammar';

function loadCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY)) || {};
  } catch {
    return {};
  }
}

function saveCache(cache) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // хранилище недоступно или переполнено
  }
}

async function fetchTopics() {
  // npm run dev: показываем файлы с диска, чтобы видеть статьи до загрузки на GitHub
  if (import.meta.env.DEV) return bundledTopics();
  const res = await fetch(`https://api.github.com/repos/${REPO}/contents/${DIR}?ref=${BRANCH}`, {
    headers: { Accept: 'application/vnd.github+json' },
  });
  if (res.status === 404) return []; // папки ещё нет — ни одной темы не публиковали
  if (!res.ok) throw new Error(`GitHub ответил ${res.status}`);
  const files = (await res.json()).filter((f) => f.type === 'file' && f.name.endsWith('.md'));
  const cached = loadCache();
  const cache = {};
  const topics = await Promise.all(
    files.map(async (f) => {
      // sha меняется при каждой правке: пока он прежний, статью заново не скачиваем
      const raw =
        cached[f.path]?.sha === f.sha
          ? cached[f.path].raw
          : // ?v=sha — свежая версия файла сразу после правки, мимо кэша raw.githubusercontent.com
            await fetch(`${RAW}/${f.path}?v=${f.sha}`).then((r) => {
              if (!r.ok) throw new Error(`Не загрузился ${f.path}`);
              return r.text();
            });
      cache[f.path] = { sha: f.sha, raw };
      return parseTopic(f.path, raw);
    })
  );
  saveCache(cache);
  return publish(topics);
}

// Один запрос на всю страницу: его результат делят меню и раздел «Грамматика»
let request;
let latest = null;

// Статьи с прошлого визита показываем сразу, пока GitHub отвечает
function cachedTopics() {
  const files = Object.entries(loadCache());
  if (import.meta.env.DEV || files.length === 0) return null;
  return publish(files.map(([path, { raw }]) => parseTopic(path, raw)));
}

// null — темы ещё загружаются
export function useGrammarTopics() {
  const [topics, setTopics] = useState(() => (latest ??= cachedTopics()));
  useEffect(() => {
    request ??= fetchTopics()
      .catch((err) => {
        console.warn('Темы грамматики не загрузились с GitHub, показываю сохранённые:', err.message);
        return latest || bundledTopics();
      })
      .then((loaded) => (latest = loaded))
      .catch(() => []);
    let alive = true;
    request.then((t) => alive && setTopics(t));
    return () => {
      alive = false;
    };
  }, []);
  return topics;
}
