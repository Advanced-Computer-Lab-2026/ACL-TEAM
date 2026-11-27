import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ROLE_PATHS } from '../roles/roleConfig';
import { Card, Field, Button, Alert, MenuIcon } from '../ui';
import AuthLayout from '../layouts/AuthLayout';

// Req 1 - Member 1
export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const hidePassword = () => setPasswordVisible(false);
    window.addEventListener('blur', hidePassword);
    document.addEventListener('visibilitychange', hidePassword);
    return () => {
      window.removeEventListener('blur', hidePassword);
      document.removeEventListener('visibilitychange', hidePassword);
    };
  }, []);

  const holdPassword = (event) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setPasswordVisible(true);
  };

  const holdPasswordWithKey = (event) => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      setPasswordVisible(true);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setPasswordVisible(false);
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
          <Field label="Password" name="password" type={passwordVisible ? 'text' : 'password'} autoComplete="current-password" value={password}
                 inputAction={<Button variant="secondary" aria-label="Hold to show password" aria-controls="password"
                   title="Hold to show password" onPointerDown={holdPassword}
                   onPointerUp={() => setPasswordVisible(false)} onPointerCancel={() => setPasswordVisible(false)}
                   onLostPointerCapture={() => setPasswordVisible(false)} onPointerLeave={() => setPasswordVisible(false)}
                   onKeyDown={holdPasswordWithKey} onKeyUp={() => setPasswordVisible(false)}
                   onBlur={() => setPasswordVisible(false)} onContextMenu={(event) => event.preventDefault()}>
                   <MenuIcon name="eye" />
                 </Button>}
                 onChange={(e) => setPassword(e.target.value)} required />
          <p className="auth-forgot-password"><Link to="/reset-password">Forgot your password?</Link></p>
          <Button loading={loading} type="submit" disabled={loading}>{loading ? 'Logging in…' : 'Log in'}</Button>
        </form>
      </Card>
    </AuthLayout>
  );
}
