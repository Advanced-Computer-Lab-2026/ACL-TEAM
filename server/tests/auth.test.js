const request = require('supertest');
const User = require('../src/models/User');
const app = require('../src/app');

jest.mock('../src/models/User', () => ({
  findOne: jest.fn(),
}));

const mockUser = ({ email, role, isActive = true, passwordMatches = true }) => ({
  _id: 'user-id',
  fullName: 'Test User',
  email,
  role,
  isActive,
  comparePassword: jest.fn().mockResolvedValue(passwordMatches),
});

describe('POST /api/auth/login', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = 'test-secret';
    User.findOne.mockReset();
  });

  const returnUser = (user) => {
    User.findOne.mockReturnValue({ select: jest.fn().mockResolvedValue(user) });
  };

  it.each([
    ['Normal Student', 'student@student.guc.edu.eg'],
    ['Advising Student', 'student@student.guc.edu.eg'],
    ['Advisor', 'advisor@guc.edu.eg'],
    ['Coordinator', 'coordinator@guc.edu.eg'],
    ['Administrator', 'admin@guc.edu.eg'],
  ])('logs in a %s with the matching GUC email domain', async (role, email) => {
    returnUser(mockUser({ email, role }));

    const response = await request(app)
      .post('/api/auth/login')
      .send({ email, password: 'Password123!' });

    expect(response.status).toBe(200);
    expect(response.body.token).toBeTruthy();
    expect(response.body.user).toMatchObject({ email, role, fullName: 'Test User' });
    expect(response.body.user.password).toBeUndefined();
  });

  it('trims and lowercases the submitted email before looking up the account', async () => {
    returnUser(mockUser({ email: 'admin@guc.edu.eg', role: 'Administrator' }));

    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: '  ADMIN@GUC.EDU.EG  ', password: 'Password123!' });

    expect(response.status).toBe(200);
    expect(User.findOne).toHaveBeenCalledWith({ email: 'admin@guc.edu.eg' });
  });

  it('rejects an email domain that does not match the stored role', async () => {
    returnUser(mockUser({ email: 'student@guc.edu.eg', role: 'Normal Student' }));

    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: 'student@guc.edu.eg', password: 'Password123!' });

    expect(response.status).toBe(401);
  });

  it('rejects incorrect passwords', async () => {
    returnUser(mockUser({ email: 'admin@guc.edu.eg', role: 'Administrator', passwordMatches: false }));

    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@guc.edu.eg', password: 'wrong' });

    expect(response.status).toBe(401);
  });

  it('rejects inactive accounts without issuing a token', async () => {
    returnUser(mockUser({ email: 'admin@guc.edu.eg', role: 'Administrator', isActive: false }));

    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@guc.edu.eg', password: 'Password123!' });

    expect(response.status).toBe(403);
    expect(response.body.token).toBeUndefined();
  });

  it('requires both email and password', async () => {
    const response = await request(app).post('/api/auth/login').send({ email: 'admin@guc.edu.eg' });

    expect(response.status).toBe(400);
    expect(User.findOne).not.toHaveBeenCalled();
  });
});
