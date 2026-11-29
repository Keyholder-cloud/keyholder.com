import { useMemo, useState } from 'react';
import type { Condition, Inspection, InspectionRoom, Lease, Notice } from '../data/types';
import { useStore } from '../data/store';
import { ApiError, serverMode } from '../data/api';
import * as sync from '../data/sync';
import { inspectionPdfUrl, photoSrc, savePhoto, sendInspection } from '../data/docs';
import { addDays, fmtDate } from '../lib/dates';
import { disputeDeadline, roomsFor } from '../lib/inspection';
import { formById } from '../lib/forms';
import { tenantPeople } from '../lib/people';
import { propertyOf } from '../lib/notices';
import { Drawer, Field, Seg, SlideToConfirm } from './ui';
import { Icon } from './Icon';

// The move-in or move-out inspection: who was there, each room's condition (with a note and photos for anything
// Fair or Damaged), then the report goes to the tenants and to the landlord. Tenants can say what they disagree
// with, through their own link, until the date shown (two weeks after the lease starts).

const CONDITIONS: Condition[] = ['Good', 'Fair', 'Damaged'];
export function InspectionWizard({ lease, formId, onClose }: { lease: Lease; formId: string; onClose: () => void }) {
  const { state, act, today } = useStore();
  const form = formById(formId)!;
  const tenant = state.tenants.find((t) => t.id === lease.tenantId)!;
  const unit = state.units.find((u) => u.id === lease.unitId)!;
  const prop = propertyOf(state, lease)!;
  const live = serverMode();
  const people = tenantPeople(tenant);
  const me = state.profile.name || 'Landlord';
  const outSoon = !!lease.end && today >= addDays(lease.end, -30);
  const [moveType, setMoveType] = useState<Inspection['moveType']>(outSoon ? 'Move-out' : 'Move-in');
  const [date, setDate] = useState(today);
  const [present, setPresent] = useState<string[]>([me, ...people.map((p) => p.name)]);
  const [others, setOthers] = useState('');
  const [rooms, setRooms] = useState<InspectionRoom[]>(() => roomsFor(unit.bedrooms ?? 1).map((name) => ({ name, condition: 'Good' })));
  const [newRoom, setNewRoom] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const setRoom = (i: number, x: Partial<InspectionRoom>) => setRooms((rs) => rs.map((r, j) => (j === i ? { ...r, ...x } : r)));
  const disputeBy = disputeDeadline(lease, moveType, date);
  const emails = people.map((p) => p.email).filter(Boolean);
  const allPresent = [...present, ...others.split(',').map((x) => x.trim()).filter(Boolean)];
  const problems = useMemo(() => {
    const p: string[] = [];
    if (!date) p.push('Add the date of the inspection.');
    if (!allPresent.length) p.push('Tick who was there.');
    for (const r of rooms) {
      if (r.condition === 'Good') continue;
      if ((r.note ?? '').trim().length < 3) p.push(`${r.name}: say what is ${r.condition === 'Fair' ? 'worn' : 'damaged'}.`);
      if (!r.photos?.length) p.push(`${r.name}: add at least one photo.`);
    }
    return p;
  }, [date, allPresent.length, rooms]); // eslint-disable-line react-hooks/exhaustive-deps

  const addPhotos = async (i: number, files: FileList | null) => {
    if (!files?.length) return;
    setBusy(rooms[i].name);
    try {
      const ids: string[] = [];
      for (const f of Array.from(files).slice(0, 6)) ids.push(await savePhoto(f, `${rooms[i].name} - ${f.name}`));
      setRooms((rs) => rs.map((r, j) => (j === i ? { ...r, photos: [...(r.photos ?? []), ...ids].slice(0, 8) } : r)));
    } catch (e) { act.say((e as Error).message); } finally { setBusy(null); }
  };

  const save = async () => {
    const inspection: Inspection = {
      moveType, date, present: allPresent, disputeBy,
      rooms: rooms.map((r) => (r.condition === 'Good' ? { name: r.name, condition: r.condition } : { ...r, note: r.note?.trim() })),
    };
    const id = act.saveInspection({ formId: form.id, kind: form.code, leaseId: lease.id, tenantId: tenant.id, inspection });
    onClose();
    if (!live) { act.say(`${moveType} inspection saved. On your live account the report goes to ${tenant.names.join(' & ')} and to you, with a link to disagree until ${fmtDate(disputeBy)}.`); return; }
    if (!emails.length) { act.say(`${moveType} inspection saved. Add ${tenant.names[0]}'s email to send them the report.`); return; }
    try {
      let r: Awaited<ReturnType<typeof sendInspection>> | null = null;
      for (let k = 0; !r; k++) {
        await new Promise((ok) => setTimeout(ok, k ? 800 : 50));
        await sync.flush();
        try { r = await sendInspection(id); } catch (e) { if (!(e instanceof ApiError && e.status === 404) || k >= 6) throw e; }
      }
      act.markInspectionSent(id, r.to);
      act.say(`Report emailed to ${r.to.join(', ')}, with a copy to you. They can disagree until ${fmtDate(disputeBy)}.`);
    } catch (e) { act.say(`Inspection saved, but the report was not emailed: ${(e as Error).message}`); }
  };

  return (
    <Drawer title={`${form.code === 'Report' ? 'Inspection' : form.code} · ${moveType} inspection`} onClose={onClose} wide>
      <p className="soft" style={{ marginTop: 0 }}>Unit {unit.label}, {prop.address} · {tenant.names.join(' & ')}. Walk through each room together and record what you see.</p>
      <div className="grid2">
        <Field label="Inspection"><Seg label="Inspection" value={moveType} onChange={setMoveType} options={[{ id: 'Move-in', label: 'Move-in' }, { id: 'Move-out', label: 'Move-out' }]} /></Field>
        <Field label="Date" htmlFor="in-date"><input id="in-date" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>

      <h3 className="in-h">1. Who is here</h3>
      <div className="in-present" id="in-present">
        {[me, ...people.map((p) => p.name)].map((n) => (
          <label key={n} className="check-row"><input type="checkbox" checked={present.includes(n)} onChange={(e) => setPresent((v) => (e.target.checked ? [...v, n] : v.filter((x) => x !== n)))} /><span>{n}{n === me ? ' (landlord)' : ''}</span></label>
        ))}
        <Field label="Someone else (optional)" htmlFor="in-others" hint="A property manager, a witness… separate names with commas."><input id="in-others" className="input" value={others} onChange={(e) => setOthers(e.target.value)} /></Field>
      </div>

      <h3 className="in-h">2. Room by room</h3>
      <ul className="in-rooms" id="in-rooms">{rooms.map((r, i) => (
        <li key={r.name} className={`in-room ${r.condition.toLowerCase()}`}>
          <div className="in-room-head">
            <strong>{r.name}</strong>
            <div className="in-cond" role="radiogroup" aria-label={`${r.name} condition`}>{CONDITIONS.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={r.condition === c} className={r.condition === c ? 'on' : ''} onClick={() => setRoom(i, { condition: c })}>{c}</button>
            ))}</div>
            <button type="button" className="btn ghost small in-remove" aria-label={`Remove ${r.name}`} title="Not in this unit" onClick={() => setRooms((rs) => rs.filter((_, j) => j !== i))}><Icon name="close" size={14} /></button>
          </div>
          {r.condition !== 'Good' && (
            <div className="in-detail">
              <textarea className="input" aria-label={`${r.name}: what is ${r.condition === 'Fair' ? 'worn' : 'damaged'}`} placeholder={r.condition === 'Fair' ? 'What is worn? e.g. light scuffs on the wall by the door' : 'What is damaged? e.g. crack in the sink, 5 cm'} value={r.note ?? ''} onChange={(e) => setRoom(i, { note: e.target.value })} />
              <div className="in-photos">
                {(r.photos ?? []).map((p) => (
                  <span key={p} className="in-thumb"><img src={photoSrc(p)} alt={`${r.name} photo`} /><button type="button" aria-label="Remove photo" onClick={() => setRoom(i, { photos: (r.photos ?? []).filter((x) => x !== p) })}><Icon name="close" size={12} /></button></span>
                ))}
                <label className="btn small in-add-photo"><Icon name="camera" size={14} />{busy === r.name ? 'Adding…' : r.photos?.length ? 'Add more' : 'Add photos'}
                  <input type="file" accept="image/*" capture="environment" multiple hidden aria-label={`Photos of ${r.name}`} onChange={(e) => { void addPhotos(i, e.target.files); e.target.value = ''; }} />
                </label>
              </div>
            </div>
          )}
        </li>
      ))}</ul>
      <div className="copy-row in-new-room">
        <input className="input" placeholder="Add a room or item (e.g. Balcony)" aria-label="Add a room" value={newRoom} onChange={(e) => setNewRoom(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && newRoom.trim()) { setRooms((rs) => [...rs, { name: newRoom.trim(), condition: 'Good' }]); setNewRoom(''); } }} />
        <button type="button" className="btn small" disabled={!newRoom.trim() || rooms.some((r) => r.name === newRoom.trim())} onClick={() => { setRooms((rs) => [...rs, { name: newRoom.trim(), condition: 'Good' }]); setNewRoom(''); }}><Icon name="plus" size={14} />Add</button>
      </div>

      <h3 className="in-h">3. Send the report</h3>
      <div className="letter in-summary" id="in-summary">
        <p style={{ margin: 0 }}>{rooms.filter((r) => r.condition !== 'Good').length ? `${rooms.filter((r) => r.condition !== 'Good').map((r) => `${r.name}: ${r.condition}`).join(' · ')}. Everything else is in good condition.` : `All ${rooms.length} rooms and items are in good condition.`}</p>
        <p className="small" style={{ margin: '8px 0 0' }} id="in-deadline"><Icon name="calendar" size={14} /> {tenant.names[0]} can say what they disagree with until <strong>{fmtDate(disputeBy)}</strong>{moveType === 'Move-in' ? ', two weeks after the lease starts' : ', two weeks after this inspection'}.</p>
        <p className="small soft" style={{ margin: '6px 0 0' }}>{emails.length ? `The report (PDF, with photos) goes to ${emails.join(', ')}, with a copy to you, and a link to disagree.` : `${tenant.names[0]} has no email: the report is saved here. Add their email to send it.`}</p>
      </div>
      {problems.length
        ? <ul className="checks" style={{ marginTop: 12 }}>{problems.map((p) => <li key={p} className="bad"><Icon name="alert" size={18} />{p}</li>)}</ul>
        : <div style={{ marginTop: 16 }}><SlideToConfirm label={emails.length ? 'Slide to save and send the report' : 'Slide to save the report'} onConfirm={() => void save()} /></div>}
    </Drawer>
  );
}

/** A tenant's inspection reports: condition, what they disagreed with, the deadline, and the PDF. */
export function InspectionReports({ notices }: { notices: Notice[] }) {
  const { today } = useStore();
  const live = serverMode();
  const list = notices.filter((n) => n.inspection).sort((a, b) => b.inspection!.date.localeCompare(a.inspection!.date));
  if (!list.length) return null;
  return (
    <section className="section" id="inspections">
      <h2 className="section-title">Inspections</h2>
      <div className="stack">{list.map((n) => {
        const i = n.inspection!;
        const bad = i.rooms.filter((r) => r.condition !== 'Good');
        const open = today <= i.disputeBy;
        return (
          <div key={n.id} className="sheet in-report">
            <div className="spread"><strong>{i.moveType} inspection · {fmtDate(i.date)}</strong>
              {live && <a className="btn small" href={inspectionPdfUrl(n.id)} target="_blank" rel="noopener"><Icon name="paper" size={14} />Report (PDF)</a>}</div>
            <p className="small" style={{ margin: '6px 0' }}>{bad.length ? bad.map((r) => `${r.name}: ${r.condition}${r.note ? ` (${r.note})` : ''}`).join(' · ') : 'Everything in good condition.'}</p>
            <p className="small soft" style={{ margin: 0 }}>Present: {i.present.join(', ')}. {i.sentAt ? `Sent ${fmtDate(i.sentAt.slice(0, 10))} to ${i.sentTo?.join(', ')}.` : 'Not emailed.'} {open ? `They can disagree until ${fmtDate(i.disputeBy)}.` : `The time to disagree ended ${fmtDate(i.disputeBy)}.`}</p>
            {!!i.disputes?.length && (
              <div className="callout warn in-disputes" style={{ marginTop: 8 }}><strong>They disagree with:</strong>
                <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{i.disputes.map((x) => <li key={x.id}><strong>{x.room}</strong>: {x.text} <span className="soft">({x.by}, {fmtDate(x.at.slice(0, 10))})</span></li>)}</ul>
              </div>
            )}
          </div>
        );
      })}</div>
    </section>
  );
}
