import React from 'react';
import ReactDOM from 'react-dom/client';
import { Toaster } from 'react-hot-toast';
import App from './App.jsx';
import './index.css';
import { registerServiceWorker } from './lib/pwa.js';

/**
 * Entry point for the React application.
 * Initializes the root element, renders the App component, and configures global notification toasts.
 */
const redirectPath = new URLSearchParams(window.location.search).get('path');
if (redirectPath && redirectPath.startsWith('/')) {
  window.history.replaceState({}, '', redirectPath);
}

// Makes Qreek installable and lets it receive notifications (public/sw.js).
registerServiceWorker();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
    <Toaster
      position="top-right"
      toastOptions={{
        style: {
          background: 'var(--surface-2)',
          color: 'var(--text)',
          border: '1px solid var(--border)',
          fontFamily: 'var(--font-body)',
        },
        success: { iconTheme: { primary: 'var(--teal)', secondary: 'var(--text-inv)' } },
        error:   { iconTheme: { primary: 'var(--red)',  secondary: 'var(--text-inv)' } },
      }}
    />
  </React.StrictMode>
);
