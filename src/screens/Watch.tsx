import { useEffect } from 'react';
import { sitePageView, watchVideo } from '../lib/analytics';
import { Brand } from '../components/Brand';
import { Icon } from '../components/Icon';
import { VideoShare } from '../components/VideoShare';

// The product video on its own page (keyholder.cloud/watch), for sharing: the video, Share, and a way to start.

export const isWatchPage = () => typeof window !== 'undefined' && /^\/watch\/?$/.test(window.location.pathname);

export function WatchPage() {
  useEffect(() => { document.title = 'Keyholder, in under two minutes'; sitePageView('/watch'); }, []);
  return (
    <div className="watch-page">
      <header className="watch-top"><a href="/" aria-label="Keyholder home"><Brand size={28} /></a><a className="btn primary" href="/#/start">Start free</a></header>
      <main className="watch-main">
        <p className="lp-kicker">See it in action</p>
        <h1>Keyholder, in under two minutes.</h1>
        <p className="watch-lede">A real walk through the app: finding a tenant, the lease, rent and receipts, expenses and your bank, official forms and taxes.</p>
        <div className="lp-video-frame">
          <video ref={(v) => watchVideo(v, 'why-keyholder')} controls preload="metadata" playsInline poster="/video/why-keyholder.jpg" width={1920} height={1080} aria-label="Keyholder, in under two minutes (1:55)">
            <source src="/video/why-keyholder.mp4" type="video/mp4" />
            <track kind="captions" src="/video/why-keyholder.vtt" srcLang="en" label="English" />
          </video>
        </div>
        <div className="watch-actions">
          <VideoShare />
          <a className="btn primary" href="/#/start"><Icon name="next" size={16} />Start free</a>
        </div>
        <p className="watch-note">For Canadian landlords · No credit card required · <a href="/">Learn more about Keyholder</a></p>
      </main>
    </div>
  );
}
