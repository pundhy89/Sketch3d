import type { UnitType } from './types';

export interface UnitDefinition {
  id: UnitType;
  short: string;
  label: string;
  factorFromMeters: number;
}

// 1 world scene unit = 1 meter (8x8 grid = 8m x 8m)
export const UNIT_LIST: UnitDefinition[] = [
  { id: 'mm', short: 'mm', label: 'Milimeter (mm)', factorFromMeters: 1000 },
  { id: 'cm', short: 'cm', label: 'Sentimeter (cm)', factorFromMeters: 100 },
  { id: 'm', short: 'm', label: 'Meter (m)', factorFromMeters: 1 },
  { id: 'km', short: 'km', label: 'Kilometer (km)', factorFromMeters: 0.001 },
  { id: 'in', short: 'in', label: 'Inci (in)', factorFromMeters: 39.3700787 },
  { id: 'ft', short: 'ft', label: 'Kaki (ft)', factorFromMeters: 3.2808399 },
];

export const UNIT_MAP: Record<UnitType, UnitDefinition> = Object.fromEntries(
  UNIT_LIST.map((u) => [u.id, u])
) as Record<UnitType, UnitDefinition>;

export function formatLength(meters: number, unit: UnitType): string {
  const def = UNIT_MAP[unit] ?? UNIT_MAP.cm;
  const raw = meters * def.factorFromMeters;
  const val = Math.abs(raw) < 1e-6 ? 0 : raw;

  let decimals = 2;
  if (unit === 'mm') decimals = Math.abs(val) < 10 ? 1 : 0;
  else if (unit === 'cm') decimals = Math.abs(val) >= 100 ? 0 : 1;
  else if (unit === 'm') decimals = 2;
  else if (unit === 'km') decimals = 4;
  else if (unit === 'in' || unit === 'ft') decimals = 2;

  const formatted = val.toFixed(decimals);
  return `${formatted} ${def.short}`;
}

export function formatThickness(meters: number, unit: UnitType): string {
  const def = UNIT_MAP[unit] ?? UNIT_MAP.cm;
  const val = meters * def.factorFromMeters;
  let decimals = 2;
  if (unit === 'mm') decimals = 0;
  else if (unit === 'cm') decimals = 1;
  else if (unit === 'm') decimals = 3;
  else if (unit === 'km') decimals = 5;
  else decimals = 2;

  return `${val.toFixed(decimals)} ${def.short}`;
}

export function formatVolume(cubicMeters: number, unit: UnitType): string {
  const def = UNIT_MAP[unit] ?? UNIT_MAP.cm;
  const raw = cubicMeters * Math.pow(def.factorFromMeters, 3);
  const val = Math.abs(raw) < 1e-12 ? 0 : raw;

  let decimals = 2;
  if (val === 0) decimals = 0;
  else if (unit === 'km') decimals = val < 0.001 ? 6 : 4;
  else if (val >= 1000) decimals = unit === 'mm' ? 0 : 1;
  else if (val >= 10) decimals = 1;
  else if (val >= 1) decimals = 2;
  else decimals = 3;

  return `${val.toFixed(decimals)} ${def.short}³`;
}
