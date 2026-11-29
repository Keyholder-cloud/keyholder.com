import { describe, expect, it } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import { inspectionPdf } from './inspectionPdf';
import { disputeDeadline } from '../src/lib/inspection';

describe('inspection report PDF', () => {
  it('lists every room, who was there and the deadline, then a page of photos', async () => {
    const bytes = await inspectionPdf({
      moveType: 'Move-in', date: '2026-12-01', landlord: 'Alex Morgan', tenants: 'Jordan Patel & Priya Patel', rental: 'Unit B, 12 Faraday St, Ottawa',
      present: ['Alex Morgan', 'Jordan Patel'], disputeBy: '2026-12-15',
      rooms: [{ name: 'Kitchen', condition: 'Damaged', note: 'Crack in the sink – 5 cm', photos: 1 }, { name: 'Bathroom', condition: 'Good', photos: 0 }],
      disputes: [{ room: 'Kitchen', text: 'Already there', by: 'Jordan Patel', at: '2026-12-02T10:00:00Z' }],
    }, [{ room: 'Kitchen', note: 'Crack', mime: 'image/jpeg', data: new Uint8Array([0xff, 0xd8, 0xff, 0x00]) }]);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getTitle()).toBe('Move-in inspection: Unit B, 12 Faraday St, Ottawa');
    expect(doc.getPageCount()).toBe(2);
  });
});

describe('when a tenant can disagree', () => {
  const lease = { start: '2026-12-01' } as never;
  it('two weeks after the lease starts, and at least a week after a late inspection; two weeks after a move-out', () => {
    expect(disputeDeadline(lease, 'Move-in', '2026-11-28')).toBe('2026-12-15');
    expect(disputeDeadline(lease, 'Move-in', '2026-12-12')).toBe('2026-12-19');
    expect(disputeDeadline(lease, 'Move-out', '2027-06-30')).toBe('2027-07-14');
  });
});
