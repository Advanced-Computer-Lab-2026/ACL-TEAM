import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ROLE_PATHS } from '../roles/roleConfig';
import { Card, Field, Button, Alert } from '../ui';

// Req 1 - Member 1
export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const user = await login(email, password);
      navigate(ROLE_PATHS[user.role]);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not log in');
    }
  };

  return (
    <div className="auth-page">
      <Card title="Log in">
        <form onSubmit={handleSubmit}>
          {error && <Alert kind="error">{error}</Alert>}
          <Field label="GUC email" name="email" type="email" value={email}
                 onChange={(e) => setEmail(e.target.value)} required />
          <Field label="Password" name="password" type="password" value={password}
                 onChange={(e) => setPassword(e.target.value)} required />
          <Button type="submit">Log in</Button>
        </form>
        <p><Link to="/reset-password">Forgot your password?</Link></p>
      </Card>
    </div>
  );
}
