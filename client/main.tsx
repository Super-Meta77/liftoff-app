import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App, Loader } from './App';
import { bootstrap } from './lib/net';
import { useStore } from './lib/store';
import './styles.css';

function Root() {
  const booted = useStore((s) => s.booted);
  const [minDelay, setMinDelay] = useState(false);
  useEffect(() => {
    void bootstrap();
    const t = setTimeout(() => setMinDelay(true), 700);
    return () => clearTimeout(t);
  }, []);
  return booted && minDelay ? <App /> : <Loader />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
