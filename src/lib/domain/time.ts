import type { IsoTime } from "./types";

export const IST_OFFSET = "+05:30";
export const SHIFT_DATE = "2027-02-09";

/** Build an IST timestamp from a date (YYYY-MM-DD) and a 24h time (HH:MM). */
export function istTime(date: string, hhmm: string): IsoTime {
  return `${date}T${hhmm}:00${IST_OFFSET}`;
}

/** "2027-02-09 14:35" (CSV format) -> ISO */
export function fromCsvTime(value: string): IsoTime {
  const m = value.trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})$/);
  if (!m) throw new Error(`Unrecognised time "${value}"`);
  return istTime(m[1], `${m[2]}:${m[3]}`);
}

export function toMillis(t: IsoTime): number {
  const ms = Date.parse(t);
  if (Number.isNaN(ms)) throw new Error(`Invalid timestamp "${t}"`);
  return ms;
}

export function compareTime(a: IsoTime, b: IsoTime): number {
  return toMillis(a) - toMillis(b);
}

/** "14:40" in IST regardless of the viewer's own time zone. */
export function formatClock(t: IsoTime | null): string {
  if (!t) return "";
  const shifted = new Date(toMillis(t) + 330 * 60_000);
  const hh = String(shifted.getUTCHours()).padStart(2, "0");
  const mm = String(shifted.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

/** "3:45 pm" style for headings. */
export function formatClock12(t: IsoTime): string {
  const [h, m] = formatClock(t).split(":").map(Number);
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** Any timestamp Postgres or JS returns -> canonical "YYYY-MM-DDTHH:MM:SS+05:30". */
export function toIstIso(value: string | Date): IsoTime {
  const ms = value instanceof Date ? value.getTime() : Date.parse(value.includes("T") ? value : value.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00"));
  if (Number.isNaN(ms)) throw new Error(`Invalid timestamp "${String(value)}"`);
  const s = new Date(ms + 330 * 60_000).toISOString(); // shift to IST, then label it
  return `${s.slice(0, 19)}${IST_OFFSET}`;
}

export function maxTime(times: IsoTime[]): IsoTime | null {
  if (times.length === 0) return null;
  return times.reduce((a, b) => (compareTime(a, b) >= 0 ? a : b));
}
