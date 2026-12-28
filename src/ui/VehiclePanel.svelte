<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { money, num, t } from '../core/i18n.svelte.ts';
  import type { GameMap } from '../map/map';
  import Badge from './Badge.svelte';
  import Icon from './Icon.svelte';
  import Photo from './Photo.svelte';
  import Vehicle from './Vehicle.svelte';
  let { map }: { map: GameMap | null } = $props();
  const v = $derived(game.s.vehicles.find((x) => x.id === game.vehicleId));
  const ty = $derived(v ? game.types.get(v.type) : null);
  const l = $derived(game.line(v?.line ?? null));
  let worth = $state(0);
  let name = $state('');
  $effect(() => {
    name = v?.name ?? '';
  });
  $effect(() => {
    if (game.vehicleId) void game.call('resale', [game.vehicleId]).then((x) => (worth = x), () => {});
  });
  const where = $derived.by(() => {
    void game.min;
    const r = game.tick.veh.find((x) => x[0] === v?.id);
    if (!r || !l) return '';
    const n = num(r[7]);
    if (r[4] === 2) return t('fleet.now', { name: game.name(l.stops[r[8] + r[3]] ?? ''), n });
    return t(r[4] === 3 ? 'fleet.held' : 'fleet.at', { name: game.name(l.stops[r[8]]), n });
  });
  const lines = $derived(ty ? game.s.lines.filter((x) => x.mode === ty.kind || (['bus', 'coach'].includes(x.mode) && ['bus', 'coach'].includes(ty.kind))) : []);
</script>

{#if v && ty}
  <div class="ph"><Photo type={ty} /></div>
  <div class="stack top">
    <input type="text" bind:value={name} maxlength="40" aria-label={t('fleet.rename')} onchange={() => game.do('renameVehicle', v.id, name)} />
    <p class="soft">{ty.name}{#if ty.op}, {ty.op}{/if}{#if v.lease}, {t('fleet.leased')}{/if}</p>
    {#if ty.imgs}<Vehicle type={ty} width={330} />{/if}
    {#if where}<p>{where}</p>{/if}
    {#if v.charter}<button class="item" onclick={() => (game.panel = 'charters')}><Icon name={ty.kind} /><span class="grow">{t(game.s.charters.find((c) => c.id === v.charter)?.state === 'out' ? 'fleet.charter' : 'fleet.reserved')}</span></button>{/if}
    {#if l}<button class="item" onclick={() => game.showLine(l.id)}><Badge name={l.name} color={l.color} /><span class="cut grow">{game.name(l.stops[0])} – {game.name(l.stops[l.stops.length - 1])}</span></button>
      <button class="btn" onclick={() => { if (map) { map.follow = v.id; map.map.zoomTo(Math.max(map.map.getZoom(), ty.kind === 'plane' ? 6 : 12)); } }}>{t('fleet.follow')}</button>{/if}
    <p class="soft small n">{t('fleet.km', { n: num(Math.round(v.km)) })}</p>
    <label class="field"><span>{t('fleet.move')}</span><select disabled={!!v.charter} value={v.line ?? ''} onchange={(e) => game.do('assign', [v.id], e.currentTarget.value || null)}><option value="">{t('fleet.idle')}</option>{#each lines as x}<option value={x.id}>{x.name}: {game.name(x.stops[0])} – {game.name(x.stops[x.stops.length - 1])}</option>{/each}</select></label>
    <button class="btn ghost" disabled={!!v.charter} onclick={async () => { if (await game.do('sell', [v.id])) game.panel = 'fleet'; }}>{v.lease ? t('fleet.return') : t('fleet.sellFor', { x: money(worth) })}</button>
  </div>
{/if}

<style>
  .ph { margin: -20px -20px 0; }
  .top { margin-top: 14px; }
</style>
