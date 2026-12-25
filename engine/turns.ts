/** Seconds lost turning, by angle: OSRM's car model, the same one Valhalla reports times with. Right turns are a little cheaper than left ones. */
export function turnSeconds(deg: number): number {
  const a = deg > 180 ? deg - 360 : deg, bias = 1.075, left = a >= 0;   // compass degrees grow clockwise, so a positive angle is a right turn
  const t = left ? 7.5 / (1 + Math.exp(-(13 / bias * a / 180 - 6.5 * bias))) : 7.5 / (1 + Math.exp(-(13 * bias * -a / 180 - 6.5 / bias)));
  return t + (deg > 159 && deg < 201 ? 20 : 0);
}
export const degrees = (h: number) => Math.round(h * 359 / 255);
/** Turn angle between arriving on one road and leaving on another, from the compass direction of each as seen from the junction. */
export const turnAngle = (arrive: number, leave: number) => (degrees(leave) - degrees(arrive) + 540) % 360;
/** Tenths of a second for every pair of directions, indexed by arrive * 256 + leave. */
export const TURN = (() => { const t = new Uint16Array(65536); for (let a = 0; a < 256; a++) for (let b = 0; b < 256; b++) t[a * 256 + b] = Math.round(turnSeconds(turnAngle(a, b)) * 10); return t; })();
export const SIGNAL = 20;
