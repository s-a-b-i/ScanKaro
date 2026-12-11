import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import Site from './site/Site';
import { applyTheme } from './lib/theme';
import './styles.css';

applyTheme();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Site />
  </StrictMode>,
);
