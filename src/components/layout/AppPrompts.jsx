// AppPrompts.jsx shows one small card after login:
//   1. On a phone, in the browser: "Install Qreek" (Android gets the real install
//      dialog; iPhone gets the Share -> Add to Home Screen steps).
//   2. Once installed (or on desktop): "Turn on notifications" so money alerts
//      arrive even when Qreek is closed.
// It also re-links this device's notifications to whoever just logged in.
import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Bell, DeviceMobile, Export, PlusCircle, DotsThreeVertical, X } from 'phosphor-react';
import { canPromptInstall, isIOS, isMobile, isStandalone, onInstallStateChange, promptInstall } from '../../lib/pwa.js';
import { enablePush, pushPermission, pushSupport, syncPush } from '../../lib/push.js';

const INSTALL_KEY = 'qreek_install_prompt_dismissed_at';
const NOTIFY_KEY = 'qreek_notify_prompt_dismissed_at';
const INSTALL_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
const NOTIFY_SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;
// After any "Not now", stay quiet for a few days instead of offering the other card.
const ANY_SNOOZE_MS = 3 * 24 * 60 * 60 * 1000;

function snoozed(key, ms) {
  try {
    const at = Number(localStorage.getItem(key) || 0);
    return at > 0 && Date.now() - at < ms;
  } catch {
    return false;
  }
}

function snooze(key) {
  try { localStorage.setItem(key, String(Date.now())); } catch { /* private mode */ }
}

function pickCard() {
  if (snoozed(INSTALL_KEY, ANY_SNOOZE_MS) || snoozed(NOTIFY_KEY, ANY_SNOOZE_MS)) return null;
  if (isMobile() && !isStandalone() && !snoozed(INSTALL_KEY, INSTALL_SNOOZE_MS)) return 'install';
  if (pushSupport() === 'supported' && pushPermission() === 'default' && !snoozed(NOTIFY_KEY, NOTIFY_SNOOZE_MS)) return 'notify';
  return null;
}

const step = { display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-2)', fontSize: '0.85rem', lineHeight: 1.5 };

export default function AppPrompts() {
  const [card, setCard] = useState(null);
  const [canInstall, setCanInstall] = useState(canPromptInstall());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    syncPush();
    // Let the dashboard paint first so the card doesn't compete with it.
    const timer = setTimeout(() => setCard(pickCard()), 1500);
    const off = onInstallStateChange(() => {
      setCanInstall(canPromptInstall());
      if (isStandalone()) setCard(pickCard());
    });
    return () => { clearTimeout(timer); off(); };
  }, []);

  if (!card) return null;

  const close = () => {
    snooze(card === 'install' ? INSTALL_KEY : NOTIFY_KEY);
    setCard(null);
  };

  const install = async () => {
    const outcome = await promptInstall();
    if (outcome === 'accepted') {
      toast.success('Qreek is installed. Open it from your home screen.');
      setCard(pushSupport() === 'supported' && pushPermission() === 'default' ? 'notify' : null);
    }
  };

  const turnOnNotifications = async () => {
    setBusy(true);
    try {
      await enablePush();
      toast.success("Notifications are on. We'll alert you when money comes in.");
      setCard(null);
    } catch (err) {
      toast.error(err.message);
      if (pushPermission() === 'denied') setCard(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="qs-app-prompt" role="dialog" aria-label={card === 'install' ? 'Install Qreek' : 'Turn on notifications'}>
      <style>{`
        .qs-app-prompt {
          position: fixed; z-index: 60; left: 12px; right: 12px; bottom: 92px;
          background: var(--surface); border: 1px solid var(--teal-border, var(--border));
          border-radius: var(--radius-lg); padding: 1rem 1rem 1.1rem;
          box-shadow: 0 12px 40px rgba(0,0,0,0.45);
          animation: qsPromptIn 0.25s ease-out;
        }
        @media (min-width: 900px) { .qs-app-prompt { left: auto; right: 24px; bottom: 24px; width: 360px; } }
        @keyframes qsPromptIn { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: none; } }
        .qs-app-prompt button.qs-cta {
          width: 100%; margin-top: 0.9rem; background: var(--teal); color: var(--text-inv, #060e1a);
          border: 0; border-radius: var(--radius); padding: 0.75rem 1rem; font-weight: 600;
          font-family: var(--font-display, var(--font-body)); font-size: 0.95rem; cursor: pointer;
        }
        .qs-app-prompt button.qs-cta:disabled { opacity: 0.6; cursor: wait; }
      `}</style>

      <button
        onClick={close}
        aria-label="Not now"
        style={{ position: 'absolute', top: 10, right: 10, background: 'none', border: 0, color: 'var(--text-3)', cursor: 'pointer', padding: 4 }}
      >
        <X size={18} />
      </button>

      <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start', paddingRight: '1.5rem' }}>
        <img src="/icons/icon-192.png" alt="" width={44} height={44} style={{ borderRadius: 10, flexShrink: 0 }} />
        <div>
          <div style={{ fontWeight: 700, fontSize: '0.98rem', color: 'var(--text)' }}>
            {card === 'install' ? 'Get the Qreek app' : 'Know the moment you get paid'}
          </div>
          <div style={{ color: 'var(--text-2)', fontSize: '0.85rem', marginTop: 2, lineHeight: 1.5 }}>
            {card === 'install'
              ? 'Install Qreek on your home screen. It opens like an app, with no app store needed.'
              : 'Turn on notifications to get an alert whenever money comes into your links, pools or payroll.'}
          </div>
        </div>
      </div>

      {card === 'install' && canInstall && (
        <button className="qs-cta" onClick={install}>
          <DeviceMobile size={18} style={{ verticalAlign: '-3px', marginRight: 6 }} />
          Install Qreek
        </button>
      )}

      {card === 'install' && !canInstall && isIOS() && (
        <div style={{ marginTop: '0.85rem', display: 'grid', gap: '0.45rem' }}>
          <div style={step}><span>1.</span> Tap <Export size={18} color="var(--teal)" /> <strong style={{ color: 'var(--text)' }}>Share</strong> at the bottom of Safari</div>
          <div style={step}><span>2.</span> Choose <PlusCircle size={18} color="var(--teal)" /> <strong style={{ color: 'var(--text)' }}>Add to Home Screen</strong></div>
          <div style={step}><span>3.</span> Open Qreek from your home screen and turn on notifications</div>
        </div>
      )}

      {card === 'install' && !canInstall && !isIOS() && (
        <div style={{ marginTop: '0.85rem', display: 'grid', gap: '0.45rem' }}>
          <div style={step}><span>1.</span> Tap <DotsThreeVertical size={18} weight="bold" color="var(--teal)" /> the browser menu</div>
          <div style={step}><span>2.</span> Choose <strong style={{ color: 'var(--text)' }}>Install app</strong> or <strong style={{ color: 'var(--text)' }}>Add to Home screen</strong></div>
        </div>
      )}

      {card === 'notify' && (
        <button className="qs-cta" onClick={turnOnNotifications} disabled={busy}>
          <Bell size={18} style={{ verticalAlign: '-3px', marginRight: 6 }} />
          {busy ? 'Turning on…' : 'Turn on notifications'}
        </button>
      )}
    </div>
  );
}
