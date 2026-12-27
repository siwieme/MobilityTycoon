<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { date, lang, money, num, setLang, t } from '../core/i18n.svelte.ts';
  import { SLOTS, exportFile, list, save, type SaveMeta } from '../core/save';
  import type { SourceMode } from '../core/types';
  import { feeds, pollNow } from '../core/feeds.svelte.ts';
  let saves = $state<SaveMeta[]>([]);
  const load = () => void list().then((l) => (saves = l), () => {});
  load();
  async function put(key: string) {
    try {
      await save(key, await game.call('save'));
      game.toast(t('set.saved'), 'good');
      load();
    } catch {
      game.toast(t('err.save'), 'bad');
    }
  }
  async function src(k: 'trains' | 'weather' | 'roads', v: SourceMode) {
    await game.do('set', { live: { ...game.s.live, [k]: v } });
    if (v === 'live') pollNow();
  }
</script>

<h2>{t('nav.settings')}</h2>
<div class="stack top">
  <div class="field"><span>{t('set.language')}</span><div class="seg"><button class:on={lang() === 'en'} onclick={() => setLang('en')}>English</button><button class:on={lang() === 'nl'} onclick={() => setLang('nl')}>Nederlands</button></div></div>
  {#each ['trains', 'weather', 'roads'] as const as k}<div class="field"><span>{t(`set.${k}`)}</span><div class="seg">{#each ['off', 'sim', 'live'] as const as v}<button class:on={game.s.live[k] === v} onclick={() => src(k, v)}>{t(`set.${v}`)}</button>{/each}</div></div>{/each}
  <p class="small soft">{t('set.liveText')}</p>
  <label class="row"><input type="checkbox" checked={game.s.autoPause} onchange={(e) => game.do('set', { autoPause: e.currentTarget.checked })} />{t('set.autopause')}</label>
</div>
{#if Object.values(game.s.live).includes('live')}
  <div class="sec top"><h3>{t('set.feeds')}</h3><div class="kv small">{#each feeds.list as f}<span>{f.name}</span><span class={f.state === 'ok' ? 'good' : 'dim'}>{f.state === 'ok' ? t('set.feedOk', { n: num(f.n) }) : f.state === 'bad' ? t('set.feedBad') : f.state === 'off' ? t('set.feedOff') : t('set.feedWait')}</span>{/each}</div></div>
{/if}
<div class="sec top"><h3>{t('set.saves')}</h3>
  {#each SLOTS as k, i}
    {@const s = saves.find((x) => x.key === k)}
    <div class="item slim"><span class="grow">{t('set.slot', { n: i + 1 })}{#if s}<br /><span class="small soft">{s.company}, {date(s.min)}, {money(s.cash)}</span>{/if}</span><button class="btn sm" onclick={() => put(k)}>{t('set.saveHere')}</button></div>
  {/each}
  <button class="btn ghost" onclick={async () => exportFile(await game.call('save'))}>{t('set.export')}</button>
</div>
<div class="sec">
  <button class="btn ghost" onclick={() => (game.panel = 'credits')}>{t('set.credits')}</button>
  <button class="btn ghost" onclick={() => { localStorage.removeItem('ttbp-tut'); game.tutorial = 1; }}>{t('set.tutorial')}</button>
  <button class="btn" onclick={() => game.quit()}>{t('set.quit')}</button>
</div>

<style>.top { margin-top: 14px; } .slim { padding: 8px 10px 8px 13px; }</style>
