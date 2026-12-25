import type { Issuer } from './types.ts';
export const ISSUERS: { id: Issuer; name: string; program: string }[] = [
  { id: 'NY', name: 'New York', program: 'E-ZPass NY (MTA, Port Authority, Thruway)' }, { id: 'NJ', name: 'New Jersey', program: 'NJ E-ZPass' }, { id: 'PA', name: 'Pennsylvania', program: 'PA Turnpike E-ZPass' },
  { id: 'DE', name: 'Delaware', program: 'E-ZPass DE' }, { id: 'FL', name: 'Florida', program: 'E-ZPass / Uni' }, { id: 'IL', name: 'Illinois', program: 'I-PASS' }, { id: 'IN', name: 'Indiana', program: 'E-ZPass IN' }, { id: 'KY', name: 'Kentucky', program: 'RiverLink E-ZPass' },
  { id: 'ME', name: 'Maine', program: 'E-ZPass Maine' }, { id: 'MD', name: 'Maryland', program: 'DriveEzMD' }, { id: 'MA', name: 'Massachusetts', program: 'E-ZPass MA' }, { id: 'MN', name: 'Minnesota', program: 'E-ZPass Minnesota' }, { id: 'NH', name: 'New Hampshire', program: 'E-ZPass NH' },
  { id: 'NC', name: 'North Carolina', program: 'NC Quick Pass E-ZPass' }, { id: 'OH', name: 'Ohio', program: 'Ohio Turnpike E-ZPass' }, { id: 'RI', name: 'Rhode Island', program: 'E-ZPass RI' }, { id: 'VA', name: 'Virginia', program: 'E-ZPass Virginia' }, { id: 'WV', name: 'West Virginia', program: 'WV E-ZPass' },
];
/** One line on what a tag gets you at each agency. */
export function explain(id: Issuer, truck = false): string {
  if (truck && id === 'NY') return 'Lowest rates at MTA, Port Authority and Thruway tolls, including the Port Authority’s overnight truck rate.';
  if (truck && id === 'NJ') return 'E-ZPass rate at Port Authority crossings, including overnight, and off-peak on the NJ Turnpike. MTA and Thruway charge you the mail rate.';
  if (id === 'NONE') return 'You pay the mail, plate or cash rate everywhere.';
  if (id === 'NY') return 'Lowest rates at MTA, Port Authority and Thruway tolls. No off-peak discount on the NJ Turnpike.';
  if (id === 'NJ') return 'E-ZPass rate at Port Authority crossings and off-peak on the NJ Turnpike. MTA and Thruway charge you the mail rate.';
  return 'E-ZPass rate in PA, NJ and the congestion zone. MTA, Port Authority and Thruway charge you the mail rate.';
}
