<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { t } from '../core/i18n.svelte.ts';
  import type { VehicleType } from '../core/types';
  import Vehicle from './Vehicle.svelte';
  let { type }: { type: VehicleType } = $props();
  /** offline, a photo that was never seen before is missing: show the drawing */
  let missing = $state<string | null>(null);
  const c = $derived(game.credits.find((x) => x.id === type.id));
</script>

{#if type.photo && missing !== type.id}
  <figure>
    <img src="{import.meta.env.BASE_URL}img/photos/{type.id}.jpg" alt={type.name} loading="lazy" onerror={() => (missing = type.id)} />
    {#if c}<figcaption><a href={c.page} target="_blank" rel="noopener">{t('shop.photo', { by: c.by, lic: c.lic })}</a></figcaption>{/if}
  </figure>
{:else}
  <div class="none"><Vehicle {type} width={280} /></div>
{/if}

<style>
  figure { margin: 0; position: relative; }
  img { display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: cover; background: var(--raise2); }
  figcaption { position: absolute; right: 0; bottom: 0; max-width: 92%; padding: 2px 7px; font-size: 0.72rem; background: #0b1118c9; border-radius: 6px 0 0 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  a { color: var(--soft); text-decoration: none; }
  a:hover { text-decoration: underline; }
  .none { display: grid; place-items: center; aspect-ratio: 16 / 9; background: linear-gradient(#16263a, #1d3047 62%, #0f1822 62%); }
</style>
