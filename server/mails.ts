import { tenantPeople } from '../src/lib/people';
import type { AppState, Message } from '../src/data/types';
import { fmt } from '../src/lib/money';
import { fmtPeriod } from '../src/lib/dates';
import type { BillAttachment, Mail, ReceiptAttachment } from './email';
import { receiptData, rentalAddress } from '../src/lib/receiptData';
import { billData } from '../src/lib/billData';

// The words in every email Keyholder sends. Written as plain text (the fallback for text-only mail apps); the designed
// HTML version is made from it when the email is sent (server/emailHtml.ts).

const sign = '\n\n— Keyholder · Rental Management';

export const welcomeMail = (to: string, name: string, verifyUrl: string): Mail => ({
  kind: 'welcome', to, toName: name, subject: 'Welcome to Keyholder',
  text: `Hi ${first(name)},\n\nYour Keyholder account is ready. Please confirm this is your email address:\n\n${verifyUrl}\n\nThe link works for 7 days. If you did not sign up, you can ignore this email.${sign}`,
});

/** The account moved to Plus or Pro. */
export const planUpgradeMail = (to: string, name: string, plan: string, price: string | null, appUrl: string): Mail => ({
  kind: 'plan-upgrade', to, toName: name, subject: `You're on the ${plan} plan`,
  text: `Hi ${first(name)},\n\nYour Keyholder account is now on the ${plan} plan${price ? ` (${price} a month, locked in for you)` : ''}. Everything in it is ready to use: ${plan === 'Pro' ? 'any number of units and bank connections' : 'up to 10 units, in as many properties as you like'}.\n\nOpen Keyholder: ${appUrl}/#/settings/billing\n\nQuestions about your plan? Reply to this email.${sign}`,
});

export const resetMail = (to: string, name: string, url: string): Mail => ({
  kind: 'reset', to, toName: name, subject: 'Reset your Keyholder password',
  text: `Hi ${first(name)},\n\nSomeone (hopefully you) asked to reset your Keyholder password. Choose a new one here:\n\n${url}\n\nThe link works for 1 hour and only once. If you did not ask, ignore this email: your password stays the same.${sign}`,
});

export const inviteMail = (to: string, name: string, by: string, url: string): Mail => ({
  kind: 'invite', to, toName: name, subject: 'You have been added to the Keyholder support team',
  text: `Hi ${first(name)},\n\n${by} added you to the Keyholder support team. Choose your password here to sign in:\n\n${url}\n\nThe link works for 7 days.${sign}`,
});

export const ticketAckMail = (to: string, name: string, subject: string): Mail => ({
  kind: 'ticket-ack', to, toName: name, subject: `We got your message: ${subject}`,
  text: `Hi ${first(name)},\n\nThanks for writing. A person on our team will reply by email, usually within one business day.\n\nYour message: "${subject}"${sign}`,
});

export const ticketReplyMail = (to: string, name: string, subject: string, text: string, agent: string): Mail => ({
  kind: 'ticket-reply', to, toName: name, subject: `Re: ${subject}`,
  text: `Hi ${first(name)},\n\n${text}\n\n${agent}, Keyholder support${sign}`,
});

export const newTicketAdminMail = (to: string, from: string, subject: string, text: string, url: string): Mail => ({
  kind: 'ticket-new', to, subject: `New support request: ${subject}`,
  text: `${from} wrote:\n\n${text}\n\nReply in the support inbox: ${url}${sign}`,
});

export const digestMail = (to: string, name: string, lines: string[], url: string): Mail => ({
  kind: 'digest', to, toName: name, subject: lines.length === 1 ? `1 thing needs you today` : `${lines.length} things need you today`,
  text: `Hi ${first(name)},\n\nHere is what needs you in Keyholder today:\n\n${lines.map((l) => `• ${l}`).join('\n')}\n\nOpen Keyholder: ${url}\n\nYou get this email because "Email me updates" is on. Turn it off in Settings.${sign}`,
});

/** "Email me this analysis" from a website calculator. The numbers are worked out on the server from the inputs. */
export const toolReportMail = (to: string, r: { subject: string; intro: string; inputs: [string, string][]; results: [string, string][] }, openUrl: string, startUrl: string, unsubUrl: string): Mail => ({
  kind: 'tool-report', to, subject: r.subject,
  text: `Hello,\n\n${r.intro}\n\nWhat you entered\n\n${r.inputs.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\nThe results\n\n${r.results.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n` +
    `Open your analysis: ${openUrl}\n\nThese are estimates to help you plan, not financial, tax or legal advice. Check the numbers with your lender, lawyer or accountant before you buy.\n\n` +
    `Bought it? Keyholder keeps the rent, expenses and tenant paperwork for your rentals in one place. It is free to start: ${startUrl}\n\n` +
    `You got this email because someone asked for it on keyholder.com. We will not email you again unless you asked for tips. To stop tips, use this link: ${unsubUrl}${sign}`,
});

const first = (name: string) => name.trim().split(/\s+/)[0] || 'there';

/** The tenant's email for a receipt or reminder the landlord sent from the app (one per person on the lease). */
export function tenantMails(state: AppState, m: Message, accountId: string): Mail[] {
  const tenant = state.tenants.find((t) => t.id === m.tenantId);
  if (!tenant) return [];
  // Everyone on the lease with an email (each person, or the lease's one email for older leases).
  const people = tenantPeople(tenant);
  const owner = state.profile.name || state.profile.account?.name || 'Your landlord';
  const replyTo = state.profile.account?.email || state.profile.email || undefined;
  let subject = m.subject || 'A message from your landlord';
  let text = m.body;
  let attachment: ReceiptAttachment | BillAttachment | undefined;
  // An outstanding balance notice: the bill goes with it as a PDF the tenant can pay from.
  if (m.kind === 'balance' && m.bill) {
    const data = billData(state, m, (m.sentAt ?? new Date().toISOString()).slice(0, 10));
    if (data) attachment = { kind: 'bill', filename: `Bill ${m.bill.number}.pdf`, bill: data, ...(m.bill.file?.id && !m.bill.file.id.startsWith('data:') ? { extraFileId: m.bill.file.id } : {}) };
  }
  if (m.kind === 'receipt' && state.receipts.find((x) => x.id === m.receiptId)?.incomeId) {
    // A receipt for other income (a bill share, parking…): the same PDF receipt, saying what it was for.
    const r = state.receipts.find((x) => x.id === m.receiptId)!;
    const data = receiptData(state, r, (m.sentAt ?? new Date().toISOString()).slice(0, 10));
    if (!data) return [];
    const deposit = data.title === 'DEPOSIT RECEIPT';
    subject = deposit ? `Deposit receipt #${r.number}: last month's rent` : `Payment receipt #${r.number}: ${data.forWhat}`;
    const inc = (state.income ?? []).find((x) => x.id === r.incomeId);
    attachment = { kind: 'receipt', filename: `Payment receipt ${r.number}.pdf`, receipt: data, ...(inc?.fileId ? { extraFileId: inc.fileId } : {}) };
    text = [
      `Hi ${tenant.names.map((n) => n.split(' ')[0]).join(' & ')},`, '',
      deposit ? `Thank you. This is your receipt for last month's rent, which is held as a deposit and used for the last month of your tenancy.` : `Thank you. This is your receipt for your payment.`, '',
      `Receipt number: ${r.number}`,
      `Received from: ${tenant.names.join(' & ')}`,
      `Amount: ${data.amount}`,
      `For: ${data.kindLabel ? `${data.kindLabel}: ` : ''}${data.forWhat}`,
      `Paid on: ${new Date(`${data.paidOn}T12:00:00`).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' })} (${data.method})`,
      data.rental !== '—' ? `Rental: ${data.rental}` : '',
      data.note ? `Note: ${data.note}` : '', '',
      `Your receipt is attached as a PDF${(state.income ?? []).find((x) => x.id === r.incomeId)?.fileId ? ', with a copy of the bill' : ''}. Keep it for your records.`, '', owner,
    ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
  } else if (m.kind === 'receipt') {
    const r = state.receipts.find((x) => x.id === m.receiptId);
    const pay = state.payments.find((p) => p.id === r?.paymentId);
    const lease = state.leases.find((l) => l.id === m.leaseId);
    const unit = state.units.find((u) => u.id === lease?.unitId);
    const prop = state.properties.find((p) => p.id === unit?.propertyId);
    if (!r || !pay) return [];
    // Sent again (Resend) is the same receipt, word for word: the tenant may have missed it.
    subject = `Rent receipt #${r.number}${pay.period ? ` for ${fmtPeriod(pay.period)}` : ''}`;
    const data = receiptData(state, r, (m.sentAt ?? new Date().toISOString()).slice(0, 10));
    if (!data) return [];
    attachment = { kind: 'receipt', filename: `Rent receipt ${r.number}${pay.period ? ` - ${fmtPeriod(pay.period)}` : ''}.pdf`, receipt: data };
    text = [
      `Hi ${tenant.names.map((n) => n.split(' ')[0]).join(' & ')},`, '',
      `Thank you. This is your receipt for rent.`, '',
      `Receipt number: ${r.number}`,
      `Received from: ${tenant.names.join(' & ')}`,
      `Amount: ${fmt(pay.amount)}`,
      `For rent of: ${pay.period ? fmtPeriod(pay.period) : '—'}`,
      `Paid on: ${new Date(`${pay.date}T12:00:00`).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' })}${pay.method ? ` (${pay.method === 'etransfer' ? 'e-Transfer' : pay.method})` : ''}`,
      prop ? `Rental: ${rentalAddress(prop, unit ? (lease?.room ?? (/^[A-Z0-9]{1,3}$/i.test(unit.label) ? `Unit ${unit.label}` : unit.label)) : '')}` : '',
      r.note ? `Note: ${r.note}` : '', '',
      `Your receipt is attached as a PDF. Keep it for your records.`, '', owner,
    ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
  }
  if (!text.trim()) return [];
  // One email to everyone on the lease (each sees who else got it), with a copy to the landlord.
  const [first, ...rest] = people.filter((p) => p.email);
  if (!first) return [];
  return [{
    kind: m.kind, to: first.email!, toName: first.name, also: rest.map((p) => ({ email: p.email!, name: p.name })), replyTo, accountId, subject,
    ...(replyTo && m.ccLandlord !== false ? { cc: replyTo } : {}),
    text: `${text}\n\n—\nSent for ${owner} by Keyholder. Reply to this email to reach your landlord.`,
    dedupeKey: `msg:${accountId}:${m.id}`, attachment,
  }];
}

export const twoStepCodeMail = (to: string, name: string, code: string): Mail => ({
  kind: 'two-step-code', to, toName: name, subject: `${code} is your Keyholder sign-in code`,
  text: `Hi ${first(name)},\n\nYour Keyholder sign-in code is ${code}. It works once, for 10 minutes.\n\nIf you did not just sign in, do not share it: change your password in Keyholder, Settings.${sign}`,
});
