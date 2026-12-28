import { country, money, pct, shortDate, t } from '../core/i18n.svelte.ts';
import type { NewsItem } from '../core/types';

/** A news item in the player's language. */
export function newsText(n: NewsItem): string {
  const a = { ...n.args };
  if (a.cause) a.cause = t(`cause.${a.cause}`);
  if (a.goal) a.goal = t(`goal.${a.goal}`);
  if (a.reward) a.reward = money(Number(a.reward));
  if (a.event) a.event = t(`event.${a.event}`, { city: String(a.city ?? '') });
  if (a.charter) a.charter = t(`charter.${a.charter}`, { from: String(a.from ?? ''), to: String(a.to ?? '') });
  if (a.holiday) a.holiday = t(`holiday.${a.holiday}`);
  if (a.cc) a.cc = country(String(a.cc));
  if (a.income !== undefined) a.income = money(Number(a.income));
  if (a.pct !== undefined) a.pct = pct(Number(a.pct) / 100);
  if (a.day) a.day = shortDate(Number(a.day));
  return t(n.key, a);
}
