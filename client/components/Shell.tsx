import { useEffect, useRef, useState } from 'react';
import { dismissToast, get, set, toast, useFlag, useStore } from '../lib/store';
import { navigate, openChat, savePrefs, switchRoom } from '../lib/net';
import { api } from '../lib/api';
import { credits, countdown } from '../lib/format';
import { initAudio, play, setAudio } from '../lib/audio';

function useClickOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    setTimeout(() => document.addEventListener('click', h));
    return () => document.removeEventListener('click', h);
  }, [open, close]);
  return ref;
}

export function useNow(interval = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(t);
  }, [interval]);
  return now;
}

// ───────────────────────── brand ─────────────────────────

export function BrandMark() {
  const brand = useStore((s) => s.brand);
  const name = useStore((s) => s.config?.brandName ?? 'LIFTOFF');
  const taps = useRef<number[]>([]);
  const onTap = () => {
    const now = Date.now();
    taps.current = [...taps.current.filter((t) => now - t < 2500), now];
    if (taps.current.length >= 5) {
      taps.current = [];
      if (!get().prefs.golden) {
        savePrefs({ golden: true });
        play('bigwin');
        toast('✨ Golden Ticket! A golden skin is waiting in the Character Studio.', { kind: 'gift', ttl: 6000, action: { label: 'Open Studio', run: () => navigate('studio') } });
      } else toast('✨ You already found the golden skin.', { ttl: 2500 });
    }
  };
  return (
    <button className="brand" onClick={onTap} aria-label={name}>
      {brand?.logo ? <img src={brand.logo} alt="" /> : <span className="brand-icon">✈</span>}
      <span className="brand-name">{name}</span>
    </button>
  );
}

// ───────────────────────── gift tray ─────────────────────────

export function GiftTray() {
  const boxes = useStore((s) => s.features.boxes);
  const role = useStore((s) => s.user?.role);
  const [open, setOpen] = useState(false);
  const ref = useClickOutside(open, () => setOpen(false));
  const now = useNow(open ? 1000 : 30000);
  const ready = boxes.filter((b) => b.unlocked && !b.opened).length;
  return (
    <div className="gift-tray" ref={ref}>
      <button className={`icon-btn gift-btn ${ready && role === 'client' ? 'pulse' : ''}`} onClick={() => setOpen(!open)} aria-label="Gift boxes">
        🎁{ready > 0 && role === 'client' && <span className="dot">{ready}</span>}
      </button>
      {open && (
        <div className="dropdown gifts">
          <h4>Your weekend gift boxes</h4>
          {boxes.map((b) => (
            <div key={b.key} className={`gift-row ${b.opened ? 'opened' : b.unlocked ? 'ready' : 'locked'}`}>
              <div className="gift-ico">{b.opened ? '📦' : b.unlocked ? '🎁' : '🔒'}</div>
              <div className="gift-info">
                <b>{b.day} · {b.title}</b>
                {b.opened ? (
                  <span>{b.contents.map((c) => c.title).join(' · ')}</span>
                ) : b.unlocked ? (
                  <span>Ready to open!</span>
                ) : (
                  <span>Opens in {countdown(b.unlockAt - now)}</span>
                )}
              </div>
              {b.unlocked && !b.opened && role === 'client' && (
                <button className="btn small primary" onClick={() => { setOpen(false); set({ modal: { type: 'gift', key: b.key } }); }}>Open</button>
              )}
              {b.opened && (
                <button className="btn small ghost" onClick={() => { setOpen(false); set({ modal: { type: 'gift', key: b.key } }); }}>View</button>
              )}
            </div>
          ))}
          {role === 'developer' && <p className="hint">You see everything as the developer. Cory's boxes unlock on schedule.</p>}
        </div>
      )}
    </div>
  );
}

// ───────────────────────── balance ─────────────────────────

function Balance() {
  const balance = useStore((s) => s.balance);
  const start = useStore((s) => s.config?.startingBalance ?? 1000000);
  const [open, setOpen] = useState(false);
  const ref = useClickOutside(open, () => setOpen(false));
  const low = balance < start * 0.1;
  return (
    <div className="balance-wrap" ref={ref}>
      <button className={`balance ${low ? 'low' : ''}`} onClick={() => setOpen(!open)} data-feedback-id="balance">
        <span className="coin">◎</span>
        <b>{credits(balance)}</b>
        <em>DEMO</em>
      </button>
      {open && (
        <div className="dropdown balance-menu">
          <p><b>Demo credits · no real money.</b> Credits can't be bought, sold or withdrawn.</p>
          {low ? (
            <button className="btn primary" onClick={async () => {
              try {
                await api('/api/refill', { body: {} });
                toast('Demo credits refilled', { kind: 'success' });
                setOpen(false);
              } catch (e) {
                toast((e as Error).message, { kind: 'error' });
              }
            }}>Refill demo credits</button>
          ) : (
            <p className="hint">A refill appears here if your balance runs low.</p>
          )}
        </div>
      )}
    </div>
  );
}

// ───────────────────────── menu ─────────────────────────

function Menu() {
  const [open, setOpen] = useState(false);
  const ref = useClickOutside(open, () => setOpen(false));
  const role = useStore((s) => s.user?.role);
  const unseen = useStore((s) => s.changelog.filter((c) => !c.seen).length);
  const prefs = useStore((s) => s.prefs);
  const casino = useFlag('casino');
  const report = useFlag('report');
  const thanks = useFlag('thankyou');
  const cup = useFlag('cup');
  const studio = useFlag('studio');
  const go = (fn: () => void) => () => { setOpen(false); fn(); };
  return (
    <div className="menu" ref={ref}>
      <button className="icon-btn" onClick={() => setOpen(!open)} aria-label="Menu">
        ☰{unseen > 0 && <span className="dot">{unseen}</span>}
      </button>
      {open && (
        <div className="dropdown menu-list">
          {studio && <button onClick={go(() => navigate('studio'))}>🎨 Character Studio</button>}
          {casino && <button onClick={go(() => navigate('casino'))}>📊 Your Casino</button>}
          {cup && <button onClick={go(() => navigate('cup'))}>🏆 Weekend Cup</button>}
          {report && <button onClick={go(() => navigate('report'))}>📈 Weekend report</button>}
          {thanks && <button onClick={go(() => set({ modal: { type: 'thanks' } }))}>💌 Thank-you card</button>}
          <button onClick={go(() => set({ modal: { type: 'whatsnew' } }))}>✨ What's new {unseen > 0 && <span className="pill">{unseen}</span>}</button>
          <button onClick={go(() => set({ modal: { type: 'themes' } }))}>🎨 Theme</button>
          <button onClick={go(() => navigate('fair'))}>🔐 Provably fair</button>
          {role === 'developer' && <button onClick={go(() => navigate('dev'))}>🛠 Developer panel</button>}
          <div className="menu-sep" />
          <label className="menu-toggle">
            <span>Sound volume</span>
            <input type="range" min={0} max={1} step={0.05} value={prefs.volume ?? 0.6} onChange={(e) => { const v = Number(e.target.value); setAudio(v, !!prefs.muted); savePrefs({ volume: v }); }} />
          </label>
          <label className="menu-toggle">
            <span>Reduce motion</span>
            <input type="checkbox" checked={!!prefs.reduceMotion} onChange={(e) => savePrefs({ reduceMotion: e.target.checked })} />
          </label>
          {'Notification' in window && Notification.permission === 'default' && (
            <button onClick={go(() => void Notification.requestPermission())}>🔔 Enable message notifications</button>
          )}
          <p className="hint">Shortcuts: Space = bet/cash out panel 1 · Shift+Space = panel 2{useFlag('xray') ? ' · X = X-ray' : ''}</p>
        </div>
      )}
    </div>
  );
}

// ───────────────────────── top bar ─────────────────────────

export function TopBar() {
  const roomId = useStore((s) => s.roomId);
  const turbo = useFlag('turbo');
  const xrayFlag = useFlag('xray');
  const xray = useStore((s) => s.xray);
  const muted = useStore((s) => !!s.prefs.muted);
  const chatOpen = useStore((s) => s.chatOpen);
  const unread = useStore((s) => s.chat.unread);
  const other = useStore((s) => s.other);
  const screen = useStore((s) => s.screen);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (/INPUT|TEXTAREA|SELECT/.test(t.tagName)) return;
      if (e.key.toLowerCase() === 'x' && xrayFlag) {
        const next = !get().xray;
        set({ xray: next });
        savePrefs({ xray: next });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [xrayFlag]);

  return (
    <header className="topbar">
      <BrandMark />
      {turbo && (
        <nav className="room-tabs desktop-only" aria-label="Rooms">
          <button className={roomId === 'main' && screen === 'play' ? 'on' : ''} onClick={() => { switchRoom('main'); navigate('play'); }}>Classic</button>
          <button className={roomId === 'turbo' && screen === 'play' ? 'on' : ''} onClick={() => { switchRoom('turbo'); navigate('play'); }}>⚡ Turbo</button>
        </nav>
      )}
      <div className="spacer" />
      <Balance />
      <GiftTray />
      {xrayFlag && (
        <button className={`icon-btn desktop-only ${xray ? 'on' : ''}`} onClick={() => { set({ xray: !xray }); savePrefs({ xray: !xray }); }} aria-label="X-ray mode" title="X-ray mode (X)">
          🩻
        </button>
      )}
      <button className="icon-btn desktop-only" onClick={() => { initAudio(); const m = !muted; setAudio(get().prefs.volume ?? 0.6, m); savePrefs({ muted: m }); }} aria-label={muted ? 'Unmute' : 'Mute'}>
        {muted ? '🔇' : '🔊'}
      </button>
      <button className={`icon-btn chat-toggle desktop-only ${chatOpen ? 'on' : ''}`} onClick={() => { if (chatOpen) { set({ chatOpen: false }); savePrefs({ chatOpen: false }); } else openChat(); }} aria-label="Chat">
        💬{unread > 0 && <span className="dot">{unread}</span>}
        <i className={`presence ${other?.online ? 'online' : ''}`} />
      </button>
      <Menu />
    </header>
  );
}

// ───────────────────────── mobile nav ─────────────────────────

export function BottomNav() {
  const screen = useStore((s) => s.screen);
  const unread = useStore((s) => s.chat.unread);
  const studio = useFlag('studio');
  const casino = useFlag('casino');
  const items: [string, string, string][] = [
    ['play', '🚀', 'Play'],
    ['bets', '📋', 'Bets'],
    ['chat', '💬', 'Chat'],
    ...(studio ? [['studio', '🎨', 'Studio'] as [string, string, string]] : []),
    ...(casino ? [['casino', '📊', 'Casino'] as [string, string, string]] : []),
    ['more', '☰', 'More'],
  ];
  return (
    <nav className="bottom-nav">
      {items.map(([id, icon, label]) => (
        <button key={id} className={screen === id ? 'on' : ''} onClick={() => navigate(id)}>
          <span>{icon}{id === 'chat' && unread > 0 && <i className="dot">{unread}</i>}</span>
          <small>{label}</small>
        </button>
      ))}
    </nav>
  );
}

export function MoreScreen() {
  const role = useStore((s) => s.user?.role);
  const unseen = useStore((s) => s.changelog.filter((c) => !c.seen).length);
  const flags = useStore((s) => s.features.flags);
  const prefs = useStore((s) => s.prefs);
  const items: [string, string, () => void, boolean][] = [
    ['🏆', 'Weekend Cup', () => navigate('cup'), flags.includes('cup')],
    ['📈', 'Weekend report', () => navigate('report'), flags.includes('report')],
    ['💌', 'Thank-you card', () => set({ modal: { type: 'thanks' } }), flags.includes('thankyou')],
    ['✨', `What's new${unseen ? ` (${unseen})` : ''}`, () => set({ modal: { type: 'whatsnew' } }), true],
    ['🎨', 'Theme', () => set({ modal: { type: 'themes' } }), true],
    ['🔐', 'Provably fair', () => navigate('fair'), true],
    ['🩻', prefs.xray ? 'X-ray mode: on' : 'X-ray mode: off', () => { const n = !get().xray; set({ xray: n }); savePrefs({ xray: n }); navigate('play'); }, flags.includes('xray')],
    ['🛠', 'Developer panel', () => navigate('dev'), role === 'developer'],
  ];
  return (
    <div className="page more">
      <h2>More</h2>
      <div className="more-list">
        {items.filter((i) => i[3]).map(([icon, label, run]) => (
          <button key={label} onClick={run}><span>{icon}</span>{label}</button>
        ))}
      </div>
      <label className="menu-toggle card">
        <span>Sound</span>
        <input type="checkbox" checked={!prefs.muted} onChange={(e) => { initAudio(); setAudio(prefs.volume ?? 0.6, !e.target.checked); savePrefs({ muted: !e.target.checked }); }} />
      </label>
      <label className="menu-toggle card">
        <span>Reduce motion</span>
        <input type="checkbox" checked={!!prefs.reduceMotion} onChange={(e) => savePrefs({ reduceMotion: e.target.checked })} />
      </label>
    </div>
  );
}

// ───────────────────────── toasts ─────────────────────────

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind ?? 'info'}`}>
          <span>{t.text}</span>
          {t.action && <button onClick={() => { t.action!.run(); dismissToast(t.id); }}>{t.action.label}</button>}
          <button className="x" onClick={() => dismissToast(t.id)} aria-label="Dismiss">×</button>
        </div>
      ))}
    </div>
  );
}
