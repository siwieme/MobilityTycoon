<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { clock, dur, money, num, shortDate, signed, t } from '../core/i18n.svelte.ts';
  import type { Charter } from '../core/types';
  import type { CharterInfo } from '../sim/charters';
  import Icon from './Icon.svelte';
  /** Requests from groups: choose vehicles, see what is left, accept or decline. */
  let info = $state.raw<Record<string, CharterInfo>>({});
  let picks = $state<Record<string, Record<string, number>>>({});
  let busy = $state(false);
  const ORDER = { offer: 0, out: 1, booked: 2 };
  const list = $derived([...game.s.charters].sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.leave - b.leave));
  const offers = $derived(game.s.charters.filter((c) => c.state === 'offer').map((c) => c.id).join());
  const fleet = $derived(game.s.vehicles.map((v) => `${v.line ?? ''}${v.charter ?? ''}`).join('/'));
  const ask = (id: string) => void game.call('charter', id, picks[id]).then((x) => (info = { ...info, [id]: x }), () => {});
  $effect(() => {
    void [fleet, game.net.version];
    for (const id of offers.split(',').filter(Boolean)) ask(id);
  });
  const at = (m: number) => `${shortDate(m)} ${clock(m)}`;
  const back = (c: Charter) => c.leave + c.stay + (c.kind === 'shuttle' ? 0 : 2 * c.min) + c.late;
  function change(c: Charter, type: string, d: number) {
    const i = info[c.id];
    const now = { ...i.picks };
    now[type] = Math.max(0, (now[type] ?? 0) + d);
    picks[c.id] = now;
    ask(c.id);
  }
  async function accept(c: Charter) {
    if (busy) return;
    busy = true;
    await game.do('acceptCharter', c.id, info[c.id].picks);
    busy = false;
  }
</script>

<p class="soft small top">{t('ch.text')}</p>
<div class="stack top">
  {#each list as c (c.id)}
    {@const i = info[c.id]}
    <div class="item col" class:open={c.state === 'offer'}>
      <button class="head row" onclick={() => game.fit([[c.from.lon, c.from.lat], [c.to.lon, c.to.lat]])} title={t('ch.show')}>
        <span class="mode"><Icon name={c.kind === 'shuttle' ? 'bus' : c.mode} /></span>
        <span class="grow"><b>{t(`charter.${c.kind}`, { from: c.from.name, to: c.to.name })}</b><br /><span class="small soft">{c.kind === 'shuttle' ? t('ch.shuttle', { n: num(c.people), d: Math.max(1, Math.round(c.stay / 1440)) }) : t('ch.group', { n: num(c.people), km: num(Math.round(c.km)) })}{#if c.again}{'. '}<span class="good">{t('ch.again')}</span>{/if}</span></span>
      </button>
      {#if c.state === 'offer'}
        <p class="small"><b>{t('ch.when', { date: shortDate(c.leave), time: clock(c.leave) })}</b><span class="soft">{'. '}{t('ch.until', { x: at(c.until) })}</span></p>
        {#if i}
          {#each i.types as x (x.type)}
            {@const n = i.picks[x.type] ?? 0}
            <div class="row full"><span class="grow cut">{game.types.get(x.type)?.name} <span class="small dim">{t('ch.free', { n: x.free })}</span></span><button class="btn sm" aria-label="−" disabled={!n} onclick={() => change(c, x.type, -1)}><Icon name="minus" size={16} /></button><b class="n count">{n}</b><button class="btn sm" aria-label="+" disabled={n >= x.free} onclick={() => change(c, x.type, 1)}><Icon name="plus" size={16} /></button></div>
          {/each}
          <div class="kv small full">
            <span class="soft">{t('ch.pays')}</span><span>{money(c.pay)}</span>
            {#if i.cost > 0}<span class="soft">{t('ch.own')}</span><span>{money(-i.cost)}</span>{/if}
            {#if i.hired}<span class="soft">{t('ch.hired', { n: i.hired })}</span><span>{money(-i.hire)}</span>{/if}
            <span class="sum">{t('ch.left')}</span><span class="sum" class:good={i.profit > 0} class:bad={i.profit < 0}>{signed(i.profit)}</span>
          </div>
          {#if !i.types.length}<p class="small dim">{t('ch.noown')}</p>{/if}
          <div class="row full"><button class="btn sm go grow" disabled={busy} onclick={() => accept(c)}>{t('ch.accept')}</button><button class="btn sm ghost" disabled={busy} onclick={() => game.do('declineCharter', c.id)}>{t('ch.decline')}</button></div>
        {/if}
      {:else}
        <p class="small"><span class:good={c.state === 'out'}>{t(c.state === 'out' ? 'ch.out' : 'ch.booked', { x: at(c.state === 'out' ? back(c) : c.leave) })}</span>{#if c.state === 'out' && c.late}<span class="bad">{'. '}{t('ch.late', { x: dur(c.late) })}</span>{/if}</p>
        <p class="small soft n">{t('ch.pays')}: {money(c.pay)}{#if c.hired}{'. '}{t('ch.hired', { n: c.hired })}{/if}</p>
      {/if}
    </div>
  {:else}<p class="note">{t('ch.none')}</p>{/each}
</div>

<style>
  .top { margin-top: 12px; } .col { flex-direction: column; align-items: flex-start; gap: 9px; } .open { box-shadow: inset 3px 0 0 var(--go); } .full { width: 100%; } .head { width: 100%; align-items: flex-start; line-height: 1.35; }
  .mode { color: var(--coach); margin-top: 1px; } .count { min-width: 1.6em; text-align: center; }
</style>
