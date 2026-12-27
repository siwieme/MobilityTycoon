<script lang="ts">
  import { clock, dur, t } from '../core/i18n.svelte.ts';
  import { HEADWAYS } from '../sim/schedule';
  import type { Mode, Plan } from '../core/types';
  let { mode, plan, onchange }: { mode: Mode; plan: Plan; onchange: (p: Plan) => void } = $props();
  const H = $derived(HEADWAYS[mode]);
  const set = (k: keyof Plan, v: string) => onchange({ ...plan, [k]: Number(v) });
  const first = Array.from({ length: 13 }, (_, i) => 240 + i * 30);
  const last = Array.from({ length: 21 }, (_, i) => 840 + i * 30);
</script>

<p class="small soft">{t('line.departs')}</p>
<div class="grid">
  {#each ['peak', 'day', 'eve'] as const as k}
    <label class="field"><span>{t(`line.${k}`)}</span>
      <select value={String(plan[k])} onchange={(e) => set(k, e.currentTarget.value)}>
        {#each H.includes(plan[k]) ? H : [plan[k], ...H] as h}<option value={String(h)}>{dur(h)}</option>{/each}
      </select></label>
  {/each}
</div>
<div class="grid two">
  <label class="field"><span>{t('line.first')}</span><select value={String(plan.first)} onchange={(e) => set('first', e.currentTarget.value)}>{#each first.includes(plan.first) ? first : [plan.first, ...first] as h}<option value={String(h)}>{clock(h)}</option>{/each}</select></label>
  <label class="field"><span>{t('line.last')}</span><select value={String(plan.last)} onchange={(e) => set('last', e.currentTarget.value)}>{#each last.includes(plan.last) ? last : [plan.last, ...last] as h}<option value={String(h)}>{clock(h)}</option>{/each}</select></label>
</div>

<style>
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .two { grid-template-columns: 1fr 1fr; }
  select { padding: 8px 6px; }
</style>
