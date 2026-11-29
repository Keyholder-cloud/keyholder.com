import { useEffect, useRef, useState } from 'react';
import { shrinkPhoto } from '../data/docs';
import { Icon } from './Icon';

// A signature three ways: type your name (shown in a handwriting style), draw it with a finger or mouse, or upload
// a picture of it. The result is a picture (PNG, or JPEG for an uploaded photo) placed in the lease's signature box.

export type Sig = { how: 'type' | 'draw' | 'upload'; dataUrl: string };
const FONT = '"Caveat", "Segoe Script", "Bradley Hand", cursive';

/** The typed name drawn as a picture, in the handwriting font. */
async function typed(name: string): Promise<string> {
  try { await document.fonts?.load(`600 64px ${FONT}`); } catch { /* the fallback font is fine */ }
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  g.font = `600 64px ${FONT}`;
  const w = Math.ceil(g.measureText(name).width) + 24;
  c.width = Math.max(120, Math.min(1400, w)); c.height = 96;
  g.font = `600 64px ${FONT}`; g.fillStyle = '#111827'; g.textBaseline = 'middle';
  g.fillText(name, 12, 50);
  return c.toDataURL('image/png');
}

export function SignaturePad({ name, onChange, id = 'sig' }: { name: string; onChange: (s: Sig | null) => void; id?: string }) {
  const [how, setHow] = useState<Sig['how']>('type');
  const [text, setText] = useState(name);
  const [drawn, setDrawn] = useState(false);
  const [upload, setUpload] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);

  // Typed: redraw as the name changes.
  useEffect(() => {
    if (how !== 'type') return;
    let live = true;
    if (text.trim().length < 2) { onChange(null); return; }
    void typed(text.trim()).then((d) => { if (live) onChange({ how: 'type', dataUrl: d }); });
    return () => { live = false; };
  }, [how, text]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (how === 'draw') onChange(drawn && canvas.current ? { how: 'draw', dataUrl: canvas.current.toDataURL('image/png') } : null); if (how === 'upload') onChange(upload ? { how: 'upload', dataUrl: upload } : null); }, [how]); // eslint-disable-line react-hooks/exhaustive-deps

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => { const r = e.currentTarget.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * e.currentTarget.width, y: ((e.clientY - r.top) / r.height) * e.currentTarget.height }; };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => { e.currentTarget.setPointerCapture(e.pointerId); last.current = pos(e); };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!last.current) return;
    const g = e.currentTarget.getContext('2d')!; const p = pos(e);
    g.strokeStyle = '#111827'; g.lineWidth = 3.2; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(last.current.x, last.current.y); g.lineTo(p.x, p.y); g.stroke();
    last.current = p;
    if (!drawn) setDrawn(true);
  };
  const up = () => { if (!last.current) return; last.current = null; if (canvas.current) onChange({ how: 'draw', dataUrl: canvas.current.toDataURL('image/png') }); };
  const clear = () => { const c = canvas.current; c?.getContext('2d')!.clearRect(0, 0, c.width, c.height); setDrawn(false); onChange(null); };

  return (
    <div className="sig-pad" id={id}>
      <div className="in-cond sig-how" role="radiogroup" aria-label="How to sign">{(['type', 'draw', 'upload'] as const).map((h) => (
        <button key={h} type="button" role="radio" aria-checked={how === h} className={how === h ? 'on' : ''} onClick={() => setHow(h)}>{({ type: 'Type', draw: 'Draw', upload: 'Upload' })[h]}</button>
      ))}</div>
      {how === 'type' && (
        <>
          <input className="input" id={`${id}-name`} aria-label="Type your full name" value={text} onChange={(e) => setText(e.target.value)} autoComplete="name" />
          <div className="sig-preview" aria-hidden><span style={{ fontFamily: FONT }}>{text || ' '}</span></div>
        </>
      )}
      {how === 'draw' && (
        <>
          <canvas ref={canvas} id={`${id}-canvas`} className="sig-canvas" width={700} height={200} aria-label="Draw your signature here" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
          <div className="spread"><span className="tiny soft">Sign with your finger or mouse.</span><button type="button" className="btn ghost small" onClick={clear}>Clear</button></div>
        </>
      )}
      {how === 'upload' && (
        <>
          {upload && <div className="sig-preview"><img src={upload} alt="Your signature" /></div>}
          <label className="btn small"><Icon name="camera" size={14} />{upload ? 'Choose another picture' : 'Choose a picture of your signature'}
            <input type="file" accept="image/*" hidden aria-label="Picture of your signature" onChange={async (e) => {
              const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
              try { setErr(''); const d = await shrinkPhoto(f, 900, 0.9); setUpload(d); onChange({ how: 'upload', dataUrl: d }); } catch (x) { setErr((x as Error).message); }
            }} />
          </label>
          <p className="tiny soft">Sign on white paper and take a clear photo of it.</p>
        </>
      )}
      {err && <p className="small urgent">{err}</p>}
    </div>
  );
}
