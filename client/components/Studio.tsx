import { useEffect, useMemo, useRef, useState } from 'react';
import { Renderer, type FrameSource } from '../game/renderer';
import { buildCharacterSvg, svgDataUrl } from '../character/svg';
import { mascotImage, myCharacter, trailOrigin } from '../character/images';
import {
  defaultCharacter, GOLDEN, MOODS, PARTS, PRESETS, SKINS, SWATCHES, type CharacterConfig,
} from '../character/parts';
import { currentRenderTheme } from '../lib/themeState';
import { get, toast, useStore } from '../lib/store';
import { api } from '../lib/api';
import { savePrefs } from '../lib/net';
import { extractPalette } from '../lib/palette';
import { play } from '../lib/audio';

function thumb(c: CharacterConfig, mood: (typeof MOODS)[number] = 'happy', logo?: string | null) {
  return svgDataUrl(buildCharacterSvg(c, mood, logo));
}

function Preview({ config }: { config: CharacterConfig }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const cfg = useRef(config);
  cfg.current = config;
  const sim = useRef({ phase: 'BETTING' as FrameSource['phase'], start: 0, crash: 2500, crashedAt: 0, round: 1 });
  const rendererRef = useRef<Renderer | null>(null);

  useEffect(() => {
    const r = new Renderer(ref.current!, {
      compact: true,
      getSource: () => {
        const s = sim.current;
        const now = Date.now();
        if (s.phase === 'FLYING' && now >= s.start + (Math.log(s.crash / 100) / Math.LN2) * 1100) {
          s.phase = 'CRASHED';
          s.crashedAt = now;
        }
        if (s.phase === 'CRASHED' && now - s.crashedAt > 1500) {
          s.phase = 'BETTING';
          s.round++;
        }
        return {
          phase: s.phase, now, flightStartedAt: s.start, doublingMs: 1100, bettingEndsAt: now + 1000, bettingTotal: 1000,
          crashedX100: s.phase === 'CRASHED' ? s.crash : null, crashedAt: s.crashedAt, roundId: s.round,
        };
      },
      getMascot: (mood) => mascotImage(cfg.current, mood),
      getTrail: () => cfg.current.trail,
      getTrailOrigin: () => trailOrigin(cfg.current),
      getTheme: currentRenderTheme,
      reducedMotion: () => !!get().prefs.reduceMotion,
    });
    rendererRef.current = r;
    r.start();
    return () => r.stop();
  }, []);

  const fly = () => {
    sim.current = { ...sim.current, phase: 'FLYING', start: Date.now(), crash: 800 + Math.floor(Math.random() * 6000), round: sim.current.round + 1 };
    play('liftoff');
  };

  return (
    <div className="studio-preview">
      <canvas ref={ref} />
      <div className="studio-name">{config.name || 'Unnamed'}</div>
      <button className="btn primary test-flight" onClick={fly}>🚀 Test flight</button>
    </div>
  );
}

type Section = 'body' | 'vehicle' | 'hat' | 'eyewear' | 'neck' | 'trail';
const SECTIONS: [Section, string][] = [
  ['body', 'Character'], ['vehicle', 'Ride'], ['hat', 'Hat'], ['eyewear', 'Eyewear'], ['neck', 'Neck'], ['trail', 'Trail'],
];
const TRAIL_ICONS: Record<string, string> = { fire: '🔥', coins: '🪙', stars: '⭐', neon: '💜', confetti: '🎊', snow: '❄️' };

export function Studio() {
  const characters = useStore((s) => s.characters);
  const user = useStore((s) => s.user);
  const brand = useStore((s) => s.brand);
  const golden = useStore((s) => !!s.prefs.golden);
  const active = characters.find((c) => c.active);
  const [draft, setDraft] = useState<CharacterConfig>(() => ({ ...defaultCharacter(user?.name ?? 'Pilot'), ...(active?.config ?? {}) }));
  const [selected, setSelected] = useState<number | null>(active?.id ?? null);
  const [section, setSection] = useState<Section>('body');
  const [saving, setSaving] = useState(false);
  const logo = brand?.logo ?? null;

  const update = (patch: Partial<CharacterConfig>) => setDraft((d) => ({ ...d, ...patch }));

  const options = useMemo(() => {
    return (PARTS[section] as readonly { id: string; label: string }[]).map((o) => ({
      ...o, img: section === 'trail' ? null : thumb({ ...draft, [section]: o.id } as CharacterConfig, 'happy', logo),
    }));
  }, [section, draft, logo]);

  const dirty = selected === null || JSON.stringify(characters.find((c) => c.id === selected)?.config) !== JSON.stringify(draft);

  const saveNew = async (activate: boolean) => {
    setSaving(true);
    try {
      const res = await api<{ id: number }>('/api/characters', { body: { config: draft, activate } });
      setSelected(res.id);
      toast(activate ? `${draft.name || 'Your character'} is now flying in the game!` : 'Look saved', { kind: 'success' });
      play('cashout');
    } catch (e) {
      toast((e as Error).message, { kind: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const saveExisting = async (activate: boolean) => {
    if (selected === null) return saveNew(activate);
    setSaving(true);
    try {
      await api(`/api/characters/${selected}`, { method: 'PUT', body: { config: draft } });
      if (activate) await api(`/api/characters/${selected}/activate`, { body: {} });
      toast(activate ? `${draft.name || 'Your character'} is now flying in the game!` : 'Look updated', { kind: 'success' });
      play('cashout');
    } catch (e) {
      toast((e as Error).message, { kind: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: number) => {
    await api(`/api/characters/${id}`, { method: 'DELETE' });
    if (selected === id) setSelected(null);
  };

  const uploadLogo = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 500_000) return toast('Logo must be under 500 KB', { kind: 'error' });
    const dataUrl = await new Promise<string>((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.readAsDataURL(file);
    });
    try {
      const palette = await extractPalette(dataUrl);
      await api('/api/brand', { body: { logo: dataUrl, palette } });
      savePrefs({ theme: 'brand' });
      update({ showLogo: true });
      toast('Logo added — the whole game now uses your brand colours', { kind: 'success', ttl: 5000 });
      play('gift');
    } catch (e) {
      toast((e as Error).message, { kind: 'error' });
    }
  };

  const human = draft.body === 'pilot' || draft.body === 'astronaut';

  return (
    <div className="page studio" data-feedback-id="studio">
      <div className="page-head">
        <div>
          <h2>Character Studio</h2>
          <p>Design the mascot that flies in your game. Everything is saved to your account.</p>
        </div>
      </div>
      <div className="studio-grid">
        <div className="studio-left">
          <Preview config={draft} />
          <div className="moods">
            {MOODS.map((m) => (
              <figure key={m}>
                <img src={thumb(draft, m, logo)} alt={m} />
                <figcaption>{m}</figcaption>
              </figure>
            ))}
          </div>
          <p className="hint">The mascot's face reacts to the multiplier — calm at 1x, sweating at 10x, starstruck at 50x.</p>
        </div>

        <div className="studio-right">
          <div className="card">
            <h4>Quick start</h4>
            <div className="presets">
              {PRESETS.map((p) => (
                <button key={p.label} onClick={() => update(p.config)}>
                  <img src={thumb({ ...draft, ...p.config } as CharacterConfig)} alt="" />
                  <span>{p.label}</span>
                </button>
              ))}
              {golden && (
                <button className="golden" onClick={() => update(GOLDEN)}>
                  <img src={thumb({ ...draft, ...GOLDEN } as CharacterConfig)} alt="" />
                  <span>✨ Golden</span>
                </button>
              )}
            </div>
          </div>

          <div className="card">
            <div className="seg">
              {SECTIONS.map(([id, label]) => (
                <button key={id} className={section === id ? 'on' : ''} onClick={() => setSection(id)}>{label}</button>
              ))}
            </div>
            <div className={`options ${section === 'trail' ? 'trail' : ''}`}>
              {options.map((o) => (
                <button key={o.id} className={(draft as unknown as Record<string, string>)[section] === o.id ? 'on' : ''} onClick={() => update({ [section]: o.id } as Partial<CharacterConfig>)}>
                  {o.img ? <img src={o.img} alt="" /> : <span className="trail-ico">{TRAIL_ICONS[o.id]}</span>}
                  <span>{o.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="card colors">
            <h4>Colours</h4>
            {([['primary', 'Outfit'], ['secondary', 'Ride'], ['accent', 'Details']] as const).map(([k, label]) => (
              <div key={k} className="color-row">
                <span>{label}</span>
                <div className="swatches">
                  {SWATCHES.map((c) => (
                    <button key={c} style={{ background: c }} className={draft[k] === c ? 'on' : ''} onClick={() => update({ [k]: c })} aria-label={c} />
                  ))}
                  <input type="color" value={draft[k]} onChange={(e) => update({ [k]: e.target.value })} aria-label={`Custom ${label} colour`} />
                </div>
              </div>
            ))}
            {human && (
              <div className="color-row">
                <span>Skin</span>
                <div className="swatches">
                  {SKINS.map((c) => (
                    <button key={c} style={{ background: c }} className={draft.skin === c ? 'on' : ''} onClick={() => update({ skin: c })} aria-label={c} />
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="card name-card">
            <label>
              <span>Mascot name</span>
              <input maxLength={16} value={draft.name} onChange={(e) => update({ name: e.target.value })} placeholder="Name your mascot" />
            </label>
            <div className="brand-row">
              {logo ? <img src={logo} alt="Your logo" className="logo-thumb" /> : <div className="logo-thumb empty">LOGO</div>}
              <div>
                <b>Your brand</b>
                <p>Upload a logo: the game picks up its colours and it can appear on your mascot's ride.</p>
                <div className="row">
                  <label className="btn small">
                    {logo ? 'Replace logo' : 'Upload logo'}
                    <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={(e) => { void uploadLogo(e.target.files?.[0]); e.target.value = ''; }} />
                  </label>
                  {logo && (
                    <label className="switch">
                      <input type="checkbox" checked={draft.showLogo} onChange={(e) => update({ showLogo: e.target.checked })} />
                      <span />
                      Show on ride
                    </label>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="studio-actions">
            <button className="btn primary big" disabled={saving} onClick={() => (selected !== null && !dirty ? saveExisting(true) : selected !== null ? saveExisting(true) : saveNew(true))}>
              ✈ Fly this character
            </button>
            <button className="btn" disabled={saving || characters.length >= 10} onClick={() => saveNew(false)}>Save as new look</button>
            {selected !== null && dirty && <button className="btn" disabled={saving} onClick={() => saveExisting(false)}>Update saved look</button>}
          </div>

          {characters.length > 0 && (
            <div className="card">
              <h4>Saved looks <small>{characters.length}/10</small></h4>
              <div className="looks">
                {characters.map((c) => (
                  <div key={c.id} className={`look ${selected === c.id ? 'sel' : ''}`}>
                    <button onClick={() => { setDraft({ ...defaultCharacter(user?.name ?? ''), ...c.config }); setSelected(c.id); }}>
                      <img src={thumb({ ...defaultCharacter(''), ...c.config }, 'happy', logo)} alt="" />
                      <span>{c.config.name || 'Unnamed'}</span>
                      {c.active && <em>FLYING</em>}
                    </button>
                    <button className="del" onClick={() => remove(c.id)} aria-label="Delete look">×</button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export { myCharacter };
