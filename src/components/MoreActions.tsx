import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * ⋯ beside a page's one main button: the page's other actions in a small panel. The buttons stay mounted while the
 * panel is closed, so a drawer one of them opened stays open (drawers render at page level).
 */
export function MoreActions({ id, label = 'More actions', children }: { id: string; label?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className="more-actions" ref={ref}>
      <button type="button" className="btn dots more-actions-btn" id={id} aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((x) => !x)}>⋯</button>
      {/* A click on an action inside closes the panel (its drawer opens at page level). */}
      <div className="more-actions-panel" role="menu" hidden={!open} onClick={(e) => { if ((e.target as HTMLElement).closest('button')) setOpen(false); }}>{children}</div>
    </div>
  );
}
