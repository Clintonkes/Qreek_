/**
 * @file Send.jsx
 * @description Send money to one or more people in one payment.
 * Flow: add people (by Qreek code or bank account) with the same or different
 * amounts → review the total → get one account number to transfer the total to
 * → watch every person get paid (/send/:reference).
 *
 * A Qreek code is the code of someone's personal payment link, so it works like
 * an account number: share it, the sender types it in here, and the money goes
 * to the bank account behind that link.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, Link as RouterLink } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { Plus, Trash, Bank, Clock, ShareNetwork, CheckCircle, WarningCircle, PaperPlaneTilt, ArrowLeft } from 'phosphor-react';
import AppShell from '../components/layout/AppShell.jsx';
import Button from '../components/ui/Button.jsx';
import Input from '../components/ui/Input.jsx';
import BankSelect from '../components/ui/BankSelect.jsx';
import CopyButton from '../components/ui/CopyButton.jsx';
import Spinner from '../components/ui/Spinner.jsx';
import { getBanks } from '../api/payroll.js';
import { verifyBankAccount } from '../api/paymentLinks.js';
import { getMyQreekCode, resolveQreekCode, quoteSend, startSend, getSend, listSends } from '../api/send.js';
import { getUserFriendlyError } from '../lib/utils.js';

const MAX_PEOPLE = 20;
const FMT = v => `₦${Number(v || 0).toLocaleString('en-NG', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const formatCode = c => (c || '').replace(/(.{4})(?=.)/g, '$1 ');
// Accepts "ab12 cd34", "AB12-CD34" or a pasted qreekfinance.org/p/AB12CD34 link.
const cleanCode = raw => {
  const s = String(raw || '').trim();
  const tail = s.includes('/p/') ? s.split('/p/').pop() : s;
  return tail.replace(/[^a-z0-9]/gi, '').toUpperCase();
};

let rowSeq = 0;
const newRow = () => ({ id: ++rowSeq, mode: 'code', code: '', bank_account: '', bank_code: '', amount: '', check: { state: 'idle', name: '' } });

const card = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', padding: '1.25rem' };
const label = { fontSize: '0.7rem', color: 'var(--text-3)', fontFamily: 'var(--font-display)', textTransform: 'uppercase', letterSpacing: '0.06em' };

export default function Send() {
  const { reference } = useParams();
  return (
    <AppShell title="Send money">
      {reference ? <SendStatus reference={reference} /> : <SendForm />}
    </AppShell>
  );
}

// ── Your Qreek code ──────────────────────────────────────────────────────────

function MyCodeCard() {
  const [mine, setMine] = useState(undefined);
  useEffect(() => { getMyQreekCode().then(setMine).catch(() => setMine(null)); }, []);
  if (mine === undefined) return null;

  if (!mine?.code) {
    return (
      <div style={{ ...card, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontWeight: 700, marginBottom: '0.2rem' }}>Get your Qreek code</div>
          <div style={{ fontSize: '0.82rem', color: 'var(--text-2)' }}>Create your payment link and its code becomes your Qreek code. People type it in to pay you.</div>
        </div>
        <RouterLink to="/payment-links"><Button variant="secondary">Set it up</Button></RouterLink>
      </div>
    );
  }

  const share = async () => {
    const text = `Pay me on Qreek. My Qreek code is ${formatCode(mine.code)}, or use ${mine.url}`;
    if (navigator.share) {
      try { await navigator.share({ title: 'My Qreek code', text, url: mine.url }); } catch { /* closed */ }
    } else {
      await navigator.clipboard.writeText(text);
      toast.success('Copied. Paste it anywhere.');
    }
  };

  return (
    <div style={{ ...card, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
      <div>
        <div style={label}>Your Qreek code</div>
        <div style={{ fontFamily: 'var(--font-mono)', fontSize: '1.5rem', fontWeight: 700, letterSpacing: '0.08em', color: 'var(--teal)' }}>{formatCode(mine.code)}</div>
        <div style={{ fontSize: '0.78rem', color: 'var(--text-3)' }}>Pays into {mine.bank_name} {mine.bank_account}</div>
      </div>
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
        <CopyButton text={mine.code} />
        <Button variant="secondary" onClick={share}><ShareNetwork size={16} /> Share</Button>
      </div>
    </div>
  );
}

// ── The form ─────────────────────────────────────────────────────────────────

function SendForm() {
  const navigate = useNavigate();
  const [banks, setBanks] = useState([]);
  const [rows, setRows] = useState([newRow()]);
  const [sameAmount, setSameAmount] = useState(false);
  const [commonAmount, setCommonAmount] = useState('');
  const [description, setDescription] = useState('');
  const [quote, setQuote] = useState(null);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState([]);

  useEffect(() => {
    getBanks().then(d => setBanks(d.banks || [])).catch(() => {});
    listSends().then(d => setHistory(d.sends || [])).catch(() => {});
  }, []);

  const update = (id, patch) => { setQuote(null); setRows(rs => rs.map(r => (r.id === id ? { ...r, ...patch } : r))); };
  const amountOf = r => Number(sameAmount ? commonAmount : r.amount) || 0;
  const total = useMemo(() => rows.reduce((s, r) => s + amountOf(r), 0), [rows, sameAmount, commonAmount]);

  const checkCode = async (row, raw = row.code) => {
    const code = cleanCode(raw);
    if (code.length < 6) { update(row.id, { check: { state: 'idle', name: '' } }); return; }
    update(row.id, { code, check: { state: 'checking', name: '' } });
    try {
      const r = await resolveQreekCode(code);
      if (r.is_self) update(row.id, { check: { state: 'failed', name: "That's your own Qreek code." } });
      else update(row.id, { check: { state: 'verified', name: `${r.name} · ${r.bank_name} ${r.bank_account}` } });
    } catch {
      update(row.id, { check: { state: 'failed', name: 'No active Qreek code found.' } });
    }
  };

  const checkBank = async (row, patch = {}) => {
    const acct = patch.bank_account ?? row.bank_account;
    const bankCode = patch.bank_code ?? row.bank_code;
    if (!/^\d{10}$/.test(acct) || !bankCode) return;
    update(row.id, { ...patch, check: { state: 'checking', name: '' } });
    try {
      const v = await verifyBankAccount({ bank_account: acct, bank_code: bankCode });
      update(row.id, { check: { state: 'verified', name: v?.account_name || 'Verified' } });
    } catch {
      update(row.id, { check: { state: 'failed', name: 'Bank account could not be verified.' } });
    }
  };

  const payload = () => ({
    description: description.trim(),
    recipients: rows.map(r => (r.mode === 'code'
      ? { qreek_code: cleanCode(r.code), amount: amountOf(r) }
      : { bank_account: r.bank_account, bank_code: r.bank_code, amount: amountOf(r) })),
  });

  const review = async () => {
    if (!description.trim()) { toast.error('Say what the money is for.'); return; }
    const bad = rows.findIndex(r => amountOf(r) < 100);
    if (bad >= 0) { toast.error(`Person ${bad + 1}: the minimum is ₦100.`); return; }
    const unchecked = rows.findIndex(r => r.check.state === 'failed');
    if (unchecked >= 0) { toast.error(`Person ${unchecked + 1}: ${rows[unchecked].check.name}`); return; }
    setBusy(true);
    try {
      setQuote(await quoteSend(payload()));
    } catch (err) {
      toast.error(getUserFriendlyError(err, 'Could not check these people. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    setBusy(true);
    try {
      const res = await startSend({ ...payload(), idempotency_key: crypto.randomUUID() });
      navigate(`/send/${res.tx_ref}`);
    } catch (err) {
      toast.error(getUserFriendlyError(err, 'Could not start this send. Please try again.'));
      setBusy(false);
    }
  };

  const tab = (row, mode, text) => (
    <button
      type="button"
      onClick={() => update(row.id, { mode, check: { state: 'idle', name: '' } })}
      style={{
        flex: 1, padding: '0.4rem', fontSize: '0.78rem', borderRadius: 'var(--radius-sm)', cursor: 'pointer',
        border: '1px solid ' + (row.mode === mode ? 'var(--teal-border)' : 'var(--border)'),
        background: row.mode === mode ? 'var(--teal-faint)' : 'transparent',
        color: row.mode === mode ? 'var(--teal)' : 'var(--text-2)', fontFamily: 'var(--font-display)', fontWeight: 600,
      }}
    >{text}</button>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', maxWidth: 760 }}>
      <div>
        <h1 style={{ fontSize: '1.4rem', marginBottom: '0.2rem' }}>Send money</h1>
        <p style={{ color: 'var(--text-2)', fontSize: '0.85rem' }}>Pay one person or up to {MAX_PEOPLE} at once, in one bank transfer. Use their Qreek code or bank account.</p>
      </div>

      <MyCodeCard />

      <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: 'var(--text-2)', cursor: 'pointer' }}>
          <input type="checkbox" checked={sameAmount} onChange={e => { setQuote(null); setSameAmount(e.target.checked); }} />
          Same amount for everyone
        </label>
        {sameAmount && (
          <Input label="Amount each (₦)" type="number" inputMode="decimal" value={commonAmount} onChange={e => { setQuote(null); setCommonAmount(e.target.value); }} placeholder="5000" />
        )}

        {rows.map((row, i) => (
          <div key={row.id} style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: '0.9rem', display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ ...label, color: 'var(--text-2)' }}>Person {i + 1}</span>
              {rows.length > 1 && (
                <button type="button" onClick={() => { setQuote(null); setRows(rs => rs.filter(r => r.id !== row.id)); }} title="Remove" style={{ background: 'none', border: 'none', color: 'var(--red)', cursor: 'pointer', display: 'flex' }}>
                  <Trash size={16} />
                </button>
              )}
            </div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              {tab(row, 'code', 'Qreek code')}
              {tab(row, 'bank', 'Bank account')}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {row.mode === 'code' ? (
                <Input
                  label="Qreek code"
                  value={row.code}
                  onChange={e => update(row.id, { code: e.target.value.toUpperCase(), check: { state: 'idle', name: '' } })}
                  onBlur={() => checkCode(row)}
                  onPaste={e => { const t = e.clipboardData.getData('text'); e.preventDefault(); checkCode(row, t); }}
                  placeholder="AB12 CD34"
                  style={{ fontFamily: 'var(--font-mono)', letterSpacing: '0.08em' }}
                />
              ) : (
                <>
                  <Input
                    label="Account number"
                    value={row.bank_account}
                    inputMode="numeric"
                    onChange={e => update(row.id, { bank_account: e.target.value.replace(/\D/g, '').slice(0, 10), check: { state: 'idle', name: '' } })}
                    onBlur={() => checkBank(row)}
                    placeholder="0123456789"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  />
                  <BankSelect label="Bank" banks={banks} value={row.bank_code} onChange={v => checkBank(row, { bank_code: v })} />
                </>
              )}
              {!sameAmount && (
                <Input label="Amount (₦)" type="number" inputMode="decimal" value={row.amount} onChange={e => update(row.id, { amount: e.target.value })} placeholder="5000" />
              )}
            </div>
            {row.check.state !== 'idle' && (
              <div style={{ fontSize: '0.78rem', color: row.check.state === 'verified' ? 'var(--green)' : row.check.state === 'failed' ? 'var(--red)' : 'var(--text-3)' }}>
                {row.check.state === 'checking' ? 'Checking…' : row.check.name}
              </div>
            )}
          </div>
        ))}

        {rows.length < MAX_PEOPLE && (
          <Button variant="secondary" onClick={() => { setQuote(null); setRows(rs => [...rs, newRow()]); }}><Plus size={16} /> Add another person</Button>
        )}

        <Input label="What is it for?" value={description} onChange={e => { setQuote(null); setDescription(e.target.value.slice(0, 80)); }} placeholder="Papa's 70th contribution" />

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <div style={{ fontSize: '0.85rem', color: 'var(--text-2)' }}>
            {rows.length} {rows.length === 1 ? 'person' : 'people'} · <strong style={{ color: 'var(--teal)', fontFamily: 'var(--font-mono)' }}>{FMT(total)}</strong>
          </div>
          {!quote && <Button onClick={review} loading={busy}>Review</Button>}
        </div>

        {quote && (
          <div style={{ background: 'var(--teal-faint)', border: '1px solid var(--teal-border)', borderRadius: 'var(--radius)', padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {quote.recipients.map((r, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', fontSize: '0.85rem' }}>
                <span>{r.name} <span style={{ color: 'var(--text-3)', fontSize: '0.75rem' }}>{r.bank_name} {r.bank_account}</span></span>
                <strong style={{ fontFamily: 'var(--font-mono)' }}>{FMT(r.amount)}</strong>
              </div>
            ))}
            <div style={{ borderTop: '1px solid var(--teal-border)', margin: '0.25rem 0' }} />
            {[
              ['Qreek fee (0.25%)', quote.qreek_fee],
              ['Payment processing', quote.provider_fee],
            ].map(([k, v]) => (
              <div key={k} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: 'var(--text-2)' }}><span>{k}</span><span style={{ fontFamily: 'var(--font-mono)' }}>{FMT(v)}</span></div>
            ))}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}><span>You transfer</span><span style={{ fontFamily: 'var(--font-mono)', color: 'var(--teal)' }}>{FMT(quote.checkout_amount)}</span></div>
            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', marginTop: '0.5rem' }}>
              <Button variant="secondary" onClick={() => setQuote(null)} disabled={busy}>Edit</Button>
              <Button onClick={confirm} loading={busy}><PaperPlaneTilt size={16} /> Get account number</Button>
            </div>
          </div>
        )}
      </div>

      {history.length > 0 && (
        <div style={card}>
          <div style={{ fontWeight: 700, marginBottom: '0.75rem' }}>Recent sends</div>
          {history.map(s => (
            <RouterLink key={s.reference} to={`/send/${s.reference}`} style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.6rem 0', borderTop: '1px solid var(--border)', color: 'inherit', textDecoration: 'none', fontSize: '0.85rem' }}>
              <span>{s.description} <span style={{ color: 'var(--text-3)', fontSize: '0.75rem' }}>· {s.recipients.length} {s.recipients.length === 1 ? 'person' : 'people'} · {new Date(s.created_at + 'Z').toLocaleDateString()}</span></span>
              <span style={{ fontFamily: 'var(--font-mono)' }}>{FMT(s.recipients_total)} <span style={{ fontSize: '0.72rem', color: s.status === 'completed' ? 'var(--green)' : 'var(--text-3)' }}>{s.status === 'completed' ? 'paid' : s.status}</span></span>
            </RouterLink>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Pay and watch ────────────────────────────────────────────────────────────

// Flutterwave splits the payment straight into each person's account at the point of
// payment; their bank is credited when Flutterwave settles (normally next business day).
const PAYOUT_LABEL = {
  split_pending: ['Waiting for your payment', 'var(--text-3)'],
  split_settlement: ['Sent: lands in their bank by next business day', 'var(--green)'],
  failed: ['Not sent', 'var(--red)'],
};

function SendStatus({ reference }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    let stop = false;
    const load = () => getSend(reference)
      .then(d => { if (!stop) setData(d); })
      .catch(err => { if (!stop) setError(getUserFriendlyError(err, 'Could not load this send.')); });
    load();
    const poll = setInterval(load, 5000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { stop = true; clearInterval(poll); clearInterval(tick); };
  }, [reference]);

  if (error) return <div style={card}>{error} <RouterLink to="/send">Back</RouterLink></div>;
  if (!data) return <div style={{ display: 'flex', justifyContent: 'center', padding: '3rem' }}><Spinner /></div>;

  const batch = data.batch;
  const waiting = batch.status === 'pending' && data.account_number;
  const secondsLeft = data.expires_at ? Math.max(0, Math.floor((new Date(data.expires_at).getTime() - now) / 1000)) : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', maxWidth: 640 }}>
      <RouterLink to="/send" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: 'var(--text-2)', fontSize: '0.85rem', textDecoration: 'none' }}><ArrowLeft size={14} /> Send money</RouterLink>
      <div>
        <h1 style={{ fontSize: '1.3rem', marginBottom: '0.2rem' }}>{batch.description}</h1>
        <p style={{ color: 'var(--text-2)', fontSize: '0.85rem' }}>{FMT(batch.recipients_total)} to {batch.recipients.length} {batch.recipients.length === 1 ? 'person' : 'people'}</p>
      </div>

      {waiting && (
        <div style={{ background: 'var(--teal-faint)', border: '1px solid var(--teal-border)', borderRadius: 'var(--radius-lg)', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--teal)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Transfer exactly this amount to</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <Bank size={22} weight="fill" color="var(--teal)" />
            <strong>{data.account_bank}</strong>
          </div>
          {[
            ['Account number', data.account_number, true],
            ['Amount', FMT(data.transfer_amount), false],
            ...(data.transfer_note ? [['Transfer note', data.transfer_note, false]] : []),
          ].map(([k, v, mono]) => (
            <div key={k} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', borderBottom: '1px solid rgba(0,212,170,0.15)', paddingBottom: '0.4rem' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-3)' }}>{k}</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <strong style={{ fontFamily: mono ? 'var(--font-mono)' : 'inherit', letterSpacing: mono ? '0.05em' : 0 }}>{v}</strong>
                {k !== 'Transfer note' && <CopyButton text={k === 'Amount' ? String(data.transfer_amount) : String(v)} />}
              </span>
            </div>
          ))}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem', color: secondsLeft < 120 ? 'var(--red)' : 'var(--text-3)' }}>
            <Clock size={14} /> Account expires in {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem', color: 'var(--text-2)' }}>
            <Spinner size={14} /> Waiting for your transfer. This page updates by itself.
          </div>
        </div>
      )}

      {batch.status === 'failed' && (
        <div style={{ ...card, color: 'var(--red)', display: 'flex', gap: '0.5rem', alignItems: 'center' }}><WarningCircle size={18} /> This send could not be started. Nothing was charged. <RouterLink to="/send">Try again</RouterLink></div>
      )}
      {batch.status === 'completed' && (
        <div style={{ ...card, display: 'flex', gap: '0.5rem', alignItems: 'center', color: 'var(--green)' }}>
          <CheckCircle size={18} weight="fill" color="var(--green)" />
          Payment received. Each person's share has gone to their account and lands in their bank by the next business day.
        </div>
      )}

      <div style={card}>
        {batch.recipients.map((r, i) => {
          const [text, color] = batch.status === 'pending'
            ? ['Waiting for your payment', 'var(--text-3)']
            : (PAYOUT_LABEL[r.payout_status] || ['Processing', 'var(--text-3)']);
          return (
            <div key={r.reference} style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.7rem 0', borderTop: i ? '1px solid var(--border)' : 'none' }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{r.name}</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-3)' }}>{r.qreek_code ? `Qreek code ${formatCode(r.qreek_code)} · ` : ''}{r.bank_name} {r.bank_account}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.9rem' }}>{FMT(r.amount)}</div>
                <div style={{ fontSize: '0.72rem', color }}>{text}</div>
              </div>
            </div>
          );
        })}
      </div>

      {batch.status === 'completed' && (
        <div style={{ fontSize: '0.78rem', color: 'var(--text-3)' }}>
          You paid {FMT(batch.checkout_amount)}: {FMT(batch.recipients_total)} to recipients, {FMT(batch.qreek_fee)} Qreek fee, and payment processing. Ref {batch.reference}
        </div>
      )}
    </div>
  );
}
