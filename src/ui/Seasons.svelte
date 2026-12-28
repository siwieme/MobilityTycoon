<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { country, monthName, shortDate, t } from '../core/i18n.svelte.ts';
  import { gameDate } from '../core/state';
  import Badge from './Badge.svelte';
  import Year from './Year.svelte';
  type Calendar = Awaited<ReturnType<typeof game.call<'calendar'>>>;
  let x = $state.raw<Calendar | null>(null);
  const day = $derived(Math.floor(game.min / 1440));
  const month = $derived(gameDate(game.min).getUTCMonth());
  $effect(() => {
    void [day, game.net.version];
    void game.call('calendar').then((y) => (x = y), () => {});
  });
  /** the month that stands out most: the busiest, or for a line without a peak the quietest */
  function telling(year: number[]) {
    const [hi, lo] = [Math.max(...year), Math.min(...year)];
    return hi - 1 >= 1 - lo ? t('season.busiest', { month: monthName(year.indexOf(hi)) }) : t('season.quietest', { month: monthName(year.indexOf(lo)) });
  }
</script>

<p class="soft small top">{t('season.text')}</p>
{#if x}
  <div class="sec"><h3>{t('season.schools')}</h3>
    {#each x.holidays as h (h.cc)}
      <div class="item hol" class:on={h.from <= day}>
        <span class="grow"><b>{country(h.cc)}</b>: {t(`holiday.${h.name}`)}{#if h.spread}<br /><span class="small dim">{t('season.spread')}</span>{/if}</span>
        <span class="small n right" class:good={h.from <= day}>{h.from <= day ? t('season.until', { day: shortDate(h.to * 1440) }) : t('season.from', { a: shortDate(h.from * 1440), b: shortDate(h.to * 1440) })}</span>
      </div>
    {/each}
  </div>
  <div class="sec"><h3>{t('season.lines')}</h3>
    {#each x.lines as l (l.id)}
      {@const line = game.line(l.id)}
      {#if line}
        <button class="item col" onclick={() => game.showLine(l.id)}>
          <span class="row full"><Badge name={line.name || '?'} color={line.color} /><span class="grow cut">{game.name(line.stops[0])} – {game.name(line.stops[line.stops.length - 1])}</span></span>
          <span class="full"><Year year={l.year} now={month} height={40} /></span>
          <span class="small dim">{telling(l.year)}</span>
        </button>
      {/if}
    {:else}<p class="note">{t('season.none')}</p>{/each}
  </div>
{/if}

<style>
  .top { margin: 12px 0 14px; } .hol { border-left: 3px solid var(--line); } .hol.on { border-left-color: var(--go); } .right { text-align: right; }
  .col { flex-direction: column; align-items: flex-start; gap: 8px; } .full { width: 100%; }
</style>
