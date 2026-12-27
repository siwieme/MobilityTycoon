import type { RailNode } from '../core/types';

const WORDS: [RegExp, string][] = [
  [/\bbrux(elles|\.)?(?=[\s.-]|$)\.?/g, 'brussel'], [/\bbrus\.?(?=[\s.-]|$)/g, 'brussel'], [/\bbrussels\b/g, 'brussel'], [/\bthe hague\b/g, 'den haag'], [/\bantwerp\b/g, 'antwerpen'], [/\banvers\b/g, 'antwerpen'],
  [/\bcologne\b/g, 'koln'], [/\bluik\b/g, 'liege'], [/\bgand\b/g, 'gent'], [/\bghent\b/g, 'gent'], [/\bbruges\b/g, 'brugge'], [/\blouvain\b/g, 'leuven'], [/\bmalines\b/g, 'mechelen'], [/\bnijvel\b/g, 'nivelles'], [/\bnamen\b/g, 'namur'],
  [/\bbergen\b/g, 'mons'], [/\bdoornik\b/g, 'tournai'], [/\bcourtrai\b/g, 'kortrijk'], [/\bostende?\b/g, 'oostende'], [/\baix la chapelle\b/g, 'aachen'],
  [/\bcentral st\b/g, 'centraal'], [/\b(central|centrale|centre|center|centrum|hbf|hauptbahnhof|hb)\b/g, 'centraal'], [/\bluxemb(ourg)?\b/g, 'luxemburg'], [/\bairport\b/g, ''], [/\ba d\b/g, 'aan den'], [/\bst\b/g, 'sint'], [/\bsaint\b/g, 'sint'],
];
/** One spelling for the names used by different railways and languages. */
export function plain(s: string): string {
  let x = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[-/()'.,]+/g, ' ').replace(/\s+/g, ' ').trim();
  for (const [a, b] of WORDS) x = x.replace(a, b);
  if (/^(brussel|amsterdam|antwerpen|gent)\b/.test(x)) x = x.replace(/\b(midi|south|sud)\b/, 'zuid').replace(/\b(nord|north)\b/, 'noord');
  return x.replace(/\s+/g, ' ').trim();
}

/** Finds stations by name (in any of the languages the feeds use) or by UIC number. */
export function finder(nodes: Iterable<RailNode>) {
  const exact = new Map<string, RailNode>();
  const list: [string, RailNode][] = [];
  const uic = new Map<string, string>();
  for (const n of [...nodes].sort((a, b) => b.pax - a.pax)) {
    const k = plain(n.name);
    if (!exact.has(k)) exact.set(k, n);
    list.push([k, n]);
    const c = /_(\d{7})$/.exec(n.id)?.[1];
    if (c) uic.set(c, n.id);
  }
  const one = (name: string): string | null => {
    const k = plain(name);
    if (k.length < 3) return null;
    const hit = exact.get(k) ?? exact.get(k.replace(/ centraal$/, '')) ?? exact.get(`${k} centraal`);
    if (hit) return hit.id;
    // the busiest station that starts with the name
    return list.find(([x]) => x.startsWith(`${k} `))?.[1].id ?? null;
  };
  return (name: string): string | null => {
    if (/^\d{7}$/.test(name)) return uic.get(name) ?? null;
    const whole = one(name);
    if (whole) return whole;
    for (const p of name.split('/')) {
      const r = p.trim() ? one(p) : null;
      if (r) return r;
    }
    return null;
  };
}
