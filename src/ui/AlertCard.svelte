<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { clock, dur, money, num, shortDate, t } from '../core/i18n.svelte.ts';
  import type { DisruptionInfo } from '../core/protocol';
  import type { Option } from '../sim/disruptions';
  import type { Response } from '../core/types';
  import Badge from './Badge.svelte';
  import Icon from './Icon.svelte';

  let { id }: { id: string } = $props();
  const d = $derived(game.s.disruptions.find((x) => x.id === id));
  let info = $state.raw<DisruptionInfo | null>(null);
  let changing = $state<string | null>(null);
  $effect(() => {
    void [d?.answer, d?.closed, game.net];
    void game.info(id).then((x) => (info = x), () => {});
  });
  const title = $derived(!d ? '' : d.kind === 'road' && d.closed ? t('dis.roadClosed') : d.kind === 'weather' && d.closed ? t('dis.airClosed') : t(`dis.${d.kind}`));
  const left = $derived(d ? d.decideBy - game.min : 0);
  const todo = $derived(info?.lines.filter((l) => !l.answer).length ?? 0);
  async function answer(line: string, r: Response) {
    if (await game.do('answer', id, line, r)) {
      changing = null;
      info = await game.info(id);
      if (info && !info.lines.some((l) => !l.answer)) setTimeout(() => close(), 350);
    }
  }
  function close() {
    if (game.alert !== id) return;
    const next = game.s.disruptions.find((x) => x.id !== id && x.hits.some((h) => !x.answer[h.line]));
    game.alert = todo === 0 && next ? next.id : null;
  }
  const same = (o: Option) => (o.id === 'bus' ? t(`res.bus.${o.note ?? 'hired'}`) : t(o.id === 'wait' && d && !d.closed && d.kind !== 'breakdown' ? 'res.wait.slow' : `res.${o.id}.text`));
</script>

{#if d && info}
  <div class="card" role="dialog" aria-label={title} tabindex="-1">
    <header>
      <span class="mark" class:done={!todo}><Icon name="alerts" size={24} /></span>
      <div class="grow"><h2>{t(`cause.${d.cause}`)}</h2><p class="soft">{title}, {info.place}</p></div>
      <button class="x" aria-label={t('alert.later')} title={t('alert.later')} onclick={() => (game.alert = null)}><Icon name="close" /></button>
    </header>
    {#if d.src === 'live'}<p class="note"><b>{t('alert.live')}</b>{#if d.text}<br />{d.text}{/if}</p>{/if}
    <p class="row when"><span class="grow">{t('alert.until', { x: `${shortDate(d.end)} ${clock(d.end)}` })} ({dur(Math.max(0, d.end - game.min))})</span>{#if todo && left > 0}<b class="warn">{t('alert.decide', { x: dur(left) })}</b>{/if}</p>
    {#each info.lines as l (l.line)}
      <div class="line">
        <div class="row"><Badge name={l.name} color={l.color} /><span class="grow cut">{game.name(game.line(l.line)?.stops[0] ?? '')} – {game.name(game.line(l.line)?.stops.at(-1) ?? '')}</span>{#if l.answer && changing !== l.line && d.kind !== 'breakdown'}<button class="btn sm ghost" onclick={() => (changing = l.line)}>{t('alert.change')}</button>{/if}</div>
        {#if l.answer && changing !== l.line}<p class="good"><Icon name="check" size={16} /> {t('alert.answered', { x: t(`res.${l.answer}`) })}</p>
        {:else}
          <div class="opts">
            {#each l.options as o (o.id)}
              <button disabled={!o.ok} onclick={() => answer(l.line, o.id)}>
                <b>{t(`res.${o.id}`)}</b>
                <span class="small soft">{o.ok ? same(o) : t(`why.${o.why}`)}</span>
                {#if o.ok}<span class="nums small n"><span class:bad={o.delay > 60}>{o.delay >= 1 ? t('alert.delay', { x: dur(o.delay) }) : t('alert.nodelay')}</span><span class:bad={o.cost > 100000}>{o.cost > 1 ? money(o.cost) : t('alert.free')}</span><span>{t('alert.lost', { n: num(Math.round(o.lost)) })}</span></span>{/if}
              </button>
            {/each}
          </div>
        {/if}
      </div>
    {/each}
    <div class="row foot">{#if d.cost > 0}<span class="small soft grow">{t('alert.spent', { x: money(d.cost) })}</span>{:else}<span class="grow"></span>{/if}<button class="btn" class:go={!todo} onclick={() => { const p = game.speed; game.alert = null; if (!p) game.setSpeed(5); }}>{t(todo ? 'alert.later' : 'alert.continue')}</button></div>
  </div>
{/if}

<style>
  .card { position: fixed; z-index: 8; right: 12px; bottom: 34px; width: min(620px, calc(100vw - 480px)); min-width: 430px; max-height: min(640px, calc(100vh - 130px)); overflow-y: auto; padding: 18px 20px; border-radius: 16px; background: var(--panel); box-shadow: 0 18px 60px #000c, 0 0 0 1px #57303a; display: flex; flex-direction: column; gap: 13px; animation: up 0.22s ease-out; scrollbar-width: thin; }
  @keyframes up { from { transform: translateY(18px); opacity: 0; } }
  header { display: flex; gap: 13px; align-items: flex-start; }
  .mark { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 11px; background: #e5383b; color: #fff; flex: none; } .mark.done { background: #22744c; }
  .x { width: 36px; height: 36px; display: grid; place-items: center; border-radius: 8px; color: var(--soft); } .x:hover { background: var(--raise); }
  .warn { color: var(--warn); }
  .line { display: flex; flex-direction: column; gap: 9px; padding-top: 12px; border-top: 1px solid var(--line); }
  .line p { display: flex; align-items: center; gap: 6px; }
  .opts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .opts button { display: flex; flex-direction: column; gap: 2px; padding: 10px 13px; border-radius: 10px; background: var(--raise); } .opts button:hover:not(:disabled) { background: var(--raise2); box-shadow: inset 0 0 0 1px var(--go); }
  .nums { display: flex; flex-wrap: wrap; gap: 1px 11px; margin-top: 4px; }
  .foot { position: sticky; bottom: -18px; margin: 0 -20px -18px; padding: 11px 20px 15px; background: var(--panel); }
  @media (max-width: 1000px) { .card { left: 8px; right: 8px; bottom: calc(66px + env(safe-area-inset-bottom)); width: auto; min-width: 0; max-height: 72vh; } }
  @media (max-width: 480px) { .opts { grid-template-columns: 1fr; } }
</style>
