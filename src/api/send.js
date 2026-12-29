import client from './client.js';

/**
 * Send money to one or more people in one payment.
 * A recipient is { amount, qreek_code } or { amount, bank_account, bank_code }.
 * A Qreek code is the code of someone's personal payment link (qreekfinance.org/p/<code>).
 */

/** The signed-in user's own Qreek code: { code, url, bank_name, bank_account } or { code: null }. */
export const getMyQreekCode = () => client.get('/send/my-code').then(r => r.data);

/** Who a Qreek code pays: { code, name, bank_name, bank_account, is_self }. Accepts a pasted link too. */
export const resolveQreekCode = (code) =>
  client.get(`/send/resolve/${encodeURIComponent(code.trim())}`).then(r => r.data);

/** Checks every recipient and prices the send: { recipients_total, qreek_fee, transfer_fees, provider_fee, checkout_amount, recipients }. */
export const quoteSend = (d) => client.post('/send/quote', d).then(r => r.data);

/** Creates the send and returns the one-time bank account to transfer the total to. */
export const startSend = (d) => client.post('/send/bank-transfer', d).then(r => r.data);

/** One send with every recipient's payout status (and the account details while unpaid). */
export const getSend = (reference) => client.get(`/send/${reference}`).then(r => r.data);

/** The signed-in user's recent sends. */
export const listSends = () => client.get('/send').then(r => r.data);
