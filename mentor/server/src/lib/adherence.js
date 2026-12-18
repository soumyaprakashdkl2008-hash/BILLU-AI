import db from '../db.js';
import { today } from './util.js';

/** Planned vs logged minutes for the active plan, up to today. */
export async function adherence(userId) {
  const plan = await db.prepare("SELECT * FROM plans WHERE user_id=? AND status='active' ORDER BY version DESC LIMIT 1").get(userId);
  if (!plan) return null;
  const items = JSON.parse(plan.items_json);
  if (!items.length) return null;
  const t = today();
  const planned = items.filter((i) => i.date <= t).reduce((s, i) => s + (Number(i.minutes) || 0), 0);
  const start = items.map((i) => i.date).sort()[0];
  const logged = (await db.prepare('SELECT COALESCE(SUM(minutes),0) m FROM progress_logs WHERE user_id=? AND date>=?').get(userId, start)).m;
  return { version: plan.version, items, start, planned, logged, ratio: planned ? logged / planned : null };
}
