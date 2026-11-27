// Test-only tools stay hidden unless a developer turns them on: the sandbox gateway's
// "Simulate…" outcomes and the Wallet page's test transactions. To show them, set
// VITE_SHOW_TEST_TOOLS=true in client/.env.local and restart Vite (see .env.example).
export const SHOW_TEST_TOOLS = import.meta.env.VITE_SHOW_TEST_TOOLS === 'true';
