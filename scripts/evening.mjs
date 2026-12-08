// 23:00 Ташкент: напоминание открыть ноутбук + короткий итог дня по публикациям.
import { readFileSync, existsSync } from 'node:fs';

const read = (f, d) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : d);
const tashkentDate = (d) => new Date(d.getTime() + 5 * 3600000).toISOString().slice(0, 10);
const today = tashkentDate(new Date());
const done = read('queue/published.json', []).filter((d) => tashkentDate(new Date(d.at)) === today);
const ok = done.filter((d) => d.status === 'published').length;
const bad = done.length - ok;
const left = read('queue/queue.json', []).length;
const text = `Добрый вечер! Открой ноутбук и Claude (крышку не закрывай, зарядку подключи) - готовлю ролики на завтра.\n`
  + `Сегодня опубликовано: ${ok}${bad ? `, с ошибкой: ${bad}` : ''}. В очереди: ${left}.`;
const { TG_TOKEN, TG_CHAT } = process.env;
const res = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ chat_id: TG_CHAT, text }),
});
if (!res.ok) { console.error(await res.text()); process.exit(1); }
