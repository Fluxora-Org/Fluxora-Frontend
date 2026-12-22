import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { initTheme } from './theme/ThemeProvider';
import './index.css'; /* Tailwind, design tokens, and global app styles */
import './styles/accessibility.css'; /* Global focus management & a11y */
import { HelmetProvider } from 'react-helmet-async';
import { isSupportedBrowser } from './lib/browserSupport';
import { config, configError, describeConfigForLog } from './lib/config';
import { addLogSink, logger } from './lib/logger';
import { initLogTransport } from './lib/logTransport';
import { initWebVitals } from './lib/webVitals';
import { registerServiceWorker } from './lib/registerServiceWorker';

const root = document.getElementById('root')!;

if (configError) {
  throw new Error(
    `Application failed to start: Configuration invalid.\n` +
      configError.errors.map((e: { message: string }) => `- ${e.message}`).join('\n')
  );
}

if (import.meta.env.DEV) {
  logger.debug('[Startup] Active configuration', describeConfigForLog(config));
}

// Ship sampled, redacted log entries to the configured endpoint. When
// VITE_LOG_ENDPOINT is unset (the default) this is a no-op.
const logTransport = initLogTransport(config.logEndpoint);
if (logTransport) {
  addLogSink((entry) => logTransport.push(entry));
}

if (!isSupportedBrowser(navigator.userAgent)) {
  ReactDOM.createRoot(root).render(
    <main className="browser-support-message" role="alert">
      <h1>Browser not supported</h1>
      <p>
        Fluxora needs a recent version of Chrome 109+, Edge 109+, Firefox 115+,
        or Safari 16.4+. Update your browser to use the app.
      </p>
    </main>,
  );
} else {
  initWebVitals();

  // Resolve and apply the theme before React renders to prevent a flash of the
  // wrong theme (FOUC). The ThemeProvider owns it from here on.
  initTheme();

  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <HelmetProvider>
        <App />
      </HelmetProvider>
    </React.StrictMode>
  );

  // Register the PWA service worker (no-op in dev, Playwright, or on
  // browsers without `serviceWorker`). The update prompt is wired via a
  // CustomEvent the toast layer can listen to without creating a new
  // import cycle — follow-up in #2045 can lift this straight into
  // ToastProvider.
  registerServiceWorker({
    onUpdateAvailable: ({ reload }) => {
      window.dispatchEvent(
        new CustomEvent('fluxora:sw-update-available', { detail: { reload } }),
      );
    },
  });
}
