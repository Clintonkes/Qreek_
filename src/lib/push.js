/**
 * Browser / installed-app notifications (Web Push).
 *
 * Flow: permission (must come from a tap) -> subscribe with the server's public key
 * -> save the subscription to the backend. After that the backend can alert this
 * device when money comes in, even when Qreek is closed.
 *
 * iPhone/iPad only allow this inside the installed app (iOS 16.4+), so on Safari in
 * a normal tab pushSupport() reports 'needs-install'.
 */
import axios from 'axios';
import client from '../api/client.js';
import { getApiBaseUrl } from './runtimeConfig.js';
import { isIOS, isStandalone } from './pwa.js';

function urlBase64ToUint8Array(value) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

/** 'supported' | 'needs-install' | 'unsupported' */
export function pushSupport() {
  if (typeof window === 'undefined') return 'unsupported';
  const hasApis = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (hasApis) return 'supported';
  if (isIOS() && !isStandalone()) return 'needs-install';
  return 'unsupported';
}

/** 'granted' | 'denied' | 'default' | 'unsupported' */
export function pushPermission() {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

async function registration() {
  return (await navigator.serviceWorker.getRegistration('/')) || navigator.serviceWorker.register('/sw.js');
}

async function saveSubscription(subscription) {
  await client.post('/push/subscriptions', { ...subscription.toJSON(), userAgent: navigator.userAgent });
}

async function subscribeThisDevice() {
  const { data } = await client.get('/push/public-key');
  const reg = await registration();
  await navigator.serviceWorker.ready;
  let subscription = await reg.pushManager.getSubscription();
  if (!subscription) {
    subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(data.publicKey),
    });
  }
  await saveSubscription(subscription);
  return subscription;
}

/**
 * Turns notifications on. Call from a button tap (browsers, and iOS especially,
 * refuse the permission prompt otherwise). Throws with a user-friendly message.
 */
export async function enablePush() {
  const support = pushSupport();
  if (support === 'needs-install') throw new Error('Install Qreek on your home screen first, then turn on notifications from the app.');
  if (support !== 'supported') throw new Error('This browser does not support notifications.');

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(permission === 'denied'
      ? 'Notifications are blocked. Allow them for Qreek in your browser or phone settings.'
      : 'Notifications were not turned on.');
  }
  try {
    await subscribeThisDevice();
  } catch (err) {
    if (err?.response?.status === 503) throw new Error('Notifications are not available yet. Please try again later.');
    throw new Error('Could not turn on notifications. Check your connection and try again.');
  }
}

/** Is this device currently subscribed? */
export async function isPushEnabled() {
  if (pushSupport() !== 'supported' || pushPermission() !== 'granted') return false;
  const reg = await navigator.serviceWorker.getRegistration('/');
  return Boolean(await reg?.pushManager.getSubscription());
}

/**
 * Silent sync after login: if this device already allowed notifications, make sure
 * the backend has its subscription for the user who is logged in now. Never prompts.
 */
export async function syncPush() {
  if (pushSupport() !== 'supported' || pushPermission() !== 'granted') return;
  try {
    await subscribeThisDevice();
  } catch (err) {
    console.warn('Could not sync notifications:', err);
  }
}

/** Turns notifications off for this device. */
export async function disablePush() {
  if (pushSupport() !== 'supported') return;
  const reg = await navigator.serviceWorker.getRegistration('/');
  const subscription = await reg?.pushManager.getSubscription();
  if (!subscription) return;
  await client.delete('/push/subscriptions', { data: subscription.toJSON() }).catch(() => {});
  await subscription.unsubscribe().catch(() => {});
}

export async function sendTestPush() {
  const { data } = await client.post('/push/test');
  return data;
}

/**
 * On logout: stop sending this account's alerts to this device, so the next person
 * using the phone doesn't see them. Uses the token directly because the session is
 * being cleared at the same time. Best-effort.
 */
export async function forgetDeviceOnLogout(token) {
  try {
    if (!token || pushSupport() !== 'supported') return;
    const reg = await navigator.serviceWorker.getRegistration('/');
    const subscription = await reg?.pushManager.getSubscription();
    if (!subscription) return;
    await axios.delete(`${getApiBaseUrl()}/push/subscriptions`, {
      data: subscription.toJSON(),
      headers: { Authorization: `Bearer ${token}` },
      timeout: 5000,
    });
  } catch {
    /* logging out must never fail because of this */
  }
}
