import { useEffect, useMemo, useRef, useState } from 'react';
import { Renderer, type FrameSource } from '../game/renderer';
import { get, serverNow, set, toast, useFlag, useStore } from '../lib/store';
import { mascotImage, myCharacter, trailOrigin } from '../character/images';
import { currentRenderTheme } from '../lib/themeState';
import { play } from '../lib/audio';
import { api } from '../lib/api';
import { cancelBet, cashOut, placeBet, savePrefs, sendReaction } from '../lib/net';
import { credits, fx, xColor, compact, timeAgo } from '../lib/format';
import { multiplierAt } from '../../shared/fair';
import type { BetView, LiveBet, Slot } from '../../shared/types';
import { Cup } from './Pages';
import { switchRoom } from '../lib/net';

// ───────────────────────── canvas ─────────────────────────

export function GameCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const renderer = new Renderer(ref.current!, {
      getSource: (): FrameSource => {
        const s = get();
        const r = s.rooms[s.roomId];
        if (!r) {
          return { phase: 'BETTING', now: serverNow(), flightStartedAt: null, doublingMs: 6000, bettingEndsAt: serverNow() + 5000, bettingTotal: 7000, crashedX100: null, crashedAt: null, roundId: 0 };
        }
        return {
          phase: r.phase, now: serverNow(), flightStartedAt: r.flightStartedAt, doublingMs: r.doublingMs,
          bettingEndsAt: r.bettingEndsAt, bettingTotal: r.settings.bettingMs, crashedX100: r.crashedX100, crashedAt: r.crashedAt,
          roundId: r.roundId,
        };
      },
      getMascot: (mood) => mascotImage(myCharacter(), mood),
      getTrail: () => myCharacter().trail,
      getTrailOrigin: () => trailOrigin(myCharacter()),
      getTheme: currentRenderTheme,
      reducedMotion: () => !!get().prefs.reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches,
      onZone: () => play('zone'),
    });
    renderer.start();
    const onBig = () => renderer.burst('confetti', 170);
    window.addEventListener('liftoff:bigwin', onBig);
    let lastSec = -1;
    const tick = setInterval(() => {
      const s = get();
      const r = s.rooms[s.roomId];
      if (!r || r.phase !== 'BETTING') return;
      const sec = Math.ceil((r.bettingEndsAt - serverNow()) / 1000);
      if (sec !== lastSec && sec <= 3 && sec > 0) play('tick');
      lastSec = sec;
    }, 100);
    return () => {
      renderer.stop();
      clearInterval(tick);
      window.removeEventListener('liftoff:bigwin', onBig);
    };
  }, []);
  return <canvas ref={ref} className="game-canvas" aria-label="Crash game" data-feedback-id="game-canvas" />;
}

// ───────────────────────── reactions ─────────────────────────

const EMOJIS = ['🔥', '😱', '🚀', '👏', '💰', '🎉'];

export function Reactions() {
  const [items, setItems] = useState<{ id: number; emoji: string; from: string; x: number; self?: boolean }[]>([]);
  useEffect(() => {
    let id = 0;
    const onR = (e: Event) => {
      const d = (e as CustomEvent).detail as { emoji: string; from: string; self?: boolean };
      const item = { id: ++id, ...d, x: 15 + Math.random() * 70 };
      setItems((l) => [...l.slice(-12), item]);
      setTimeout(() => setItems((l) => l.filter((i) => i.id !== item.id)), 2600);
    };
    window.addEventListener('liftoff:reaction', onR);
    return () => window.removeEventListener('liftoff:reaction', onR);
  }, []);
  const other = useStore((s) => s.other);
  return (
    <>
      <div className="reaction-layer" aria-hidden>
        {items.map((i) => (
          <div key={i.id} className="reaction-float" style={{ left: `${i.x}%` }}>
            <span>{i.emoji}</span>
            {!i.self && <small>{i.from}</small>}
          </div>
        ))}
      </div>
      <div className="reaction-bar" title={`Send a reaction to ${other?.name ?? ''}`}>
        {EMOJIS.map((e) => (
          <button key={e} onClick={() => sendReaction(e)} aria-label={`React ${e}`}>{e}</button>
        ))}
      </div>
    </>
  );
}

// ───────────────────────── x-ray ─────────────────────────

export function XRay() {
  const on = useStore((s) => s.xray);
  const net = useStore((s) => s.net);
  const clock = useStore((s) => s.clock);
  const room = useStore((s) => s.rooms[s.roomId]);
  const [, force] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => force((x) => x + 1), 250);
    return () => clearInterval(t);
  }, [on]);
  if (!on || !room) return null;
  const now = Date.now();
  const rate = net.msgTimes.filter((t) => now - t < 5000).length / 5;
  const phaseTimer = room.phase === 'BETTING' ? `${((room.bettingEndsAt - serverNow()) / 1000).toFixed(1)}s left` : room.phase === 'FLYING' && room.flightStartedAt ? `${((serverNow() - room.flightStartedAt) / 1000).toFixed(1)}s in flight` : 'cooldown';
  return (
    <div className="xray" data-feedback-id="xray">
      <div className="xray-title">X-RAY <span>live engine view</span></div>
      <dl>
        <dt>Socket</dt><dd className={net.connected ? 'ok' : 'bad'}>{net.connected ? 'connected' : 'reconnecting'}</dd>
        <dt>Latency</dt><dd>{clock.rtt} ms round trip</dd>
        <dt>Clock offset</dt><dd>{clock.offset >= 0 ? '+' : ''}{clock.offset.toFixed(0)} ms</dd>
        <dt>Messages</dt><dd>{rate.toFixed(1)}/s</dd>
        <dt>Round</dt><dd>#{room.roundNumber} · {room.phase} · {phaseTimer}</dd>
        <dt>House edge</dt><dd>{(room.houseEdgeBps / 100).toFixed(2)}% → RTP {(100 - room.houseEdgeBps / 100).toFixed(2)}%</dd>
        <dt>Commitment</dt><dd className="mono">sha256(this round) = {room.prevHash.slice(0, 18)}…</dd>
        <dt>Salt</dt><dd className="mono">{room.salt.slice(0, 22)}</dd>
        <dt>Crash point</dt><dd>{room.phase === 'CRASHED' ? fx(room.crashedX100!) : '🔒 sealed on the server'}</dd>
      </dl>
      <div className="xray-log">
        {net.events.slice(0, 8).map((e, i) => (
          <div key={e.t + e.ev + i}><span>{new Date(e.t).toLocaleTimeString([], { minute: '2-digit', second: '2-digit' })}</span> {e.ev} {e.info && <b>{e.info}</b>}</div>
        ))}
      </div>
      <p className="xray-note">The browser never receives the crash point early: the server decides every cash-out using its own clock.</p>
    </div>
  );
}

// ───────────────────────── history ─────────────────────────

export function HistoryBar() {
  const roomId = useStore((s) => s.roomId);
  const history = useStore((s) => s.rooms[s.roomId]?.history);
  return (
    <div className="history" data-feedback-id="history">
      {(history ?? []).slice(0, 30).map((h) => (
        <button key={h.roundId} className={`chip ${xColor(h.crashX100)}`} onClick={() => set({ modal: { type: 'round', roundId: h.roundId, roomId } })}>
          {fx(h.crashX100)}
        </button>
      ))}
    </div>
  );
}

// ───────────────────────── bet panel ─────────────────────────

function pickBet(bets: BetView[] | undefined, slot: Slot, roundNumber: number | undefined): BetView | undefined {
  if (!bets) return undefined;
  const mine = bets.filter((b) => b.slot === slot);
  return (
    mine.find((b) => b.status === 'QUEUED') ??
    mine.find((b) => b.status === 'ACTIVE' && b.cashedX100 === null) ??
    mine.find((b) => (b.status === 'WON' || b.status === 'LOST') && b.roundNumber === roundNumber)
  );
}

function LivePayout({ amount }: { amount: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const s = get();
      const r = s.rooms[s.roomId];
      if (r?.phase === 'FLYING' && r.flightStartedAt && ref.current) {
        const m = multiplierAt(serverNow() - r.flightStartedAt, r.doublingMs);
        ref.current.textContent = credits(Math.floor(amount * Math.floor(m * 100) / 100));
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [amount]);
  return <span ref={ref}>{credits(amount)}</span>;
}

const QUICK = [1000, 5000, 10000, 50000];

function stepFor(cents: number) {
  if (cents < 1000) return 100;
  if (cents < 5000) return 500;
  if (cents < 20000) return 1000;
  if (cents < 100000) return 5000;
  return 10000;
}

export function BetPanel({ slot }: { slot: Slot }) {
  const roomId = useStore((s) => s.roomId);
  const phase = useStore((s) => s.rooms[s.roomId]?.phase);
  const roundNumber = useStore((s) => s.rooms[s.roomId]?.roundNumber);
  const maxBet = useStore((s) => s.rooms[s.roomId]?.settings.maxBet ?? 100000);
  const bet = useStore((s) => pickBet(s.rooms[s.roomId]?.myBets, slot, s.rooms[s.roomId]?.roundNumber));
  const amount: number = useStore((s) => Number(s.prefs[`amount${slot}`] ?? (slot === 'A' ? 1000 : 500)));
  const autoOn: boolean = useStore((s) => !!s.prefs[`autoOn${slot}`]);
  const autoX: number = useStore((s) => Number(s.prefs[`autoX${slot}`] ?? (slot === 'A' ? 2 : 1.5)));
  const autoBet = useStore((s) => !!s.autoBet[`${s.roomId}:${slot}`]);
  const balance = useStore((s) => s.balance);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [xDraft, setXDraft] = useState<string | null>(null);

  const locked = !!bet && (bet.status === 'QUEUED' || (bet.status === 'ACTIVE' && bet.cashedX100 === null));
  const setAmount = (cents: number) => savePrefs({ [`amount${slot}`]: Math.max(100, Math.min(maxBet, Math.round(cents))) });

  const action = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (bet && bet.status === 'ACTIVE' && bet.cashedX100 === null && phase === 'FLYING') {
        await cashOut(roomId, slot);
      } else if (locked) {
        await cancelBet(roomId, slot);
        if (autoBet) set({ autoBet: { ...get().autoBet, [`${roomId}:${slot}`]: false } });
      } else {
        if (amount > balance) throw new Error('Not enough demo credits — tap Refill in the balance menu');
        await placeBet(roomId, slot, amount, autoOn ? Math.round(autoX * 100) : null);
      }
    } catch (e) {
      toast((e as Error).message, { kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const actionRef = useRef(action);
  actionRef.current = action;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.code !== 'Space' || /INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable) return;
      if ((slot === 'A' && !e.shiftKey) || (slot === 'B' && e.shiftKey)) {
        e.preventDefault();
        void actionRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [slot]);

  let btnClass = 'bet-btn';
  let label: React.ReactNode;
  let caption = '';
  if (bet && bet.status === 'ACTIVE' && bet.cashedX100 === null && phase === 'FLYING') {
    btnClass += ' cashout';
    label = <><b>CASH OUT</b><span><LivePayout amount={bet.amount} /></span></>;
  } else if (bet?.status === 'QUEUED') {
    btnClass += ' cancel';
    label = <><b>CANCEL</b><span>waiting for next round</span></>;
  } else if (bet && bet.status === 'ACTIVE' && bet.cashedX100 === null) {
    btnClass += ' cancel';
    label = <><b>CANCEL</b><span>{phase === 'CRASHED' ? 'settling…' : 'bet placed'}</span></>;
  } else {
    label = <><b>BET</b><span>{credits(amount)}</span></>;
    caption = phase === 'BETTING' ? '' : 'for the next round';
  }

  return (
    <div className={`bet-panel ${locked ? 'locked' : ''}`} data-feedback-id={`bet-panel-${slot}`}>
      <div className="bet-panel-main">
        <div className="amount">
          <div className="amount-row">
            <button disabled={locked} onClick={() => setAmount(amount - stepFor(amount - 1))} aria-label="Decrease">−</button>
            <input
              inputMode="decimal"
              disabled={locked}
              value={draft ?? (amount / 100).toFixed(2)}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => {
                const v = parseFloat((draft ?? '').replace(',', '.'));
                if (Number.isFinite(v)) setAmount(Math.round(v * 100));
                setDraft(null);
              }}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              aria-label="Bet amount"
            />
            <button disabled={locked} onClick={() => setAmount(amount + stepFor(amount))} aria-label="Increase">+</button>
          </div>
          <div className="quick">
            {QUICK.map((q) => (
              <button key={q} disabled={locked} onClick={() => setAmount(q)}>{q / 100}</button>
            ))}
            <button disabled={locked} onClick={() => setAmount(amount / 2)}>½</button>
            <button disabled={locked} onClick={() => setAmount(amount * 2)}>2×</button>
          </div>
        </div>
        <button className={btnClass} onClick={action} disabled={busy}>
          {label}
          {caption && <i>{caption}</i>}
        </button>
      </div>
      <div className="bet-panel-auto">
        <label className="switch">
          <input type="checkbox" checked={autoOn} disabled={locked} onChange={(e) => savePrefs({ [`autoOn${slot}`]: e.target.checked })} />
          <span />
          Auto cash-out
        </label>
        <div className={`x-input ${autoOn ? '' : 'dim'}`}>
          <input
            inputMode="decimal"
            disabled={locked || !autoOn}
            value={xDraft ?? autoX.toFixed(2)}
            onChange={(e) => setXDraft(e.target.value)}
            onBlur={() => {
              const v = parseFloat((xDraft ?? '').replace(',', '.'));
              if (Number.isFinite(v)) savePrefs({ [`autoX${slot}`]: Math.min(10000, Math.max(1.01, Math.round(v * 100) / 100)) });
              setXDraft(null);
            }}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            aria-label="Auto cash-out multiplier"
          />
          <span>x</span>
        </div>
        <label className="switch">
          <input type="checkbox" checked={autoBet} onChange={(e) => set({ autoBet: { ...get().autoBet, [`${roomId}:${slot}`]: e.target.checked } })} />
          <span />
          Auto bet
        </label>
      </div>
      {bet?.status === 'WON' && bet.roundNumber === roundNumber && (
        <div className="bet-result win">✓ Cashed out at {fx(bet.cashedX100!)} · +{credits(bet.payout)}</div>
      )}
      {bet?.status === 'LOST' && bet.roundNumber === roundNumber && <div className="bet-result lose">Flew away — {credits(bet.amount)} lost</div>}
    </div>
  );
}

// ───────────────────────── live bets ─────────────────────────

const LiveRow = ({ b }: { b: LiveBet }) => (
  <div className={`live-row ${b.cashedX100 ? 'won' : ''} ${b.kind !== 'bot' ? 'human' : ''}`}>
    <span className="who">
      <i style={{ background: b.color }} />
      <span className="nm">{b.name}</span>
      {b.kind === 'bot' ? <em className="badge bot">BOT</em> : <em className={`badge ${b.kind}`}>{b.kind === 'client' ? 'CLIENT' : 'DEV'}</em>}
    </span>
    <span>{compact(b.amount)}</span>
    <span className="x">{b.cashedX100 ? fx(b.cashedX100) : '—'}</span>
    <span className="win">{b.cashedX100 ? compact(b.payout) : ''}</span>
  </div>
);

export function LiveBets() {
  const [tab, setTab] = useState<'all' | 'mine' | 'cup'>('all');
  const live = useStore((s) => s.rooms[s.roomId]?.live);
  const totals = useStore((s) => s.rooms[s.roomId]?.totals);
  const roundId = useStore((s) => s.rooms[s.roomId]?.roundId);
  const hasCup = useFlag('cup');
  const sorted = useMemo(() => {
    const list = Object.values(live ?? {});
    list.sort((a, b) => (a.kind !== 'bot' ? -1 : 0) - (b.kind !== 'bot' ? -1 : 0) || b.amount - a.amount);
    return list.slice(0, 90);
  }, [live]);

  return (
    <div className="live-bets" data-feedback-id="live-bets">
      <div className="tabs">
        <button className={tab === 'all' ? 'on' : ''} onClick={() => setTab('all')}>All bets</button>
        <button className={tab === 'mine' ? 'on' : ''} onClick={() => setTab('mine')}>My bets</button>
        {hasCup && <button className={tab === 'cup' ? 'on' : ''} onClick={() => setTab('cup')}>🏆 Cup</button>}
      </div>
      {tab === 'all' && (
        <>
          <div className="live-totals">
            <span><b>{totals?.players ?? 0}</b> players</span>
            <span><b>{compact(totals?.totalBet ?? 0)}</b> total bet</span>
          </div>
          <div className="live-head"><span>Player</span><span>Bet</span><span>x</span><span>Win</span></div>
          <div className="live-list">
            {sorted.map((b) => <LiveRow key={b.key} b={b} />)}
            {!sorted.length && <p className="empty">Waiting for players…</p>}
          </div>
          <p className="bots-note">🤖 Bots are simulated demo players and always labelled.</p>
        </>
      )}
      {tab === 'mine' && <MyBets roundId={roundId ?? 0} />}
      {tab === 'cup' && <Cup compact />}
    </div>
  );
}

function MyBets({ roundId }: { roundId: number }) {
  const [data, setData] = useState<{ bets: any[]; stats: any } | null>(null);
  useEffect(() => {
    api('/api/mybets').then(setData).catch(() => {});
  }, [roundId]);
  if (!data) return <p className="empty">Loading…</p>;
  return (
    <div className="my-bets">
      <div className="my-stats">
        <div><small>Bets</small><b>{data.stats.bets}</b></div>
        <div><small>Won</small><b>{data.stats.won}</b></div>
        <div><small>Best</small><b>{data.stats.bestX100 ? fx(data.stats.bestX100) : '—'}</b></div>
        <div><small>Net</small><b className={data.stats.paid - data.stats.wagered >= 0 ? 'pos' : 'neg'}>{credits(data.stats.paid - data.stats.wagered)}</b></div>
      </div>
      <div className="live-head"><span>Round</span><span>Bet</span><span>x</span><span>Win</span></div>
      <div className="live-list">
        {data.bets.map((b) => (
          <div key={b.id} className={`live-row ${b.status === 'WON' ? 'won' : ''}`}>
            <span className="who">#{b.roundNumber}{b.roomId === 'turbo' ? ' ⚡' : ''} <small>{timeAgo(b.createdAt)}</small></span>
            <span>{compact(b.amount)}</span>
            <span className="x">{b.cashedX100 ? fx(b.cashedX100) : b.status === 'REFUNDED' ? 'refund' : '—'}</span>
            <span className="win">{b.payout ? compact(b.payout) : ''}</span>
          </div>
        ))}
        {!data.bets.length && <p className="empty">No bets yet — place your first one!</p>}
      </div>
    </div>
  );
}

// ───────────────────────── play screen ─────────────────────────

export function PlayStage() {
  const roomId = useStore((s) => s.roomId);
  const connected = useStore((s) => s.net.connected);
  const booted = useStore((s) => !!s.rooms[s.roomId]);
  const turbo = useFlag('turbo');
  return (
    <div className="play">
      {turbo && (
        <nav className="room-tabs mobile-only" aria-label="Rooms">
          <button className={roomId === 'main' ? 'on' : ''} onClick={() => switchRoom('main')}>Classic</button>
          <button className={roomId === 'turbo' ? 'on' : ''} onClick={() => switchRoom('turbo')}>⚡ Turbo</button>
        </nav>
      )}
      <HistoryBar />
      <div className={`stage ${roomId}`}>
        {booted && <GameCanvas />}
        {roomId === 'turbo' && <div className="room-badge">⚡ TURBO</div>}
        {!connected && <div className="reconnecting">Reconnecting…</div>}
        <XRay />
        <Reactions />
      </div>
      <div className="bet-panels">
        <BetPanel slot="A" />
        <BetPanel slot="B" />
      </div>
    </div>
  );
}
