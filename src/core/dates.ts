/** Days are stored as local calendar dates (2026-12-24), so a streak follows the phone's own midnight. */
export type DayKey = string;

const pad = (n: number): string => String(n).padStart(2, '0');
export const dayKey = (d: Date): DayKey => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Noon avoids the hour that clock changes remove or repeat. */
export function toDate(key: DayKey): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}
export function addDays(key: DayKey, n: number): DayKey {
  const d = toDate(key);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}
/** 0 = Monday … 6 = Sunday */
export const weekday = (key: DayKey): number => (toDate(key).getDay() + 6) % 7;
export const weekOf = (key: DayKey): DayKey[] => Array.from({ length: 7 }, (_, i) => addDays(key, i - weekday(key)));

/** All days of a month in Monday-first rows, with null where another month would show. */
export function monthGrid(year: number, month: number): (DayKey | null)[] {
  const first = dayKey(new Date(year, month, 1, 12));
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (DayKey | null)[] = Array(weekday(first)).fill(null);
  for (let i = 0; i < days; i++) cells.push(addDays(first, i));
  while (cells.length % 7) cells.push(null);
  return cells;
}
