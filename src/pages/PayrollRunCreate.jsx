// PayrollRunCreate.jsx assembles a payroll batch, previews totals, and hands off execution.
/**
 * @file PayrollRunCreate.jsx
 * @description Builds and pays a payroll run. Flow: load employees, select the pay period and staff, preview totals, validate the company PIN, then continue through card or bank transfer checkout.
 */
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, ArrowRight, Warning, CheckCircle, Lock, CreditCard, Bank, Gear, Eye, EyeSlash, Clock } from 'phosphor-react';
import AppShell from '../components/layout/AppShell.jsx';
import Button from '../components/ui/Button.jsx';
import Input from '../components/ui/Input.jsx';
import Spinner from '../components/ui/Spinner.jsx';
import { getEmployees, createPayrollRun, createPayrollCheckout, initPayrollBankTransfer, getPayrollCheckoutStatus, confirmPayrollCheckout, hasCompanyPaymentPin } from '../api/payroll.js';
import { feePercent, QREEK_FEES } from '../lib/payments.js';

const FMT = v => `₦${(v || 0).toLocaleString('en-NG', { maximumFractionDigits: 0 })}`;

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const YEARS  = [2025, 2026, 2027];

/**
 * Renders a summary row for an individual employee within a payroll batch preview.
 * Displays gross amount, pool fees, and the final net amount to be disbursed.
 *
 * @param {Object} props
 * @param {Object} props.entry - The payroll entry data for the employee.
 */
function SummaryRow({ entry }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '2fr 1.2fr 1fr 1fr', gap: '0', padding: '0.7rem 1rem', borderBottom: '1px solid var(--border)', fontSize: '0.85rem', alignItems: 'center' }}>
      <div>
        <div style={{ fontWeight: 600 }}>{entry.employee_name}</div>
        <div style={{ fontSize: '0.75rem', color: 'var(--text-3)' }}>{entry.bank_name} ****{entry.bank_account?.slice(-4)}</div>
      </div>
      <div style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-2)' }}>{FMT(entry.gross_amount)}</div>
      <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.78rem', color: 'var(--red)' }}>-{FMT(entry.fee)}</div>
      <div style={{ fontFamily: 'var(--font-mono)', color: 'var(--teal)', fontWeight: 600 }}>{FMT(entry.net_amount)}</div>
    </div>
  );
}

/**
 * PayrollRunCreate component - A multi-step wizard for initiating a payroll batch.
 *
 * Steps:
 * 1. Setup: Select the payroll period (month/year) and add an optional note.
 * 2. Selection: Choose which employees to include (defaults to all). Previews total cost.
 * 3. Review & Execute: Displays fee breakdown, individual net amounts, and prompts
 *    for the user's PIN to cryptographically authorize the payout run.
 * 4. Success: Confirmation screen upon successful execution.
 *
 * @returns {JSX.Element}
 */
export default function PayrollRunCreate() {
  const navigate = useNavigate();
  const now      = new Date();
  const [step,        setStep]       = useState(0);
  const [employees,   setEmployees]  = useState([]);
  const [selected,    setSelected]   = useState([]);
  const [loading,     setLoading]    = useState(true);
  const [month,       setMonth]      = useState(MONTHS[now.getMonth()]);
  const [year,        setYear]       = useState(now.getFullYear());
  const [note,        setNote]       = useState('');
  const [run,         setRun]        = useState(null);
  const [preview,     setPreview]    = useState([]);
  const [building,    setBuilding]   = useState(false);
  const [pin,         setPin]        = useState('');
  const [executing,   setExecuting]  = useState(false);
  const [selectAll,   setSelectAll]  = useState(true);
  const [pinExists,   setPinExists]  = useState(true);
  const [showPin,     setShowPin]    = useState(false);
  const [paymentConfig, setPaymentConfig] = useState(null);
  const [paymentStarted, setPaymentStarted] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('card');
  const [bankTransferDetails, setBankTransferDetails] = useState(null);
  const [bankTransferCountdown, setBankTransferCountdown] = useState(0);
  const [checkoutError, setCheckoutError] = useState('');
  const [checkingPayment, setCheckingPayment] = useState(false);
  const [flutterwaveReady, setFlutterwaveReady] = useState(typeof window !== 'undefined' && !!window.FlutterwaveCheckout);

  const pendingCheckoutKey = 'qreek:pending_payroll_checkout';

  useEffect(() => {
    getEmployees({ active_only: true })
      .then(d => { setEmployees(d.employees || []); setSelected((d.employees || []).map(e => e.id)); })
      .finally(() => setLoading(false));
    hasCompanyPaymentPin().then(r => setPinExists(r.has_payment_pin)).catch(() => {});
    try {
      const saved = JSON.parse(sessionStorage.getItem(pendingCheckoutKey) || 'null');
      if (saved?.run?.id && saved?.paymentConfig?.tx_ref) {
        setRun(saved.run);
        setPreview(saved.preview || []);
        setPaymentConfig(saved.paymentConfig);
        setBankTransferDetails(saved.bankTransferDetails || null);
        setPaymentStarted(!!saved.paymentStarted || !!saved.bankTransferDetails);
        setPaymentMethod(saved.paymentMethod || (saved.bankTransferDetails ? 'bank_transfer' : 'card'));
        setStep(2);
      }
    } catch {
      sessionStorage.removeItem(pendingCheckoutKey);
    }
  }, []);

  useEffect(() => {
    if (window.FlutterwaveCheckout) { setFlutterwaveReady(true); return; }
    let script = document.getElementById('flw-inline-sdk');
    const onLoad = () => setFlutterwaveReady(!!window.FlutterwaveCheckout);
    if (!script) {
      script = document.createElement('script');
      script.id = 'flw-inline-sdk';
      script.src = 'https://checkout.flutterwave.com/v3.js';
      script.async = true;
      document.body.appendChild(script);
    }
    script.addEventListener('load', onLoad);
    return () => script.removeEventListener('load', onLoad);
  }, []);

  useEffect(() => {
    if (!bankTransferDetails?.expires_at) return;
    const expiresAt = new Date(bankTransferDetails.expires_at).getTime();
    const update = () => setBankTransferCountdown(Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [bankTransferDetails]);

  useEffect(() => {
    const txRef = paymentConfig?.tx_ref;
    if (!run?.id || !txRef || step !== 2 || !paymentStarted) return;
    let inFlight = false;
    const poll = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const result = await getPayrollCheckoutStatus(run.id, txRef);
        const payment = result.payment || result;
        if (payment.status === 'completed') {
          sessionStorage.removeItem(pendingCheckoutKey);
          setStep(3);
        } else if (payment.status === 'failed') {
          sessionStorage.removeItem(pendingCheckoutKey);
          setCheckoutError('This payment attempt was not completed. Confirm your PIN again to start a new attempt.');
          setPaymentConfig(null);
          setPaymentStarted(false);
          setBankTransferDetails(null);
          setPaymentMethod('card');
        }
      } catch {
        // Keep the Qreek checkout open; the next poll can recover.
      } finally {
        inFlight = false;
      }
    };
    poll();
    const timer = window.setInterval(poll, 5000);
    return () => window.clearInterval(timer);
  }, [paymentConfig?.tx_ref, paymentStarted, run?.id, step]);

  const toggleEmp = (id) => setSelected(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  const toggleAll = () => { setSelectAll(!selectAll); setSelected(!selectAll ? employees.map(e => e.id) : []); };

  /** Validate the selection, create the payroll run, and advance to review. */
  const handleBuildRun = async () => {
    if (!selected.length) { toast.error('Select at least one employee.'); return; }
    setBuilding(true);
    try {
      const periodLabel = `${month} ${year}`;
      const data = await createPayrollRun({ period_label: periodLabel, note: note || undefined, employee_ids: selected.length === employees.length ? undefined : selected, provider: 'flutterwave' });
      setRun(data.run);
      setPreview(data.preview);
      setStep(2);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to build payroll.');
    } finally {
      setBuilding(false);
    }
  };

  /** Validate the payroll PIN, request checkout configuration, and save a resumable draft. */
  const handlePayWithPin = async () => {
    if (!pin || pin.length < 4) { toast.error('Enter your PIN.'); return; }
    if (!run) return;
    setExecuting(true);
    setCheckoutError('');
    try {
      const result = await createPayrollCheckout(run.id, { pin });
      if (!result.payment_config?.tx_ref || !result.payment_config?.public_key) {
        throw new Error('Qreek could not prepare the payment checkout.');
      }
      setPaymentConfig(result.payment_config);
      setPin('');
      sessionStorage.setItem(pendingCheckoutKey, JSON.stringify({
        run,
        preview,
        paymentConfig: result.payment_config,
        bankTransferDetails: null,
        paymentStarted: false,
      }));
    } catch (err) {
      const message = err.response?.data?.detail || err.message || 'Incorrect PIN or checkout failed.';
      setCheckoutError(message);
      toast.error(message);
    } finally {
      setExecuting(false);
    }
  };

  /** Open card checkout, persist its started state, then verify the provider response. */
  const handleStartCardPayment = () => {
    if (!paymentConfig?.tx_ref || paymentStarted) return;
    if (!window.FlutterwaveCheckout) {
      const message = 'Card checkout is still loading. Please try again shortly.';
      setCheckoutError(message);
      toast.error(message);
      return;
    }
    setCheckoutError('');
    setExecuting(true);
    setPaymentStarted(true);
    sessionStorage.setItem(pendingCheckoutKey, JSON.stringify({ run, preview, paymentConfig, bankTransferDetails, paymentStarted: true, paymentMethod: 'card' }));
    try {
      window.FlutterwaveCheckout({
        ...paymentConfig,
        payment_options: 'card',
        callback: async (response) => {
          if (!['successful', 'completed'].includes(String(response?.status || '').toLowerCase()) || !response?.transaction_id) {
            setExecuting(false);
            setCheckoutError('Card payment was not completed. Check the payment status before starting another attempt.');
            return;
          }
          setCheckingPayment(true);
          try {
            await confirmPayrollCheckout(run.id, {
              tx_ref: response.tx_ref || paymentConfig.tx_ref,
              transaction_id: response.transaction_id,
              status: response.status,
            });
            sessionStorage.removeItem(pendingCheckoutKey);
            setStep(3);
          } catch (err) {
            const message = err.response?.data?.detail || 'We are still verifying the card payment. The checkout will keep checking automatically.';
            setCheckoutError(message);
            toast.error(message);
          } finally {
            setCheckingPayment(false);
            setExecuting(false);
          }
        },
        onclose: () => {
          setExecuting(false);
          setCheckoutError('Card checkout closed. Qreek is checking whether the payment completed.');
        },
      });
    } catch (err) {
      setExecuting(false);
      setCheckoutError(err.message || 'Could not open card checkout.');
    }
  };

  /** Request transfer instructions, recognize already-paid runs, and persist the active transfer. */
  const handleStartBankTransfer = async () => {
    if (!paymentConfig?.tx_ref || !run?.id) return;
    setExecuting(true);
    setCheckoutError('');
    setPaymentMethod('bank_transfer');
    setPaymentStarted(true);
    sessionStorage.setItem(pendingCheckoutKey, JSON.stringify({ run, preview, paymentConfig, bankTransferDetails, paymentStarted: true, paymentMethod: 'bank_transfer' }));
    try {
      const details = await initPayrollBankTransfer(run.id, paymentConfig.tx_ref);
      if (details.already_paid) {
        sessionStorage.removeItem(pendingCheckoutKey);
        setStep(3);
        return;
      }
      setBankTransferDetails(details);
      setPaymentStarted(true);
      sessionStorage.setItem(pendingCheckoutKey, JSON.stringify({ run, preview, paymentConfig, bankTransferDetails: details, paymentStarted: true }));
    } catch (err) {
      const message = err.response?.data?.detail || 'Could not prepare the bank transfer. Please try again.';
      setCheckoutError(message);
      toast.error(message);
    } finally {
      setExecuting(false);
    }
  };

  /** Query the backend for payment status and complete the run when payment is confirmed. */
  const handleCheckPayrollPayment = async () => {
    if (!run?.id || !paymentConfig?.tx_ref) return;
    setCheckingPayment(true);
    try {
      const result = await getPayrollCheckoutStatus(run.id, paymentConfig.tx_ref);
      const payment = result.payment || result;
      if (payment.status === 'completed') {
        sessionStorage.removeItem(pendingCheckoutKey);
        setStep(3);
      } else {
        toast('Payment has not been confirmed yet. We will keep checking.');
      }
    } catch (err) {
      setCheckoutError(err.response?.data?.detail || 'Could not check this payment yet.');
    } finally {
      setCheckingPayment(false);
    }
  };

  const totalGross = run?.total_gross || 0;
  const totalFee   = run?.total_fee   || 0;
  const totalNet   = run?.total_net   || 0;

  return (
    <AppShell title="New payroll run">
      <div style={{ maxWidth: 720, margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '2rem' }}>
          {step > 0 && step < 3 && !(step === 2 && paymentConfig) && (
            <button onClick={() => setStep(s => s - 1)} style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: '0.5rem', cursor: 'pointer', color: 'var(--text-2)', display: 'flex' }}>
              <ArrowLeft size={18} />
            </button>
          )}
          <div>
            <h1 style={{ fontSize: '1.4rem' }}>New payroll run</h1>
            <div style={{ display: 'flex', gap: '0', marginTop: '0.5rem' }}>
              {['Period', 'Employees', paymentConfig ? 'Checkout' : 'Review', 'Done'].map((lbl, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center' }}>
                  <div style={{ fontSize: '0.75rem', fontFamily: 'var(--font-display)', color: i <= step ? 'var(--teal)' : 'var(--text-3)', fontWeight: i === step ? 700 : 400 }}>{lbl}</div>
                  {i < 3 && <div style={{ width: 24, height: 1, background: i < step ? 'var(--teal)' : 'var(--border)', margin: '0 0.4rem' }} />}
                </div>
              ))}
            </div>
          </div>
        </div>

        <AnimatePresence mode="wait">
          {step === 0 && (
            <motion.div key="s0" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <h2 style={{ fontSize: '1rem', color: 'var(--text-2)' }}>Step 1: Select payroll period</h2>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div>
                  <label style={{ fontSize: '0.8rem', fontFamily: 'var(--font-display)', fontWeight: 500, color: 'var(--text-2)', display: 'block', marginBottom: '0.35rem' }}>Month</label>
                  <select value={month} onChange={e => setMonth(e.target.value)} style={{ width: '100%' }}>
                    {MONTHS.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: '0.8rem', fontFamily: 'var(--font-display)', fontWeight: 500, color: 'var(--text-2)', display: 'block', marginBottom: '0.35rem' }}>Year</label>
                  <select value={year} onChange={e => setYear(+e.target.value)} style={{ width: '100%' }}>
                    {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
                  </select>
                </div>
              </div>
              <Input label="Note (optional)" value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Includes performance bonus for Q1" />
              <Button onClick={() => setStep(1)} style={{ alignSelf: 'flex-end' }}>Select employees <ArrowRight size={16} /></Button>
            </motion.div>
          )}

          {step === 1 && (
            <motion.div key="s1" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}>
              <h2 style={{ fontSize: '1rem', color: 'var(--text-2)', marginBottom: '1rem' }}>Step 2: Select employees ({selected.length} of {employees.length})</h2>
              {loading ? <Spinner size={28} /> : (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.75rem 1rem', background: 'var(--surface-2)', borderRadius: 'var(--radius) var(--radius) 0 0', border: '1px solid var(--border)', borderBottom: 'none' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600 }}>
                      <input type="checkbox" checked={selected.length === employees.length} onChange={toggleAll} />
                      Select all
                    </label>
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-3)' }}>Monthly total: <strong style={{ color: 'var(--teal)', fontFamily: 'var(--font-mono)' }}>{FMT(employees.filter(e => selected.includes(e.id)).reduce((s, e) => s + e.salary, 0))}</strong></span>
                  </div>
                  <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '0 0 var(--radius) var(--radius)', maxHeight: 400, overflowY: 'auto' }}>
                    {employees.map((emp, i) => (
                      <label key={emp.id} style={{ display: 'grid', gridTemplateColumns: 'auto 2fr 1fr 1fr', gap: '1rem', padding: '0.85rem 1rem', borderTop: i > 0 ? '1px solid var(--border)' : 'none', cursor: 'pointer', alignItems: 'center' }}>
                        <input type="checkbox" checked={selected.includes(emp.id)} onChange={() => toggleEmp(emp.id)} />
                        <div>
                          <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>{emp.name}</div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-3)' }}>{emp.department || emp.job_title || '—'}</div>
                        </div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-2)' }}>{emp.bank_name}</div>
                        <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.88rem', color: 'var(--teal)' }}>{FMT(emp.salary)}</div>
                      </label>
                    ))}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1.25rem' }}>
                    <Button onClick={handleBuildRun} disabled={building || !selected.length}>
                      {building ? <><Spinner size={16} /> Building…</> : <>Preview payroll <ArrowRight size={16} /></>}
                    </Button>
                  </div>
                </>
              )}
            </motion.div>
          )}

          {step === 2 && run && !paymentConfig && (
            <motion.div key="s2" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}>
              <h2 style={{ fontSize: '1rem', color: 'var(--text-2)', marginBottom: '1rem' }}>Step 3: Review &amp; confirm</h2>
              {checkoutError && <div role="alert" style={{ padding: '0.8rem 1rem', marginBottom: '1rem', borderRadius: 'var(--radius)', color: 'var(--text)', background: 'var(--red-faint)', border: '1px solid rgba(255,71,87,0.25)', fontSize: '0.84rem' }}>{checkoutError}</div>}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '1rem', marginBottom: '1.25rem' }}>
                {[['Total gross', FMT(totalGross), 'var(--text)'], [`Fee (${feePercent(QREEK_FEES.payroll)})`, FMT(totalFee), 'var(--red)'], ['Employees receive', FMT(totalNet), 'var(--teal)']].map(([l, v, c]) => (
                  <div key={l} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: '1rem', textAlign: 'center' }}>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-3)', fontFamily: 'var(--font-display)', marginBottom: '0.4rem' }}>{l}</div>
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: '1.1rem', fontWeight: 700, color: c }}>{v}</div>
                  </div>
                ))}
              </div>

              <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', overflow: 'hidden', marginBottom: '1.25rem' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1.2fr 1fr 1fr', gap: '0', padding: '0.6rem 1rem', background: 'var(--surface-2)', fontSize: '0.72rem', fontFamily: 'var(--font-display)', fontWeight: 600, color: 'var(--text-3)', textTransform: 'uppercase' }}>
                  <span>Employee</span><span>Gross</span><span>Fee</span><span>Net</span>
                </div>
                <div style={{ maxHeight: 320, overflowY: 'auto' }}>
                  {preview.map((e, i) => <SummaryRow key={i} entry={e} />)}
                </div>
              </div>

              {!pinExists ? (
                <div style={{ background: 'var(--surface)', border: '1px solid var(--amber-border, rgba(255,193,7,0.3))', borderRadius: 'var(--radius-lg)', padding: '1.5rem', textAlign: 'center' }}>
                  <Gear size={32} color="var(--amber)" style={{ marginBottom: '0.75rem' }} />
                  <h3 style={{ fontSize: '1rem', marginBottom: '0.5rem' }}>Set a payroll PIN first</h3>
                  <p style={{ color: 'var(--text-2)', fontSize: '0.85rem', marginBottom: '1.25rem', lineHeight: 1.6 }}>
                    You need a payroll transaction PIN to authorise payments. Go to Settings to set one. It is separate from your login PIN.
                  </p>
                  <Button onClick={() => navigate('/settings')}>
                    Go to Settings
                  </Button>
                </div>
              ) : (
              <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', padding: '2rem', textAlign: 'center' }}>
                <div style={{
                  width: 56, height: 56, borderRadius: '50%',
                  background: 'color-mix(in srgb, var(--teal) 14%, transparent)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  margin: '0 auto 1rem',
                }}>
                  <Lock size={26} color="var(--teal)" weight="fill" />
                </div>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '0.4rem' }}>Authorise payroll</h3>
                <p style={{ fontSize: '0.83rem', color: 'var(--text-2)', lineHeight: 1.6, maxWidth: 320, margin: '0 auto 1.75rem' }}>
                  Enter your payroll PIN to open secure payment options on Qreek.
                </p>
                <div style={{ position: 'relative', maxWidth: 280, margin: '0 auto 1.25rem' }}>
                  <input
                    type={showPin ? 'text' : 'password'}
                    value={pin}
                    inputMode="numeric"
                    autoFocus
                    onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="• • • • • •"
                    maxLength={6}
                    onKeyDown={e => { if (e.key === 'Enter') handlePayWithPin(); }}
                    style={{
                      display: 'block', width: '100%', height: 58, boxSizing: 'border-box',
                      background: 'var(--surface-2)', color: 'var(--text)',
                      border: '1.5px solid var(--border)', borderRadius: 'var(--radius)',
                      fontFamily: 'var(--font-mono)', fontSize: '1.6rem',
                      letterSpacing: '0.55em', textAlign: 'center',
                      paddingRight: 44, paddingLeft: 12,
                      outline: 'none', transition: 'border-color 0.15s',
                    }}
                    onFocus={e => { e.target.style.borderColor = 'var(--teal)'; }}
                    onBlur={e => { e.target.style.borderColor = 'var(--border)'; }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin(s => !s)}
                    tabIndex={-1}
                    style={{
                      position: 'absolute', right: 10, top: 0, bottom: 0,
                      background: 'none', border: 'none', cursor: 'pointer',
                      color: 'var(--text-3)', display: 'flex', alignItems: 'center', padding: 4,
                    }}
                  >
                    {showPin ? <EyeSlash size={18} /> : <Eye size={18} />}
                  </button>
                </div>
                <Button
                  onClick={handlePayWithPin}
                  disabled={executing || pin.length < 4}
                  style={{ width: '100%', maxWidth: 280, display: 'block', margin: '0 auto', height: 50, fontSize: '0.95rem' }}
                >
                  {executing ? <><Spinner size={16} /> Verifying…</> : <>Continue to Qreek checkout</>}
                </Button>
                <div style={{ marginTop: '1.25rem', fontSize: '0.76rem', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}>
                  <Warning size={13} color="var(--amber)" />
                  {preview.length} transfer{preview.length !== 1 ? 's' : ''} totalling {FMT(totalNet)} dispatched after payment
                </div>
              </div>
              )}
            </motion.div>
          )}

          {step === 2 && run && paymentConfig && (
            <motion.div key="qreek-checkout" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}>
              <h2 style={{ fontSize: '1rem', color: 'var(--text-2)', marginBottom: '0.5rem' }}>Secure Qreek checkout</h2>
              <p style={{ fontSize: '0.84rem', color: 'var(--text-3)', marginBottom: '1rem' }}>Choose how to pay for this payroll run. Your employees are paid after Flutterwave confirms the funds.</p>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1rem 1.15rem', background: 'var(--surface-2)', borderRadius: 'var(--radius)', marginBottom: '1rem' }}>
                <span style={{ color: 'var(--text-2)', fontSize: '0.86rem' }}>Total to pay</span>
                <strong style={{ fontFamily: 'var(--font-mono)', fontSize: '1.1rem' }}>{FMT(paymentConfig.amount)}</strong>
              </div>

              {checkoutError && (
                <div role="alert" style={{ padding: '0.8rem 1rem', marginBottom: '1rem', borderRadius: 'var(--radius)', color: 'var(--text)', background: 'var(--red-faint)', border: '1px solid rgba(255,71,87,0.25)', fontSize: '0.84rem' }}>{checkoutError}</div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.85rem' }}>
                <button
                  type="button"
                  onClick={() => { setPaymentMethod('card'); handleStartCardPayment(); }}
                  disabled={executing || checkingPayment || !flutterwaveReady || paymentStarted}
                  style={{ textAlign: 'left', padding: '1rem', borderRadius: 'var(--radius-lg)', border: `1px solid ${paymentMethod === 'card' ? 'var(--teal)' : 'var(--border)'}`, background: 'var(--surface)', color: 'var(--text)', cursor: executing || !flutterwaveReady ? 'wait' : 'pointer' }}
                >
                  <CreditCard size={22} color="var(--teal)" weight="fill" />
                  <strong style={{ display: 'block', marginTop: '0.55rem' }}>Debit or credit card</strong>
                  <span style={{ display: 'block', marginTop: '0.25rem', fontSize: '0.77rem', color: 'var(--text-3)' }}>{paymentStarted && paymentMethod === 'card' ? 'Payment started. Qreek is checking the result.' : flutterwaveReady ? 'Pay securely in the Qreek checkout modal.' : 'Loading secure card checkout…'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('bank_transfer')}
                  disabled={executing || checkingPayment || (paymentStarted && paymentMethod !== 'bank_transfer')}
                  style={{ textAlign: 'left', padding: '1rem', borderRadius: 'var(--radius-lg)', border: `1px solid ${paymentMethod === 'bank_transfer' ? 'var(--teal)' : 'var(--border)'}`, background: 'var(--surface)', color: 'var(--text)', cursor: 'pointer' }}
                >
                  <Bank size={22} color="var(--teal)" weight="fill" />
                  <strong style={{ display: 'block', marginTop: '0.55rem' }}>Bank transfer</strong>
                  <span style={{ display: 'block', marginTop: '0.25rem', fontSize: '0.77rem', color: 'var(--text-3)' }}>Get a Flutterwave transfer account and pay from your banking app.</span>
                </button>
              </div>

              {paymentMethod === 'bank_transfer' && !bankTransferDetails && (
                <div style={{ marginTop: '1rem' }}>
                  <Button onClick={handleStartBankTransfer} disabled={executing || checkingPayment} style={{ width: '100%', justifyContent: 'center', minHeight: 48 }}>
                    {executing ? <><Spinner size={16} /> Preparing account…</> : 'Get bank account details'}
                  </Button>
                </div>
              )}

              {paymentMethod === 'bank_transfer' && bankTransferDetails && (
                <div style={{ marginTop: '1rem', padding: '1rem', background: 'var(--teal-faint)', border: '1px solid var(--teal-border)', borderRadius: 'var(--radius-lg)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem', padding: '0.8rem', background: 'var(--surface)', borderRadius: 'var(--radius)', marginBottom: '0.75rem' }}>
                    <Bank size={22} color="var(--teal)" weight="fill" />
                    <div><small style={{ display: 'block', color: 'var(--text-3)', textTransform: 'uppercase', fontWeight: 700 }}>Bank name</small><strong style={{ fontSize: '1rem' }}>{bankTransferDetails.account_bank}</strong></div>
                  </div>
                  {[
                    ['Account number', bankTransferDetails.account_number],
                    ['Transfer note', bankTransferDetails.transfer_note || '—'],
                    ['Amount', FMT(bankTransferDetails.transfer_amount || bankTransferDetails.checkout_amount)],
                  ].map(([label, value]) => (
                    <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.5rem 0', borderBottom: '1px solid rgba(0,212,170,0.16)' }}>
                      <span style={{ fontSize: '0.8rem', color: 'var(--text-3)' }}>{label}</span>
                      <strong style={{ fontFamily: label === 'Account number' ? 'var(--font-mono)' : 'inherit', textAlign: 'right' }}>{value}</strong>
                    </div>
                  ))}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.7rem', fontSize: '0.8rem', color: bankTransferCountdown < 120 ? 'var(--red)' : 'var(--text-2)' }}>
                    <Clock size={15} /> Account expires in {Math.floor(bankTransferCountdown / 60)}:{String(bankTransferCountdown % 60).padStart(2, '0')}
                  </div>
                  <Button variant="secondary" onClick={handleCheckPayrollPayment} disabled={checkingPayment} style={{ width: '100%', justifyContent: 'center', marginTop: '0.8rem' }}>
                    {checkingPayment ? <><Spinner size={15} /> Checking payment…</> : 'I have paid — check payment'}
                  </Button>
                  <p style={{ margin: '0.65rem 0 0', fontSize: '0.74rem', color: 'var(--text-3)', textAlign: 'center' }}>Qreek checks this transfer automatically and starts the payroll only after verification.</p>
                </div>
              )}
              {paymentStarted && !bankTransferDetails && (
                <div style={{ marginTop: '0.9rem', textAlign: 'center' }}>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-3)' }}>{checkingPayment ? 'Checking payment status…' : 'Waiting for payment confirmation…'}</p>
                  {paymentMethod === 'card' && <Button variant="secondary" onClick={handleCheckPayrollPayment} disabled={checkingPayment} style={{ marginTop: '0.5rem' }}>{checkingPayment ? 'Checking…' : 'Check card payment status'}</Button>}
                </div>
              )}
            </motion.div>
          )}

          {step === 3 && (
            <motion.div key="s3" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} style={{ textAlign: 'center', padding: '3rem 1rem' }}>
              <CreditCard size={56} color="var(--green)" weight="fill" style={{ marginBottom: '1rem' }} />
              <h2 style={{ fontSize: '1.5rem', marginBottom: '0.5rem' }}>Payroll payment confirmed</h2>
              <p style={{ color: 'var(--text-2)', maxWidth: 420, margin: '0 auto 2rem', lineHeight: 1.7 }}>
                Flutterwave verified the payment. {preview.length} salary payment{preview.length === 1 ? '' : 's'} are being sent to employees.
              </p>
              <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center' }}>
                <Button variant="secondary" onClick={() => navigate('/enterprise/payroll')}>View all runs</Button>
                <Button onClick={() => navigate('/enterprise')}>Back to dashboard</Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </AppShell>
  );
}
