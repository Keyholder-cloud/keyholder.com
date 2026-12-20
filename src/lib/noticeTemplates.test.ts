import { describe, expect, it } from 'vitest';
import { seedState } from '../data/seed';
import { NOTICE_TEMPLATES, blanksLeft, noticeDraft, placeOf } from './noticeTemplates';

describe('message templates', () => {
  const s = seedState(undefined, '2026-12-10');
  const lease = s.leases.find((l) => l.id === 'l-patel')!;
  const tenant = s.tenants.find((t) => t.id === lease.tenantId)!;
  const first = tenant.names.map((n) => n.split(' ')[0]).join(' and ');

  it('starts with Blank, then the noise complaint', () => {
    expect(NOTICE_TEMPLATES[0].id).toBe('blank');
    expect(NOTICE_TEMPLATES.map((t) => t.label)).toContain('Noise complaint');
    expect(new Set(NOTICE_TEMPLATES.map((t) => t.id)).size).toBe(NOTICE_TEMPLATES.length);
  });

  it('fills the greeting, the place and the landlord name', () => {
    const d = noticeDraft(s, lease, 'noise');
    expect(d.subject).toBe('Please keep the noise down');
    expect(d.body.startsWith(`Hi ${first},\n\n`)).toBe(true);
    expect(d.body).toContain(placeOf(s, lease));
    expect(d.body).not.toContain('{place}');
    if (s.profile.name) expect(d.body.trimEnd().endsWith(s.profile.name)).toBe(true);
  });

  it('blank is only a greeting and a signature, with nothing to fill in', () => {
    const d = noticeDraft(s, lease, 'blank');
    expect(d.subject).toBe('');
    expect(blanksLeft(d.subject, d.body)).toEqual([]);
  });

  it('finds the parts still in square brackets', () => {
    const d = noticeDraft(s, lease, 'water');
    expect(blanksLeft(d.subject, d.body).length).toBeGreaterThan(0);
    expect(blanksLeft('Water off on Friday', 'From 9 to 11.')).toEqual([]);
  });

  it('every template keeps to one place field and no other merge fields', () => {
    for (const t of NOTICE_TEMPLATES) expect((t.subject + t.body).replace(/\{place\}/g, '')).not.toMatch(/\{\w+\}/);
  });
});
