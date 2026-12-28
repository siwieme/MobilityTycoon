<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { country, date, money, num, pct, signed, t } from '../core/i18n.svelte.ts';
  import type { Go, Point, Summary } from '../sim/summary';
  import Bars from './Bars.svelte';
  import Icon from './Icon.svelte';
  import { newsText } from './news';
  import { dayResult } from '../core/result';
  let x = $state.raw<Summary | null>(null);
  const day = $derived(Math.floor(game.min / 1440));
  $effect(() => {
    void [day, game.net.version, game.s.disruptions.length, game.s.charters.length, game.s.lines.map((l) => l.ad?.start).join()];
    void game.call('summary').then((y) => (x = y), () => {});
  });
  const text = (kind: string, p: Point) => t(`${kind}.${p.key}`, { line: p.line ? game.line(p.line)?.name ?? '' : '', n: num(p.n ?? 0), p: pct(p.n ?? 0), x: money(p.x ?? 0) });
  function open(go?: Go) {
    if (!go) return;
    if (go.panel === 'line') game.showLine(go.line);
    else game.panel = go.panel;
  }
</script>

<h2>{t('day.title')}</h2>
{#if x}
  {#if x.day !== null}
    <p class="soft small">{date(x.day * 1440)}</p>
    <div class="stats">
      <div><b class="n" class:good={x.result > 0} class:bad={x.result < 0}>{signed(x.result)}</b><span>{t('fin.result')}{#if x.usual}, {t('day.usual', { x: signed(x.usual) })}{/if}</span></div>
      <div><b class="n">{num(Math.round(x.pax))}</b><span>{t('trend.pax')}{#if x.usualPax}, {t('day.usual', { x: num(Math.round(x.usualPax)) })}{/if}</span></div>
    </div>
    {#if game.s.ledger.length > 1}<Bars data={game.s.ledger.slice(-14).map((d) => ({ day: d.day, v: dayResult(d) }))} height={54} />{/if}
  {:else}<p class="note first">{t('day.none')}</p>{/if}
  {#if x.day !== null && Math.abs(x.season - 1) > 0.05}<button class="season small soft" onclick={() => (game.panel = 'seasons')}>{t(x.season > 1 ? 'day.busy' : 'day.quiet', { p: pct(Math.abs(x.season - 1)) })}{#if x.holiday} {t('day.holiday', { cc: country(x.holiday) })}{/if}</button>{/if}
  <button class="next" onclick={() => open(x?.next.go)}><Icon name="idea" color="var(--go)" /><span class="grow"><span class="small soft">{t('day.next')}</span><br /><b>{text('next', x.next)}</b></span></button>
  {#if x.bad.length}<div class="sec"><h3>{t('day.bad')}</h3>{#each x.bad as p}<button class="pt" onclick={() => open(p.go)}><i class="b">!</i><span class="grow">{text('bad', p)}</span></button>{/each}</div>{/if}
  {#if x.good.length || x.news.length}<div class="sec"><h3>{t('day.good')}</h3>
    {#each x.good as p}<button class="pt" onclick={() => open(p.go)}><Icon name="check" size={18} color="var(--good)" /><span class="grow">{text('good', p)}</span></button>{/each}
    {#each x.news as n}<div class="pt"><Icon name={n.tone === 'good' ? 'star' : 'alerts'} size={18} color={n.tone === 'good' ? 'var(--go)' : 'var(--warn)'} /><span class="grow">{newsText(n)}</span></div>{/each}
  </div>{:else if x.day !== null && !x.bad.length}<p class="soft">{t('day.calm')}</p>{/if}
  <button class="btn ghost full" onclick={() => (game.panel = 'finance')}>{t('day.all')}</button>
{/if}

<style>
  .stats { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin: 14px 0 10px; } .stats b { display: block; font: 600 1.8rem/1.1 var(--head); } .stats span { color: var(--soft); font-size: 0.87rem; }
  .first { margin: 14px 0; } .season { display: block; line-height: 1.4; margin-bottom: 4px; } .season:hover { text-decoration: underline; }
  .next { display: flex; gap: 12px; align-items: center; width: 100%; margin: 8px 0 16px; padding: 12px 13px; border-radius: var(--r); background: #262b22; box-shadow: inset 0 0 0 1px #4d4a26; line-height: 1.3; } .next:hover { background: #30351f; }
  .pt { display: flex; gap: 10px; align-items: flex-start; width: 100%; line-height: 1.35; } button.pt:hover { text-decoration: underline; }
  .b { display: grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; background: var(--warn); color: #1a1000; font: 700 0.8rem/1 var(--head); flex: none; margin-top: 1px; }
</style>
