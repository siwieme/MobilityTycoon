<script lang="ts" module>
  // 24×24 outline icons drawn for this game
  const P: Record<string, string> = {
    train: 'M7 3h10a3 3 0 0 1 3 3v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V6a3 3 0 0 1 3-3ZM4 11h16M12 3v8M8 21l1.5-3M16 21l-1.5-3M8 14.5h.01M16 14.5h.01',
    tram: 'M8 7h8a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-5a3 3 0 0 1 3-3ZM9 3h6M12 3v4M5 13h14M7 21h10M9 15.5h.01M15 15.5h.01',
    bus: 'M6 4h12a2 2 0 0 1 2 2v11H4V6a2 2 0 0 1 2-2ZM4 12h16M7 17v3M17 17v3M7.5 14.5h.01M16.5 14.5h.01',
    coach: 'M3 6h15l3 6v5H3zM3 12h18M9 6v6M15 6v6M7 17a1.6 1.6 0 1 0 .01 0M17 17a1.6 1.6 0 1 0 .01 0',
    plane: 'M12 2.5c1 0 1.6 1.2 1.6 3V9l7.4 4.6v2L13.6 13v4.6l2.4 1.8V21l-4-1.2L8 21v-1.6l2.4-1.8V13L3 15.6v-2L10.4 9V5.5c0-1.8.6-3 1.6-3Z',
    lines: 'M5 5a2 2 0 1 0 .01 0M19 15a2 2 0 1 0 .01 0M5 9v4a4 4 0 0 0 4 4h8',
    fleet: 'M3 7h18v10H3zM3 12h18M8 7v5M16 7v5M7 20h.01M17 20h.01',
    shop: 'M4 8h16l-1.5 12h-13ZM8.5 8V6.5a3.5 3.5 0 0 1 7 0V8',
    build: 'M14 6.5a4 4 0 0 0 5 5L9.5 21 3 14.5 12.5 5a4 4 0 0 1 5-1.5L15 6z',
    finance: 'M4 20V10M10 20V4M16 20v-7M21 20H3',
    alerts: 'M12 4 2.8 20h18.4zM12 10v4.5M12 17.3h.01',
    career: 'M7 4h10v5a5 5 0 0 1-10 0ZM7 6H4c0 3 1 4.5 3.5 5M17 6h3c0 3-1 4.5-3.5 5M12 14v4M8 20.5h8',
    settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 7a2 2 0 1 0 .01 0M8 17a2 2 0 1 0 .01 0',
    events: 'M4 6h16v14H4zM4 10.5h16M8 3.5v4M16 3.5v4M12 12.6l.9 1.8 2 .3-1.45 1.4.35 2L12 17.15l-1.8.95.35-2-1.45-1.4 2-.3z',
    idea: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5.9 1.1.9 1.8h5.4c0-.7.3-1.3.9-1.8A6 6 0 0 0 12 3Z',
    down: 'M6 9l6 6 6-6',
    up: 'M6 15l6-6 6 6',
    close: 'M6 6l12 12M18 6 6 18',
    play: 'M8 5v14l11-7z',
    pause: 'M8 5v14M16 5v14',
    search: 'M11 4a7 7 0 1 0 .01 0M16 16l4.5 4.5',
    heat: 'M12 3a4 4 0 1 0 .01 0M5 21c0-5 3-8 7-8s7 3 7 8',
    rail: 'M8 3v18M16 3v18M5 7h14M5 12h14M5 17h14',
    home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z',
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    back: 'M14 5l-7 7 7 7',
    more: 'M5 12h.01M12 12h.01M19 12h.01',
    star: 'M12 4l2.4 5 5.6.70-4.1 3.8 1.1 5.5-5-2.8-5 2.8 1.1-5.5L4 9.7 9.6 9z',
    people: 'M9 5a3 3 0 1 0 .01 0M3 20c0-4 2.5-6.5 6-6.5s6 2.5 6 6.5M16 5.5a2.6 2.6 0 0 1 0 5M17.5 14c2.2.70 3.5 2.8 3.5 6',
    check: 'M5 12.5 10 17.5 19.5 7',
    pin: 'M12 21c4.5-5 7-8.2 7-11.5a7 7 0 0 0-14 0C5 12.8 7.5 16 12 21ZM12 7.5a2 2 0 1 0 .01 0',
  };
</script>

<script lang="ts">
  let { name, size = 22, color }: { name: string; size?: number; color?: string } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill={name === 'play' ? 'currentColor' : 'none'} stroke="currentColor" stroke-width={name.match(/more/) ? 3 : 1.8} stroke-linecap="round" stroke-linejoin="round" style:color={color} style:flex="none" aria-hidden="true"><path d={P[name] ?? ''} /></svg>
