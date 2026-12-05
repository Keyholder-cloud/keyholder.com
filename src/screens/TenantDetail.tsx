import { BackCrumb } from '../components/BackCrumb';
import { useState } from 'react';
import { useDo } from '../lib/actions';
import { StandingCheck } from '../components/Standing';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { FloatMenu } from '../components/FloatMenu';
import { NotifyDrawer, ViewMessage } from '../components/Notify';
import { ApplyCreditDrawer, billPaymentGroups } from '../components/BillPay';
import { billLeft, billStatus, leaseBills } from '../lib/bills';
import { billTotal } from '../lib/billData';
import { DeleteTenantDrawer, EndLeaseDrawer } from '../components/TenantActions';
import type { Message, Payment, Person, Receipt } from '../data/types';
import { fileUrl } from '../data/docs';
import { useStore } from '../data/store';
import { fmtDate, fmtPeriod, fmtTime, periodOf } from '../lib/dates';
import { leaseBalance, leaseLedger, leasePlace, monthlyDue } from '../lib/finance';
import { LeaseDetailsDrawer } from '../components/LeaseDetails';
import { hasLastName, tenantPeople, withPeople } from '../lib/people';
import { fmt } from '../lib/money';
import { Letterhead, ReceiptLetter, methodLabel, ordinal } from '../components/domain';
import { MarkRentPaid, NameFields, PaymentForm } from '../components/forms';
import { LateRentDrawer, RaiseRent } from './Rentals';
import { SituationPicker } from '../components/FormWizard';
import { InspectionReports } from '../components/Inspection';
import { LeaseView } from '../components/Lease';
import { hasLeasePdf, leaseFormFor } from '../lib/ltbForms';
import { Drawer, Empty, Field, Stamp, embedded } from '../components/ui';
import { Icon } from '../components/Icon';
import { ResendReceipt, useMore } from '../components/More';
import { Avatar } from '../components/Art';
import { InsuranceCard, PortalCard, TenantRepairs } from '../components/PortalCards';
import { portalStatus, usePortalPeople } from '../data/portal';

export function TenantDetail() {
  const { id } = useParams();
  const { state, act, today } = useStore();
  const d = useDo();
  const [pay, setPay] = useState(d === 'pay');
  const [notify, setNotify] = useState<'choose' | 'balance' | null>(d === 'bill' || d === 'balance' ? 'balance' : d === 'notify' ? 'choose' : null);
  const [creditBill, setCreditBill] = useState(d === 'credit');
  const [viewing, setViewing] = useState<Message | null>(null);
  const [correct, setCorrect] = useState<Payment | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [statement, setStatement] = useState(d === 'statement');
  const [pause, setPause] = useState(false);
  const [end, setEnd] = useState(d === 'end');
  const [deleting, setDeleting] = useState(false);
  const nav = useNavigate();
  const [editContact, setEditContact] = useState(false);
  const [editLease, setEditLease] = useState(false);
  const [late, setLate] = useState(false);
  const [forms, setForms] = useState(d === 'forms');
  const [raise, setRaise] = useState(d === 'raise');
  // Invite to portal (the button, or ⋯): opens the slide on the Tenant portal card and brings it into view.
  const portalList = usePortalPeople();
  const [portalAsk, setPortalAsk] = useState(0);
  const askPortal = () => { setPortalAsk((n) => n + 1); setTimeout(() => document.getElementById('td-portal')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60); };
  const loc = useLocation();
  const [showLedger, setShowLedger] = useState(new URLSearchParams(loc.search).has('ledger'));
  const [leaseForm, setLeaseForm] = useState(false);
  const [inspect, setInspect] = useState(d === 'inspect');
  const [viewLease, setViewLease] = useState(d === 'lease');
  const t = state.tenants.find((x) => x.id === id);
  const lease = state.leases.filter((l) => l.tenantId === t?.id).sort((a, b) => b.start.localeCompare(a.start))[0];
  // The lease on the official form, newest first (View lease opens it).
  const leaseNotice = lease ? [...state.notices].filter((n) => n.leaseId === lease.id && n.formId.endsWith('lease') && n.official).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] : undefined;
  // Search "Lease · name": prepare it here; a lease already on the official form opens from View lease in ⋯.
  const unit = state.units.find((u) => u.id === lease?.unitId);
  const prop = state.properties.find((p) => p.id === unit?.propertyId);
  // The ledger runs to this month, or further when rent was paid ahead (a lease starting Dec 1, paid in November).
  const ahead = lease ? state.payments.filter((p) => p.leaseId === lease.id && !p.voided).map((p) => p.period).sort().pop() : undefined;
  const through = ahead && ahead > periodOf(today) ? ahead : undefined;
  const lines = lease ? leaseLedger(lease, state.payments, today, through).reverse() : [];
  const [linesShown, linesMore] = useMore(lines);
  const bal = lease ? leaseBalance(lease, state.payments, today) : 0;
  const bills = lease ? leaseBills(state, lease.id) : [];
  const paidBills = lease ? billPaymentGroups(state, lease.id) : [];
  const msgs = state.messages.filter((m) => m.tenantId === t?.id && m.status === 'sent').sort((a, b) => (b.sentAt ?? '').localeCompare(a.sentAt ?? ''));
  const [msgsShown, msgsMore] = useMore(msgs);
  if (!t) return <div className="page"><Empty title="That tenant isn't here." action={<Link to="/rentals" className="btn">Back to Rent</Link>} /></div>;
  const voided = state.payments.filter((p) => p.leaseId === lease?.id && p.voided);
  const people = tenantPeople(t);
  const portal = portalStatus(portalList, t.id);

  return (
    <div className="page">
      <BackCrumb fallback={prop ? `/rent/property/${prop.id}` : '/rentals'} label={prop?.nickname ?? 'Rentals'} />
      <div className="page-head">
        <div>
          <div className="eyebrow">{prop?.nickname} · {leasePlace(unit, lease)}</div>
          <h1 className="title-ic td-title"><Avatar name={t.names.join(' & ')} size={52} /><span className="td-name">{t.names.join(' & ')}</span>
            <FloatMenu id="td-menu" label={`More for ${t.names[0]}`} triggerClass="btn small td-more" trigger={<><span aria-hidden style={{ fontSize: 20, lineHeight: 1 }}>⋯</span>More</>} items={[
              ...(lease ? [{ label: leaseNotice?.official ? 'View lease' : 'Prepare lease', icon: 'paper', onClick: () => (leaseNotice?.official || hasLeasePdf(leaseFormFor(prop?.province ?? 'ON')) ? setViewLease(true) : setLeaseForm(true)) }] : []),
              ...(lease ? [{ label: 'Inspection', icon: 'check', onClick: () => setInspect(true) }] : []),
              ...(lease ? [{ label: 'Notify tenant', icon: 'send', onClick: () => setNotify('choose') }, { label: 'Request payment', icon: 'cash', onClick: () => setNotify('balance') }] : []),
              { label: 'Ledger', icon: 'chart', onClick: () => { setShowLedger(true); setTimeout(() => document.getElementById('ledger')?.scrollIntoView({ behavior: 'smooth' }), 50); } },
              { label: 'Statement', icon: 'print', onClick: () => setStatement(true) },
              { label: portal.label ? 'Send the portal invite again' : 'Invite to portal', icon: 'mail', onClick: askPortal },
              ...(bal > 0 && lease && !lease.end ? [{ label: 'Late rent options', icon: 'alert', onClick: () => setLate(true) }] : []),
              ...(lease && !lease.end ? [{ label: 'End lease', icon: 'door', onClick: () => setEnd(true) }] : []),
              { label: 'Delete tenant', icon: 'trash', danger: true, onClick: () => setDeleting(true) },
            ]} />
          </h1>
          <div className="soft small">{people.length > 1 ? `Shared lease: ${people.length} people, one rent. Receipts and reminders go to everyone.` : `${t.email || 'No email'} · ${t.phone || 'No phone'}`}</div>
        </div>
        {/* Confirm rent is the one button; everything else is in ⋯ beside the name. */}
        <div className="btn-row">
          {lease && !lease.end && <button className="btn primary" onClick={() => setPay(true)}><Icon name="check" size={16} />Confirm rent</button>}
          {/* Request payment, one tap; Notify tenant is in ⋯ More. */}
          {lease && <button className="btn" id="td-balance" onClick={() => setNotify('balance')}><Icon name="cash" size={16} />Request payment</button>}
          {!portal.label && <button className="btn" id="td-portal-btn" onClick={askPortal}><Icon name="mail" size={16} />Invite to portal</button>}
        </div>
      </div>

      {lease && <StandingCheck leaseId={lease.id} />}
      <div className="split">
        <div>
          <div className="figures" style={{ marginBottom: 24 }}>
            <div><div className="label">Balance</div><span className={bal > 0 ? 'urgent' : ''}>{bal > 0 ? <span className="figure sm">{fmt(bal)}</span> : <span className="figure sm">{bal < 0 ? `${fmt(-bal)} cr` : 'Paid up'}</span>}</span>{bal < 0 && lease && <div><button className="btn small" id="td-credit-bill" onClick={() => setCreditBill(true)}>Apply to a bill</button></div>}</div>
            <div><div className="label">{lease?.charges?.length ? 'Due each month' : 'Rent'}</div><span className="figure sm">{fmt(lease ? monthlyDue(lease) : 0)}</span><div className="tiny soft">{lease?.charges?.length ? `${fmt(lease.rent)} rent + ${lease.charges.map((c) => `${fmt(c.amount)} ${c.label.toLowerCase()}`).join(' + ')} · ` : ''}Due the {ordinal(lease?.dueDay ?? 1)}</div></div>
            <div><div className="label">On time, 12 mo</div><span className="figure sm">{(() => { const l12 = lines.slice(0, 12).filter((l) => l.due < today); const ok = l12.filter((l) => l.payments.length && l.payments[0].date <= l.due).length; return l12.length ? `${ok}/${l12.length}` : '—'; })()}</span></div>
          </div>

          {showLedger && <section className="section" id="ledger">
            <h2 className="section-title spread">Ledger <button className="btn small ghost" onClick={() => setShowLedger(false)}>Hide</button></h2>
            {lines.length === 0 ? <div className="sheet"><Empty title="The lease hasn't started yet." /></div> : (
              <div className="rcpt ledger-doc print-me" id="tenant-ledger">
                <div className="rcpt-head">
                  <div><strong>RENT LEDGER</strong><span>Rent charged and received</span></div>
                  <div className="r"><strong>{t.names.join(' & ')}</strong><span>As of {fmtDate(today)}</span></div>
                </div>
                <div className="rcpt-body">
                <div className="rcpt-parties">
                  <div><span className="rcpt-k">LANDLORD</span><b>{state.profile.name || state.profile.account?.name || 'Landlord'}</b></div>
                  <div><span className="rcpt-k">RENTAL</span><b>{prop ? `${prop.nickname}${unit ? ` · ${lease?.room ?? `Unit ${unit.label}`}` : ''}` : '—'}</b>{lease && <span className="soft">{fmt(lease.rent)} a month, due the {ordinal(lease.dueDay)}</span>}</div>
                </div>
                <div className="table-scroll">
                <table className="ledger stack ld-table">
                  <thead><tr><th>Month</th><th>Received</th><th className="num">Balance</th><th>Receipt</th></tr></thead>
                  <tbody>
                    {linesShown.map((l) => {
                      const upFront = l.before ? l.paid - l.payments.reduce((a, p) => a + p.amount, 0) : 0;
                      return (
                      <tr key={l.period}>
                        <td className="st-title" data-label="Month"><b>{fmtPeriod(l.period)}</b><span className="ld-sub">Due {fmtDate(l.due).replace(/, \d{4}$/, '')} <Stamp kind={l.state}>{l.state === 'late' ? `Late ${l.daysLate}d` : l.state}</Stamp></span></td>
                        <td className="small" data-label="Received">
                          {l.before && <><span className="ld-line">Marked paid up</span><span className="ld-sub">{fmt(upFront)} · before Keyholder</span></>}
                          {l.payments.map((p) => <span key={p.id} className="ld-pay"><span className="ld-line">{fmtDate(p.date)}</span><span className="ld-sub">{fmt(p.amount)} · {methodLabel(p.method)}{p.source !== 'manual' ? ` · ${p.source === 'bank' ? 'bank' : 'email'}` : ''}</span></span>)}
                          {!l.before && !l.payments.length && <span className="soft">—</span>}
                        </td>
                        <td className={`num ${l.balance > 0 ? 'urgent' : ''}`} data-label="Balance">{fmt(l.balance)}</td>
                        <td className="st-actions" data-label="Receipt">
                          {l.before && lease && l.due <= today && upFront > 0 && <span className="ld-acts"><button className="btn small ghost" id={`pu-send-${l.period}`} title="Record this month and send the tenant a receipt" onClick={() => act.sendPaidUpReceipt(lease.id, l.period, upFront, l.due)}><Icon name="send" size={14} />Send receipt</button></span>}
                          {l.payments.map((p) => {
                            const r = state.receipts.find((x) => x.paymentId === p.id && x.status !== 'superseded');
                            return (
                              <span key={p.id} className="ld-acts">
                                {r && <button className="btn small ghost" title="View receipt" onClick={() => setReceipt(r)}>#{r.number}{r.status === 'draft' ? ' (draft)' : ''}</button>}
                                {r && <ResendReceipt receiptId={r.id} label={r.status === 'draft' ? 'Send' : 'Resend'} />}
                                <button className="btn small ghost icon-only" onClick={() => setCorrect(p)} aria-label="Correct payment" title="Correct payment"><Icon name="edit" size={14} /></button>
                              </span>
                            );
                          })}
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
                {linesMore}
                </div>
                <p className="rcpt-foot">Balance as of {fmtDate(today)}: <strong>{bal > 0 ? `${fmt(bal)} owing` : bal < 0 ? `${fmt(-bal)} in credit` : 'paid up'}</strong>.<br />Prepared for {state.profile.name || state.profile.account?.name || 'the landlord'} by Keyholder · keyholder.cloud</p>
                </div>
              </div>
            )}
            {voided.length > 0 && <p className="tiny soft" style={{ marginTop: 8 }}>{voided.length} voided entr{voided.length === 1 ? 'y' : 'ies'} kept in the audit trail.</p>}
          </section>}

          <InspectionReports notices={state.notices.filter((n) => n.tenantId === t.id)} />
          {lease && (bills.length > 0 || paidBills.length > 0) && (
            <section className="section" id="td-bills">
              <div className="spread"><h2 className="section-title">Bills</h2><Link className="small" id="td-all-bills" to={`/income/bills?tenant=${t.id}`}>See all bills</Link></div>
              <ul className="sheet bill-rows">
                {bills.map((m) => { const st = billStatus(m); const b = m.bill!; const what = b.lines.map((l) => l.label).join(' · '); return (
                  <li key={m.id} className="bill-row">
                    <span className="bill-what"><span className="title" title={what}>{what}</span><span className="tiny soft">Bill {b.number}{b.period ? ` · ${fmtDate(b.period.from)} to ${fmtDate(b.period.to)}` : ''}</span></span>
                    <span className="bill-when small soft">{st === 'Paid' ? `Paid ${fmtDate((b.paid?.at ?? b.payBy).slice(0, 10))}` : `Due ${fmtDate(b.payBy)}`}</span>
                    <span className="bill-amt"><strong>{fmt(billTotal(b))}</strong>{st === 'Part paid' && <span className="tiny soft">{fmt(billLeft(m))} left</span>}</span>
                    <span className="bill-act"><Stamp kind={st === 'Paid' ? 'paid' : st === 'Part paid' ? 'partial' : 'due'}>{st}</Stamp><button className="btn small ghost" id={`bill-view-${m.id}`} onClick={() => setViewing(m)}><Icon name="paper" size={14} />View</button></span>
                  </li>); })}
                {paidBills.map((g) => (
                  <li key={g.head.id} className="bill-row">
                    <span className="bill-what"><span className="title" title={g.head.label}>{g.head.label}</span><span className="tiny soft">{g.parts.length > 1 ? `Paid in ${g.parts.length} transfers: ${g.parts.map((x) => fmt(x.amount)).join(' + ')}` : 'Paid in one transfer'}{g.head.fileId ? ' · copy of the bill kept' : ''}</span></span>
                    <span className="bill-when small soft">Paid {fmtDate(g.parts.map((x) => x.date).sort().slice(-1)[0] ?? g.head.date)}</span>
                    <span className="bill-amt"><strong>{fmt(g.total)}</strong></span>
                    <span className="bill-act"><Stamp kind="paid">Paid</Stamp>{(() => { const r = state.receipts.find((x) => x.incomeId === g.head.id && x.status !== 'superseded');
                      return r ? <button className="btn small ghost" id={`bill-view-${g.head.id}`} onClick={() => setReceipt(r)}><Icon name="paper" size={14} />View</button>
                        : g.head.fileId ? <a className="btn small ghost" href={fileUrl(g.head.fileId)} target="_blank" rel="noreferrer"><Icon name="paper" size={14} />View</a> : null; })()}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <TenantRepairs t={t} />
          <section className="section">
            <h2 className="section-title">Messages sent</h2>
            <div className="sheet">
              {msgs.length === 0 ? <p className="soft small">Nothing sent yet. Receipts and reminders appear here.</p> : (
                <><ul className="rows">{msgsShown.map((m) => (
                  <li key={m.id} className="row"><span className="margin">{fmtDate(m.sentAt!.slice(0, 10))}</span>
                    <span><span className="title">{m.kind === 'receipt' ? 'Rent receipt' : m.kind === 'visit' || m.kind === 'balance' || m.kind === 'note' ? m.subject : `${m.tone ?? ''} reminder`}</span><span className="sub" style={{ display: 'block' }}>{m.period ? fmtPeriod(m.period) : ''} · sent {fmtTime(m.sentAt!)}</span></span>
                    <span className="row-act"><button className="btn small ghost" id={`msg-view-${m.id}`} onClick={() => { const r = m.kind === 'receipt' ? state.receipts.find((x) => x.id === m.receiptId) : undefined; if (r) setReceipt(r); else setViewing(m); }}><Icon name="paper" size={14} />View</button>{m.kind === 'receipt' && m.receiptId && <ResendReceipt receiptId={m.receiptId} />}<Stamp kind="sent">Sent</Stamp></span></li>
                ))}</ul>{msgsMore}</>
              )}
            </div>
          </section>
        </div>

        <aside>
          <div className="sheet">
            <h2 style={{ marginBottom: 12 }}>{people.length > 1 ? 'People on the lease' : 'Contact'}</h2>
            <ul className="people-list">{people.map((p, i) => (
              <li key={i}><Avatar name={p.name} size={36} /><span><strong>{p.name}</strong><span className="small soft">{p.email || 'No email'}</span><span className="small soft">{p.phone || 'No phone'}</span></span></li>
            ))}</ul>
            <div className="btn-row" style={{ marginTop: 12 }}><button className="btn small" onClick={() => setEditContact(true)}>{people.length > 1 ? 'Edit people' : 'Edit contact'}</button></div>
          </div>
          <PortalCard key={portalAsk} t={t} open={d === 'portal' || portalAsk > 0} />
          <InsuranceCard t={t} open={d === 'insurance'} />
          <div className="sheet">
            <div className="spread" style={{ marginBottom: 8 }}><h2>Lease</h2>{lease && <button className="btn small" id="td-edit-lease" onClick={() => setEditLease(true)}><Icon name="edit" size={14} />Edit lease details</button>}</div>
            {lease && (
              <div className="kv">
                {lease.room && <><div>Room</div><div>{lease.room}</div></>}
                <div>Start</div><div>{fmtDate(lease.start)}</div>
                {lease.end && <><div>Ended</div><div>{fmtDate(lease.end)}</div></>}
                <div>Paid by</div><div>{methodLabel(lease.paymentMethod)}</div>
                <div>Last month's rent</div><div>{(() => { const got = (state.income ?? []).find((i) => !i.voided && i.kind === 'deposit' && i.leaseId === lease.id); return got ? `${fmt(got.amount)} · received ${fmtDate(got.date)}` : lease.lmrDeposit ? `${fmt(lease.lmrDeposit)} · not received yet` : 'None'; })()}</div>
                <div>Utilities</div><div style={{ fontFamily: 'inherit' }}>{lease.utilities || '—'}</div>
                <div>Monthly charges</div><div id="td-charges">{lease.charges?.length ? lease.charges.map((c) => `${c.label} ${fmt(c.amount)}`).join(', ') : 'None'}</div>
                <div>Parking / pets</div><div>{lease.parking ? 'Yes' : 'No'} / {lease.pets ? 'Yes' : 'No'}</div>
                <div>Email notices</div><div>{t.emailConsent ? `Consented ${t.emailConsentDate ? fmtDate(t.emailConsentDate) : ''}` : 'Not consented'}</div>
              </div>
            )}

          </div>
          <div className="sheet">
            <h2 style={{ marginBottom: 8 }}>Reminders</h2>
            {t.remindersPaused ? (
              <><p className="small">Paused: <em>{t.remindersPaused}</em></p><button className="btn small" onClick={() => act.setPause(t.id)}><Icon name="play" size={14} />Resume reminders</button></>
            ) : (
              <><p className="small soft">{state.profile.reminderTone[0].toUpperCase() + state.profile.reminderTone.slice(1)} tone. Drafted the day after rent is due, again on day 3, and firm at the end of your {state.profile.graceDays}-day grace period.</p>
                <button className="btn small" onClick={() => setPause(true)}><Icon name="pause" size={14} />Pause for this tenant</button></>
            )}
          </div>
          {t.aliases.length > 0 && (
            <div className="sheet"><h2 style={{ marginBottom: 8 }}>Known payers</h2><p className="small soft">Deposits from these names match {t.names[0].split(' ')[0]} automatically:</p><p className="mono small">{t.aliases.join(', ')}</p></div>
          )}
        </aside>
      </div>

      {creditBill && lease && <ApplyCreditDrawer lease={lease} onClose={() => setCreditBill(false)} />}
      {editLease && lease && <LeaseDetailsDrawer lease={lease} onClose={() => setEditLease(false)} onResign={() => setLeaseForm(true)} />}
      {viewing && <ViewMessage m={viewing} onClose={() => setViewing(null)} />}
      {notify && lease && <NotifyDrawer lease={lease} kind={notify === 'choose' ? undefined : notify} onClose={() => setNotify(null)} />}

      {pay && lease && <MarkRentPaid leaseId={lease.id} onClose={() => setPay(false)} />}
      {correct && <PaymentForm correct={correct} onClose={() => setCorrect(null)} />}
      {receipt && (
        <Drawer title={`Receipt #${receipt.number}`} onClose={() => setReceipt(null)} wide
          footer={<>{receipt.status === 'draft' && <button className="btn ghost danger" onClick={() => { act.voidPayment(receipt.paymentId); setReceipt(null); }}>Undo this payment</button>}{!embedded && <button className="btn" onClick={() => window.print()}><Icon name="print" size={16} />Print or save PDF</button>}</>}>
          <ReceiptLetter receipt={receipt} />
          <p className="letter-foot">{receipt.status === 'sent' ? `Sent ${fmtDate(receipt.sentAt!.slice(0, 10))} at ${fmtTime(receipt.sentAt!)}` : receipt.status === 'draft' ? 'Draft — waiting for your approval in the tray' : 'Superseded by a corrected receipt'}</p>
        </Drawer>
      )}
      {statement && lease && (
        <Drawer title="Tenant ledger statement" onClose={() => setStatement(false)} wide footer={embedded ? undefined : <button className="btn primary" onClick={() => window.print()}><Icon name="print" size={16} />Print or save PDF</button>}>
          <div className="letter print-me" style={{ maxWidth: 'none' }}>
            <Letterhead state={state} />
            <div className="serif" style={{ fontSize: 'var(--t-20)' }}>Ledger statement — {t.names.join(' & ')}</div>
            <p className="tiny">{leasePlace(unit, lease)}, {prop?.address}, {prop?.city} · prepared {fmtDate(today)}</p>
            <table>
              <tbody>
                <tr><td><strong>Due date</strong></td><td><strong>Received</strong></td><td><strong>Amount</strong></td><td><strong>Balance</strong></td></tr>
                {lines.slice().reverse().map((l) => (
                  <tr key={l.period}><td>{fmtDate(l.due)} · {fmt(l.charge)}</td><td>{l.payments.map((p) => fmtDate(p.date)).join(', ') || '—'}</td><td>{l.paid ? fmt(l.paid) : '—'}</td><td>{fmt(l.balance)}</td></tr>
                ))}
              </tbody>
            </table>
            <p className="tiny">Due dates, payments and balances per month, as tribunals expect.</p>
          </div>
        </Drawer>
      )}
      {pause && <PauseDrawer onClose={() => setPause(false)} onSave={(r) => { act.setPause(t.id, r); setPause(false); }} />}
      {deleting && <DeleteTenantDrawer tenant={t} onClose={() => setDeleting(false)} onDeleted={() => nav(prop ? `/rent/property/${prop.id}` : '/rentals')} onEndInstead={lease && !lease.end ? () => { setDeleting(false); setEnd(true); } : undefined} />}
      {end && lease && (
        <EndLeaseDrawer lease={lease} onClose={() => setEnd(false)} />
      )}
      {editContact && <ContactDrawer onClose={() => setEditContact(false)} />}
      {late && lease && <LateRentDrawer lease={lease} onClose={() => setLate(false)} />}
      {forms && lease && <SituationPicker lease={lease} onClose={() => setForms(false)} />}
      {leaseForm && lease && <SituationPicker lease={lease} only="lease" onClose={() => setLeaseForm(false)} />}
      {inspect && lease && <SituationPicker lease={lease} only="inspection" onClose={() => setInspect(false)} />}
      {viewLease && lease && <LeaseView lease={lease} onClose={() => setViewLease(false)} />}
      {raise && lease && <RaiseRent lease={lease} onClose={() => setRaise(false)} />}
    </div>
  );

  function ContactDrawer({ onClose }: { onClose: () => void }) {
    const [ps, setPs] = useState<Person[]>(() => tenantPeople(t!).map((p) => ({ ...p })));
    const [consent, setConsent] = useState(t!.emailConsent);
    const set = (i: number, x: Partial<Person>) => setPs((all) => all.map((p, j) => (j === i ? { ...p, ...x } : p)));
    const email = ps[0]?.email.trim();
    const save = () => {
      act.saveTenant({ ...withPeople(t!, ps), emailConsent: consent && !!email, emailConsentDate: consent && !t!.emailConsent ? today : t!.emailConsentDate, noticeMethod: consent && email ? 'email' : 'hand' });
      onClose();
    };
    return (
      <Drawer title={ps.length > 1 ? 'People on the lease' : 'Contact details'} onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!hasLastName(ps[0]?.name ?? '') || ps.some((p) => !!p.name.trim() && !hasLastName(p.name))} onClick={save}>Save</button></>}>
        {ps.map((p, i) => (
          <fieldset key={i} className="person-fields">
            <legend>{ps.length > 1 ? `Person ${i + 1}` : 'Tenant'}{i > 0 && <button type="button" className="btn small ghost" onClick={() => setPs(ps.filter((_, j) => j !== i))} aria-label={`Remove person ${i + 1}`}><Icon name="close" size={14} />Remove</button>}</legend>
            <NameFields id={`cd-n${i}`} value={p.name} onChange={(name) => set(i, { name })} />
            <div className="grid2">
              <Field label="Email" htmlFor={`cd-e${i}`}><input id={`cd-e${i}`} className="input" type="email" value={p.email} onChange={(e) => set(i, { email: e.target.value })} /></Field>
              <Field label="Phone" htmlFor={`cd-p${i}`}><input id={`cd-p${i}`} className="input" type="tel" value={p.phone} onChange={(e) => set(i, { phone: e.target.value })} /></Field>
            </div>
          </fieldset>
        ))}
        <button className="btn small ghost" onClick={() => setPs([...ps, { name: '', email: '', phone: '' }])} style={{ marginBottom: 16 }}><Icon name="plus" size={14} />Add another person</button>
        <label className="check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span>{ps.length > 1 ? 'Everyone on the lease consents' : 'Consents'} to notices by email<span className="tiny soft" style={{ display: 'block' }}>Without consent, legal notices go on paper.</span></span></label>
      </Drawer>
    );
  }
}

function PauseDrawer({ onClose, onSave }: { onClose: () => void; onSave: (reason: string) => void }) {
  const [reason, setReason] = useState('Agreed payment arrangement');
  return (
    <Drawer title="Pause reminders" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!reason.trim()} onClick={() => onSave(reason)}>Pause</button></>}>
      <Field label="Why?" htmlFor="pz-r" hint="Saved on the tenant's file"><input id="pz-r" className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <p className="small soft">Rent is still tracked. Only reminders stop.</p>
    </Drawer>
  );
}

