import type { Truck } from './types.ts';
/** How a truck is routed. The road map holds one set of limits for each. */
export type Vehicle = 0 | 1 | 2;
export const vehicleOf = (t?: Truck): Vehicle => (!t ? 0 : t < 4 ? 1 : 2);
export const VEHICLES: { id: Truck | 0; name: string; short: string }[] = [
  { id: 0, name: 'Car, SUV, van or pickup', short: 'Passenger car' },
  { id: 2, name: 'Truck, 2 axles and 6 tires', short: '2-axle truck' }, { id: 3, name: 'Truck, 3 axles', short: '3-axle truck' },
  { id: 4, name: 'Truck and trailer, 4 axles', short: '4-axle truck' }, { id: 5, name: 'Truck and trailer, 5 axles', short: '5-axle truck' }, { id: 6, name: 'Truck and trailer, 6 axles', short: '6-axle truck' },
];
/** Sizes routes are checked against: centimetres, and hundredths of a tonne as the map stores them. */
export const LIMITS: Record<1 | 2, { height: number; width: number; length: number; weight: number; axle: number; axles: number; text: string }> = {
  1: { height: 366, width: 244, length: 1000, weight: 1500, axle: 900, axles: 3, text: 'Routes fit a single-unit truck up to 12 ft tall, 8 ft wide, 33 ft long and 33,000 lb.' },
  2: { height: 411, width: 259, length: 2100, weight: 3630, axle: 910, axles: 5, text: 'Routes fit a tractor-trailer up to 13 ft 6 in tall, 8 ft 6 in wide and 80,000 lb.' },
};
