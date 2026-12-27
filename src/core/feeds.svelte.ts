/** Live reports: placeholder until the feed step. */
export const feeds = $state<{ list: { id: string; name: string; state: 'wait' | 'ok' | 'bad' | 'off'; n: number }[] }>({ list: [] });
export function startFeeds() {}
export function pollNow() {}
