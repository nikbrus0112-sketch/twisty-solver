/** Layer counts of the non-cube shapes, e.g. a 5-layer Megaminx. */
export type SizedFamily = 'pyraminx' | 'skewb' | 'megaminx';

export interface ShapeSize {
  family: SizedFamily;
  label: string;
  min: number;
  max: number;
  /** The size of the plain spec ("pyraminx"), which is also its id. */
  defaultSize: number;
}

export const SHAPE_SIZES: ShapeSize[] = [
  { family: 'pyraminx', label: 'Pyraminx', min: 2, max: 10, defaultSize: 3 },
  { family: 'skewb', label: 'Skewb', min: 2, max: 10, defaultSize: 2 },
  { family: 'megaminx', label: 'Megaminx', min: 2, max: 10, defaultSize: 3 },
];

export function sizeInfo(family: string): ShapeSize | undefined {
  return SHAPE_SIZES.find((s) => s.family === family);
}

/** Spec for a family at a size: "megaminx-5", or the plain name at the default size. */
export function shapeSpec(family: SizedFamily, size: number): string {
  const info = sizeInfo(family)!;
  if (!Number.isInteger(size) || size < info.min || size > info.max) {
    throw new Error(`${info.label} sizes go from ${info.min} to ${info.max} (got ${size}).`);
  }
  return size === info.defaultSize ? family : `${family}-${size}`;
}

/** Shape id, label and size for a definition. */
export function sizedMeta(family: SizedFamily, size: number): { id: string; label: string; size: number } {
  const info = sizeInfo(family)!;
  const id = shapeSpec(family, size);
  return { id, label: size === info.defaultSize ? info.label : `${info.label}, ${size} layers`, size };
}
