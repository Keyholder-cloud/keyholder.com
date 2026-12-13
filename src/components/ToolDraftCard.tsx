import { useState } from 'react';
import { useStore } from '../data/store';
import { Icon } from './Icon';
import { PropertyForm } from './forms';
import { clearToolDraft, draftLine, loadToolDraft } from '../lib/toolDraft';

/** On Home: the property saved from a website calculator, ready to add with its numbers filled in. */
export function ToolDraftCard() {
  const { state } = useStore();
  const [draft, setDraft] = useState(loadToolDraft);
  const [open, setOpen] = useState(false);
  if (!draft || state.profile.sample) return null;
  return (
    <>
    <div className="sheet two-step-nudge" id="tool-draft">
      <span className="tile-ic lilac" aria-hidden><Icon name="home" size={18} /></span>
      <div><strong>Add the property from your calculator</strong><span className="small soft">{draftLine(draft)}. The numbers are filled in: add a name and the address.</span></div>
      <div className="btn-row">
        <button className="btn primary" onClick={() => setOpen(true)}>Add property</button>
        <button className="btn ghost" onClick={() => { clearToolDraft(); setDraft(null); }}>Not now</button>
      </div>
    </div>
    {open && <PropertyForm draft={draft} onClose={() => { setOpen(false); setDraft(loadToolDraft()); }} />}
    </>
  );
}
