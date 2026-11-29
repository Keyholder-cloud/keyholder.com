import type { Inspection, Lease } from '../data/types';
import { addDays } from './dates';

/** The rooms and items an inspection walks through, for a unit with this many bedrooms. */
export const roomsFor = (bedrooms = 1) => [
  'Entrance and hallway', 'Kitchen', 'Living room', ...Array.from({ length: Math.max(1, bedrooms) }, (_, i) => `Bedroom ${i + 1}`), 'Bathroom',
  'Windows and blinds', 'Floors and walls', 'Appliances', 'Smoke and CO alarms',
];

/** The last day a tenant can disagree: two weeks after the lease starts (and at least a week after a late inspection); two weeks after a move-out inspection. */
export function disputeDeadline(lease: Pick<Lease, 'start'>, moveType: Inspection['moveType'], date: string) {
  if (moveType === 'Move-out') return addDays(date, 14);
  const a = addDays(lease.start, 14), b = addDays(date, 7);
  return a > b ? a : b;
}
