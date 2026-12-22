import { createRoot } from 'react-dom/client';
import { App } from './App';
import { forwardFromOldAddress } from './move';
import './styles.css';

// The old address's front page only forwards to the new one (move.ts).
forwardFromOldAddress().then((gone) => {
  if (!gone) createRoot(document.getElementById('root')!).render(<App />);
});
