const paths = {
  home: "M4 11l8-7 8 7M6 9.5V20h12V9.5",
  map: "M6 6.5a2 2 0 100-.01M18 12a2 2 0 100-.01M6 18.5a2 2 0 100-.01M8 6.5h4a4 4 0 014 4M8 18.5h4a4 4 0 004-4",
  settings: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4.8v4.4M9 14.8v4.4",
  back: "M15 5l-7 7 7 7",
  close: "M6 6l12 12M18 6L6 18",
  save: "M7 4h10v16l-5-4-5 4z",
  source: "M6 4h9l4 4v12H6zM14 4v5h5M9 13h7M9 16.5h5",
  explain: "M4 6h16M4 11h16M4 16h9",
  sim: "M9 4v5l-5 9a1.5 1.5 0 001.3 2.2h13.4A1.5 1.5 0 0020 18l-5-9V4M7.5 4h9M7 15h10",
  report: "M6 21V4M6 5h11l-2.5 3.5L17 12H6",
  sound: "M4 9.5v5h3.5L12 19V5L7.5 9.5zM15.5 9a4 4 0 010 6M18 6.5a8 8 0 010 11",
  muted: "M4 9.5v5h3.5L12 19V5L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5",
  play: "M8 5l11 7-11 7z",
  pause: "M8 5v14M16 5v14",
  replay: "M5 12a7 7 0 102.2-5.1M5 4v4.5h4.5",
  up: "M6 15l6-6 6 6",
  down: "M6 9l6 6 6-6",
  search: "M11 5a6 6 0 100 12 6 6 0 000-12M15.5 15.5L20 20",
  check: "M5 12.5l4.5 4.5L19 7",
} as const;
export type IconName = keyof typeof paths;

export const Icon = ({ name, size = 24, fill = false }: { name: IconName; size?: number; fill?: boolean }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>
);
