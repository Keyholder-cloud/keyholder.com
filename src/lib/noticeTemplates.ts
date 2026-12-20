import type { AppState, Lease } from '../data/types';

// Ready-made words for common messages to tenants. The landlord picks one under "Other message", fills in the
// parts in [square brackets] and can change anything before sending. Entering the unit is not here: that needs
// written notice, which "A visit" handles.

export type NoticeTemplate = { id: string; label: string; subject: string; body: string };

export const NOTICE_TEMPLATES: NoticeTemplate[] = [
  { id: 'blank', label: 'Blank', subject: '', body: '' },
  {
    id: 'noise', label: 'Noise complaint',
    subject: 'Please keep the noise down',
    body: `I have received a complaint about loud noise from your home at {place} on [day and date], around [time].

Please keep noise to a reasonable level, especially between [11 p.m.] and [7 a.m.]. This includes loud music, TV and gatherings. Everyone in the building has the right to enjoy their home in peace.

I am sure this was not on purpose, and I appreciate your help. If something is going on that I should know about, please reply to this email.`,
  },
  {
    id: 'noise2', label: 'Noise complaint (second notice)',
    subject: 'Second notice: noise',
    body: `On [date of first message], I asked you to keep the noise down at {place}. I have since received another complaint about loud noise on [day and date], around [time].

Please keep noise to a reasonable level at all times, especially between [11 p.m.] and [7 a.m.].

If the noise continues, I may need to take formal steps under the residential tenancy rules for our province. I would much rather sort this out together, so please reply if you would like to talk.`,
  },
  {
    id: 'water', label: 'Water shut-off',
    subject: 'Water shut-off on [day]',
    body: `The water at {place} will be shut off on [day and date] from [start time] to [end time] for [the reason, e.g. a plumbing repair].

Please fill a jug or two ahead of time and avoid running taps, the dishwasher or the washing machine during that time.

Thank you for your patience.`,
  },
  {
    id: 'power', label: 'Power or gas shut-off',
    subject: '[Power or gas] shut-off on [day]',
    body: `The [power or gas] at {place} will be off on [day and date] from [start time] to [end time] for [the reason].

Please charge your phone ahead of time and unplug anything sensitive. Keep the fridge and freezer closed as much as possible while it is off.

Thank you for your patience.`,
  },
  {
    id: 'garbage', label: 'Garbage and recycling',
    subject: 'Reminder: garbage and recycling',
    body: `A quick reminder about garbage and recycling at {place}:

- Pickup day is [day of the week]. Please put bins out the night before and bring them back in after pickup.
- Please sort recycling and green bin items, and keep lids closed so animals can't get in.
- Large items need a special pickup. Please ask me first.

Thank you for helping keep the property clean.`,
  },
  {
    id: 'snow', label: 'Snow and ice',
    subject: 'Snow and ice this winter',
    body: `With winter here, a reminder about snow and ice at {place}:

- [Who clears what, e.g. I will clear the driveway and the front walk.]
- Please [what the tenant should do, e.g. keep your own steps and the side door clear].
- If you see ice or a fall hazard, please let me know right away.

Thank you, and stay warm.`,
  },
  {
    id: 'winter', label: 'Getting ready for winter',
    subject: 'Getting ready for winter',
    body: `As it gets colder, a few things help keep {place} safe and warm:

- Please keep the heat at [15°C] or higher, even when you are away, so pipes don't freeze.
- Keep windows closed when it is very cold.
- If you notice drafts, a cold room or a drip under a sink, please tell me early.

Thank you.`,
  },
  {
    id: 'alarms', label: 'Smoke and CO alarms',
    subject: 'Please test your smoke and carbon monoxide alarms',
    body: `For everyone's safety, please test the smoke and carbon monoxide alarms in your home at {place}. Press and hold the test button until it beeps.

If an alarm does not sound, chirps, or looks damaged, please tell me right away so I can replace it. Please do not remove batteries or cover the alarms.

Thank you.`,
  },
  {
    id: 'parking', label: 'Parking',
    subject: 'Reminder: parking',
    body: `A reminder about parking at {place}:

- Your parking spot is [which spot].
- Please do not park [where not to park, e.g. in front of the garage or on the lawn].
- Guests can park [where guests can park].

Thank you for helping everyone get in and out easily.`,
  },
  {
    id: 'shared', label: 'Shared areas',
    subject: 'Please keep shared areas clear',
    body: `A reminder to keep shared areas at {place}, such as [hallways, stairs and the laundry room], clear of shoes, bikes, boxes and other items.

Clear paths are important in case of a fire. Items left in shared areas after [date] may be removed.

Thank you.`,
  },
  {
    id: 'smoking', label: 'Smoking',
    subject: 'Reminder: smoking',
    body: `A reminder that smoking [and vaping] is not allowed [inside the building / anywhere on the property] at {place}, as set out in your lease.

Smoke travels between units and can affect your neighbours' health. Thank you for respecting this.`,
  },
  {
    id: 'insurance', label: 'Tenant insurance',
    subject: 'Reminder: tenant insurance',
    body: `A reminder that your lease asks you to keep tenant insurance for {place}. My building insurance does not cover your belongings or your liability.

Please send me a copy of your current policy by [date].

Thank you.`,
  },
  {
    id: 'contact', label: 'My contact details changed',
    subject: 'My new contact details',
    body: `My contact details have changed. From now on, please reach me at:

- Phone: [phone number]
- Email: [email]

For emergencies like a flood, fire or no heat, please call [phone number] any time.`,
  },
  {
    id: 'away', label: "I'll be away",
    subject: 'I will be away [dates]',
    body: `I will be away from [start date] to [end date].

For anything urgent at {place} while I am away, please contact [name] at [phone number]. For anything else, I will reply when I am back.

In an emergency, call 911 first.`,
  },
  {
    id: 'moveout', label: 'Moving out',
    subject: 'Your move-out on [date]',
    body: `Thank you for letting me know you are moving out of {place}. A few details for your last day, [date]:

- Please return all keys and fobs to [where or to whom] by [time].
- Please leave the unit clean and empty, including the fridge, oven and closets.
- I would like to do a walk-through with you at [time]. Please let me know if that works.
- Please send me your forwarding address.

Thank you for being a tenant here.`,
  },
];

/** Where the tenant lives, for the message: "12 Maple St (Unit A)". */
export function placeOf(state: AppState, lease: Lease): string {
  const unit = state.units.find((u) => u.id === lease.unitId);
  const prop = unit ? state.properties.find((p) => p.id === unit.propertyId) : undefined;
  const addr = (prop?.address || prop?.nickname || '').trim();
  const label = (unit?.label || '').trim();
  if (addr && label) return `${addr} (${/^unit\b/i.test(label) ? label : `Unit ${label}`})`;
  return addr || label || 'your unit';
}

/** The subject and message for a template, with a greeting and the landlord's name. */
export function noticeDraft(state: AppState, lease: Lease, id: string): { subject: string; body: string } {
  const t = NOTICE_TEMPLATES.find((x) => x.id === id) ?? NOTICE_TEMPLATES[0];
  const tenant = state.tenants.find((x) => x.id === lease.tenantId);
  const hi = tenant ? `Hi ${tenant.names.map((n) => n.split(' ')[0]).join(' and ')},` : 'Hi,';
  const owner = state.profile.name || '';
  const middle = t.body.replace(/\{place\}/g, placeOf(state, lease));
  return { subject: t.subject, body: [hi, '', middle || '', '', owner].join('\n') };
}

/** The parts still in [square brackets] that the landlord needs to fill in. */
export function blanksLeft(...texts: string[]): string[] {
  return texts.flatMap((s) => s.match(/\[[^\]\n]{1,80}\]/g) ?? []);
}
