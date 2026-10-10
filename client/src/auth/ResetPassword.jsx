import { useState } from 'react';
import { Link } from 'react-router-dom';
import api, { getErrorMessage } from '../api';
import { useToast } from '../feedback/ToastContext';
import { Card, Field, Button, Alert } from '../ui';

const isGucEmail = (email) =>
  email.endsWith('@guc.edu.eg') || email.endsWith('@student.guc.edu.eg');

export default function ResetPassword() {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [step, setStep] = useState('email');
  const [complete, setComplete] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const requestCode = async (event) => {
    event?.preventDefault();
    setError('');
    setMessage('');

    const normalizedEmail = email.trim().toLowerCase();
    if (!isGucEmail(normalizedEmail)) {
      setError('Enter a Valid GUC Account');
      return;
    }

    setEmail(normalizedEmail);
    setLoading(true);
    try {
      const { data } = await api.post('/auth/forgot-password', { email: normalizedEmail });
      setMessage(data.message);
      setStep('otp');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not request a reset code'));
    } finally {
      setLoading(false);
    }
  };

  const verifyCode = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);

    try {
      const { data } = await api.post('/auth/verify-reset-otp', { email, otp });
      setResetToken(data.resetToken);
      setOtp('');
      setMessage(data.message);
      setStep('password');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not verify the reset code'));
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
        resetToken,
        newPassword,
      });
      setMessage(data.message);
      toast.success(data.message);
      setResetToken('');
      setComplete(true);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not reset the password'));
    } finally {
      setLoading(false);
    }
  };

  const useDifferentEmail = () => {
    setEmail('');
    setOtp('');
    setResetToken('');
    setNewPassword('');
    setConfirmPassword('');
    setStep('email');
    setError('');
    setMessage('');
  };

  return (
    <div className="auth-page">
      <Card title="Reset password">
        {message && <Alert kind="success">{message}</Alert>}
        {error && <Alert kind="error">{error}</Alert>}

        {complete ? null : step === 'email' ? (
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
              {loading ? 'Sending...' : 'Send reset code'}
            </Button>
          </form>
        ) : step === 'otp' ? (
          <form onSubmit={verifyCode}>
            <p>
              If this address belongs to an active GUC account, a reset code should
              arrive shortly. Check your inbox and spam folder. The code expires
              after 10 minutes.
            </p>
            <Field label="GUC email" name="email" type="email" value={email} readOnly />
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
            <Button type="submit" disabled={loading}>
              {loading ? 'Verifying...' : 'Verify code'}
            </Button>
            <p>
              <button
                className="btn btn-secondary"
                type="button"
                disabled={loading}
                onClick={() => requestCode()}
              >
                Resend code
              </button>
            </p>
            <p>
              <button
                className="btn btn-secondary"
                type="button"
                disabled={loading}
                onClick={useDifferentEmail}
              >
                Use a different email
              </button>
            </p>
          </form>
        ) : (
          <form onSubmit={submitNewPassword}>
            <Field label="GUC email" name="email" type="email" value={email} readOnly />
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
              {loading ? 'Resetting...' : 'Reset password'}
            </Button>
            <p>
              <button
                className="btn btn-secondary"
                type="button"
                disabled={loading}
                onClick={useDifferentEmail}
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
