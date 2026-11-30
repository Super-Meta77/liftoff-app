import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { get, set, toast, useStore } from '../lib/store';
import { compact, countdown, credits, fx, timeAgo } from '../lib/format';
import { crashPointX100, sha256Hex } from '../../shared/fair';
import { useNow } from './Shell';
import { mascotImage, myCharacter } from '../character/images';

function KindBadge({ kind }: { kind: string }) {
  if (kind === 'bot') return <em className="badge bot">BOT</em>;
  return <em className={`badge ${kind}`}>{kind === 'client' ? 'CLIENT' : 'DEV'}</em>;
}

// ───────────────────────── cup ─────────────────────────

export function Cup({ compact: small }: { compact?: boolean }) {
  const [data, setData] = useState<any>(null);
  const now = useNow(1000);
  useEffect(() => {
    const load = () => api('/api/cup').then(setData).catch(() => {});
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, []);
  if (!data) return <p className="empty">Loading the Cup…</p>;
  const ended = now > data.end;
  const started = now >= data.start;
  const board = (title: string, rows: any[], value: (r: any) => string) => (
    <div className="cup-board">
      <h5>{title}</h5>
      {rows.length === 0 && <p className="empty">No entries yet</p>}
      {rows.map((r, i) => (
        <div key={i} className={`cup-row ${r.kind === 'client' ? 'me' : ''}`}>
          <span className="rank">{i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</span>
          <span className="who">{r.name} <KindBadge kind={r.kind} /></span>
          <b>{value(r)}</b>
        </div>
      ))}
    </div>
  );
  return (
    <div className={small ? 'cup small' : 'page cup'}>
      {!small && (
        <div className="page-head">
          <div>
            <h2>🏆 Black Friday → Cyber Monday Cup</h2>
            <p>Beat the bots. Standings are live and freeze on Monday at midnight.</p>
          </div>
        </div>
      )}
      <div className="cup-status">{ended ? 'Final standings' : started ? `Ends in ${countdown(data.end - now)}` : `Starts in ${countdown(data.start - now)}`}</div>
      <div className={small ? '' : 'cup-grid'}>
        {board('Highest cash-out', data.highest.slice(0, small ? 6 : 10), (r) => fx(r.x100))}
        {board('Biggest single win', data.biggest.slice(0, small ? 6 : 10), (r) => compact(r.payout))}
        {!small && board('Most rounds played', data.rounds, (r) => `${r.rounds}`)}
      </div>
    </div>
  );
}

// ───────────────────────── report ─────────────────────────

export function Report() {
  const [data, setData] = useState<any>(null);
  const config = useStore((s) => s.config);
  useEffect(() => {
    api('/api/report').then(setData).catch((e) => toast(e.message, { kind: 'error' }));
  }, []);
  if (!data) return <div className="page"><p className="empty">Building your report…</p></div>;
  const p = data.player;
  const net = p.paid - p.wagered;
  return (
    <div className="page report" data-feedback-id="report">
      <div className="page-head">
        <div>
          <h2>Weekend report</h2>
          <p>{new Date(data.period.start).toLocaleDateString([], { month: 'short', day: 'numeric' })} – {new Date(data.period.end).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} · {data.isFinal ? 'final' : `live, updated ${timeAgo(data.generatedAt)}`}</p>
        </div>
        <button className="btn" onClick={() => window.print()}>Print / save PDF</button>
      </div>
      <div className="report-hero card">
        <img src={mascotImage(myCharacter(), 'starstruck').src} alt="" />
        <div>
          <h3>{p.name}'s weekend</h3>
          <p>{p.bets.toLocaleString()} round{p.bets === 1 ? '' : 's'} played · {p.won.toLocaleString()} cash-out{p.won === 1 ? '' : 's'} · best {p.bestX100 ? fx(p.bestX100) : '—'}</p>
        </div>
      </div>
      <div className="kpis">
        <div className="kpi"><small>Rounds played</small><b>{p.bets.toLocaleString()}</b></div>
        <div className="kpi"><small>Win rate</small><b>{p.bets ? Math.round((p.won / p.bets) * 100) : 0}%</b></div>
        <div className="kpi"><small>Best cash-out</small><b>{p.bestX100 ? fx(p.bestX100) : '—'}</b></div>
        <div className="kpi"><small>Biggest win</small><b>{credits(p.biggest)}</b></div>
        <div className="kpi"><small>Net result</small><b className={net >= 0 ? 'pos' : 'neg'}>{net >= 0 ? '+' : ''}{credits(net)}</b></div>
      </div>
      <div className="card">
        <h4>Your casino this weekend</h4>
        <div className="kpis inner">
          <div className="kpi"><small>Revenue (GGR)</small><b className="pos">{compact(data.casino.ggr)}</b></div>
          <div className="kpi"><small>Wagered</small><b>{compact(data.casino.wagered)}</b></div>
          <div className="kpi"><small>Actual RTP</small><b>{(data.casino.rtp * 100).toFixed(2)}%</b></div>
          <div className="kpi"><small>Rounds</small><b>{data.casino.rounds.toLocaleString()}</b></div>
        </div>
      </div>
      <div className="report-cols">
        <div className="card">
          <h4>Cup — highest cash-out</h4>
          {data.cup.highest.slice(0, 5).map((r: any, i: number) => (
            <div key={i} className={`cup-row ${r.kind === 'client' ? 'me' : ''}`}><span className="rank">{i + 1}</span><span className="who">{r.name} <KindBadge kind={r.kind} /></span><b>{fx(r.x100)}</b></div>
          ))}
        </div>
        <div className="card">
          <h4>Built for you this weekend</h4>
          <p className="hint">{data.changelog.length} update{data.changelog.length === 1 ? '' : 's'} shipped · {data.chatMessages} chat messages</p>
          <ol className="timeline">
            {data.changelog.map((c: any) => (
              <li key={c.version}><b>v{c.version}</b> {c.title} <small>{new Date(c.created_at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</small></li>
            ))}
            {!data.changelog.length && <li>Every update {config?.devName} ships appears here.</li>}
          </ol>
        </div>
      </div>
    </div>
  );
}

// ───────────────────────── fairness ─────────────────────────

export function Fair() {
  const room = useStore((s) => s.rooms[s.roomId]);
  const [hash, setHash] = useState('');
  const [salt, setSalt] = useState(room?.salt ?? '');
  const [edge, setEdge] = useState(String(room?.houseEdgeBps ?? 300));
  let result: string | null = null;
  try {
    if (/^[a-f0-9]{64}$/.test(hash.trim())) result = fx(crashPointX100(hash.trim(), salt.trim(), Number(edge)));
  } catch {
    result = null;
  }
  return (
    <div className="page fair" data-feedback-id="fair">
      <div className="page-head">
        <div>
          <h2>🔐 Provably fair</h2>
          <p>Every round's result is fixed before anyone bets, and you can check it yourself.</p>
        </div>
      </div>
      <div className="card prose">
        <h4>How it works</h4>
        <ol>
          <li>Before the first round, the server generated a chain of SHA-256 hashes and published the last one (the <b>commitment</b>, below). Rounds use the chain backwards, so each round's hash is the pre-image of the one before it.</li>
          <li>A round's crash point is <code>HMAC-SHA256(round hash, public salt)</code> turned into a number, with the house edge applied. The result can't be changed once the commitment is public.</li>
          <li>The crash point stays on the server until the round ends. Every cash-out is decided by the server's clock, never by your browser.</li>
          <li>After each round, the hash is revealed. Tap any multiplier in the history bar to verify it.</li>
        </ol>
        <p>Because <code>P(crash ≥ m) = (1 − edge) ÷ m</code>, the long-run return is exactly <b>{(100 - (room?.houseEdgeBps ?? 300) / 100).toFixed(1)}%</b> no matter when you cash out. No strategy can beat it.</p>
      </div>
      <div className="card mono-block">
        <div><small>Commitment ({room?.roomId === 'turbo' ? 'Turbo' : 'Classic'} room)</small><code>{room?.commitment}</code></div>
        <div><small>Public salt</small><code>{room?.salt}</code></div>
      </div>
      <div className="card verify">
        <h4>Verify a round</h4>
        <label><span>Round hash</span><input value={hash} onChange={(e) => setHash(e.target.value)} placeholder="64 hex characters" /></label>
        <label><span>Salt</span><input value={salt} onChange={(e) => setSalt(e.target.value)} /></label>
        <label><span>House edge (basis points)</span><input value={edge} onChange={(e) => setEdge(e.target.value)} /></label>
        <div className="verify-result">{result ? <>Crash point: <b>{result}</b></> : 'Paste a round hash to compute its crash point.'}</div>
      </div>
    </div>
  );
}

export function RoundDetails({ roundId, roomId }: { roundId: number; roomId: 'main' | 'turbo' }) {
  const history = useStore((s) => s.rooms[roomId]?.history ?? []);
  const salt = useStore((s) => s.rooms[roomId]?.salt ?? '');
  const idx = history.findIndex((h) => h.roundId === roundId);
  const h = history[idx];
  if (!h) return <p>Round not found.</p>;
  const prev = history[idx + 1];
  const computed = crashPointX100(h.hash, salt, h.houseEdgeBps);
  const linkOk = prev ? sha256Hex(h.hash) === prev.hash : null;
  return (
    <div className="round-details">
      <div className={`big-x ${h.crashX100 >= 1000 ? 'gold' : h.crashX100 >= 200 ? 'purple' : 'blue'}`}>{fx(h.crashX100)}</div>
      <p>Round #{h.number} · {roomId === 'turbo' ? 'Turbo' : 'Classic'} room · house edge {(h.houseEdgeBps / 100).toFixed(2)}%</p>
      <div className="mono-block">
        <div><small>Round hash (revealed)</small><code>{h.hash}</code></div>
        <div><small>Salt</small><code>{salt}</code></div>
      </div>
      <ul className="checks">
        <li className={computed === h.crashX100 ? 'ok' : 'bad'}>{computed === h.crashX100 ? '✓' : '✗'} HMAC(hash, salt) with this house edge gives <b>{fx(computed)}</b>, computed in your browser</li>
        {linkOk !== null && (
          <li className={linkOk ? 'ok' : 'bad'}>{linkOk ? '✓' : '✗'} sha256(this hash) matches round #{prev.number}'s hash: the chain is intact</li>
        )}
      </ul>
    </div>
  );
}

// ───────────────────────── developer panel ─────────────────────────

export function DevPanel() {
  const [data, setData] = useState<any>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [thanks, setThanks] = useState<string | null>(null);
  const [grant, setGrant] = useState('1000');
  const other = useStore((s) => s.other);
  const changelog = useStore((s) => s.changelog);
  const now = useNow(5000);
  const load = () => api('/api/dev/overview').then((d) => { setData(d); setThanks((t) => t ?? d.thankYou); }).catch((e) => toast(e.message, { kind: 'error' }));
  useEffect(() => {
    void load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, []);
  if (!data) return <div className="page"><p className="empty">Loading…</p></div>;
  const c = data.client;
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => toast('Copied', { kind: 'success' }));
  const publish = async () => {
    try {
      await api('/api/dev/changelog', { body: { title, body } });
      setTitle('');
      setBody('');
      toast(`Published — ${data.client.name} sees it now`, { kind: 'success' });
    } catch (e) {
      toast((e as Error).message, { kind: 'error' });
    }
  };
  const setBox = async (key: string, state: string) => {
    await api(`/api/dev/gifts/${key}`, { body: { state } });
    void load();
  };
  return (
    <div className="page dev" data-feedback-id="dev">
      <div className="page-head">
        <div>
          <h2>🛠 Developer panel</h2>
          <p>Only you can see this. Build {data.buildId} · Cory's time zone {data.clientTz}</p>
        </div>
      </div>
      <div className="dev-grid">
        <div className="card">
          <h4>{c.name} right now</h4>
          <div className="presence-big">
            <i className={other?.online ? 'online' : ''} />
            <div>
              <b>{other?.online ? `Online${other.screen ? ` · on ${other.screen}` : ''}` : `Offline · last seen ${timeAgo(other?.lastSeenAt ?? null, now)}`}</b>
              <span>Balance {credits(c.balance)} · {c.today.bets} rounds today · {c.stats.bets} all-time · best {c.stats.bestX100 ? fx(c.stats.bestX100) : '—'}</span>
            </div>
          </div>
          <div className="link-row"><small>{c.name}'s private link</small><code>{data.links.client}</code><button className="btn small" onClick={() => copy(data.links.client)}>Copy</button></div>
          <div className="link-row"><small>Your link (other devices)</small><code>{data.links.developer}</code><button className="btn small" onClick={() => copy(data.links.developer)}>Copy</button></div>
          <div className="row">
            <input className="grow" value={grant} onChange={(e) => setGrant(e.target.value)} aria-label="Credits to grant" />
            <button className="btn small" onClick={async () => { try { await api('/api/dev/grant', { body: { credits: Number(grant) } }); toast('Credits sent', { kind: 'success' }); void load(); } catch (e) { toast((e as Error).message, { kind: 'error' }); } }}>Grant {c.name} credits</button>
          </div>
        </div>

        <div className="card">
          <h4>Ship an update</h4>
          <p className="hint">{c.name} gets a 🎁 toast, a card in the chat and an entry in What's new.</p>
          <input placeholder="Title, e.g. Gold coin trail added (your request)" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
          <textarea placeholder={`Short note to ${c.name} (optional)`} value={body} maxLength={1000} onChange={(e) => setBody(e.target.value)} rows={3} />
          <button className="btn primary" disabled={!title.trim()} onClick={publish}>Publish update</button>
          <ol className="timeline">
            {changelog.slice(0, 6).map((e) => (
              <li key={e.id}><b>v{e.version}</b> {e.title} <small>{timeAgo(e.createdAt, now)}</small></li>
            ))}
          </ol>
        </div>

        <div className="card">
          <h4>Gift boxes</h4>
          {data.features.boxes.map((b: any) => (
            <div key={b.key} className="gift-admin">
              <div>
                <b>{b.day} · {b.title}</b>
                <span>{b.opened ? `opened by ${c.name}` : b.unlocked ? 'unlocked, not opened yet' : `unlocks in ${countdown(b.unlockAt - now)}`}</span>
              </div>
              <select value={data.boxStates?.[b.key] ?? 'auto'} onChange={(e) => void setBox(b.key, e.target.value)} aria-label={`${b.day} box state`}>
                <option value="auto">On schedule</option>
                <option value="open">Unlock now</option>
                <option value="locked">Keep locked</option>
              </select>
            </div>
          ))}
          <button className="btn small ghost" onClick={async () => { await api('/api/dev/gifts-reset', { body: {} }); toast('Gift boxes reset to unopened', { kind: 'success' }); void load(); }}>
            Reset "opened" (to rehearse the experience)
          </button>
        </div>

        <div className="card">
          <h4>Thank-you card message</h4>
          <p className="hint">Shown in the Monday box.</p>
          <textarea rows={4} value={thanks ?? ''} onChange={(e) => setThanks(e.target.value)} />
          <button className="btn" onClick={async () => { await api('/api/dev/thankyou', { method: 'PUT', body: { message: thanks } }); toast('Saved', { kind: 'success' }); }}>Save message</button>
        </div>
      </div>
    </div>
  );
}

export function ThankYou() {
  const [msg, setMsg] = useState<string | null>(null);
  const name = useStore((s) => s.config?.clientName);
  useEffect(() => {
    api('/api/thankyou').then((d) => setMsg(d.message)).catch(() => setMsg(''));
  }, []);
  return (
    <div className="thanks">
      <div className="thanks-art">
        <img src={mascotImage(myCharacter(), 'starstruck').src} alt="" />
        <div className="sign">Thanks for flying, {name}!</div>
      </div>
      <p>{msg ?? '…'}</p>
      <button className="btn primary" onClick={() => set({ modal: null })}>Keep flying ✈</button>
    </div>
  );
}

export const _unused = get;
