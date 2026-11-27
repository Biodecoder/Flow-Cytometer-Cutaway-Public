import type { CSSProperties } from 'react';

const shapes = {
  instrument: 'M3 18V9l4-5h10l4 5v9H3Zm4-9h10M7 13h3v2H7zm7 1h3',
  analysis: 'M4 3v17h17M8 14l3-4 4 2 5-7',
  archive: 'M3 6h18v4H3zM5 10v10h14V10m-10 4h6',
  settings: 'M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-6 0v6',
  play: 'm7 4 12 8-12 8z',
  pause: 'M8 4v16m8-16v16',
  stop: 'M6 6h12v12H6z',
  crosshair: 'M12 2v4m0 12v4M2 12h4m12 0h4m-1 0a5 5 0 1 1-10 0 5 5 0 0 1 10 0',
  cube: 'm12 2 9 5v10l-9 5-9-5V7l9-5Zm0 10 9-5m-9 5L3 7m9 5v10',
  layers: 'm3 8 9-5 9 5-9 5-9-5Zm0 5 9 5 9-5m-18 5 9 5 9-5',
  reset: 'M3 10a9 9 0 1 1 2 8M3 4v6h6',
  zoomIn: 'M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0m12 6 6 6M7 10h6m-3-3v6',
  zoomOut: 'M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0m12 6 6 6M7 10h6',
  drop: 'M12 2c-2 5-7 9-7 13a7 7 0 0 0 14 0c0-4-5-8-7-13ZM8 15a4 4 0 0 0 4 4',
  wave: 'M2 14h5l3-8 4 13 3-9 2 4h3',
  next: 'm9 5 7 7-7 7',
  down: 'm6 9 6 6 6-6',
  seek: 'm5 5 10 7-10 7zM19 5v14',
  close: 'm6 6 12 12M18 6 6 18',
  check: 'm4 12 5 5L20 6',
  pointer: 'm5 3 14 9-7 1-3 7L5 3z',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  tube: 'm8 3 9 0m-7 0v13a3 3 0 0 0 6 0V3m-6 8h6',
  route: 'M5 3v11a3 3 0 0 0 3 3h12m-5-5 5 5-5 5m-10-10 8-6h6',
  target: 'M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16Zm0 5a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l4 3',
  expand: 'M4 10V4h6m4 0h6v6M4 14v6h6m4 0h6v-6',
  menu: 'M4 6h16M4 12h16M4 18h16',
  replay: 'M3 9a9 9 0 1 1 0 6m0-12v6h6',
  laser: 'M2 13h8m7 0h5m-9-9v7m0 4v5m-5-12 3 3m5 4 3 3m-3-7 4-4',
  plus: 'M12 4v16M4 12h16',
  minus: 'M4 12h16',
} as const;
export type IconName = keyof typeof shapes;
export function Icon({
  name,
  size = 20,
  style,
}: {
  name: IconName;
  size?: number;
  style?: CSSProperties;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      style={style}
      fill={name === 'play' ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={shapes[name]} />
    </svg>
  );
}
