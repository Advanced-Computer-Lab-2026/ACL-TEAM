const nodemailer = require('nodemailer');

jest.mock('nodemailer', () => ({ createTransport: jest.fn() }));

const sendMail = jest.fn().mockResolvedValue({});
nodemailer.createTransport.mockReturnValue({ sendMail });

Object.assign(process.env, {
  SMTP_HOST: 'smtp.example.com', SMTP_PORT: '587', EMAIL_FROM: 'advising@example.com',
  SMTP_USER: 'advising@example.com', SMTP_PASSWORD: 'app-password',
});

const { sendAdvisorAddedEmail, sendAdvisorRemovedEmail } = require('../src/services/advisorEmailService');

const advisor = { fullName: 'Dr. Laila Mansour', email: 'laila.mansour@guc.edu.eg' };

beforeEach(() => sendMail.mockClear());

describe('advisorEmailService (req 13)', () => {
  it('tells the advisor they were added to the advising system', async () => {
    await sendAdvisorAddedEmail(advisor, 'Coordinator User');

    const mail = sendMail.mock.calls[0][0];
    expect(mail).toMatchObject({ from: 'advising@example.com', to: 'laila.mansour@guc.edu.eg' });
    expect(mail.subject).toMatch(/added to the GUC advising system/);
    expect(mail.text).toContain('Dear Dr. Laila Mansour');
    expect(mail.text).toContain('Coordinator User has added you');
  });

  it('tells the advisor they were removed and that their history is kept', async () => {
    await sendAdvisorRemovedEmail(advisor, 'Coordinator User');

    const mail = sendMail.mock.calls[0][0];
    expect(mail.subject).toMatch(/removed from the GUC advising system/);
    expect(mail.text).toContain('remain in the schedule activity history');
  });

  it('escapes names in the HTML version', async () => {
    await sendAdvisorAddedEmail(advisor, '<b>Coordinator</b>');
    const mail = sendMail.mock.calls[0][0];
    expect(mail.html).toContain('&lt;b&gt;Coordinator&lt;/b&gt;');
    expect(mail.html).not.toContain('<b>');
  });
});
