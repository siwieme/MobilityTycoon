import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import './ui/app.css';
import { mount } from 'svelte';
import App from './ui/App.svelte';
import { game } from './core/game.svelte.ts';
import { lang } from './core/i18n.svelte.ts';

document.documentElement.lang = lang();
mount(App, { target: document.getElementById('app')! });
void game.boot();
// handy while developing and in the browser checks
if (import.meta.env.DEV) (window as unknown as { game: typeof game }).game = game;
