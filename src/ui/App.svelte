<script lang="ts">
  import { onMount } from 'svelte';
  import { game, type Panel } from '../core/game.svelte.ts';
  import { t } from '../core/i18n.svelte.ts';
  import { GameMap } from '../map/map';
  import type { LngLat } from '../core/types';
  import Start from './Start.svelte';
  import Hud from './Hud.svelte';
  import Icon from './Icon.svelte';
  import Lines from './Lines.svelte';
  import LinePanel from './LinePanel.svelte';
  import Editor from './Editor.svelte';
  import Fleet from './Fleet.svelte';
  import VehiclePanel from './VehiclePanel.svelte';
  import Shop from './Shop.svelte';
  import Build from './Build.svelte';
  import Finance from './Finance.svelte';
  import Alerts from './Alerts.svelte';
  import AlertCard from './AlertCard.svelte';
  import Career from './Career.svelte';
  import Settings from './Settings.svelte';
  import Credits from './Credits.svelte';
  import PlacePanel from './PlacePanel.svelte';
  import Events from './Events.svelte';
  import Summary from './Summary.svelte';
  import Tutorial from './Tutorial.svelte';
  import { startFeeds } from '../core/feeds.svelte.ts';

  let el: HTMLElement;
  let map = $state.raw<GameMap | null>(null);
  let more = $state(false);

  onMount(() => {
    const m = new GameMap(el);
    void m.init([5.2, 49.2], innerWidth < 820 ? 4.3 : 5.1).then(() => (map = m));
    startFeeds();
    const key = (e: KeyboardEvent) => {
      if (game.phase !== 'play' || /^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement).tagName)) return;
      if (e.code === 'Space' && (e.target as HTMLElement).tagName !== 'BUTTON') {
        e.preventDefault();
        game.setSpeed(game.speed ? 0 : 5);
      } else if (e.key === 'Escape') {
        if (game.alert) game.alert = null;
        else if (game.panel === 'editor') game.closeEditor();
        else game.panel = null;
      }
    };
    addEventListener('keydown', key);
    return () => {
      removeEventListener('keydown', key);
      m.destroy();
    };
  });

  $effect(() => {
    void game.geomVersion;
    if (game.phase !== 'loading') map?.network();
  });
  $effect(() => {
    void [game.net, game.geomVersion, game.panel, game.lineId];
    map?.lines();
  });
  const placesKey = $derived(game.s ? `${game.phase}/${game.s.lines.map((l) => l.stops.join()).join('|')}/${game.s.stops.length}` : '');
  $effect(() => {
    void placesKey;
    map?.places();
  });
  $effect(() => {
    void [game.draft, game.draft?.mode, game.picking, game.heat, game.networkOn, game.phase, placesKey];
    map?.mode();
  });
  $effect(() => {
    void [game.draft?.stops.length, game.draft?.color, game.draft?.road?.length, game.ghosts, game.geomVersion];
    map?.draft();
  });
  $effect(() => {
    void game.picking;
    map?.pick();
  });
  $effect(() => {
    void game.s?.disruptions;
    map?.disruptions();
  });
  $effect(() => {
    void game.partners;
    map?.pull();
  });
  $effect(() => {
    void game.s?.events;
    map?.happenings();
  });
  // every panel starts at its top
  let side = $state<HTMLElement>();
  $effect(() => {
    void [game.panel, game.lineId, game.placeId, game.vehicleId];
    side?.scrollTo(0, 0);
  });
  const trips = $derived(game.s?.charters.map((c) => `${c.id}${c.state}`).join() ?? '');
  $effect(() => {
    void [trips, game.geomVersion];
    map?.charters();
  });
  let was = '';
  $effect(() => {
    if (map && game.phase !== was) {
      const first = was !== 'play' && game.phase === 'play';
      was = game.phase;
      if (first) {
        const pts = game.s.lines.flatMap((l) => l.stops.map((x) => game.pos(x))).filter((p): p is LngLat => !!p);
        if (pts.length > 1) game.fit(pts);
        else game.flyTo([game.s.company.lon, game.s.company.lat], 11.5);
      }
    }
  });

  const NAV: { id: Exclude<Panel, null>; icon: string }[] = [
    { id: 'lines', icon: 'lines' }, { id: 'fleet', icon: 'fleet' }, { id: 'shop', icon: 'shop' }, { id: 'build', icon: 'build' },
    { id: 'alerts', icon: 'alerts' }, { id: 'events', icon: 'events' }, { id: 'finance', icon: 'finance' }, { id: 'career', icon: 'career' }, { id: 'settings', icon: 'settings' },
  ];
  const open = $derived(game.s?.disruptions.filter((d) => d.hits.some((h) => !d.answer[h.line])).length ?? 0);
  const soon = $derived((game.s?.events.length ?? 0) + (game.s?.charters.filter((c) => c.state === 'offer').length ?? 0));
  const drawing = $derived(game.panel === 'editor');
  const active = $derived(game.panel === 'line' || game.panel === 'editor' ? 'lines' : game.panel === 'vehicle' ? 'fleet' : game.panel === 'credits' ? 'settings' : game.panel === 'charters' || game.panel === 'seasons' ? 'events' : game.panel);
</script>

<div class="map" bind:this={el}></div>

{#if game.phase === 'loading'}
  <div class="cover"><h2>{t('app.loading')}</h2><div class="load"><i></i></div></div>
{:else if game.phase === 'error'}
  <div class="cover"><h2>{t('app.error')}</h2><p class="dim small">{game.loadError}</p></div>
{:else if game.phase === 'menu'}
  <Start />
{:else if game.s}
  <Hud />
  <nav class:drawing>
    {#each NAV as n, i}
      <button class:on={active === n.id} class:late={i > 3} onclick={() => { more = false; game.open(n.id); }}>
        <Icon name={n.icon} /><span>{t(`nav.${n.id}`)}</span>
        {#if n.id === 'alerts' && open}<b class="n">{open}</b>{:else if n.id === 'events' && soon}<b class="n ev">{soon}</b>{/if}
      </button>
    {/each}
    <button class="morebtn" class:on={more} onclick={() => (more = !more)}><Icon name="more" /><span>{t('nav.more')}</span>{#if open}<b class="n">{open}</b>{/if}</button>
  </nav>
  {#if more}
    <div class="moremenu">
      {#each NAV.slice(4) as n}<button onclick={() => { more = false; game.open(n.id); }}><Icon name={n.icon} />{t(`nav.${n.id}`)}{#if n.id === 'alerts' && open}<b class="n">{open}</b>{:else if n.id === 'events' && soon}<b class="n ev">{soon}</b>{/if}</button>{/each}
    </div>
  {/if}
  {#if game.panel}
    <aside bind:this={side} class:wide={game.panel === 'shop'} class:drawing class:picking={!!game.picking} class:full={drawing && game.details}>
      <button class="x" aria-label={t('nav.close')} onclick={() => (game.panel === 'editor' ? game.closeEditor() : ((game.panel = null), (game.picking = null)))}><Icon name="close" /></button>
      {#if game.panel === 'lines'}<Lines />
      {:else if game.panel === 'line'}{#key game.lineId}<LinePanel />{/key}
      {:else if game.panel === 'editor' && game.draft}<Editor {map} />
      {:else if game.panel === 'fleet'}<Fleet />
      {:else if game.panel === 'vehicle'}<VehiclePanel {map} />
      {:else if game.panel === 'shop'}<Shop />
      {:else if game.panel === 'build'}<Build />
      {:else if game.panel === 'events' || game.panel === 'charters' || game.panel === 'seasons'}<Events />
      {:else if game.panel === 'day'}<Summary />
      {:else if game.panel === 'finance'}<Finance />
      {:else if game.panel === 'alerts'}<Alerts />
      {:else if game.panel === 'career'}<Career />
      {:else if game.panel === 'settings'}<Settings />
      {:else if game.panel === 'credits'}<Credits />
      {:else if game.panel === 'place'}{#key game.placeId}<PlacePanel />{/key}{/if}
    </aside>
  {/if}
  {#if game.alert}{#key game.alert}<AlertCard id={game.alert} />{/key}{/if}
  <Tutorial />
{/if}

<div class="toasts" class:hinted={game.phase === 'play' && !!game.tutorial} class:open={!!game.panel} aria-live="polite">
  {#each game.toasts as x (x.id)}<div class={x.tone}>{x.text}</div>{/each}
</div>

<style>
  .map { position: fixed; inset: 0; background: #0e1620; }
  .cover { position: fixed; inset: 0; display: grid; place-content: center; gap: 18px; text-align: center; padding: 30px; background: var(--ink); z-index: 10; }
  .load { height: 4px; width: min(320px, 70vw); margin: auto; background: var(--raise2); border-radius: 2px; overflow: hidden; }
  .load i { display: block; width: 38%; height: 100%; background: var(--go); animation: run 1.3s ease-in-out infinite alternate; }
  @keyframes run { from { transform: translateX(0); } to { transform: translateX(163%); } }

  nav { position: fixed; left: 0; top: 0; bottom: 0; width: 82px; padding: 12px 8px; display: flex; flex-direction: column; justify-content: center; gap: 3px; background: linear-gradient(90deg, #0b1118 60%, #0b1118d9); z-index: 4; }
  nav button { position: relative; display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 9px 2px 7px; border-radius: 9px; color: var(--soft); font-size: 0.8rem; font-weight: 500; }
  nav button:hover { color: var(--text); background: var(--panel); }
  nav button.on { color: var(--go); background: var(--raise); }
  nav b, .moremenu b { position: absolute; top: 4px; right: 14px; min-width: 18px; padding: 0 5px; border-radius: 9px; background: #e5383b; color: #fff; font-size: 0.75rem; line-height: 18px; text-align: center; }
  .morebtn { display: none; }
  aside { position: fixed; left: 82px; top: 0; bottom: 0; width: 372px; padding: 20px 20px 28px; overflow-y: auto; overscroll-behavior: contain; background: var(--panel); border-left: 1px solid var(--line); border-right: 1px solid var(--line); z-index: 3; scrollbar-width: thin; scrollbar-color: var(--raise2) transparent; }
  aside.wide { width: min(980px, calc(100vw - 82px)); }
  /* while drawing a line the map matters most: a card that is only as big as it needs to be */
  aside.drawing { top: 12px; bottom: auto; left: 94px; width: 340px; max-height: calc(100vh - 24px); padding: 16px 16px 0; border: 1px solid var(--line); border-radius: 14px; box-shadow: 0 14px 44px #000a; }
  nav b.ev, .moremenu b.ev { background: #8b4bc0; }
  .x { position: sticky; top: -8px; float: right; display: grid; place-items: center; width: 36px; height: 36px; margin: -8px -8px 0 8px; border-radius: 8px; color: var(--soft); background: var(--panel); z-index: 2; }
  .x:hover { background: var(--raise); color: var(--text); }
  .toasts { position: fixed; right: 68px; top: 80px; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; z-index: 20; width: max-content; max-width: 92vw; pointer-events: none; }
  .toasts div { padding: 10px 16px; border-radius: 9px; background: var(--raise2); box-shadow: 0 6px 24px #0008; font-weight: 500; }
  .toasts .good { background: #17402c; color: #c9f7dd; }
  .toasts .bad { background: #56222b; color: #ffd9d9; }

  @media (max-width: 820px) {
    nav { top: auto; width: auto; right: 0; padding: 4px 6px calc(4px + env(safe-area-inset-bottom)); flex-direction: row; background: #0b1118; border-top: 1px solid var(--line); }
    nav button { flex: 1; padding: 6px 2px 5px; }
    nav button.late { display: none; }
    .morebtn { display: flex; }
    nav b { right: calc(50% - 22px); top: 1px; }
    .moremenu { position: fixed; right: 8px; bottom: calc(66px + env(safe-area-inset-bottom)); z-index: 6; display: grid; padding: 6px; border-radius: 12px; background: var(--raise); box-shadow: 0 8px 30px #000a; }
    .moremenu button { position: relative; display: flex; gap: 12px; align-items: center; padding: 11px 40px 11px 12px; border-radius: 8px; }
    .moremenu b { top: 13px; right: 12px; }
    aside, aside.wide { left: 0; right: 0; width: auto; top: auto; bottom: calc(59px + env(safe-area-inset-bottom)); max-height: 52vh; padding: 16px 16px 22px; border: 0; border-top: 1px solid var(--line); border-radius: 16px 16px 0 0; box-shadow: 0 -10px 40px #0008; }
    aside.wide { max-height: 80vh; }
    aside.picking { max-height: 34vh; }
    nav.drawing { display: none; }
    aside.drawing { top: auto; left: 0; right: 0; bottom: 0; width: auto; max-height: 40vh; padding: 12px 14px env(safe-area-inset-bottom); border: 0; border-top: 1px solid var(--line); border-radius: 16px 16px 0 0; }
    aside.drawing.full { max-height: 78vh; }
    .toasts { right: 60px; top: calc(76px + env(safe-area-inset-top)); }
    /* below the introduction */
    .toasts.hinted { top: calc(212px + env(safe-area-inset-top)); }
    .toasts.hinted.open { top: calc(158px + env(safe-area-inset-top)); }
  }
  @media (max-height: 640px) and (min-width: 821px) { nav { justify-content: flex-start; overflow-y: auto; } nav button { padding: 5px 2px 4px; } }
</style>
