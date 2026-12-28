<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { t } from '../core/i18n.svelte.ts';
  import Icon from './Icon.svelte';
  /** Follows what the player does; each step ends by itself. */
  $effect(() => {
    const n = game.tutorial;
    if (!n) return;
    if (n < 4 && game.s.lines.length > game.before.lines) game.tutorial = 4;
    else if (n === 1 && game.draft) game.tutorial = 2;
    else if (n > 1 && n < 4 && !game.draft) game.tutorial = 1;
    else if (n === 2 && (game.draft?.stops.length ?? 0) > 1 && game.forecast) game.tutorial = 3;
    else if (n === 4 && game.speed > 0) game.tutorial = 5;
    else if (n === 5 && game.s.totals.pax > game.before.pax + 200) game.tutorial = 6;
  });
  /** who began with trains is pointed to the city, and the other way round */
  const text = $derived(game.tutorial === 6 && game.s.lines.some((l) => l.mode === 'train') ? 7 : game.tutorial);
</script>

{#if game.tutorial && !game.alert}
  <div class="tut" class:shift={!!game.panel}>
    <p>{t(`tut.${text}`, { city: game.s.company.city })}</p>
    <div class="row"><span class="dots grow">{#each { length: 6 } as _, i}<i class:on={i < game.tutorial}></i>{/each}</span><button class="btn sm" class:go={game.tutorial === 6} class:ghost={game.tutorial < 6} aria-label={t(game.tutorial === 6 ? 'tut.done' : 'tut.skip')} onclick={() => game.guideDone()}><span class="word">{t(game.tutorial === 6 ? 'tut.done' : 'tut.skip')}</span><span class="cross"><Icon name="close" size={18} /></span></button></div>
  </div>
{/if}

<style>
  .tut { position: fixed; z-index: 5; left: 102px; bottom: 28px; width: 350px; padding: 16px 18px; border-radius: 14px; background: var(--raise); box-shadow: 0 14px 44px #000a, inset 0 3px 0 var(--go); display: flex; flex-direction: column; gap: 12px; }
  .shift { left: auto; right: 70px; } p { font-size: 1.05rem; } .dots { display: flex; gap: 5px; } i { width: 8px; height: 8px; border-radius: 50%; background: var(--raise2); } i.on { background: var(--go); }
  .cross { display: none; }
  @media (max-width: 820px) { .tut, .shift { left: 8px; right: 60px; width: auto; bottom: auto; top: calc(74px + env(safe-area-inset-top)); padding: 12px 14px; } p { font-size: 0.95rem; line-height: 1.3; } .shift { flex-direction: row; align-items: center; gap: 10px; padding: 9px 9px 9px 13px; } .shift p { flex: 1; } .shift .dots, .shift .word { display: none; } .shift .cross { display: grid; } }
</style>
