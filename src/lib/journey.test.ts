import { describe, expect, it } from 'vitest';
import { seedState } from '../data/seed';
import { allJourneyCards, journeyCards, prefKey } from './journey';
import { keyholderScore, scoreKey } from './score';

const today = '2026-11-08';

describe('tenant journey', () => {
  it("gives one card per tenant, unit or property, in the owner's order", () => {
    const s = seedState(undefined, today);
    const cards = journeyCards(s, today);
    const ids = cards.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length); // one card each
    const kinds = cards.map((c) => c.step.kind);
    expect(kinds[0]).toBe('confirm-payment'); // rent that came in first
    expect(kinds.indexOf('send-receipt')).toBeLessThan(kinds.indexOf('reminder'));
    expect(kinds.indexOf('review')).toBeLessThan(kinds.indexOf('mortgage'));
    expect(kinds[kinds.length - 1]).toBe('mortgage'); // mortgage renewal last
  });

  it('moves the same card to the next step', () => {
    const s = seedState(undefined, today);
    const sam = journeyCards(s, today).find((c) => c.id === 'lease-l-sam')!;
    expect(sam.step.kind).toBe('confirm-payment');
    // Confirming the payment logs it and drafts a receipt; the card then asks to send it.
    s.payments.push({ id: 'pay-x', leaseId: 'l-sam', period: '2026-11', date: today, amount: 150_000, method: 'etransfer', source: 'bank', createdAt: today });
    s.receipts.push({ id: 'r-x', number: 9999, paymentId: 'pay-x', status: 'draft', createdAt: today });
    s.messages.push({ id: 'msg-x', kind: 'receipt', tenantId: 't-sam', leaseId: 'l-sam', period: '2026-11', receiptId: 'r-x', subject: '', body: '', status: 'draft', edited: false, createdAt: today });
    s.txns.find((t) => t.id === 'tx-sam')!.status = 'matched';
    const next = journeyCards(s, today).find((c) => c.id === 'lease-l-sam')!;
    expect(next.step.kind).toBe('send-receipt');
  });

  it('hides and ignores per step, and ignored score items stop counting', () => {
    const s = seedState(undefined, today);
    const first = journeyCards(s, today)[0];
    s.todoPrefs[prefKey(first)] = { hiddenUntil: '2026-11-15' };
    expect(journeyCards(s, today).some((c) => c.id === first.id)).toBe(false);
    expect(allJourneyCards(s, today).some((c) => c.id === first.id)).toBe(true);
    const before = keyholderScore(s, today);
    s.todoPrefs[scoreKey(before.todo[0])] = { ignored: true };
    expect(keyholderScore(s, today).score).toBeGreaterThan(before.score);
  });

  it('money in when no rent is owed is "Not rent" in one tap (money in is only ever rent)', () => {
    const s = seedState(undefined, today);
    s.leases = []; s.txns = [];
    s.txns.push({ id: 'tx-gift', source: 'bank', date: today, amount: 25_000, payer: 'MOM GIFT', memo: '', status: 'new' });
    const card = allJourneyCards(s, today).find((c) => c.id === 'txn-tx-gift')!;
    expect(card.step.kind).toBe('not-rent');
    expect(card.text).toMatch(/No rent is owed/);
  });
});

describe('setup steps', () => {
  it('never shows an empty list while steps are left: hidden ones are counted, later stages come next', () => {
    const s = seedState(undefined, today);
    const before = keyholderScore(s, today);
    expect(before.score).toBeLessThan(100);
    // Hide every open step of the current stage.
    s.todoPrefs = Object.fromEntries(before.todo.filter((i) => i.stage === before.stage).map((i) => [scoreKey(i), { hiddenUntil: '2099-01-01' }]));
    const after = keyholderScore(s, today);
    expect(after.hidden.length).toBeGreaterThan(0);
    expect(after.todo.length).toBeGreaterThan(0);
    expect(after.todo.every((i) => i.stage > before.stage)).toBe(true);
  });

  it('paid more than the rent: a to-do to apply it to a bill; paid less: a to-do to request the rest', () => {
    const s = seedState(undefined, today);
    const lease = s.leases.find((l) => l.id === 'l-maya')!;
    const now = new Date().toISOString();
    s.payments = s.payments.filter((p) => !(p.leaseId === lease.id && p.period === '2026-11'));
    s.messages = s.messages.filter((m) => !(m.leaseId === lease.id && m.kind === 'receipt' && m.status === 'draft')); // a receipt to send comes first
    s.payments.push({ id: 'p-over', leaseId: lease.id, period: '2026-11', date: '2026-11-01', amount: lease.rent + 31_200, method: 'etransfer', source: 'manual', createdAt: now });
    let c = allJourneyCards(s, today).find((x) => x.id === `lease-${lease.id}`)!;
    expect(c.step.kind).toBe('credit-bill');
    expect(c.text).toContain('$312.00 more than the rent');
    s.payments = s.payments.filter((p) => p.id !== 'p-over');
    s.payments.push({ id: 'p-less', leaseId: lease.id, period: '2026-11', date: '2026-11-01', amount: lease.rent - 45_000, method: 'etransfer', source: 'manual', createdAt: now });
    c = allJourneyCards(s, today).find((x) => x.id === `lease-${lease.id}`)!;
    expect(c.step.kind).toBe('request-payment');
    expect(c.text).toContain('Request the $450.00 still owed');
  });
});

