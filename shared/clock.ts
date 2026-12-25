/** Toll schedules run on New York wall-clock time whatever the browser's time zone is. */
const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
export interface Wall { date: string; minutes: number; weekend: boolean }
export function wall(ms: number): Wall {
  const p = Object.fromEntries(fmt.formatToParts(ms).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: +p.hour * 60 + +p.minute, weekend: p.weekday === 'Sat' || p.weekday === 'Sun' };
}
/** 'YYYY-MM-DDTHH:mm' in New York -> epoch ms */
export function fromLocal(s: string): number {
  const guess = Date.parse(s + ':00Z');
  for (const off of [4, 5]) { const t = guess + off * 3600e3; if (toLocal(t) === s) return t; }
  return guess + 5 * 3600e3;
}
export function toLocal(ms: number): string {
  const w = wall(ms); return `${w.date}T${String(Math.floor(w.minutes / 60)).padStart(2, '0')}:${String(w.minutes % 60).padStart(2, '0')}`;
}
const within = (m: number, spans: [number, number][]) => spans.some(([a, b]) => m >= a * 60 && m < b * 60);
const weekday = (w: Wall) => new Date(w.date + 'T12:00Z').getUTCDay();
/** Thruway truck tolls climb to the peak and fall from it in 15-minute steps: 0 = off-peak, 4 = peak. Weekdays only. */
const ramp = (w: Wall, from: number, to: number) => (w.weekend ? 0 : w.minutes < from ? Math.max(0, 4 - Math.ceil((from - w.minutes) / 15)) : w.minutes < to ? 4 : Math.max(0, 3 - Math.floor((w.minutes - to) / 15)));
export const step = { cuomo: (w: Wall) => ramp(w, 420, 540), spring: (w: Wall) => ramp(w, 960, 1080) };
/** Port Authority overnight truck rate: Sunday to Thursday, 10 PM until 6 AM the next morning. */
export const night = (w: Wall) => (w.minutes >= 1320 ? weekday(w) <= 4 : w.minutes < 360 && weekday(w) >= 1 && weekday(w) <= 5);
export const peak = {
  panynj: (w: Wall) => within(w.minutes, w.weekend ? [[11, 21]] : [[6, 10], [16, 20]]),
  njta: (w: Wall) => w.weekend || within(w.minutes, [[7, 9], [16.5, 18.5]]),
  crz: (w: Wall) => within(w.minutes, w.weekend ? [[9, 21]] : [[5, 21]]),
};
/** Name of the federal holiday on a New York date, or null. */
export function holiday(date: string): string | null {
  const [y, m, d] = date.split('-').map(Number), dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(), nth = Math.ceil(d / 7);
  const fixed: Record<string, string> = { '1-1': 'New Year’s Day', '6-19': 'Juneteenth', '7-4': 'Independence Day', '11-11': 'Veterans Day', '12-25': 'Christmas Day' };
  if (fixed[`${m}-${d}`]) return fixed[`${m}-${d}`];
  if (dow === 1) { if (m === 1 && nth === 3) return 'Martin Luther King Jr. Day'; if (m === 2 && nth === 3) return 'Presidents’ Day'; if (m === 5 && d > 24) return 'Memorial Day'; if (m === 9 && nth === 1) return 'Labor Day'; if (m === 10 && nth === 2) return 'Columbus Day'; }
  return m === 11 && dow === 4 && nth === 4 ? 'Thanksgiving' : null;
}
