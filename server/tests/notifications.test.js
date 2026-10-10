const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const Notification = require('../src/models/Notification');
const app = require('../src/app');

jest.mock('../src/models/User', () => ({ findById: jest.fn() }));
jest.mock('../src/models/Notification', () => ({
  find: jest.fn(),
  countDocuments: jest.fn(),
  findOneAndUpdate: jest.fn(),
  updateMany: jest.fn(),
}));

const USER_ID = '64b0000000000000000000aa';
const NOTIFICATION_ID = '64b0000000000000000000cc';

// Works for await and .select() (used by protect)
const query = (doc) => {
  const q = { select: () => q, then: (ok, fail) => Promise.resolve(doc).then(ok, fail) };
  return q;
};

const loginAs = (role = 'Advisor') => {
  User.findById.mockImplementation(() => query({ _id: USER_ID, fullName: 'Omar Hassan', role, isActive: true }));
  return `Bearer ${jwt.sign({ id: USER_ID }, process.env.JWT_SECRET)}`;
};

beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret';
  jest.clearAllMocks();
});

describe('notifications are private to the signed-in user', () => {
  it.each([
    ['get', '/api/notifications'],
    ['get', '/api/notifications/unread-count'],
    ['patch', '/api/notifications/read-all'],
    ['patch', `/api/notifications/${NOTIFICATION_ID}/read`],
  ])('%s %s needs a login', async (method, url) => {
    const res = await request(app)[method](url);
    expect(res.statusCode).toBe(401);
  });

  it('lists only the signed-in user\'s notifications, newest first', async () => {
    const sort = jest.fn(() => ({ lean: () => Promise.resolve([{ _id: NOTIFICATION_ID, message: 'Hi', read: false }]) }));
    Notification.find.mockReturnValue({ sort });
    const res = await request(app).get('/api/notifications').set('Authorization', loginAs());
    expect(res.statusCode).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(Notification.find).toHaveBeenCalledWith({ user: USER_ID });
    expect(sort).toHaveBeenCalledWith({ createdAt: -1 });
  });

  it.each(['Normal Student', 'Advising Student', 'Advisor', 'Coordinator', 'Administrator'])(
    'counts unread notifications for a %s',
    async (role) => {
      Notification.countDocuments.mockResolvedValue(3);
      const res = await request(app).get('/api/notifications/unread-count').set('Authorization', loginAs(role));
      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ count: 3 });
      expect(Notification.countDocuments).toHaveBeenCalledWith({ user: USER_ID, read: false });
    },
  );

  it('reports a failed count without leaking details', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    Notification.countDocuments.mockRejectedValue(new Error('db down'));
    const res = await request(app).get('/api/notifications/unread-count').set('Authorization', loginAs());
    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ message: 'Could not load notifications' });
    console.error.mockRestore();
  });

  it('marks one notification read only when it belongs to the user', async () => {
    Notification.findOneAndUpdate.mockResolvedValue(null);
    const res = await request(app).patch(`/api/notifications/${NOTIFICATION_ID}/read`).set('Authorization', loginAs());
    expect(res.statusCode).toBe(404);
    expect(Notification.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: NOTIFICATION_ID, user: USER_ID }, { read: true }, { new: true },
    );
  });

  it('marks all of the user\'s own notifications read', async () => {
    Notification.updateMany.mockResolvedValue({});
    const res = await request(app).patch('/api/notifications/read-all').set('Authorization', loginAs());
    expect(res.statusCode).toBe(200);
    expect(Notification.updateMany).toHaveBeenCalledWith({ user: USER_ID, read: false }, { read: true });
  });
});
