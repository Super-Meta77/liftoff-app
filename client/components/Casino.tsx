import { useEffect, useState } from 'react';
import { BarChart, LineChart } from './Charts';
import { toast, useFlag, useStore } from '../lib/store';
import { api } from '../lib/api';
import { compact, credits, fx, timeAgo } from '../lib/format';
import type { RoomId, RoomSettings } from '../../shared/types';

interface Agg {
  rounds: number;
  wagered: number;
  paid: number;
  botBets: number;
}
interface CasinoData {
  today: Agg;
  total: Agg;
  hourly: { t: number; ggr: number; rounds: number }[];
  rtp: { i: number; actual: number; target: number }[];
  distribution: { label: string; count: number }[];
  biggest: { name: string; kind: string; amount: number; x100: number; payout: number; at: number }[];
  highest: { name: string; kind: string; amount: number; x100: number; payout: number; at: number }[];
  audit: { field: string; oldValue: string; newValue: string; at: number; name: string }[];
}

const FIELD_LABEL: Record<string, string> = {
  houseEdgeBps: 'House edge', botCount: 'Bot players', botsEnabled: 'Bots', maxWin: 'Max win', bettingMs: 'Betting time', maxBet: 'Max bet',
};
function fieldValue(field: string, v: string) {
  if (field === 'houseEdgeBps') return `${(Number(v) / 100).toFixed(1)}%`;
  if (field === 'maxWin' || field === 'maxBet') return compact(Number(v));
  if (field === 'bettingMs') return `${Number(v) / 1000}s`;
  if (field === 'botsEnabled') return v === 'true' || v === '1' ? 'on' : 'off';
  return v;
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'pos' | 'neg' }) {
  return (
    <div className="kpi">
      <small>{label}</small>
      <b className={tone}>{value}</b>
      {sub && <span>{sub}</span>}
    </div>
  );
}

function RiskMeter({ roomId }: { roomId: RoomId }) {
  const totals = useStore((s) => s.rooms[roomId]?.totals);
  const phase = useStore((s) => s.rooms[roomId]?.phase);
  const maxWin = useStore((s) => s.rooms[roomId]?.settings.maxWin ?? 1);
  const active = totals?.activeAmount ?? 0;
  const levels = [2, 10, 50, 100];
  const worst = active * 100;
  return (
    <div className="card risk">
      <div className="card-head">
        <h4>Live risk meter</h4>
        <span className={`phase ${phase?.toLowerCase()}`}>{phase === 'FLYING' ? 'in flight' : phase === 'BETTING' ? 'taking bets' : 'settled'}</span>
      </div>
      <p className="hint">If this round reached each multiplier, the casino would owe every player still in the air:</p>
      <div className="risk-rows">
        {levels.map((m) => {
          const owe = active * m;
          const pct = Math.min(1, owe / Math.max(1, Math.max(worst, maxWin)));
          return (
            <div key={m} className="risk-row">
              <span>{m}x</span>
              <div className="risk-bar"><i style={{ width: `${Math.max(1, pct * 100)}%`, background: m >= 50 ? 'var(--danger)' : m >= 10 ? 'var(--gold)' : 'var(--primary)' }} /></div>
              <b>{compact(owe)}</b>
            </div>
          );
        })}
      </div>
      <p className="hint">At risk right now: <b>{credits(active)}</b> from {totals?.players ?? 0} players. Max win per bet is capped at {compact(maxWin)}.</p>
    </div>
  );
}

function Controls({ roomId }: { roomId: RoomId }) {
  const settings = useStore((s) => s.rooms[roomId]?.settings);
  const pending = useStore((s) => s.rooms[roomId]?.pendingSettings);
  const [draft, setDraft] = useState<Partial<RoomSettings>>({});
  const [saving, setSaving] = useState(false);
  if (!settings) return null;
  const v = { ...settings, ...(pending || {}), ...draft };
  const changed = Object.keys(draft).length > 0;
  const apply = async () => {
    setSaving(true);
    try {
      await api('/api/casino/settings', { method: 'PUT', body: { roomId, patch: draft } });
      setDraft({});
      toast('Saved — takes effect from the next round', { kind: 'success' });
    } catch (e) {
      toast((e as Error).message, { kind: 'error' });
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="card controls">
      <div className="card-head">
        <h4>Operator controls</h4>
        {pending && <span className="pill warn">pending · next round</span>}
      </div>
      <label>
        <span>House edge <b>{(v.houseEdgeBps / 100).toFixed(1)}%</b> <small>RTP {(100 - v.houseEdgeBps / 100).toFixed(1)}%</small></span>
        <input type="range" min={100} max={1000} step={50} value={v.houseEdgeBps} onChange={(e) => setDraft({ ...draft, houseEdgeBps: Number(e.target.value) })} />
      </label>
      <label>
        <span>Bot players <b>{v.botsEnabled ? v.botCount : 'off'}</b></span>
        <input type="range" min={0} max={300} step={10} value={v.botCount} disabled={!v.botsEnabled} onChange={(e) => setDraft({ ...draft, botCount: Number(e.target.value) })} />
      </label>
      <label>
        <span>Betting window <b>{(v.bettingMs / 1000).toFixed(0)}s</b></span>
        <input type="range" min={3000} max={15000} step={500} value={v.bettingMs} onChange={(e) => setDraft({ ...draft, bettingMs: Number(e.target.value) })} />
      </label>
      <label>
        <span>Max win per bet <b>{compact(v.maxWin)}</b></span>
        <input type="range" min={100000} max={10000000} step={100000} value={v.maxWin} onChange={(e) => setDraft({ ...draft, maxWin: Number(e.target.value) })} />
      </label>
      <label className="switch">
        <input type="checkbox" checked={v.botsEnabled} onChange={(e) => setDraft({ ...draft, botsEnabled: e.target.checked })} />
        <span />
        Simulated bot players
      </label>
      <div className="row">
        <button className="btn primary" disabled={!changed || saving} onClick={apply}>Apply from next round</button>
        {changed && <button className="btn ghost" onClick={() => setDraft({})}>Reset</button>}
      </div>
    </div>
  );
}

export function Casino() {
  const turbo = useFlag('turbo');
  const [roomId, setRoomId] = useState<RoomId>('main');
  const [data, setData] = useState<CasinoData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const roundId = useStore((s) => s.rooms[roomId]?.roundId);
  const tick = Math.floor((roundId ?? 0) / 2);

  useEffect(() => {
    api<CasinoData>(`/api/casino?room=${roomId}`).then(setData).catch((e) => setError(e.message));
  }, [roomId, tick]);

  if (error) return <div className="page"><p className="empty">{error}</p></div>;
  if (!data) return <div className="page"><p className="empty">Loading your casino…</p></div>;
  const ggr = data.total.wagered - data.total.paid;
  const ggrToday = data.today.wagered - data.today.paid;
  const rtp = data.total.wagered ? data.total.paid / data.total.wagered : 0;
  const target = data.rtp.at(-1)?.target ?? 0.97;

  return (
    <div className="page casino" data-feedback-id="casino">
      <div className="page-head">
        <div>
          <h2>Your Casino</h2>
          <p>Live numbers from every round since launch. Bots play around the clock, so the numbers move even while you're away. All amounts are demo credits.</p>
        </div>
        {turbo && (
          <div className="seg">
            <button className={roomId === 'main' ? 'on' : ''} onClick={() => setRoomId('main')}>Classic</button>
            <button className={roomId === 'turbo' ? 'on' : ''} onClick={() => setRoomId('turbo')}>⚡ Turbo</button>
          </div>
        )}
      </div>

      <div className="kpis">
        <Kpi label="Gross gaming revenue" value={compact(ggr)} sub={`${ggrToday >= 0 ? '+' : ''}${compact(ggrToday)} today`} tone={ggr >= 0 ? 'pos' : 'neg'} />
        <Kpi label="Total wagered" value={compact(data.total.wagered)} sub={`${compact(data.today.wagered)} today`} />
        <Kpi label="Actual RTP" value={`${(rtp * 100).toFixed(2)}%`} sub={`target ${(target * 100).toFixed(1)}%`} />
        <Kpi label="Rounds played" value={data.total.rounds.toLocaleString()} sub={`${data.today.rounds.toLocaleString()} today`} />
        <Kpi label="Bets placed" value={compact(data.total.botBets * 100)} sub="incl. simulated players" />
      </div>

      <div className="casino-grid">
        <div className="card wide">
          <h4>Revenue by hour <small>last 24 hours</small></h4>
          <BarChart
            ariaLabel="Gross gaming revenue per hour"
            data={data.hourly.map((h) => ({
              label: new Date(h.t).toLocaleTimeString([], { hour: 'numeric' }).replace(' ', '').toLowerCase(),
              value: h.ggr,
              sub: `${new Date(h.t).toLocaleString([], { weekday: 'short', hour: 'numeric' })} · ${h.rounds} rounds`,
            }))}
            labelEvery={3}
            format={(v) => `${v >= 0 ? '+' : ''}${compact(v)} credits`}
          />
        </div>
        <RiskMeter roomId={roomId} />
        <div className="card wide">
          <h4>RTP convergence <small>the house edge working over time</small></h4>
          <LineChart
            ariaLabel="Actual return to player versus target over rounds"
            series={[
              { name: 'Actual', color: 'var(--primary)', points: data.rtp.map((p) => ({ x: p.i, y: p.actual * 100 })) },
              { name: 'Target', color: 'var(--muted)', dashed: true, points: data.rtp.map((p) => ({ x: p.i, y: p.target * 100 })) },
            ]}
            yMin={Math.min(85, ...data.rtp.map((p) => p.actual * 100))}
            yMax={Math.max(105, ...data.rtp.map((p) => p.actual * 100))}
            yFormat={(v) => `${v.toFixed(0)}%`}
            xFormat={(v) => `round ${Math.round(v).toLocaleString()}`}
          />
        </div>
        <Controls roomId={roomId} />
        <div className="card wide">
          <h4>Where rounds crash <small>last 2,000 rounds</small></h4>
          <BarChart
            ariaLabel="Distribution of crash points"
            data={data.distribution.map((d) => ({ label: d.label, value: d.count, sub: d.label }))}
            format={(v) => `${v.toLocaleString()} rounds`}
          />
        </div>
        <div className="card">
          <h4>Biggest wins</h4>
          <table className="tbl">
            <tbody>
              {data.biggest.map((w, i) => (
                <tr key={i}>
                  <td>{w.name} {w.kind === 'bot' ? <em className="badge bot">BOT</em> : <em className={`badge ${w.kind}`}>{w.kind === 'client' ? 'CLIENT' : 'DEV'}</em>}</td>
                  <td>{fx(w.x100)}</td>
                  <td className="num">{compact(w.payout)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.biggest.length && <p className="empty">No big wins yet.</p>}
        </div>
      </div>

      {data.audit.length > 0 && (
        <div className="card">
          <h4>Change log</h4>
          <table className="tbl">
            <tbody>
              {data.audit.map((a, i) => (
                <tr key={i}>
                  <td>{FIELD_LABEL[a.field] ?? a.field}</td>
                  <td>{fieldValue(a.field, a.oldValue)} → <b>{fieldValue(a.field, a.newValue)}</b></td>
                  <td>{a.name}</td>
                  <td className="num">{timeAgo(a.at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
