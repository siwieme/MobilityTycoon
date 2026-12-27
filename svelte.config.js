import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** Notices about upcoming syntax changes are not problems yet. */
const later = new Set(['class_directive_deprecated', 'const_tag_deprecated']);
export default { preprocess: vitePreprocess(), compilerOptions: { warningFilter: (w) => !later.has(w.code) } };
