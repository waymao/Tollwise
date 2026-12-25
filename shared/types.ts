import type { Meets } from './tolls.ts';
export type LatLon = [number, number];
export type Issuer = 'NY' | 'NJ' | 'PA' | 'MA' | 'MD' | 'DE' | 'VA' | 'WV' | 'OH' | 'IN' | 'IL' | 'KY' | 'NC' | 'FL' | 'ME' | 'NH' | 'RI' | 'MN' | 'NONE';
/** Axles of a commercial truck with dual rear wheels; 6 means six or more. */
export type Truck = 2 | 3 | 4 | 5 | 6;
export interface Tag { issuer: Issuer; /** left out for passenger cars */ truck?: Truck; /** false = tag in the car but not mounted/read, so the plate is billed to the account */ mounted: boolean }
export interface TollOptions { crzPaidToday: boolean }
export type AgencyId = 'mta' | 'panynj' | 'crz' | 'njta' | 'gsp' | 'nysta' | 'ptc' | 'nysba' | 'drjtbc' | 'drpa' | 'other';
export interface TollItem {
  agency: AgencyId; label: string; detail: string; rateClass: string;
  cents: number; credit?: number; at: number; pos: LatLon;
  /** rate projected from an announced percentage, not yet published */ estimated?: boolean;
  /** a toll is charged here but this app has no rate for it */ unknown?: boolean;
}
export interface Receipt { items: TollItem[]; cents: number; estimated: boolean; unknown: boolean }
export interface Step { text: string; type: number; miles: number; seconds: number; at: LatLon; idx: number }
export interface RouteOption {
  id: string; name: string; seconds: number; miles: number; shape: string; receipt: Receipt; steps: Step[]; bbox: [number, number, number, number];
  /** where the drive meets each toll, to price it again for another hour or E-ZPass */ meets: Meets;
}
export interface RouteResponse { options: RouteOption[]; /** time taken to work them out */ ms: number; /** metres from the start and from the destination to the nearest road this vehicle can use */ gap: [number, number] }
export interface Place { name: string; detail: string; lat: number; lon: number }
