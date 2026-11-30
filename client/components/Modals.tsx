import { useEffect, useState } from 'react';
import { get, set, toast, useStore } from '../lib/store';
import { api } from '../lib/api';
import { navigate, savePrefs } from '../lib/net';
import { availableThemes, refreshTheme } from '../lib/themeState';
import { compact, countdown, credits, fx, timeAgo } from '../lib/format';
import { play } from '../lib/audio';
import { RoundDetails, ThankYou } from './Pages';
import { mascotImage, myCharacter } from '../character/images';
import { useNow } from './Shell';
import type { GiftBoxState } from '../../shared/types';

function Sheet({ children, onClose, className = '' }: { children: React.ReactNode; onClose: () => void; className?: string }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className={`modal ${className}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <button className="modal-x" onClick={onClose} aria-label="Close">×</button>
        {children}
      </div>
    </div>
  );
}

export function followLink(link: string) {
  set({ modal: null });
  if (link === '#/theme') return set({ modal: { type: 'themes' } });
  if (link === '#/thanks') return set({ modal: { type: 'thanks' } });
  location.hash = link;
}

function Confetti() {
  const pieces = Array.from({ length: 36 }, (_, i) => i);
  return (
    <div className="confetti" aria-hidden>
      {pieces.map((i) => (
        <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 9) * 0.05}s`, background: ['#ff4d6d', '#ffd166', '#22d3ee', '#7c5cff', '#2ee59d'][i % 5], transform: `rotate(${i * 23}deg)` }} />
      ))}
    </div>
  );
}

function GiftBoxArt({ shaking, opened }: { shaking: boolean; opened: boolean }) {
  return (
    <div className={`giftbox ${shaking ? 'shake' : ''} ${opened ? 'opened' : ''}`}>
      <div className="lid"><span className="bow" /></div>
      <div className="box" />
      <div className="ribbon" />
    </div>
  );
}

function Contents({ box }: { box: GiftBoxState }) {
  return (
    <div className="gift-contents">
      {box.contents.map((c) => (
        <button key={c.flag} className="gift-item" onClick={() => followLink(c.link)}>
          <b>{c.title}</b>
          <span>{c.text}</span>
          <em>Try it →</em>
        </button>
      ))}
    </div>
  );
}

function GiftModal({ boxKey }: { boxKey: string }) {
  const box = useStore((s) => s.features.boxes.find((b) => b.key === boxKey));
  const role = useStore((s) => s.user?.role);
  const [stage, setStage] = useState<'closed' | 'shaking' | 'open'>(box?.opened || role === 'developer' ? 'open' : 'closed');
  const now = useNow(1000);
  if (!box) return null;
  const open = async () => {
    setStage('shaking');
    play('gift');
    try {
      const [res] = await Promise.all([api('/api/gifts/' + box.key + '/open', { body: {} }), new Promise((r) => setTimeout(r, 900))]);
      set({ features: res.features });
      setStage('open');
      play('bigwin');
    } catch (e) {
      toast((e as Error).message, { kind: 'error' });
      setStage('closed');
    }
  };
  return (
    <Sheet onClose={() => set({ modal: null })} className="gift-modal">
      {stage === 'open' && <Confetti />}
      <p className="eyebrow">{box.day} gift box</p>
      <h3>{box.title}</h3>
      {!box.unlocked && role !== 'developer' ? (
        <>
          <GiftBoxArt shaking={false} opened={false} />
          <p className="center">Unlocks in <b>{countdown(box.unlockAt - now)}</b></p>
        </>
      ) : stage !== 'open' ? (
        <>
          <GiftBoxArt shaking={stage === 'shaking'} opened={false} />
          <button className="btn primary big" onClick={open} disabled={stage === 'shaking'}>Open the box</button>
        </>
      ) : (
        <Contents box={box} />
      )}
    </Sheet>
  );
}

/** The very first thing Cory sees: a wrapped gift. */
export function IntroGift() {
  const role = useStore((s) => s.user?.role);
  const fri = useStore((s) => s.features.boxes.find((b) => b.key === 'fri'));
  const config = useStore((s) => s.config);
  const [stage, setStage] = useState<'closed' | 'shaking' | 'open'>('closed');
  const now = useNow(1000);
  if (role !== 'client' || !fri || (fri.opened && stage !== 'open')) return null;

  const open = async () => {
    setStage('shaking');
    play('gift');
    try {
      const [res] = await Promise.all([api('/api/gifts/fri/open', { body: {} }), new Promise((r) => setTimeout(r, 1000))]);
      setStage('open');
      play('bigwin');
      setTimeout(() => set({ features: res.features }), 50);
    } catch (e) {
      toast((e as Error).message, { kind: 'error' });
      setStage('closed');
    }
  };

  return (
    <div className="intro">
      {stage === 'open' && <Confetti />}
      <div className="intro-card">
        <p className="eyebrow">A Black Friday gift for {config?.clientName}</p>
        {!fri.unlocked ? (
          <>
            <GiftBoxArt shaking={false} opened={false} />
            <h2>Almost time…</h2>
            <p>This box unlocks on Black Friday. Come back in <b>{countdown(fri.unlockAt - now)}</b>.</p>
          </>
        ) : stage !== 'open' ? (
          <>
            <GiftBoxArt shaking={stage === 'shaking'} opened={false} />
            <h2>From {config?.devName}, with a crash game inside</h2>
            <p>Four boxes, one a day, Black Friday to Cyber Monday. This is the first.</p>
            <button className="btn primary big" onClick={open} disabled={stage === 'shaking'}>🎁 Open your gift</button>
          </>
        ) : (
          <>
            <img className="intro-mascot" src={mascotImage(myCharacter(), 'starstruck').src} alt="" />
            <h2>Welcome to {config?.brandName}!</h2>
            <ul className="intro-tips">
              <li><b>1.</b> Place a bet while the countdown runs. It's demo credits only, never real money.</li>
              <li><b>2.</b> Watch the multiplier climb, then <b>cash out</b> before your pilot flies away.</li>
              <li><b>3.</b> Make the mascot yours in the <b>Character Studio</b>, and message {config?.devName} any time from the 💬 chat.</li>
            </ul>
            <div className="row center">
              <button className="btn primary big" onClick={() => { set({ features: get().features }); navigate('play'); setStage('closed'); }}>Let's fly ✈</button>
              <button className="btn big" onClick={() => { navigate('studio'); setStage('closed'); }}>Design my mascot</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function WhatsNew() {
  const entries = useStore((s) => s.changelog);
  const config = useStore((s) => s.config);
  useEffect(() => {
    const unseen = entries.filter((e) => !e.seen).map((e) => e.id);
    if (unseen.length) {
      api('/api/changelog/seen', { body: { ids: unseen } }).catch(() => {});
      const t = setTimeout(() => set({ changelog: get().changelog.map((e) => ({ ...e, seen: true })) }), 1500);
      return () => clearTimeout(t);
    }
  }, []);
  return (
    <Sheet onClose={() => set({ modal: null })}>
      <h3>✨ What's new</h3>
      <p className="hint">Changes {config?.devName} has shipped for you. Ask for more in the chat.</p>
      <ol className="changelog">
        {entries.map((e) => (
          <li key={e.id} className={e.seen ? '' : 'new'}>
            <div><b>{e.title}</b>{!e.seen && <span className="pill">new</span>}</div>
            {e.body && <p>{e.body}</p>}
            <small>v{e.version} · {timeAgo(e.createdAt)}</small>
          </li>
        ))}
        {!entries.length && <li><p>Nothing yet. Updates from {config?.devName} will appear here.</p></li>}
      </ol>
    </Sheet>
  );
}

function Welcome() {
  const w = useStore((s) => s.welcome);
  const name = useStore((s) => s.config?.clientName);
  if (!w) return null;
  const close = () => {
    set({ modal: null, welcome: null });
    api('/api/welcome/seen', { body: {} }).catch(() => {});
  };
  return (
    <Sheet onClose={close} className="welcome">
      <img className="welcome-mascot" src={mascotImage(myCharacter(), 'excited').src} alt="" />
      <h3>Welcome back, {name}!</h3>
      <p className="hint">Since your last visit {timeAgo(w.since)}:</p>
      <div className="kpis inner">
        <div className="kpi"><small>Rounds flown</small><b>{w.rounds.toLocaleString()}</b></div>
        {w.ggr !== null && <div className="kpi"><small>Your casino earned</small><b className="pos">{compact(w.ggr)}</b></div>}
        {w.highest && <div className="kpi"><small>Highest flight</small><b>{fx(w.highest.x100)}</b><span>{w.highest.name}{w.highest.kind === 'bot' ? ' (bot)' : ''}</span></div>}
        {w.biggest && <div className="kpi"><small>Biggest win</small><b>{credits(w.biggest.payout)}</b><span>{w.biggest.name}{w.biggest.kind === 'bot' ? ' (bot)' : ''}</span></div>}
      </div>
      {w.updates.length > 0 && (
        <div className="welcome-updates">
          <b>New since then:</b>
          <ul>{w.updates.map((u) => <li key={u}>✨ {u}</li>)}</ul>
        </div>
      )}
      <button className="btn primary big" onClick={close}>Back to the game</button>
    </Sheet>
  );
}

function Themes() {
  const current = useStore((s) => s.prefs.theme ?? 'midnight');
  const flags = useStore((s) => s.features.flags);
  const brand = useStore((s) => s.brand);
  void flags;
  void brand;
  const list = availableThemes();
  return (
    <Sheet onClose={() => set({ modal: null })}>
      <h3>Theme</h3>
      <div className="theme-list">
        {list.map((t) => (
          <button key={t.id} className={current === t.id ? 'on' : ''} onClick={() => { savePrefs({ theme: t.id }); refreshTheme(); }}>
            <span className="theme-sw" style={{ background: t.vars.bg }}>
              <i style={{ background: t.vars.primary }} />
              <i style={{ background: t.vars.accent }} />
              <i style={{ background: t.vars.surface2 }} />
            </span>
            {t.name}
          </button>
        ))}
      </div>
      <p className="hint">More themes arrive in your gift boxes. Upload a logo in the Character Studio to get a theme in your own brand colours.</p>
    </Sheet>
  );
}

function Reality({ minutes, net }: { minutes: number; net: number }) {
  return (
    <Sheet onClose={() => set({ modal: null })}>
      <h3>⏱ Quick check-in</h3>
      <p>You've been playing for <b>{minutes} minutes</b>. Session result: <b className={net >= 0 ? 'pos' : 'neg'}>{net >= 0 ? '+' : ''}{credits(net)}</b> demo credits.</p>
      <p className="hint">Real-money versions of this game should include reality checks like this one. It's a small detail that regulators look for.</p>
      <div className="row">
        <button className="btn primary" onClick={() => set({ modal: null })}>Keep playing</button>
        <button className="btn" onClick={() => { set({ modal: null }); navigate('casino'); }}>Take a break</button>
      </div>
    </Sheet>
  );
}

export function ModalHost() {
  const modal = useStore((s) => s.modal);
  if (!modal) return null;
  const close = () => set({ modal: null });
  switch (modal.type) {
    case 'round':
      return <Sheet onClose={close}><h3>Round details</h3><RoundDetails roundId={modal.roundId} roomId={modal.roomId} /></Sheet>;
    case 'whatsnew':
      return <WhatsNew />;
    case 'welcome':
      return <Welcome />;
    case 'gift':
      return <GiftModal boxKey={modal.key} />;
    case 'themes':
      return <Themes />;
    case 'thanks':
      return <Sheet onClose={close} className="thanks-modal"><ThankYou /></Sheet>;
    case 'reality':
      return <Reality minutes={modal.minutes} net={modal.net} />;
  }
}
