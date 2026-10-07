const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const Term = require('../src/models/Term');
const app = require('../src/app');
const { validateTerm } = require('../src/controllers/termController');

jest.mock('../src/models/User', () => ({ findById: jest.fn() }));
jest.mock('../src/models/Term', () => ({ find: jest.fn(), findById: jest.fn(), findOne: jest.fn(), create: jest.fn() }));

const validTerm = {
  academicYear: '2026/2027',
  name: 'Winter',
  termStart: '2026-09-01',
  termEnd: '2027-01-31',
  teachingStart: '2026-09-20',
  teachingEnd: '2027-01-10',
  advisingDeadline: '2026-09-15',
  swapDeadline: '2026-09-25',
};

// protect() awaits User.findById(id), optionally with .select(...)
const loginAs = (role) => {
  const user = { _id: 'user-id', role, isActive: true };
  const query = Promise.resolve(user);
  query.select = () => Promise.resolve(user);
  User.findById.mockReturnValue(query);
  return `Bearer ${jwt.sign({ id: 'user-id' }, process.env.JWT_SECRET)}`;
};

beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret';
  jest.clearAllMocks();
});

describe('validateTerm', () => {
  it('accepts a valid term', () => {
    expect(validateTerm(validTerm).errors).toEqual({});
  });

  it('requires every date', () => {
    const { errors } = validateTerm({ ...validTerm, swapDeadline: '' });
    expect(errors.swapDeadline).toMatch(/required/);
  });

  it('rejects a badly formatted or non-consecutive academic year', () => {
    expect(validateTerm({ ...validTerm, academicYear: '2026' }).errors.academicYear).toBeDefined();
    expect(validateTerm({ ...validTerm, academicYear: '2026/2028' }).errors.academicYear).toBeDefined();
  });

  it('reports only the academic year when the year is invalid', () => {
    const { errors } = validateTerm({
      academicYear: '2026/2028', name: 'Spring',
      termStart: '2027-02-01', termEnd: '2027-06-30', teachingStart: '2027-02-10', teachingEnd: '2027-06-10',
      advisingDeadline: '2027-02-05', swapDeadline: '2027-02-08',
    });
    expect(Object.keys(errors)).toEqual(['academicYear']);
  });

  it('requires the term to start within its academic year', () => {
    const { errors } = validateTerm({ ...validTerm, termStart: '2025-09-01' });
    expect(errors.termStart).toMatch(/within 2026\/2027/);
  });

  it('rejects dates in the wrong order', () => {
    const { errors } = validateTerm({
      ...validTerm,
      termEnd: '2026-08-01',
      teachingStart: '2026-08-20',
      advisingDeadline: '2027-01-20',
    });
    expect(errors.termEnd).toBeDefined();
    expect(errors.teachingStart).toBeDefined();
    expect(errors.advisingDeadline).toBeDefined();
  });
});

describe('POST /api/terms', () => {
  it('lets an Administrator create a term', async () => {
    Term.findOne.mockResolvedValue(null);
    Term.create.mockImplementation(async (values) => ({ _id: 'term-id', ...values }));

    const res = await request(app).post('/api/terms')
      .set('Authorization', loginAs('Administrator')).send(validTerm);

    expect(res.statusCode).toBe(201);
    expect(Term.create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Winter', academicYear: '2026/2027' }));
  });

  it('blocks other roles', async () => {
    const res = await request(app).post('/api/terms')
      .set('Authorization', loginAs('Coordinator')).send(validTerm);
    expect(res.statusCode).toBe(403);
    expect(Term.create).not.toHaveBeenCalled();
  });

  it('returns field errors for invalid input', async () => {
    const res = await request(app).post('/api/terms')
      .set('Authorization', loginAs('Administrator')).send({ ...validTerm, termEnd: '2026-01-01' });
    expect(res.statusCode).toBe(400);
    expect(res.body.errors.termEnd).toBeDefined();
  });

  it('rejects a duplicate term', async () => {
    Term.findOne.mockResolvedValue({ _id: 'existing' });
    const res = await request(app).post('/api/terms')
      .set('Authorization', loginAs('Administrator')).send(validTerm);
    expect(res.statusCode).toBe(409);
  });
});

describe('PUT /api/terms/:id', () => {
  const id = '64b000000000000000000001';

  it('updates the dates of an existing term', async () => {
    const term = { _id: id, ...validTerm, set: jest.fn(), save: jest.fn() };
    Term.findById.mockResolvedValue(term);
    Term.findOne.mockResolvedValue(null);

    const res = await request(app).put(`/api/terms/${id}`)
      .set('Authorization', loginAs('Administrator')).send({ swapDeadline: '2026-10-01' });

    expect(res.statusCode).toBe(200);
    expect(term.set).toHaveBeenCalledWith(expect.objectContaining({ swapDeadline: new Date('2026-10-01') }));
    expect(term.save).toHaveBeenCalled();
  });

  it('returns 404 for an unknown term', async () => {
    Term.findById.mockResolvedValue(null);
    const res = await request(app).put(`/api/terms/${id}`)
      .set('Authorization', loginAs('Administrator')).send(validTerm);
    expect(res.statusCode).toBe(404);
  });
});
