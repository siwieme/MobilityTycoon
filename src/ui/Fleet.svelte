<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { t } from '../core/i18n.svelte.ts';
  import Badge from './Badge.svelte';
  import Vehicle from './Vehicle.svelte';
  const groups = $derived(
    Object.entries(Object.groupBy(game.s.vehicles, (v) => v.type))
      .map(([k, l]) => ({ type: game.types.get(k)!, list: l! }))
      .filter((g) => g.type)
      .sort((a, b) => b.type.price - a.type.price),
  );
</script>

<h2>{t('nav.fleet')}</h2>
<div class="stack top">
  {#if !groups.length}<p class="soft">{t('fleet.empty')}</p>{/if}
  {#each groups as g (g.type.id)}
    <div class="grp">
      <div class="row"><h3 class="grow">{g.type.name}</h3><span class="soft n">{g.list.length}</span></div>
      <Vehicle type={g.type} width={330} />
      <div class="list">
        {#each g.list.slice(0, 40) as v (v.id)}
          {@const l = game.line(v.line)}
          <button onclick={() => game.showVehicle(v.id)}><span class="cut grow">{v.name}</span>{#if l}<Badge name={l.name} color={l.color} />{:else if !v.charter}<span class="small dim">{t('fleet.idle')}</span>{/if}{#if v.charter}<span class="small good">{t('ch.tab')}</span>{/if}</button>
        {/each}
      </div>
    </div>
  {/each}
</div>

<style>
  .top { margin-top: 16px; gap: 22px; }
  .grp { display: flex; flex-direction: column; gap: 9px; }
  .list { display: flex; flex-direction: column; border-radius: 9px; overflow: hidden; background: var(--raise); }
  .list button { display: flex; align-items: center; gap: 10px; padding: 7px 12px; } .list button:hover { background: var(--raise2); }
</style>
