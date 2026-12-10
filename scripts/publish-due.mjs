// Публикует наступившие ролики из queue/queue.json через вебхук Make. Запускается GitHub Actions по таймеру.
// Элемент очереди: { id, name, slot, lang, publishAt (ISO с +05:00), video ("v/rXXXX.mp4"), caption }.
// Результат пишется в queue/published.json; файл ролика удаляется из репо (это делает workflow через git).
import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { eveningText, reminderDue, markReminded } from './evening.mjs';

const QUEUE = 'queue/queue.json';
const DONE = 'queue/published.json';
const PAGES = 'https://basithanov.github.io/media-cdn';
const MAX_PER_DAY = 4;
const MAX_ATTEMPTS = 2;
const TIMEOUT_MS = 5 * 60 * 1000;
const LATE_WARN_MIN = 25; // опоздание больше этого - отдельная пометка в Telegram
const STALE_HOURS = 36; // ролик, просроченный больше чем на 36 ч, не публикуем молча - сообщаем

const read = (f, fallback) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : fallback);
const write = (f, v) => writeFileSync(f, `${JSON.stringify(v, null, 2)}\n`);
const tashkentDate = (d) => new Date(d.getTime() + 5 * 3600000).toISOString().slice(0, 10);
const byTime = (a, b) => a.publishAt.localeCompare(b.publishAt);

async function telegram(text) {
  const { TG_TOKEN, TG_CHAT } = process.env;
  if (!TG_TOKEN || !TG_CHAT) return;
  await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: TG_CHAT, text }),
  }).catch(() => {});
}

async function publish(item) {
  const res = await fetch(process.env.MAKE_WEBHOOK, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: process.env.MAKE_KEY, action: 'publish', video_url: `${PAGES}/${item.video}`, caption: item.caption }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* не JSON */ }
  if (res.ok && data?.ok && data.id) return { ok: true, mediaId: data.id };
  return { ok: false, error: `HTTP ${res.status}: ${text.slice(0, 200)}` };
}

async function attempt(item) {
  try {
    return await publish(item);
  } catch (e) {
    // Таймаут или обрыв: Instagram мог опубликовать. Повтор запрещён, проверит ночной агент.
    return { ok: false, uncertain: true, error: e.message };
  }
}

async function main() {
  const now = new Date();
  const queue = read(QUEUE, []);
  const done = read(DONE, []);
  const today = tashkentDate(now);
  let todayCount = done.filter((d) => d.status === 'published' && tashkentDate(new Date(d.at)) === today).length;
  const due = queue.filter((q) => new Date(q.publishAt) <= now).sort(byTime);
  let keep = queue.filter((q) => !due.includes(q));

  for (const item of due) {
    const lateHours = (now - new Date(item.publishAt)) / 3600000;
    if (lateHours > STALE_HOURS || todayCount >= MAX_PER_DAY) {
      keep = [...keep, item]; // ночной агент перепланирует
      if (!item.warned) await telegram(`Instagram: ролик ${item.name} не опубликован (просрочен или лимит дня). Ночью перепланирую.`);
      keep = keep.map((k) => (k === item ? { ...item, warned: true } : k));
      continue;
    }
    const result = await attempt(item);
    const status = result.ok ? 'published' : (result.uncertain ? 'uncertain' : 'failed');
    const { caption, ...meta } = item;
    done.push({ ...meta, at: new Date().toISOString(), ...result, status });
    if (result.ok) {
      todayCount += 1;
      rmSync(item.video, { force: true });
      const lateMin = Math.round(lateHours * 60);
      const late = lateMin > LATE_WARN_MIN ? ` С ОПОЗДАНИЕМ ${lateMin} мин (таймер GitHub сработал поздно).` : '';
      await telegram(`Instagram: опубликован ролик (${item.slot}, ${item.lang}) «${item.name}».${late}`);
    } else if (result.uncertain) {
      await telegram(`Instagram: ВНИМАНИЕ, публикация ${item.name} не подтвердилась (${result.error}). Повтор не делаю, проверю ночью.`);
    } else if ((item.attempts || 0) + 1 < MAX_ATTEMPTS) {
      keep = [...keep, { ...item, attempts: (item.attempts || 0) + 1 }];
      await telegram(`Instagram: ошибка публикации ${item.name}: ${result.error}. Повторю через 30 минут.`);
    } else {
      await telegram(`Instagram: ошибка публикации ${item.name}: ${result.error}. Убрал из очереди, разберусь ночью.`);
    }
    write(QUEUE, [...keep].sort(byTime));
    write(DONE, done);
  }
  write(QUEUE, [...keep].sort(byTime));
  if (reminderDue(now)) {
    await telegram(eveningText(now));
    markReminded(now);
  }
  console.log(JSON.stringify({ due: due.length, remaining: keep.length }));
}

main().catch(async (e) => {
  await telegram(`Instagram: сбой таймера публикаций: ${e.message}`.slice(0, 500));
  process.exit(1);
});
