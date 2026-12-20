import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import PrototypeApp from './prototype/App';
import ToastProvider from './prototype/components/shared/Toast';
import { ThemeProvider } from './prototype/lib/theme';
import { RealDataProvider } from './prototype/data/real-data';
import { TokenLogin } from './components/token-login';
import { AUTH_REQUIRED_EVENT, getApiToken } from './lib/auth';
import './prototype/index.css';

function PersonalAuthGate({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(() => getApiToken());

  useEffect(() => {
    const onAuthRequired = () => setToken(null);
    window.addEventListener(AUTH_REQUIRED_EVENT, onAuthRequired);
    return () => window.removeEventListener(AUTH_REQUIRED_EVENT, onAuthRequired);
  }, []);

  if (!token) {
    return <TokenLogin onAuthenticated={() => setToken(getApiToken())} />;
  }

  return <>{children}</>;
}

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('#root not found');

createRoot(rootEl).render(
  <BrowserRouter>
    <ThemeProvider>
      <ToastProvider>
        <PersonalAuthGate>
          <RealDataProvider>
            <PrototypeApp />
          </RealDataProvider>
        </PersonalAuthGate>
      </ToastProvider>
    </ThemeProvider>
  </BrowserRouter>,
);
