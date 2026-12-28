<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { clock, money, num, shortDate, t } from '../core/i18n.svelte.ts';
  import type { NewsItem } from '../core/types';
  const list = $derived(game.s.disruptions.filter((d) => d.hits.length));
  function text(n: NewsItem) {
    const a = { ...n.args };
    if (a.cause) a.cause = t(`cause.${a.cause}`);
    if (a.goal) a.goal = t(`goal.${a.goal}`);
    if (a.reward) a.reward = money(Number(a.reward));
    if (a.event) a.event = t(`event.${a.event}`, { city: String(a.city ?? '') });
    if (a.income) a.income = money(Number(a.income));
    if (a.day) a.day = shortDate(Number(a.day));
    return t(n.key, a);
  }
</script>

<h2>{t('nav.alerts')}</h2>
<p class="soft small top">{t('alert.solved', { n: num(game.s.totals.solved) })}</p>
<div class="stack top">
  {#each list as d (d.id)}
    {@const todo = d.hits.some((h) => !d.answer[h.line])}
    <button class="item" onclick={() => { game.alert = d.id; game.flyTo([d.lon, d.lat], d.kind === 'road' ? 13 : 9); }}>
      <i class:todo></i><span class="grow"><b>{t(`cause.${d.cause}`)}</b><br /><span class="small soft">{t('alert.until', { x: `${shortDate(d.end)} ${clock(d.end)}` })}</span></span><span class="small" class:bad={todo} class:good={!todo}>{todo ? '!' : t(`res.${Object.values(d.answer)[0]}`)}</span>
    </button>
  {:else}<p class="note">{t('alert.none')}</p>{/each}
</div>
{#if game.s.news.length}
  <div class="sec top"><h3>{t('news.title')}</h3>
    {#each game.s.news.slice(0, 30) as n}<p class="news"><span class="dim small n">{shortDate(n.min)} {clock(n.min)}</span><br /><span class={n.tone === 'info' ? 'soft' : n.tone}>{text(n)}</span></p>{/each}
  </div>
{/if}

<style>
  .top { margin-top: 12px; } i { width: 11px; height: 11px; border-radius: 50%; background: var(--warn); flex: none; } i.todo { background: #e5383b; } .news { line-height: 1.3; }
</style>
