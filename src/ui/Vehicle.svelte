<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import type { VehicleType } from '../core/types';

  /** Side view of a vehicle: real drawings for trains where they exist, otherwise a drawn silhouette. */
  let { type, width = 300, max = 12 }: { type: VehicleType; width?: number; max?: number } = $props();
  const base = import.meta.env.BASE_URL;
  const imgs = $derived((type.imgs ?? []).filter((x) => game.sprites[x]).slice(0, max));
  const k = $derived(Math.min(0.62, width / Math.max(1, imgs.reduce((a, x) => a + game.sprites[x].w, 0))));
  const cars = $derived(
    imgs.map((s, i) => {
      const m = game.sprites[s];
      const want = imgs.length > 1 && i === imgs.length - 1 ? 'right' : 'left';
      const side = m.sides.includes(want) ? want : m.sides[0];
      return { src: `${base}img/trains/${s}_${side}.gif`, w: m.w * k, h: m.h * k, flip: side !== want };
    }),
  );
  const body = $derived(type.body ?? '#dfe6ee');
  const accent = $derived(type.accent ?? '#3b82f6');
  const n = $derived(Math.min(type.cars ?? 3, 5));
  const L = $derived(type.kind === 'tram' ? 70 + (type.length ?? 30) * 1.6 : 46 + (type.length ?? 12) * 5);
  const secs = $derived(type.kind === 'tram' ? Math.max(1, Math.round((type.length ?? 30) / 9)) : (type.length ?? 12) >= 24 ? 3 : (type.length ?? 12) >= 18 ? 2 : 1);
</script>

<div class="v" role="img" aria-label={type.name}>
  {#if cars.length}
    {#each cars as c}<img src={c.src} width={c.w} height={c.h} style:transform={c.flip ? 'scaleX(-1)' : undefined} alt="" loading="lazy" />{/each}
  {:else if type.kind === 'plane'}
    <svg viewBox="0 0 160 44" width={Math.min(width, 130 + (type.wide ? 60 : type.cap > 100 ? 25 : 0))}>
      <path d="M10 24C5 24 5 19 12 18.5L128 17c16 0 26 5 28 9-3 4-14 6-28 6H34C24 32 16 28 10 24Z" fill="#eef2f6" />
      <path d="M12 19 6 4h9l17 14Z" fill={accent} /><path d="M66 28 88 42h10L88 27Z" fill="#b8c4d0" />
      {#if type.power === 'prop'}<rect x="80" y="20" width="22" height="6" rx="3" fill="#8fa0b2" /><path d="M103 13v20" stroke="#dfe8f0" stroke-width="1.6" />{:else}<rect x="78" y="31" width="19" height="8" rx="4" fill="#8fa0b2" />{/if}
      <path d="M36 23h96" stroke="#33475c" stroke-width="2.6" stroke-dasharray="2.6 3" /><path d="M138 21.5h9l4 3h-13z" fill="#22303f" />
    </svg>
  {:else if type.kind === 'train'}
    <svg viewBox="0 0 {n * 62} 26" width={Math.min(width, n * 62)}>
      {#each { length: n } as _, i}
        {@const x = i * 62}
        <path d="M{x + (i === 0 ? 12 : 1)} 3H{x + 60 - (i === n - 1 ? 11 : 0)}{i === n - 1 ? `Q${x + 60} 4 ${x + 60} 15` : ''}V21H{x + 1}V{i === 0 ? `15Q${x + 1} 4 ${x + 12} 3` : 3}Z" fill={body} />
        <path d="M{x + 1} 17h59" stroke={accent} stroke-width="3" /><path d="M{x + 9} 9.5h44" stroke="#22303f" stroke-width="5" stroke-dasharray="9 2.5" />
        <circle cx={x + 12} cy="22.5" r="2.6" fill="#4a5a6b" /><circle cx={x + 49} cy="22.5" r="2.6" fill="#4a5a6b" />
      {/each}
    </svg>
  {:else}
    {@const deck = type.name.includes('Enviro') || type.name.includes('Routemaster') || type.name.includes('531') || type.name.includes('Skyliner') || type.name.includes('Astronef')}
    <svg viewBox="0 0 {L + 8} {deck ? 48 : 38}" width={Math.min(width, L * 1.35)}>
      {#each { length: secs } as _, i}
        {@const w = L / secs}
        {@const x = 4 + i * w}
        <rect x={x + 0.5} y={deck ? 4 : 7} width={w - 1} height={deck ? 36 : 23} rx={i === 0 || i === secs - 1 ? 4 : 1.5} fill={type.kind === 'tram' ? '#f0c84a' : type.kind === 'coach' ? '#8f7ad6' : '#e9b949'} />
        <rect x={x + 4} y={deck ? 23 : 11} width={w - 8} height="8.5" rx="1.5" fill="#22303f" />
        {#if deck}<rect x={x + 4} y="8" width={w - 8} height="8.5" rx="1.5" fill="#22303f" />{/if}
        <circle cx={x + w * 0.24} cy={deck ? 40.5 : 31} r={type.kind === 'tram' ? 2.8 : 4.2} fill="#4a5a6b" /><circle cx={x + w * 0.78} cy={deck ? 40.5 : 31} r={type.kind === 'tram' ? 2.8 : 4.2} fill="#4a5a6b" />
      {/each}
      {#if type.kind === 'tram'}<path d="M{L * 0.45} 7l6-6h8" stroke="#a3b6c8" stroke-width="1.4" fill="none" />{/if}
    </svg>
  {/if}
</div>

<style>
  .v { display: flex; align-items: flex-end; min-height: 26px; overflow: hidden; }
  img { display: block; image-rendering: auto; }
  svg { display: block; max-width: 100%; }
</style>
