import { useEffect, useState } from 'react';
import { get, set, useStore, type Screen } from './lib/store';
import { navigate, reportScreen, switchRoom, savePrefs } from './lib/net';
import { initAudio } from './lib/audio';
import { BottomNav, MoreScreen, Toasts, TopBar } from './components/Shell';
import { LiveBets, PlayStage } from './components/Game';
import { ChatDrawer, ChatScreen } from './components/Chat';
import { Studio } from './components/Studio';
import { Casino } from './components/Casino';
import { Cup, DevPanel, Fair, Report } from './components/Pages';
import { IntroGift, ModalHost } from './components/Modals';
import { preloadMoods, myCharacter } from './character/images';

const SCREEN_NAMES: Record<string, string> = {
  play: 'the game', studio: 'Character Studio', casino: 'Your Casino', report: 'the report', dev: 'dev panel',
  fair: 'fairness page', cup: 'the Cup', bets: 'live bets', chat: 'chat', more: 'menu',
};

function useIsMobile() {
  const q = '(max-width: 899px)';
  const [m, setM] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const mq = matchMedia(q);
    const h = () => setM(mq.matches);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, []);
  return m;
}

function route() {
  const s = get();
  const raw = location.hash.replace(/^#\/?/, '') || 'play';
  const flags = s.features.flags;
  const replace = (to: string) => history.replaceState(null, '', `#/${to}`);
  switch (raw) {
    case 'turbo':
      switchRoom('turbo');
      replace('play');
      return set({ screen: 'play' });
    case 'xray':
      if (flags.includes('xray')) { set({ xray: true }); savePrefs({ xray: true }); }
      replace('play');
      return set({ screen: 'play' });
    case 'theme':
      replace(s.screen);
      return set({ modal: { type: 'themes' } });
    case 'thanks':
      replace(s.screen);
      return set({ modal: { type: 'thanks' } });
  }
  const gates: Record<string, boolean> = {
    studio: flags.includes('studio'), casino: flags.includes('casino'), report: flags.includes('report'),
    cup: flags.includes('cup'), dev: s.user?.role === 'developer',
  };
  const known = ['play', 'studio', 'casino', 'report', 'dev', 'fair', 'cup', 'bets', 'chat', 'more'];
  if (!known.includes(raw) || gates[raw] === false) {
    replace('play');
    return set({ screen: 'play' });
  }
  set({ screen: raw as Screen });
}

export function App() {
  const screen = useStore((s) => s.screen);
  const chatOpen = useStore((s) => s.chatOpen);
  const flags = useStore((s) => s.features.flags.join(','));
  const characters = useStore((s) => s.characters);
  const mobile = useIsMobile();

  useEffect(() => {
    route();
    window.addEventListener('hashchange', route);
    return () => window.removeEventListener('hashchange', route);
  }, [flags]);

  useEffect(() => {
    reportScreen(SCREEN_NAMES[screen] ?? screen);
    window.scrollTo(0, 0);
  }, [screen]);

  useEffect(() => {
    preloadMoods(myCharacter());
  }, [characters]);

  useEffect(() => {
    const unlock = () => initAudio();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    let shown = 0;
    const t = setInterval(() => {
      const s = get();
      const mins = Math.floor((Date.now() - s.sessionStart) / 60000);
      if (mins >= 30 && mins % 30 === 0 && shown !== mins && !s.modal) {
        shown = mins;
        set({ modal: { type: 'reality', minutes: mins, net: s.balance - s.sessionStartBalance } });
      }
    }, 20000);
    return () => clearInterval(t);
  }, []);

  let page: React.ReactNode = null;
  switch (screen) {
    case 'studio': page = <Studio />; break;
    case 'casino': page = <Casino />; break;
    case 'report': page = <Report />; break;
    case 'dev': page = <DevPanel />; break;
    case 'fair': page = <Fair />; break;
    case 'cup': page = <Cup />; break;
    case 'bets': page = mobile ? <div className="page bets-page"><LiveBets /></div> : null; break;
    case 'chat': page = mobile ? <ChatScreen /> : null; break;
    case 'more': page = mobile ? <MoreScreen /> : null; break;
  }
  const showPlay = screen === 'play' || (!mobile && ['bets', 'chat', 'more'].includes(screen));

  return (
    <div className={`app ${mobile ? 'mobile' : 'desktop'}`}>
      <TopBar />
      <div className={`main ${!mobile && chatOpen ? 'with-chat' : ''}`}>
        {showPlay ? (
          <>
            {!mobile && <aside className="left"><LiveBets /></aside>}
            <section className="center"><PlayStage /></section>
          </>
        ) : (
          <section className="page-wrap">{page}</section>
        )}
        {!mobile && <ChatDrawer />}
      </div>
      {mobile && <BottomNav />}
      <Toasts />
      <ModalHost />
      <IntroGift />
    </div>
  );
}

export function Loader() {
  const boot = (window as unknown as { __BOOT__?: { name: string; brand: string } }).__BOOT__;
  const name = boot?.name && !boot.name.startsWith('__') ? boot.name : 'friend';
  const lines = [`Fuelling your casino, ${name}…`, 'Polishing the jetpack…', 'Counting demo credits…', 'Calibrating the moon…', 'Waking up the bots…'];
  const [i, setI] = useState(0);
  const err = useStore((s) => s.bootError);
  useEffect(() => {
    const t = setInterval(() => setI((x) => (x + 1) % lines.length), 900);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="loader">
      <div className="loader-jet">✈</div>
      <p>{err ? `Couldn't connect: ${err}` : lines[i]}</p>
      {err && <button className="btn" onClick={() => location.reload()}>Try again</button>}
    </div>
  );
}

export { navigate };
