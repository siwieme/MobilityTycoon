<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { money, num, shortDate, t } from '../core/i18n.svelte.ts';
  import { MODES } from '../core/types';
  import Icon from './Icon.svelte';
  type Info = Awaited<ReturnType<typeof game.call<'company'>>>;
  let co = $state.raw<Info | null>(null);
  const day = $derived(Math.floor(game.min / 360));
  $effect(() => {
    void [day, game.s.goals.length];
    void game.call('company').then((x) => (co = x), () => {});
  });
  const ch = $derived(co?.chapter ?? 1);
</script>

<h2>{t('nav.career')}</h2>
{#if game.s.mode === 'career'}
  <p class="chap"><span class="soft">{ch < 6 ? t('career.chapter', { n: ch }) : ''}</span><br /><b>{t(`career.${ch}`)}</b></p>
  <div class="sec"><h3>{t('career.goals')}</h3>
    {#each co?.goals.filter((g) => g.chapter <= ch + 1).sort((a, b) => Number(a.done) - Number(b.done) || a.chapter - b.chapter) ?? [] as g (g.id)}
      <div class="goal" class:done={g.done}><div class="row"><span class="grow">{t(`goal.${g.id}`)}</span>{#if g.done}<Icon name="check" size={18} color="var(--good)" />{:else}<span class="small go n">{money(g.reward)}</span>{/if}</div>{#if !g.done}<div class="bar"><i style:width="{Math.min(100, (g.at[0] / g.at[1]) * 100)}%"></i></div>{/if}</div>
    {/each}
  </div>
{:else}<p class="soft top">{t('career.freeText')}</p>{/if}
<div class="sec"><h3>{t('career.contracts')}</h3><p class="small soft">{t('career.contractsText')}</p>
  {#each game.s.contracts as c (c.id)}
    <div class="item col"><div class="row full"><b class="grow">{c.a.slice(3)} – {c.b.slice(3)}</b><span class="go n">{money(c.reward)}</span></div><span class="small soft n">{t('career.need', { got: num(Math.round(c.got)), need: num(c.need), date: shortDate(c.until) })}</span>
      {#if c.accepted}<div class="bar full"><i style:width="{Math.min(100, (c.got / c.need) * 100)}%"></i></div>{:else}<div class="row"><button class="btn sm go2" onclick={() => game.do('contract', c.id, true)}>{t('career.accept')}</button><button class="btn sm ghost" onclick={() => game.do('contract', c.id, false)}>{t('career.decline')}</button></div>{/if}</div>
  {:else}<p class="small dim">{t('career.none')}</p>{/each}
</div>
<div class="sec"><h3>{t('career.stats')}</h3><div class="kv">{#each MODES as m}{#if game.s.totals.modes[m]}<span class="row soft"><Icon name={m} size={18} />{t(`mode.${m}`)}</span><span>{num(Math.round(game.s.totals.modes[m] ?? 0))}</span>{/if}{/each}</div></div>

<style>
  .top { margin-top: 12px; } .chap { margin: 14px 0; line-height: 1.2; } .chap b { font: 600 1.5rem/1.1 var(--head); color: var(--go); }
  .goal { display: flex; flex-direction: column; gap: 6px; padding: 5px 0; } .done { color: var(--dim); } .go { color: var(--go); }
  .col { flex-direction: column; align-items: flex-start; gap: 7px; } .full { width: 100%; } .go2 { background: var(--go); color: var(--go-ink); }
</style>
