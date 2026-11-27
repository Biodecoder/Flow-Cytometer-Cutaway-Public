export function fluidLines<P extends number[]>(paths: {
  sample: P[];
  sheath: P[];
  fluidPorts: Record<'valveIn' | 'valveOut' | 'filterIn' | 'filterOut', P>;
}) {
  const { sample, sheath, fluidPorts: p } = paths;
  return {
    sample: [...sample.slice(0, 3), p.valveIn, p.valveOut, ...sample.slice(4)],
    sheath: [sheath[0], sheath[1], p.filterIn, p.filterOut, ...sheath.slice(3)],
  };
}
export type View = 'Exterior' | 'Cutaway' | 'Exploded';
export type Preset =
  | 'Overview'
  | 'Fluidics bay'
  | 'Filter section'
  | 'Injector section'
  | 'Sample loader'
  | 'Flow cell'
  | 'Optical bench'
  | 'Detector section'
  | 'Nozzle section'
  | 'Side stream'
  | 'Tube mouth'
  | 'Collection';
export const presets: Preset[] = [
  'Overview',
  'Sample loader',
  'Fluidics bay',
  'Filter section',
  'Injector section',
  'Flow cell',
  'Optical bench',
  'Detector section',
  'Nozzle section',
  'Collection', 'Side stream', 'Tube mouth',
];
export type Layers = { fluid: boolean; beams: boolean; emission: boolean; labels: boolean };
