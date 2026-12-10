// 23:00 Ташкент: напоминание открыть ноутбук + короткий итог дня по публикациям.
// Отправляет publish-due.mjs (его будит cron-job.org каждые 10 мин); расписание GitHub ненадёжно и не используется.
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const REMINDER = 'queue/reminder.json';
const REMIND_AT = '23:00'; // по Ташкенту
const read = (f, d) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : d);
const tashkent = (d) => new Date(d.getTime() + 5 * 3600000).toISOString();

export function eveningText(now = new Date()) {
  const today = tashkent(now).slice(0, 10);
  const done = read('queue/published.json', []).filter((d) => tashkent(new Date(d.at)).slice(0, 10) === today);
  const ok = done.filter((d) => d.status === 'published').length;
  const bad = done.length - ok;
  const left = read('queue/queue.json', []).length;
  return 'Добрый вечер! Открой ноутбук и Claude (крышку не закрывай, зарядку подключи) - ночная смена готовит ролик на завтра 18:00.\n'
    + `Сегодня опубликовано: ${ok}${bad ? `, с ошибкой: ${bad}` : ''}. В очереди: ${left}.`;
}

// Нужно ли слать сейчас: после 23:00 по Ташкенту и сегодня ещё не слали.
export function reminderDue(now = new Date()) {
  const t = tashkent(now);
  return t.slice(11, 16) >= REMIND_AT && read(REMINDER, {}).date !== t.slice(0, 10);
}

export function markReminded(now = new Date()) {
  writeFileSync(REMINDER, `${JSON.stringify({ date: tashkent(now).slice(0, 10), at: now.toISOString() })}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { TG_TOKEN, TG_CHAT } = process.env;
  const res = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: TG_CHAT, text: eveningText() }),
  });
  if (!res.ok) { console.error(await res.text()); process.exit(1); }
}
