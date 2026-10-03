const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const AdvisingSystemAdvisor = require('../src/models/AdvisingSystemAdvisor');
const email = require('../src/services/advisorEmailService');
const app = require('../src/app');

jest.mock('../src/models/User', () => ({ findById: jest.fn(), findOne: jest.fn() }));
jest.mock('../src/models/AdvisingSystemAdvisor', () => ({
  find: jest.fn(), findOne: jest.fn(), updateOne: jest.fn(),
}));
jest.mock('../src/services/advisorEmailService', () => ({
  sendAdvisorAddedEmail: jest.fn(), sendAdvisorRemovedEmail: jest.fn(),
}));

const COORDINATOR_ID = '64b0000000000000000000c1';
const ADVISOR_ID = '64b0000000000000000000a1';

const advisor = (overrides = {}) => ({
  _id: ADVISOR_ID, fullName: 'Dr. Laila Mansour', email: 'laila.mansour@guc.edu.eg',
  role: 'Advisor', isActive: true, ...overrides,
});

// protect() calls User.findById(...).select(...)
const query = (doc) => {
  const q = Promise.resolve(doc);
  q.select = () => Promise.resolve(doc);
  return q;
};

const loginAs = (role) => {
  const me = { _id: COORDINATOR_ID, fullName: 'Coordinator User', role, isActive: true };
  User.findById.mockImplementation((id) => query(id === COORDINATOR_ID ? me : null));
  return `Bearer ${jwt.sign({ id: COORDINATOR_ID }, process.env.JWT_SECRET)}`;
};

beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret';
  jest.clearAllMocks();
  User.findOne.mockResolvedValue(advisor());
  AdvisingSystemAdvisor.findOne.mockResolvedValue(null);
  AdvisingSystemAdvisor.updateOne.mockResolvedValue({ modifiedCount: 1 });
  email.sendAdvisorAddedEmail.mockResolvedValue();
  email.sendAdvisorRemovedEmail.mockResolvedValue();
});

describe('GET /api/advisors/lookup/:email (req 11)', () => {
  it("shows the advisor's full name for a valid GUC email", async () => {
    const res = await request(app).get('/api/advisors/lookup/Laila.Mansour@GUC.edu.eg')
      .set('Authorization', loginAs('Coordinator'));

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ fullName: 'Dr. Laila Mansour', inAdvisingSystem: false });
    expect(User.findOne).toHaveBeenCalledWith({ email: 'laila.mansour@guc.edu.eg', role: 'Advisor' });
  });

  it('rejects emails that are not GUC staff emails', async () => {
    const res = await request(app).get('/api/advisors/lookup/omar.hassan@student.guc.edu.eg')
      .set('Authorization', loginAs('Coordinator'));
    expect(res.statusCode).toBe(400);
    expect(User.findOne).not.toHaveBeenCalled();
  });

  it('returns 404 when no advisor uses the email', async () => {
    User.findOne.mockResolvedValue(null);
    const res = await request(app).get('/api/advisors/lookup/nobody@guc.edu.eg')
      .set('Authorization', loginAs('Coordinator'));
    expect(res.statusCode).toBe(404);
  });

  it('only allows Coordinators', async () => {
    const res = await request(app).get('/api/advisors/lookup/laila.mansour@guc.edu.eg')
      .set('Authorization', loginAs('Administrator'));
    expect(res.statusCode).toBe(403);
  });
});

describe('GET /api/advisors', () => {
  it('lists advisors in the advising system by name', async () => {
    const lean = jest.fn().mockResolvedValue([
      { advisor: advisor({ _id: 'b', fullName: 'Dr. Tamer Sobhy' }), inAdvisingSystem: true },
      { advisor: null, inAdvisingSystem: true },
      { advisor: advisor(), inAdvisingSystem: true },
    ]);
    AdvisingSystemAdvisor.find.mockReturnValue({ populate: () => ({ lean }) });

    const res = await request(app).get('/api/advisors').set('Authorization', loginAs('Coordinator'));

    expect(res.statusCode).toBe(200);
    expect(AdvisingSystemAdvisor.find).toHaveBeenCalledWith({ inAdvisingSystem: true });
    expect(res.body.map((a) => a.fullName)).toEqual(['Dr. Laila Mansour', 'Dr. Tamer Sobhy']);
  });
});

describe('POST /api/advisors (req 11)', () => {
  it('adds an advisor using their GUC email', async () => {
    const res = await request(app).post('/api/advisors')
      .set('Authorization', loginAs('Coordinator')).send({ email: ' laila.mansour@guc.edu.eg ' });

    expect(res.statusCode).toBe(201);
    expect(res.body.advisor).toMatchObject({ fullName: 'Dr. Laila Mansour', inAdvisingSystem: true });
    expect(AdvisingSystemAdvisor.updateOne).toHaveBeenCalledWith(
      { advisor: ADVISOR_ID, inAdvisingSystem: { $ne: true } },
      { $set: expect.objectContaining({ inAdvisingSystem: true, addedBy: COORDINATOR_ID }) },
      { upsert: true }
    );
  });

  it('refuses an advisor who is already in the advising system', async () => {
    AdvisingSystemAdvisor.findOne.mockResolvedValue({ inAdvisingSystem: true });
    const res = await request(app).post('/api/advisors')
      .set('Authorization', loginAs('Coordinator')).send({ email: 'laila.mansour@guc.edu.eg' });

    expect(res.statusCode).toBe(409);
    expect(AdvisingSystemAdvisor.updateOne).not.toHaveBeenCalled();
  });

  it('returns 409 when another coordinator added the advisor at the same moment', async () => {
    AdvisingSystemAdvisor.updateOne.mockRejectedValue(Object.assign(new Error('dup'), { code: 11000 }));
    const res = await request(app).post('/api/advisors')
      .set('Authorization', loginAs('Coordinator')).send({ email: 'laila.mansour@guc.edu.eg' });
    expect(res.statusCode).toBe(409);
  });

  it('refuses a deactivated advisor account', async () => {
    User.findOne.mockResolvedValue(advisor({ isActive: false }));
    const res = await request(app).post('/api/advisors')
      .set('Authorization', loginAs('Coordinator')).send({ email: 'laila.mansour@guc.edu.eg' });

    expect(res.statusCode).toBe(400);
    expect(AdvisingSystemAdvisor.updateOne).not.toHaveBeenCalled();
  });

  it('requires an email', async () => {
    const res = await request(app).post('/api/advisors')
      .set('Authorization', loginAs('Coordinator')).send({});
    expect(res.statusCode).toBe(400);
  });
});

describe('DELETE /api/advisors/:email (req 12)', () => {
  it('removes the advisor by flagging the membership, without deleting anything', async () => {
    const res = await request(app).delete('/api/advisors/laila.mansour@guc.edu.eg')
      .set('Authorization', loginAs('Coordinator'));

    expect(res.statusCode).toBe(200);
    expect(res.body.advisor.inAdvisingSystem).toBe(false);
    expect(AdvisingSystemAdvisor.updateOne).toHaveBeenCalledWith(
      { advisor: ADVISOR_ID, inAdvisingSystem: true },
      { $set: expect.objectContaining({ inAdvisingSystem: false, removedBy: COORDINATOR_ID }) }
    );
  });

  it('returns 409 when the advisor is not in the advising system', async () => {
    AdvisingSystemAdvisor.updateOne.mockResolvedValue({ modifiedCount: 0 });
    const res = await request(app).delete('/api/advisors/laila.mansour@guc.edu.eg')
      .set('Authorization', loginAs('Coordinator'));
    expect(res.statusCode).toBe(409);
  });

  it('only allows Coordinators', async () => {
    const res = await request(app).delete('/api/advisors/laila.mansour@guc.edu.eg')
      .set('Authorization', loginAs('Advisor'));
    expect(res.statusCode).toBe(403);
    expect(AdvisingSystemAdvisor.updateOne).not.toHaveBeenCalled();
  });
});

describe('advisor emails (req 13)', () => {
  const coordinatorName = 'Coordinator User';

  it('emails the advisor when they are added', async () => {
    const res = await request(app).post('/api/advisors')
      .set('Authorization', loginAs('Coordinator')).send({ email: 'laila.mansour@guc.edu.eg' });

    expect(res.statusCode).toBe(201);
    expect(res.body.emailSent).toBe(true);
    expect(email.sendAdvisorAddedEmail).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'laila.mansour@guc.edu.eg' }), coordinatorName
    );
    expect(email.sendAdvisorRemovedEmail).not.toHaveBeenCalled();
  });

  it('emails the advisor when they are removed', async () => {
    const res = await request(app).delete('/api/advisors/laila.mansour@guc.edu.eg')
      .set('Authorization', loginAs('Coordinator'));

    expect(res.statusCode).toBe(200);
    expect(res.body.emailSent).toBe(true);
    expect(email.sendAdvisorRemovedEmail).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'laila.mansour@guc.edu.eg' }), coordinatorName
    );
  });

  it('keeps the change and reports it when the email cannot be sent', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    email.sendAdvisorAddedEmail.mockRejectedValue(new Error('SMTP down'));

    const res = await request(app).post('/api/advisors')
      .set('Authorization', loginAs('Coordinator')).send({ email: 'laila.mansour@guc.edu.eg' });

    expect(res.statusCode).toBe(201);
    expect(res.body.emailSent).toBe(false);
    expect(res.body.message).toMatch(/could not be sent/);
    expect(AdvisingSystemAdvisor.updateOne).toHaveBeenCalled();
    console.error.mockRestore();
  });

  it('sends no email when nothing changed', async () => {
    AdvisingSystemAdvisor.updateOne.mockResolvedValue({ modifiedCount: 0 });
    await request(app).delete('/api/advisors/laila.mansour@guc.edu.eg')
      .set('Authorization', loginAs('Coordinator'));
    expect(email.sendAdvisorRemovedEmail).not.toHaveBeenCalled();
  });
});
