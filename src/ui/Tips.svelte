<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { money, num, pct, signed, t } from '../core/i18n.svelte.ts';
  import type { Tip } from '../sim/advice';
  import Icon from './Icon.svelte';
  /** Advice for the line being drawn, or for a line that runs. */
  let { tips, line }: { tips: Tip[]; line?: string } = $props();
  const text = (x: Tip) => t(`tip.${x.key}`, { name: x.to ? game.name(x.to) : '', n: x.key === 'between' ? num(x.n ?? 0) : pct(x.n ?? 1) });
</script>

{#each tips as x}
  <button class="tip" onclick={() => game.useTip(x, line)}>
    <Icon name="idea" size={20} color="var(--go)" />
    <span class="grow">{text(x)}{#if x.cost > 0}<br /><span class="small soft">{t('tip.cost', { x: money(x.cost) })}</span>{/if}</span>
    <span class="good n gain">{signed(x.gain)}<br /><span class="small soft">{t('tip.day')}</span></span>
  </button>
{/each}

<style>
  .tip { display: flex; align-items: center; gap: 10px; width: 100%; padding: 9px 11px; border-radius: var(--r); background: #262b22; box-shadow: inset 0 0 0 1px #4d4a26; line-height: 1.3; }
  .tip:hover { background: #30351f; } .gain { text-align: right; font-weight: 600; white-space: nowrap; } .gain span { font-weight: 400; }
</style>
