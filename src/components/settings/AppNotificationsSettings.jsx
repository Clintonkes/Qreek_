// AppNotificationsSettings.jsx: the "App & notifications" block in Settings.
// Shows whether Qreek is installed on this device and lets the user turn
// notifications on/off and send themselves a test alert.
import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Bell, BellSlash, CheckCircle, DeviceMobile, PaperPlaneTilt } from 'phosphor-react';
import Button from '../ui/Button.jsx';
import { canPromptInstall, isIOS, isStandalone, onInstallStateChange, promptInstall } from '../../lib/pwa.js';
import { disablePush, enablePush, isPushEnabled, pushPermission, pushSupport, sendTestPush } from '../../lib/push.js';

const row = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap', padding: '0.85rem 0' };
const label = { display: 'flex', alignItems: 'center', gap: '0.6rem', color: 'var(--text)', fontSize: '0.92rem', fontWeight: 600 };
const hint = { color: 'var(--text-2)', fontSize: '0.82rem', marginTop: 4, lineHeight: 1.5 };

export default function AppNotificationsSettings() {
  const [installed, setInstalled] = useState(isStandalone());
  const [canInstall, setCanInstall] = useState(canPromptInstall());
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState('');
  const support = pushSupport();
  const permission = pushPermission();

  useEffect(() => {
    isPushEnabled().then(setEnabled).catch(() => setEnabled(false));
    return onInstallStateChange(() => {
      setInstalled(isStandalone());
      setCanInstall(canPromptInstall());
    });
  }, []);

  const run = (name, fn) => async () => {
    setBusy(name);
    try { await fn(); } catch (err) { toast.error(err?.response?.data?.detail || err.message || 'Something went wrong.'); }
    finally { setBusy(''); }
  };

  const turnOn = run('on', async () => {
    await enablePush();
    setEnabled(true);
    toast.success('Notifications are on for this device.');
  });
  const turnOff = run('off', async () => {
    await disablePush();
    setEnabled(false);
    toast.success('Notifications are off for this device.');
  });
  const test = run('test', async () => {
    const { delivered } = await sendTestPush();
    toast.success(`Test sent to ${delivered} device${delivered === 1 ? '' : 's'}. It should pop up in a few seconds.`);
  });
  const install = run('install', async () => {
    const outcome = await promptInstall();
    if (outcome === 'accepted') toast.success('Qreek is installed. Open it from your home screen.');
  });

  let notifyHint = 'Get an alert when money comes into your links, pools or payroll, even when Qreek is closed.';
  if (support === 'needs-install') notifyHint = 'On iPhone, add Qreek to your home screen first (Share → Add to Home Screen), then turn notifications on from the app.';
  else if (support === 'unsupported') notifyHint = 'This browser does not support notifications. Try Chrome, Edge, Firefox or Safari.';
  else if (permission === 'denied') notifyHint = 'Notifications are blocked for Qreek. Allow them in your browser or phone settings, then come back here.';

  return (
    <div>
      <div style={{ ...row, paddingTop: 0, borderBottom: '1px solid var(--border)' }}>
        <div style={{ flex: '1 1 240px' }}>
          <div style={label}><DeviceMobile size={18} color="var(--teal)" /> Qreek app</div>
          <div style={hint}>
            {installed
              ? 'You are using the installed app on this device.'
              : isIOS()
                ? 'Install it from Safari: tap Share, then Add to Home Screen.'
                : 'Install Qreek to open it from your home screen like any other app.'}
          </div>
        </div>
        {installed ? (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--teal)', fontSize: '0.85rem', fontWeight: 600 }}>
            <CheckCircle size={18} weight="fill" /> Installed
          </span>
        ) : canInstall ? (
          <Button variant="secondary" onClick={install} disabled={busy === 'install'}>Install</Button>
        ) : null}
      </div>

      <div style={row}>
        <div style={{ flex: '1 1 240px' }}>
          <div style={label}>
            {enabled ? <Bell size={18} color="var(--teal)" /> : <BellSlash size={18} color="var(--text-3)" />}
            Notifications {enabled ? 'on' : 'off'}
          </div>
          <div style={hint}>{notifyHint}</div>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {enabled ? (
            <>
              <Button variant="secondary" onClick={test} disabled={busy === 'test'}>
                <PaperPlaneTilt size={16} /> {busy === 'test' ? 'Sending…' : 'Send test'}
              </Button>
              <Button variant="secondary" onClick={turnOff} disabled={busy === 'off'}>Turn off</Button>
            </>
          ) : support === 'supported' && permission !== 'denied' ? (
            <Button onClick={turnOn} disabled={busy === 'on'}>{busy === 'on' ? 'Turning on…' : 'Turn on'}</Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
