const nodemailer = require('nodemailer');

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

async function sendPasswordResetOtp(email, otp) {
  await getTransporter().sendMail({
    from: process.env.EMAIL_FROM.trim(),
    to: email,
    subject: 'Your GUC password reset code',
    text: `Your password reset code is ${otp}. It expires in 10 minutes. If you did not request this code, you can ignore this email.`,
    html: `
      <p>Your password reset code is:</p>
      <p style="font-size:24px"><strong>${otp}</strong></p>
      <p>This code expires in 10 minutes. If you did not request it, you can ignore this email.</p>
    `,
  });
}

module.exports = { sendPasswordResetOtp };
