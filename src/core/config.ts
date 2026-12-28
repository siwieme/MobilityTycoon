/** The name of the game. */
export const TITLE = 'Mobility Tycoon';
/** Every web address the game has had, the current one last. Earlier ones offer to move saved games. */
export const ADDRESSES: string[] = (
  import.meta.env.VITE_ADDRESSES ?? 'https://train-tram-bus-plane-tycoon.sibren-wieme.workers.dev,https://mobility-tycoon.sibren-wieme.workers.dev,https://mobility-tycoon.sibrenwieme.com'
).split(',');
export const NEW_ADDRESS = ADDRESSES[ADDRESSES.length - 1];
export const COUNTRIES = ['BE', 'NL', 'LU', 'DE', 'FR', 'ES', 'PT', 'AT', 'CH', 'GB'] as const;
/** Address of the live-feed helper (worker/); empty = only feeds the browser can read directly. */
export const FEED_PROXY: string = import.meta.env.VITE_FEED_PROXY ?? (import.meta.env.DEV ? '/feeds' : '');
export const SPEEDS = [1 / 60, 1, 5, 15, 60];
export const MODE_COLOR = { train: '#5aa9ff', tram: '#3ddbc1', bus: '#ffb52e', coach: '#c39bff', plane: '#ff7d9c' } as const;
export const LINE_COLORS = ['#5aa9ff', '#ffb52e', '#3ddbc1', '#ff7d9c', '#c39bff', '#8be04e', '#ff8a4c', '#4fd8ff', '#ffe066', '#f26bd6', '#7f8cff', '#e05252'];
