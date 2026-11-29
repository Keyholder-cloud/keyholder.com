import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useStore } from '../data/store';
import { allActions, searchActions } from '../lib/actions';
import { Icon } from './Icon';

/** Computers: the same search as More on phones, always at the top of the side menu. Results drop down beside it;
 *  Enter opens the first, Esc clears, and / or Ctrl+K jumps here from anywhere. */
export function RailSearch() {
  const { state, today } = useStore();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const box = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const actions = useMemo(() => allActions(state, today), [state, today]);
  const found = useMemo(() => searchActions(actions, q, 10), [actions, q]);
  useEffect(() => setAt(0), [q]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable;
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing && !document.querySelector('.drawer'))) { e.preventDefault(); box.current?.focus(); }
    };
    // A click anywhere else closes the results.
    const onDown = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setQ(''); };
    document.addEventListener('keydown', onKey); document.addEventListener('mousedown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown); };
  }, []);
  const go = (to: string) => { setQ(''); box.current?.blur(); navigate(to); };
  const open = !!q.trim();
  return (
    <div className="rail-search" ref={wrap}>
      <label className="action-search"><Icon name="search" size={20} />
        <input ref={box} id="rail-search" type="search" className="input" placeholder="Search" value={q} autoComplete="off"
          aria-label="Search for something to do" aria-expanded={open} aria-controls="rail-results" role="combobox"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') { setQ(''); return; }
            if (e.key === 'ArrowDown') { e.preventDefault(); setAt((i) => Math.min(i + 1, found.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(i - 1, 0)); }
            if (e.key === 'Enter' && found[at]) { e.preventDefault(); go(found[at].to); }
          }} />
        {q && <button type="button" className="as-clear" aria-label="Clear" onClick={() => setQ('')}><Icon name="close" size={16} /></button>}
      </label>
      {open && (
        <div className="rail-results more-list" id="rail-results" role="listbox">
          {found.length ? found.map((x, i) => (
            <Link key={x.to + x.label} to={x.to} role="option" aria-selected={i === at} className={`more-item${i === at ? ' on' : ''}`}
              onMouseEnter={() => setAt(i)} onClick={(e) => { e.preventDefault(); go(x.to); }}>
              <Icon name={x.icon} size={20} /><span><strong>{x.label}</strong>{x.sub && <span>{x.sub}</span>}</span><Icon name="next" />
            </Link>
          )) : <p className="soft" id="rail-none">Nothing matches "{q.trim()}". Try rent, lease, unit or receipt.</p>}
        </div>
      )}
    </div>
  );
}
