// Копия статей на момент сборки: { путь: текст }. Отдельный файл, чтобы не утяжелять первую загрузку:
// grammar.js подгружает его, только если GitHub недоступен (и всегда при npm run dev)
export default import.meta.glob('/content/grammar/*.md', { query: '?raw', import: 'default', eager: true });
