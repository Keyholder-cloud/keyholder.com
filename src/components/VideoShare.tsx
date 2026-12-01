import { useState } from 'react';
import { Icon } from './Icon';

/** The product video's own page, for sharing on its own. */
export const WATCH_URL = 'https://keyholder.cloud/watch';
const watchUrl = () => (typeof window !== 'undefined' && /^https?:\/\/(localhost|127\.)/.test(window.location.origin) ? `${window.location.origin}/watch` : WATCH_URL);

/** Share: the phone or computer's share sheet; where there is none, the link is copied. */
export function VideoShare({ className = 'btn' }: { className?: string }) {
  const [done, setDone] = useState('');
  const share = async () => {
    const url = watchUrl();
    const data = { title: 'Keyholder, in under two minutes', text: 'See how Keyholder helps Canadian landlords with rent, receipts, leases, forms and taxes:', url };
    if (navigator.share && (!navigator.canShare || navigator.canShare(data))) { try { await navigator.share(data); } catch { /* closed */ } return; }
    await navigator.clipboard?.writeText(url).catch(() => undefined);
    setDone('Link copied'); setTimeout(() => setDone(''), 2500);
  };
  return <button type="button" className={className} id="video-share" onClick={() => void share()}><Icon name="share" size={16} />{done || 'Share video'}</button>;
}
