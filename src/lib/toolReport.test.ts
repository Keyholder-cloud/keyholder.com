import { describe, expect, it } from 'vitest';
import { FALLBACK_RATES } from './tools';
import { readValues, RENTAL_DEFAULTS, CLOSING_DEFAULTS, toolReport } from './toolReport';
import { toolReportMail } from '../../server/mails';
import { emailHtml } from '../../server/emailHtml';

describe('calculator report (for the email)', () => {
  it('reads only known, sensible values from the page address', () => {
    const v = readValues(RENTAL_DEFAULTS, '?price=1e99&rent=abc&prov=XX&downPct=25&evil=1');
    expect(v.price).toBe(RENTAL_DEFAULTS.price);
    expect(v.rent).toBe(RENTAL_DEFAULTS.rent);
    expect(v.prov).toBe(RENTAL_DEFAULTS.prov);
    expect(v.downPct).toBe(25);
    expect(v).not.toHaveProperty('evil');
  });

  it('builds the same numbers as the page, with a link back to them', () => {
    const r = toolReport('closing', '?price=500000&down=25000&prov=ON', FALLBACK_RATES);
    expect(r.subject).toBe('Your closing costs: $500,000 home');
    expect(r.results).toContainEqual(['Land transfer tax', '$6,475']);
    expect(r.path).toBe('/tools/closing-costs-calculator');
    expect(new URLSearchParams(r.query).get('price')).toBe('500000');
    expect(toolReport('closing', '', FALLBACK_RATES).results.length).toBeGreaterThan(2);
    expect(CLOSING_DEFAULTS.price).toBeGreaterThan(0);
  });

  it('the email shows the numbers as tables and one button back to the calculator', () => {
    const r = toolReport('rental', '?price=600000&rent=3200', FALLBACK_RATES);
    const m = toolReportMail('a@b.ca', r, 'https://keyholder.com/tools/rental-property-calculator?price=600000', 'https://keyholder.com/#/start', 'https://keyholder.com/api/tools/unsubscribe?e=a&t=b');
    const html = emailHtml({ text: m.text, kind: m.kind, subject: m.subject, appUrl: 'https://keyholder.com' });
    expect(html).toContain('>Open your analysis<');
    expect(html).toContain('Cash flow each month');
    expect((html.match(/<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:16px 0/g) ?? []).length).toBe(2);
    expect(html).toContain('api/tools/unsubscribe');
  });
});
