<script lang="ts">
  import { game } from '../core/game.svelte.ts';
  import { country, date, lang, money, num, setLang, t } from '../core/i18n.svelte.ts';
  import { DIFFS, newGame } from '../core/state';
  import type { Difficulty } from '../core/types';
  import { COUNTRIES, LINE_COLORS } from '../core/config';
  import { onMount } from 'svelte';
  import { NEW_ADDRESS } from '../core/config';
  import { atOldAddress, gamesAsText, gamesFromText, ownStorage, receiveGames, sendGames } from '../core/move';
  import { AUTO, PREV, exportFile, keepRunning, list, load, parseFile, remove, type SaveMeta } from '../core/save';
  import Icon from './Icon.svelte';

  let step = $state<'home' | 'new'>('home');
  let mode = $state<'career' | 'free'>('career');
  let name = $state(t('menu.companyDefault'));
  let color = $state(LINE_COLORS[0]);
  let q = $state('');
  let home = $state<[string, string, number, number, number] | null>(null);
  let diff = $state<Difficulty['id']>('normal');
  let custom = $state<Difficulty>({ ...DIFFS.normal, id: 'custom' });
  let rich = $state(false);
  let saves = $state<SaveMeta[]>([]);
  let sure = $state('');
  let err = $state('');
  let busy = $state(false);

  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const hits = $derived.by(() => {
    const k = norm(q.trim());
    if (k.length < 2 || (home && q === home[0])) return [];
    const c = game.data.cities;
    return [...c.filter((x) => norm(x[0]).startsWith(k)), ...(k.length > 3 ? c.filter((x) => norm(x[0]).includes(k) && !norm(x[0]).startsWith(k)) : [])].slice(0, 7);
  });
  const IDEAS = ['Gent', 'Utrecht', 'Lyon', 'Leipzig', 'Porto', 'Zaragoza', 'Graz', 'Basel', 'Leeds', 'Luxembourg'];
  const ideas = $derived(IDEAS.map((n) => game.data.cities.find((c) => c[0] === n)).filter((c) => !!c));

  $effect(() => void list().then((l) => (saves = l), () => {}));
  const old = atOldAddress();
  let moving = $state<'' | 'busy' | 'failed'>('');
  let sent = $state(-1);
  let moved = $state(-1);
  const own = ownStorage();
  /** all games as text, ready to be copied */
  let text = $state('');
  let copied = $state(false);
  let pasting = $state(false);
  let pasted = $state('');
  function arrived(n: number, l: string | null) {
    moved = n;
    err = '';
    if (l === 'en' || l === 'nl') setLang(l);
    void list().then((x) => (saves = x));
  }
  onMount(() => receiveGames(arrived));
  $effect(() => {
    copied = false;
    if (saves.length) void gamesAsText().then((x) => (text = x), () => (text = ''));
    else text = '';
  });
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      err = t('err.copy');
    }
  }
  async function paste(from?: string) {
    let x = from;
    if (x === undefined) {
      try {
        x = await navigator.clipboard.readText();
      } catch {
        // not allowed: a field to paste into by hand
        pasting = true;
        return;
      }
    }
    try {
      const r = await gamesFromText(x);
      pasting = false;
      pasted = '';
      arrived(r.n, r.lang);
    } catch {
      moved = -1;
      err = t('err.nogames');
    }
  }
  async function move() {
    moving = 'busy';
    try {
      sent = await sendGames();
      moving = '';
    } catch {
      moving = 'failed';
    }
  }
  async function files() {
    for (const m of saves) {
      const s = await load(m.key);
      if (s) exportFile(s);
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  const auto = $derived(saves.find((s) => s.key === AUTO));

  async function go(key: string) {
    if (busy) return;
    busy = true;
    try {
      const s = await load(key);
      if (s) {
        if (key !== AUTO) await keepRunning();
        await game.start(s);
      }
    } finally {
      busy = false;
    }
  }
  async function begin() {
    if (!home) {
      err = t('menu.noCity');
      return;
    }
    busy = true;
    await keepRunning().catch(() => {});
    const d = diff === 'custom' ? { ...custom } : DIFFS[diff];
    await game.start(newGame({ mode, name: name.trim() || t('menu.companyDefault'), color, cc: home[1], city: home[0], lat: home[2], lon: home[3], diff: $state.snapshot(d) as Difficulty, rich: mode === 'free' && rich }));
    game.tutorial = localStorage.getItem('ttbp-tut') ? 0 : 1;
    busy = false;
  }
  async function file(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      const s = parseFile(await f.text());
      await keepRunning().catch(() => {});
      await game.start(s);
    } catch {
      err = t('err.badfile');
    }
  }
  const SL = [['cash', 2e6, 200e6, 1e6], ['demand', 0.5, 2, 0.05], ['cost', 0.5, 2, 0.05], ['comp', 0.7, 1.5, 0.05], ['incidents', 0, 4, 0.1]] as const;
</script>

{#snippet copier(main: boolean)}<button class="btn" class:go={main} disabled={!text} onclick={copy}>{t(copied ? 'move.copiedShort' : 'move.copy')}</button>{/snippet}

<div class="scrim">
  <div class="box" class:new={step === 'new'}>
    <header>
      <div class="stripes" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <h1>Mobility<br />{' '}Tycoon</h1>
      {#if step === 'home'}<p class="soft">{t('app.tagline')}</p>{/if}
      <div class="seg lang"><button class:on={lang() === 'en'} onclick={() => setLang('en')}>EN</button><button class:on={lang() === 'nl'} onclick={() => setLang('nl')}>NL</button></div>
    </header>

    {#if step === 'home'}
      {#if old}
        <div class="moved stack">
          <b>{t('move.title')}</b>
          {#if sent >= 0}<p class="small good">{t('move.sent', { n: sent })}</p>
          {:else if saves.length}
            <p class="small soft">{t(own ? 'move.app' : 'move.text')}</p>
            {#if own}{@render copier(true)}{:else}
            <button class="btn go" disabled={moving === 'busy'} onclick={move}>{t(moving === 'busy' ? 'move.busy' : 'move.button', { n: saves.length })}</button>
            {#if moving === 'failed'}<p class="small bad">{t('move.failed')}</p><button class="btn sm" onclick={files}>{t('move.files')}</button>{/if}
            {/if}
          {/if}
          <a class="small" href={NEW_ADDRESS}>{NEW_ADDRESS.replace('https://', '')}</a>
        </div>
      {/if}
      {#if moved >= 0}<p class="note good">{t(moved ? 'move.arrived' : 'move.already', { n: moved })}</p>{/if}
      <div class="stack">
        {#if auto}
          <button class="btn big" class:go={!old} disabled={busy} onclick={() => go(AUTO)}><Icon name="play" size={18} />{t('menu.continue')}</button>
          <p class="small soft mid">{auto.company}, {date(auto.min)}, {money(auto.cash)}</p>
        {/if}
        <button class="btn big" class:go={!auto && !old} onclick={() => (step = 'new')}>{t('menu.new')}</button>
        {#if saves.length > (auto ? 1 : 0)}
          <h3 class="gap">{t('menu.load')}</h3>
          {#each saves.filter((s) => s.key !== AUTO) as s (s.key)}
            <div class="row">
              <button class="item grow" onclick={() => go(s.key)}><i class="dot" style:background={s.color}></i><span class="grow"><b>{s.company}</b><br /><span class="small soft">{s.key === PREV ? `${t('menu.previous')}, ` : ''}{date(s.min)}, {money(s.cash)}</span></span></button>
              <button class="btn sm ghost" onclick={async () => { if (sure !== s.key) { sure = s.key; return; } await remove(s.key); saves = await list(); }}>{sure === s.key ? t('menu.sure') : '×'}</button>
            </div>
          {/each}
        {/if}
        <label class="btn ghost">{t('menu.import')}<input type="file" accept=".json" onchange={file} hidden /></label>
        <h3 class="gap">{t('move.between')}</h3>
        <p class="small soft">{t('move.betweenText')}</p>
        <div class="pick2">
          {#if saves.length && !(old && own)}{@render copier(false)}{/if}
          <button class="btn" class:go={own && !saves.length && !old} onclick={() => paste()}>{t('move.paste')}</button>
        </div>
        {#if copied}<p class="small good">{t('move.copied')}</p>{/if}
        {#if pasting}<textarea rows="3" aria-label={t('move.pasteHere')} placeholder={t('move.pasteHere')} bind:value={pasted} oninput={() => pasted.length > 20 && paste(pasted)}></textarea>{/if}
        {#if err}<p class="note bad">{err}</p>{/if}
      </div>
    {:else}
      <div class="cols">
        <div class="stack">
          <div class="pick2">
            {#each ['career', 'free'] as const as m}
              <button class="card" class:on={mode === m} onclick={() => (mode = m)}><b>{t(`menu.${m}`)}</b><span class="small soft">{t(`menu.${m}Text`)}</span></button>
            {/each}
          </div>
          <label class="field"><span>{t('menu.company')}</span><input type="text" bind:value={name} maxlength="32" /></label>
          <div class="field"><span>{t('menu.color')}</span><div class="row wrap">{#each LINE_COLORS as c}<button class="sw" class:on={color === c} style:background={c} aria-label={c} onclick={() => (color = c)}></button>{/each}</div></div>
          <div class="field home">
            <label for="home"><span class="soft small">{t('menu.home')}</span></label>
            <input id="home" type="search" placeholder={t('menu.homeHint')} bind:value={q} oninput={() => { home = null; err = ''; }} autocomplete="off" />
            {#if hits.length}<div class="hits">{#each hits as c}<button onclick={() => { home = c; q = c[0]; err = ''; }}><span>{c[0]}</span><span class="soft small">{country(c[1])}, {num(c[4])}</span></button>{/each}</div>{/if}
            {#if !home && !hits.length}<div class="row wrap ideas">{#each ideas as c}<button class="btn sm ghost" onclick={() => { home = c; q = c[0]; err = ''; }}>{c[0]}</button>{/each}</div>{/if}
            {#if home}<p class="small soft">{country(home[1])}, {num(home[4])}</p>{/if}
          </div>
        </div>
        <div class="stack">
          <div class="field"><span>{t('menu.difficulty')}</span>
            {#each ['relaxed', 'normal', 'hard', 'realistic', 'custom'] as const as d}
              <button class="card slim" class:on={diff === d} onclick={() => (diff = d)}><b>{t(`diff.${d}`)}{#if d !== 'custom'}<span class="soft n cash">{money(DIFFS[d].cash)}</span>{/if}</b><span class="small soft">{t(`diff.${d}.text`)}</span></button>
            {/each}
          </div>
          {#if diff === 'custom'}
            {#each SL as [k, a, b, s]}<label class="field"><span>{t(`diff.${k}`)}: <b class="n">{k === 'cash' ? money(custom[k]) : `${num(custom[k] * 100)}%`}</b></span><input type="range" min={a} max={b} step={s} bind:value={custom[k]} /></label>{/each}
          {/if}
          {#if mode === 'free'}<label class="row"><input type="checkbox" bind:checked={rich} />{t('menu.unlimited')}</label>{/if}
        </div>
      </div>
      {#if err}<p class="note bad">{err}</p>{/if}
      <div class="row foot"><button class="btn ghost" onclick={() => (step = 'home')}>{t('menu.back')}</button><button class="btn go grow" disabled={busy} onclick={begin}>{t('menu.start')}</button></div>
    {/if}
    <p class="small dim mid">v{__APP_VERSION__} · {COUNTRIES.length} {lang() === 'nl' ? 'landen' : 'countries'}</p>
  </div>
</div>

<style>
  .scrim { position: fixed; inset: 0; overflow-y: auto; z-index: 9; background: linear-gradient(100deg, #0b1118f2 0, #0b1118c4 45%, #0b111855 100%); display: flex; padding: clamp(16px, 5vh, 60px) clamp(16px, 6vw, 96px); }
  .box { position: relative; width: min(400px, 100%); margin: auto 0; display: flex; flex-direction: column; gap: 24px; }
  .box.new { width: min(860px, 100%); margin: 0; }
  h1 { font-size: clamp(2.7rem, 7vw, 4.1rem); font-weight: 700; line-height: 0.95; letter-spacing: -0.01em; }
  .new h1 { font-size: 2.1rem; }
  .new h1 br { display: none; }
  header { position: relative; display: flex; flex-direction: column; gap: 10px; }
  .lang { align-self: flex-start; } .new .lang { position: absolute; right: 0; top: 0; }
  .cash { margin-left: 8px; font-weight: 500; }
  .stripes { display: flex; gap: 5px; }
  .stripes i { width: 44px; height: 6px; border-radius: 3px; background: var(--train); }
  .stripes i:nth-child(2) { background: var(--tram); } .stripes i:nth-child(3) { background: var(--bus); } .stripes i:nth-child(4) { background: var(--plane); }
  .big { min-height: 52px; font-size: 1.1rem; }
  .mid { text-align: center; } .gap { margin-top: 12px; }
  .moved { gap: 9px; padding: 14px; border-radius: var(--r); background: var(--raise); box-shadow: inset 0 0 0 1px var(--go); } .moved a { color: var(--go); overflow-wrap: anywhere; }
  textarea { width: 100%; resize: none; font-size: 16px; }
  .dot { width: 12px; height: 12px; border-radius: 50%; flex: none; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 30px; }
  .pick2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .card { display: flex; flex-direction: column; gap: 3px; padding: 12px 14px; border-radius: var(--r); background: var(--raise); box-shadow: inset 0 0 0 1px var(--line); }
  .card.slim { padding: 8px 13px; gap: 0; }
  .card.on { box-shadow: inset 0 0 0 2px var(--go); background: var(--raise2); }
  .sw { width: 30px; height: 30px; border-radius: 50%; } .sw.on { box-shadow: 0 0 0 3px var(--ink), 0 0 0 5px var(--text); }
  .hits { display: flex; flex-direction: column; border-radius: 8px; overflow: hidden; background: var(--raise); }
  .hits button { display: flex; justify-content: space-between; gap: 10px; padding: 9px 12px; } .hits button:hover { background: var(--raise2); }
  .ideas { gap: 6px; }
  .foot { position: sticky; bottom: calc(-1 * clamp(16px, 5vh, 60px)); padding: 12px 0 calc(12px + env(safe-area-inset-bottom)); background: linear-gradient(#0b111800, #0b1118 14px); }
  @media (max-width: 760px) { .new .lang { position: static; } .cols { grid-template-columns: 1fr; gap: 18px; } .scrim { background: #0b1118ee; } }
</style>
