import { setTruckRates, truckRatesReady } from '../../shared/tolls.ts';
let coming: Promise<void> | null = null;
/** Fetch the truck toll tables the first time someone picks a truck. The page and the route finder each keep their own copy. */
export const loadTruckRates = () => (truckRatesReady() ? Promise.resolve() : coming ??= import('../../data/rates-truck.json').then(m => setTruckRates(m.default), e => { coming = null; throw e; }));
