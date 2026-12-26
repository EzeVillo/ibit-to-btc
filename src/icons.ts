const icons = {
  exchange: '<path d="M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4"/>',
  cedear: '<path d="M4 9h16M6 9v10m4-10v10m4-10v10m4-10v10M3 20h18M12 3 3 8h18L12 3Z"/>',
  ibit: '<path d="M5 20V10m7 10V4m7 16v-7"/><path d="M3 20h18"/>',
  btc: '<path d="M9 5h5a3 3 0 0 1 0 6H9m0 0h6a3.5 3.5 0 0 1 0 7H9m1-13v13M10 3v2m4-2v2m-4 13v3m4-3v3M7 5h3M7 18h3"/>',
  sats: '<path d="M7 6h10M5 10h14M5 14h14M7 18h10"/>',
  usd: '<path d="M16 6c-1-2-8-2-8 2s8 3 8 7-7 4-9 1M12 3v18"/>',
  usd_ccl: '<path d="M16 6c-1-2-8-2-8 2s8 3 8 7-7 4-9 1M12 3v18"/>',
  ars: '<path d="M16 6c-1-2-8-2-8 2s8 3 8 7-7 4-9 1M12 3v18"/>',
  refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 7a7 7 0 0 1 12-1l2 3M4 15l2 3a7 7 0 0 0 12-1"/>',
  chevron: '<path d="m8 10 4 4 4-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};

export function icon(name: keyof typeof icons): string {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
}
