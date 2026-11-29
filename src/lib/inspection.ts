import type { Inspection, Lease } from '../data/types';
import { addDays, addMonths } from './dates';

/** The rooms and items an inspection walks through, for a unit with this many bedrooms. */
export const roomsFor = (bedrooms = 1) => [
  'Entrance and hallway', 'Kitchen', 'Living room', ...Array.from({ length: Math.max(1, bedrooms) }, (_, i) => `Bedroom ${i + 1}`), 'Bathroom',
  'Windows and blinds', 'Floors and walls', 'Appliances', 'Smoke and CO alarms',
];

/** The last day a tenant can disagree: two weeks after the inspection (move-in or move-out). */
export function disputeDeadline(_lease: Pick<Lease, 'start'>, _moveType: Inspection['moveType'], date: string) {
  return addDays(date, 14);
}

/** The move-in inspection is offered for a month after the tenancy starts (or until it is done). */
export const inspectionWindowOpen = (lease: Pick<Lease, 'start'>, today: string) => today <= addMonths(lease.start, 1);
