const nodemailer = require('nodemailer');

const STUDENT_GUC_EMAIL = /^[^\s@]+@student\.guc\.edu\.eg$/i;

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[ch]);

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
    tls: {
      rejectUnauthorized: process.env.NODE_ENV === 'production',
    },
    ...(user && pass ? { auth: { user, pass } } : {}),
  });

  return transporter;
}

function resetTransporter() {
  transporter = undefined;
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

async function sendProbationTerminationWarningEmail(student, details = {}) {
  const email = typeof student?.email === 'string' ? student.email.trim().toLowerCase() : '';
  if (!STUDENT_GUC_EMAIL.test(email)) {
    throw new Error('Probation termination warning email must be sent to an official @student.guc.edu.eg address');
  }

  const fullName = student?.fullName || 'Student';
  const studentId = student?.studentId ? ` (${student.studentId})` : '';
  const terms = Array.isArray(details.terms) && details.terms.length ? ` (${details.terms.join(' and ')})` : '';
  const gpaText = Number.isFinite(Number(student?.gpa)) ? ` Your current cumulative GPA is ${Number(student.gpa).toFixed(1)}.` : '';

  const paragraphs = [
    `Dear ${fullName}${studentId},`,
    `Our academic records show that you have completed two consecutive semesters on academic probation${terms}.${gpaText}`,
    'Having completed two consecutive semesters on academic probation, if you do not leave probation in the following semester, you may be exposed to termination from the university.',
    'Please meet with your assigned academic advisor as soon as possible to review your academic standing and recovery plan.',
  ];

  const mailOptions = {
    from: (process.env.EMAIL_FROM || 'advising@guc.edu.eg').trim(),
    to: email,
    subject: 'Academic Probation Termination Warning - GUC Advising System',
    text: paragraphs.join('\n\n'),
    html: paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('\n'),
  };

  try {
    await getTransporter().sendMail(mailOptions);
    return { success: true, mocked: false };
  } catch (err) {
    if (process.env.NODE_ENV !== 'production') {
      console.warn(`[emailService] SMTP dispatch failed in development (${err.message}). Logging email payload instead:`);
      console.log({
        recipient: mailOptions.to,
        subject: mailOptions.subject,
        body: mailOptions.text,
      });
      return { success: true, mocked: true };
    }
    throw err;
  }
}

module.exports = {
  sendPasswordResetOtp,
  sendProbationTerminationWarningEmail,
  resetTransporter,
  STUDENT_GUC_EMAIL,
};
