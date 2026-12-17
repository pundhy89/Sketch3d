export type Point4 = [number, number, number, number];

export type ToolType = 'pen' | 'fill' | 'paint' | 'loft' | 'select' | 'erase' | 'hand';
export type PlaneType = 'front' | 'side' | 'top';
export type ViewPreset = PlaneType | 'persp';
export type GuideShape = 'plane' | 'cylinder' | 'sphere';
export type BrushStyle = 'tube' | 'ribbon' | 'glow';
export type ThemeMode = 'dark' | 'light';
export type MirrorAxis = 'x' | 'y' | 'z';
export type TransformMode = 'move' | 'rotate' | 'scale' | null;
export type AxisLock = 'x' | 'y' | 'z' | null;
export type UnitType = 'mm' | 'cm' | 'm' | 'km' | 'in' | 'ft';
export type ShapeType = 'free' | 'line' | 'circle' | 'rect' | 'triangle' | 'polygon' | 'surface';

export interface LayerItem {
  id: string;
  name: string;
  visible: boolean;
}

export interface StrokeData {
  id: number;
  kind: 'pen' | 'fill' | 'surface';
  brushStyle?: BrushStyle;
  shapeType?: ShapeType;
  closed?: boolean;
  noBorder?: boolean;
  holes?: Point4[][];
  surfaceRows?: number;
  surfaceCols?: number;
  color: string;
  size: number;
  group: number | null;
  layerId: string;
  layer: number; // Planar offset index to prevent z-fighting for fills
  pts: Point4[];
}

export type UndoAction =
  | { t: 'add'; list: StrokeData[] }
  | { t: 'del'; list: StrokeData[] }
  | {
      t: 'props';
      list: Array<{
        s: StrokeData;
        k: 'color' | 'group' | 'layerId';
        o: string | number | null;
        n: string | number | null;
      }>;
    }
  | {
      t: 'pts';
      list: Array<{
        s: StrokeData;
        o: Point4[];
        n: Point4[];
      }>;
    };

export interface SelectionFootnoteInfo {
  count: number;
  layerNames: string[];
  primaryLayerId: string | null;
  isSingleLine: boolean;
  lineLengthMeters: number | null;
  totalLengthMeters: number | null;
  diameterMeters: number | null;
  volumeCubicMeters: number;
  shapeType: ShapeType | 'mixed' | null;
}

export interface SnapCandidate {
  score: number;
  p: { x: number; y: number; z: number };
  sx: number;
  sy: number;
  kind: 'v' | 'e' | 'g';
}
