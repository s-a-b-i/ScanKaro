import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import Site from './site/Site';
import Workbench from './site/Workbench';
import { EXT_BUILD } from './lib/build';
import { applyTheme } from './lib/theme';
import './styles.css';

applyTheme();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {EXT_BUILD ? <Workbench /> : <Site />}
  </StrictMode>,
);
