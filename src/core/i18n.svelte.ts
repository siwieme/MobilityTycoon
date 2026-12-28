import { gameDate } from './state';
import { TEXTS } from './texts';

export type Lang = 'en' | 'nl';
const saved = typeof localStorage === 'undefined' ? null : localStorage.getItem('ttbp-lang');
const guess: Lang = saved === 'en' || saved === 'nl' ? saved : typeof navigator !== 'undefined' && navigator.language.startsWith('nl') ? 'nl' : 'en';
const st = $state({ lang: guess });

export const lang = () => st.lang;
export function setLang(l: Lang) {
  st.lang = l;
  localStorage.setItem('ttbp-lang', l);
  document.documentElement.lang = l;
}
const loc = () => (st.lang === 'nl' ? 'nl-BE' : 'en-GB');

export function t(key: string, args?: Record<string, string | number>): string {
  const e = TEXTS[key] ?? (key.startsWith('err.') ? TEXTS['err.other'] : undefined);
  let s = e ? e[st.lang === 'nl' ? 1 : 0] : key;
  if (args) for (const [k, v] of Object.entries(args)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}
export const country = (cc: string) => (TEXTS[`cc.${cc}`] ? t(`cc.${cc}`) : (new Intl.DisplayNames([loc()], { type: 'region' }).of(cc) ?? cc));

/** Short amounts: €1.25M, €840k, €96. */
export function money(x: number): string {
  const a = Math.abs(x);
  const f = (v: number, d: number) => v.toLocaleString(loc(), { minimumFractionDigits: d, maximumFractionDigits: d });
  const s = a >= 1e9 ? `${f(a / 1e9, 2)} ${st.lang === 'nl' ? 'mld' : 'bn'}` : a >= 1e6 ? `${f(a / 1e6, a >= 1e8 ? 0 : a >= 1e7 ? 1 : 2)}M` : a >= 1e4 ? `${f(a / 1e3, 0)}k` : f(a, a < 10 && a % 1 ? 2 : 0);
  return `${x < 0 && a >= 0.5 ? '−' : ''}€${s}`;
}
export const signed = (x: number) => (x > 0 ? `+${money(x)}` : money(x));
export const num = (x: number, d = 0) => x.toLocaleString(loc(), { maximumFractionDigits: d });
/** 12,400 stays readable as 12.4k in tight spots */
export const short = (x: number) => (x >= 1e6 ? `${num(x / 1e6, 1)}M` : x >= 1e4 ? `${num(x / 1e3, x >= 1e5 ? 0 : 1)}k` : num(x));
export const pct = (x: number) => `${num(x * 100)}%`;
export function dur(min: number): string {
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  if (m < 48 * 60) return `${Math.floor(m / 60)}${st.lang === 'nl' ? 'u' : 'h'}${m % 60 ? String(m % 60).padStart(2, '0') : ''}`;
  return `${Math.round(m / 1440)} ${st.lang === 'nl' ? 'dagen' : 'days'}`;
}
export function days(d: number): string {
  if (!isFinite(d) || d > 3650) return t('editor.never');
  return d < 60 ? `${Math.ceil(d)} ${st.lang === 'nl' ? 'dagen' : 'days'}` : `${Math.round(d / 30.4)} ${st.lang === 'nl' ? 'maanden' : 'months'}`;
}
export const clock = (m: number) => `${String(Math.floor((((m % 1440) + 1440) % 1440) / 60)).padStart(2, '0')}:${String(Math.floor(m) % 60).padStart(2, '0')}`;
export const date = (min: number) => gameDate(min).toLocaleDateString(loc(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const monthName = (m: number, style: 'long' | 'narrow' = 'long') => new Date(Date.UTC(2026, m, 1)).toLocaleDateString(loc(), { month: style, timeZone: 'UTC' });
export const shortDate = (min: number) => gameDate(min).toLocaleDateString(loc(), { day: 'numeric', month: 'short', timeZone: 'UTC' });
