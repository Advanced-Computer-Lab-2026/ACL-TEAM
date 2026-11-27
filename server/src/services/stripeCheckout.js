// Stripe Checkout in test mode, for wallet top-ups and extra-hours payments.
// Students enter card details on Stripe's own hosted page, so card numbers and CVVs never
// reach this server (req 91). Calls Stripe's REST API directly; no Stripe package is needed.
// Set STRIPE_SECRET_KEY in server/.env to a test key (sk_test_...). Live keys are refused,
// so no real money can move. Without a key the payment gateway is shown as unavailable.

const STRIPE_API = 'https://api.stripe.com/v1';
const CURRENCY = 'egp'; // two-decimal: amounts are sent in piastres

class GatewayError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const secretKey = () => String(process.env.STRIPE_SECRET_KEY || '').trim();
const isTestKey = (key) => /^(sk|rk)_test_/.test(key);

function isConfigured() {
  return isTestKey(secretKey());
}

function clientUrl() {
  return String(process.env.CLIENT_URL || 'http://localhost:5173').trim().replace(/\/+$/, '');
}

// Stripe takes form-encoded bodies with bracketed keys: line_items[0][quantity]=1
function encode(value, prefix, out = new URLSearchParams()) {
  if (value === undefined || value === null) return out;
  if (typeof value === 'object') {
    for (const [key, inner] of Object.entries(value)) encode(inner, prefix ? `${prefix}[${key}]` : key, out);
  } else {
    out.append(prefix, String(value));
  }
  return out;
}

async function stripe(method, path, { body, idempotencyKey } = {}) {
  const key = secretKey();
  if (!key) throw new GatewayError(503, 'The payment gateway is not set up yet');
  if (!isTestKey(key)) throw new GatewayError(503, 'Only a Stripe test key can be used. No real payments are taken.');

  const headers = { Authorization: `Bearer ${key}` };
  if (body) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  let response;
  try {
    response = await fetch(`${STRIPE_API}${path}`, { method, headers, body: body ? encode(body).toString() : undefined });
  } catch {
    throw new GatewayError(502, 'Could not reach the payment gateway. Try again.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    // Stripe's message explains the problem (for example an unsupported amount); never log the key
    throw new GatewayError(502, data?.error?.message || 'The payment gateway refused the request');
  }
  return data;
}

// Opens a hosted checkout for one item. returnPath is the page Stripe sends the student back to,
// with ?checkout=success|cancel&ref=<our record id>. The server then asks Stripe what really
// happened, so nothing the browser sends decides whether a payment went through.
function createCheckout({ amount, name, description, returnPath, reference, metadata, idempotencyKey }) {
  const back = `${clientUrl()}${returnPath}`;
  const join = back.includes('?') ? '&' : '?';
  return stripe('POST', '/checkout/sessions', {
    idempotencyKey,
    body: {
      mode: 'payment',
      line_items: [{
        quantity: 1,
        price_data: { currency: CURRENCY, unit_amount: Math.round(amount * 100), product_data: { name, description } },
      }],
      client_reference_id: reference,
      metadata,
      success_url: `${back}${join}checkout=success&ref=${reference}`,
      cancel_url: `${back}${join}checkout=cancel&ref=${reference}`,
    },
  });
}

function getCheckout(sessionId) {
  if (!/^cs_test_[A-Za-z0-9]+$/.test(String(sessionId || ''))) throw new GatewayError(400, 'Unknown checkout');
  return stripe('GET', `/checkout/sessions/${sessionId}`);
}

// Closes an unpaid checkout so its page can no longer take a payment
function expireCheckout(sessionId) {
  if (!/^cs_test_[A-Za-z0-9]+$/.test(String(sessionId || ''))) throw new GatewayError(400, 'Unknown checkout');
  return stripe('POST', `/checkout/sessions/${sessionId}/expire`, { body: {} });
}

// A session counts as paid only if Stripe says so, for exactly the amount and record we opened it for
function isPaidFor(session, { amount, metadataKey, id }) {
  return session?.payment_status === 'paid'
    && session.currency === CURRENCY
    && session.amount_total === Math.round(amount * 100)
    && String(session.metadata?.[metadataKey] || '') === String(id);
}

// What happened to a checkout, according to Stripe: 'success' | 'failure' | 'cancel' | 'pending'.
// cancel is true when the student came back through Stripe's "back" link: the checkout is then
// expired at Stripe first, so it cannot be paid later, unless it was paid in the meantime.
async function resolveCheckout(sessionId, expected, { cancel = false } = {}) {
  let session = await getCheckout(sessionId);
  if (isPaidFor(session, expected)) return 'success';
  if (session.status === 'expired') return cancel ? 'cancel' : 'failure';
  if (session.status === 'open' && cancel) {
    try {
      await expireCheckout(sessionId);
      return 'cancel';
    } catch {
      session = await getCheckout(sessionId);
      if (isPaidFor(session, expected)) return 'success';
      return session.status === 'expired' ? 'cancel' : 'pending';
    }
  }
  if (session.status === 'complete' && session.payment_status === 'paid') return 'failure'; // paid, but not what we asked for
  return 'pending';
}

module.exports = { isConfigured, createCheckout, getCheckout, expireCheckout, isPaidFor, resolveCheckout, GatewayError, CURRENCY };
