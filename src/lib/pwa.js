/**
 * Installable app (PWA) helpers.
 *
 * - registerServiceWorker(): registers /sw.js, which makes Qreek installable and
 *   receives push notifications. Called once from main.jsx.
 * - Android/Chrome/Edge fire `beforeinstallprompt` when the app can be installed.
 *   We keep that event so an "Install" button can open the browser's own dialog.
 * - iPhone/iPad Safari never fires it; users add the app from the Share menu, so
 *   the UI shows those steps instead.
 */

let deferredPrompt = null;
const listeners = new Set();

function emit() {
  listeners.forEach((fn) => {
    try { fn(); } catch { /* listener errors must not break others */ }
  });
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault(); // we show our own banner instead of Chrome's mini-infobar
    deferredPrompt = event;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    emit();
  });
}

export function registerServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.warn('Service worker registration failed:', err);
    });
  });
}

/** Subscribe to install-state changes. Returns an unsubscribe function. */
export function onInstallStateChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** True when Qreek is running as an installed app (home-screen icon). */
export function isStandalone() {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

export function isIOS() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  // iPadOS 13+ reports itself as a Mac, but has touch.
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
}

export function isMobile() {
  if (typeof navigator === 'undefined') return false;
  return isIOS() || /Android|Mobi/i.test(navigator.userAgent || '');
}

/** True when the browser has offered an install dialog we can open. */
export function canPromptInstall() {
  return Boolean(deferredPrompt);
}

/** Opens the browser's install dialog. Resolves to 'accepted', 'dismissed' or 'unavailable'. */
export async function promptInstall() {
  if (!deferredPrompt) return 'unavailable';
  const event = deferredPrompt;
  deferredPrompt = null;
  event.prompt();
  const choice = await event.userChoice.catch(() => ({ outcome: 'dismissed' }));
  emit();
  return choice?.outcome || 'dismissed';
}
