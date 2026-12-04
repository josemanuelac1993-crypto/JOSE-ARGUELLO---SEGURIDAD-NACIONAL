import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { FirebaseProvider } from './contexts/FirebaseContext.tsx';
import './index.css';

const GMP_ERROR_CODES = [
  'RefererNotAllowedMapError',
  'InvalidKeyMapError',
  'ApiNotActivatedMapError',
  'BillingNotEnabledMapError',
  'ApiProjectMapError',
  'OverQuotaMapError',
  'QuotaExceededError',
  'ExpiredKeyMapError',
  'DeletedApiProjectMapError',
] as const;

let lastDetectedGmpErrorCode: string | null = null;

// Early global listener and console tap for Google Maps Platform auth, domain & quota diagnostics
(window as any).gm_authFailure = () => {
  const code = lastDetectedGmpErrorCode || 'AuthFailureMapError';
  window.dispatchEvent(
    new CustomEvent('gmp-maps-error', {
      detail: { code },
    })
  );
  if (
    !lastDetectedGmpErrorCode ||
    lastDetectedGmpErrorCode === 'OverQuotaMapError' ||
    lastDetectedGmpErrorCode === 'QuotaExceededError'
  ) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
};

const origError = console.error;
console.error = (...args: unknown[]) => {
  origError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  const matchedCode = GMP_ERROR_CODES.find((code) => msg.includes(code));
  if (matchedCode) {
    lastDetectedGmpErrorCode = matchedCode;
    window.dispatchEvent(
      new CustomEvent('gmp-maps-error', {
        detail: { code: matchedCode, message: msg },
      })
    );
  }
  if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <FirebaseProvider>
        <App />
      </FirebaseProvider>
    </ErrorBoundary>
  </StrictMode>,
);
