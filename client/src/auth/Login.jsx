import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ROLE_PATHS } from '../roles/roleConfig';
import { Card, Field, Button, Alert } from '../ui';
import AuthLayout from '../layouts/AuthLayout';

// Req 1 - Member 1
export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const user = await login(email, password);
      navigate(ROLE_PATHS[user.role]);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not log in');
      setLoading(false);
    }
  };

  return (
    <AuthLayout>
      <Card title="Log in" titleAs="h1">
        <p className="auth-lead">Use your GUC email and password</p>
        <form onSubmit={handleSubmit}>
          {error && <Alert kind="error">{error}</Alert>}
          <Field label="GUC email" name="email" type="email" autoComplete="email" value={email}
                 onChange={(e) => setEmail(e.target.value)} required />
          <Field label="Password" name="password" type="password" autoComplete="current-password" value={password}
                 labelAside={<Link to="/reset-password">Forgot your password?</Link>}
                 onChange={(e) => setPassword(e.target.value)} required />
          <Button loading={loading} type="submit" disabled={loading}>{loading ? 'Logging in…' : 'Log in'}</Button>
        </form>
      </Card>
    </AuthLayout>
  );
}
