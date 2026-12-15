import { IN_EXTENSION } from '../lib/ext';
import { useRoute } from '../lib/router';
import { useTheme } from '../lib/theme';
import { ToastHost } from '../lib/ui';
import Catalog from './Catalog';
import Files from './Files';
import Footer from './Footer';
import Header from './Header';
import Home from './Home';
import ToolPage from './ToolPage';
import Workbench from './Workbench';
import '../ui.css';

export default function Site() {
  if (IN_EXTENSION) return <Workbench />;
  useTheme();
  const { parts } = useRoute();

  let page;
  if (parts[0] === 'tool' && parts[1]) page = <ToolPage toolKey={parts[1]} />;
  else if (parts[0] === 'tools') page = <Catalog section={parts[1]} />;
  else if (parts[0] === 'files') page = <Files />;
  else page = <Home />;

  return (
    <div className="app site">
      <Header />
      <main>{page}</main>
      <Footer />
      <ToastHost />
    </div>
  );
}
