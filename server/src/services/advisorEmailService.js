const nodemailer = require('nodemailer');

// Req 13 - Advisors get an email when a Coordinator adds them to or removes them from the
// advising system. Uses the same SMTP settings as emailService.js (see server/.env.example).

let transporter;

function getTransporter() {
  if (transporter) return transporter;

  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT);
  const from = process.env.EMAIL_FROM?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASSWORD?.replace(/\s/g, '');

  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !from) {
    throw new Error('Set SMTP_HOST, a valid SMTP_PORT, and EMAIL_FROM');
  }
  if (Boolean(user) !== Boolean(pass)) {
    throw new Error('Both SMTP_USER and SMTP_PASSWORD must be configured');
  }

  const secure = process.env.SMTP_SECURE
    ? process.env.SMTP_SECURE.trim().toLowerCase() === 'true'
    : port === 465;

  transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    requireTLS: !secure && port === 587,
    ...(user && pass ? { auth: { user, pass } } : {}),
  });

  return transporter;
}

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

async function send(advisor, subject, paragraphs) {
  await getTransporter().sendMail({
    from: process.env.EMAIL_FROM.trim(),
    to: advisor.email,
    subject,
    text: [`Dear ${advisor.fullName},`, ...paragraphs].join('\n\n'),
    html: [`Dear ${advisor.fullName},`, ...paragraphs].map((p) => `<p>${escapeHtml(p)}</p>`).join('\n'),
  });
}

function sendAdvisorAddedEmail(advisor, coordinatorName) {
  return send(advisor, 'You have been added to the GUC advising system', [
    `${coordinatorName} has added you to the GUC advising system.`,
    'You can now be assigned advising students and work on their schedules.',
  ]);
}

function sendAdvisorRemovedEmail(advisor, coordinatorName) {
  return send(advisor, 'You have been removed from the GUC advising system', [
    `${coordinatorName} has removed you from the GUC advising system.`,
    'Your previous advising actions remain in the schedule activity history.',
    'If you think this is a mistake, please contact the advising coordinator.',
  ]);
}

module.exports = { sendAdvisorAddedEmail, sendAdvisorRemovedEmail };
