import { useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api';
import { Card, Field, Button, Alert } from '../ui';

export default function ResetPassword() {
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [step, setStep] = useState('email');
  const [complete, setComplete] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const requestCode = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);

    try {
      const { data } = await api.post('/auth/forgot-password', { email });
      setMessage(data.message);
      setStep('reset');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not request a reset code');
    } finally {
      setLoading(false);
    }
  };

  const submitNewPassword = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');

    if (newPassword !== confirmPassword) {
      setError('The passwords do not match');
      return;
    }

    setLoading(true);
    try {
      const { data } = await api.post('/auth/reset-password', {
        email,
        otp,
        newPassword,
      });
      setMessage(data.message);
      setComplete(true);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not reset the password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <Card title="Reset password">
        {message && <Alert kind="success">{message}</Alert>}
        {error && <Alert kind="error">{error}</Alert>}

        {complete ? (
          <p><Link to="/login">Return to log in</Link></p>
        ) : step === 'email' ? (
          <form onSubmit={requestCode}>
            <Field
              label="GUC email"
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
            <Button type="submit" disabled={loading}>
              {loading ? 'Sending…' : 'Send reset code'}
            </Button>
          </form>
        ) : (
          <form onSubmit={submitNewPassword}>
            <Field
              label="GUC email"
              name="email"
              type="email"
              value={email}
              readOnly
            />
            <Field
              label="One-time code"
              name="otp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              pattern="[0-9]{6}"
              value={otp}
              onChange={(event) => setOtp(event.target.value)}
              required
            />
            <Field
              label="New password"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              required
            />
            <Field
              label="Confirm new password"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              required
            />
            <Button type="submit" disabled={loading}>
              {loading ? 'Resetting…' : 'Reset password'}
            </Button>
            <p>
              <button
                className="btn btn-secondary"
                type="button"
                disabled={loading}
                onClick={() => {
                  setStep('email');
                  setOtp('');
                  setError('');
                  setMessage('');
                }}
              >
                Use a different email
              </button>
            </p>
          </form>
        )}

        <p><Link to="/login">Back to log in</Link></p>
      </Card>
    </div>
  );
}