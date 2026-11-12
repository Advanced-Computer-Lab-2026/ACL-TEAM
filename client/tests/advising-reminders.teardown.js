export default async function teardown() {
  const response = await fetch('http://127.0.0.1:5002/__e2e/shutdown', { method: 'POST' });
  if (!response.ok) throw new Error('Could not clean up the disposable reminder database');
}
