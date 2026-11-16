// Proof of settlement for an approved extra-hours request (req 94).
//  - Pay now (record Paid)              -> a PAID RECEIPT
//  - Next installment (record Outstanding) -> a DEFERRED-PAYMENT CONFIRMATION, which is never
//    labeled as a paid receipt because nothing has been paid yet.
// Only fields that are safe to show are used: no card data exists in the system.

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[ch]);

const egp = (n) => `${Number(n || 0).toLocaleString('en-US')} EGP`;
const when = (d) => (d ? new Date(d).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

function receiptKind(record) {
  if (record?.option === 'Pay now' && record.status === 'Paid') return 'paid_receipt';
  if (record?.option === 'Next installment' && record.status === 'Outstanding') return 'deferred_confirmation';
  return null;
}

function buildReceipt({ request, record, student }) {
  const kind = receiptKind(record);
  if (!kind) return null;
  const paid = kind === 'paid_receipt';
  const term = request.term && typeof request.term === 'object' ? `${request.term.name} ${request.term.academicYear}` : null;
  return {
    kind,
    title: paid ? 'Paid Receipt' : 'Deferred-Payment Confirmation',
    notice: paid ? null : 'This is NOT a paid receipt. No payment has been made yet: the amount below is due with the installment named here.',
    reference: record.reference,
    requestCode: request.code,
    term,
    student: {
      fullName: student.fullName, studentId: student.studentId, email: student.email,
      major: student.major || null,
    },
    items: (request.items || []).map(({ code, name, creditHours, repeated, pricePerHour, subtotal }) => ({
      code, name, creditHours, repeated: Boolean(repeated), pricePerHour, subtotal,
    })),
    requestedHours: request.requestedHours,
    totalCost: request.totalCost,
    ...(paid
      ? { amountPaid: record.amount, paymentMethod: record.method, paidAt: record.paidAt, transactionReference: record.reference }
      : { relatedInstallment: record.installment, amountDue: record.amount, confirmedAt: record.deferredAt || record.createdAt }),
  };
}

function renderReceiptHtml(r) {
  const row = (label, value) => `<tr><th scope="row">${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`;
  const paid = r.kind === 'paid_receipt';
  const details = paid
    ? [row('Amount paid', egp(r.amountPaid)), row('Payment date', when(r.paidAt)),
      row('Payment method', r.paymentMethod), row('Transaction reference', r.transactionReference)]
    : [row('Related installment', r.relatedInstallment), row('Amount due', egp(r.amountDue)),
      row('Confirmation date', when(r.confirmedAt)), row('Deferred-charge reference', r.reference)];
  const items = r.items.map((item) => `<tr><td>${escapeHtml(item.code)}</td><td>${escapeHtml(item.name)}</td>`
    + `<td>${escapeHtml(item.creditHours)}</td><td>${escapeHtml(egp(item.pricePerHour))}</td><td>${escapeHtml(egp(item.subtotal))}</td></tr>`).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(r.title)} ${escapeHtml(r.reference)}</title>
<style>body{font-family:Arial,sans-serif;max-width:720px;margin:2rem auto;padding:0 1rem;color:#111}
h1{font-size:1.5rem}table{width:100%;border-collapse:collapse;margin:1rem 0}th,td{border:1px solid #bbb;padding:.5rem;text-align:left}
.notice{border:2px solid #b45309;background:#fffbeb;padding:.75rem;font-weight:bold}</style></head><body>
<h1>${escapeHtml(r.title)}</h1>
${r.notice ? `<p class="notice">${escapeHtml(r.notice)}</p>` : ''}
<h2>Student</h2><table>${row('Name', r.student.fullName)}${row('Student ID', r.student.studentId)}${row('GUC email', r.student.email)}</table>
<h2>Extra-hours request ${escapeHtml(r.requestCode)}${r.term ? ` · ${escapeHtml(r.term)}` : ''}</h2>
<table><thead><tr><th>Course</th><th>Name</th><th>Hours</th><th>Price per hour</th><th>Subtotal</th></tr></thead><tbody>${items}</tbody></table>
<table>${row('Total hours', r.requestedHours)}${row('Total cost', egp(r.totalCost))}</table>
<h2>${paid ? 'Payment' : 'Deferred payment'}</h2><table>${details.join('')}</table>
</body></html>`;
}

module.exports = { buildReceipt, renderReceiptHtml, receiptKind };
