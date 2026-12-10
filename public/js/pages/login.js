// Login page
import { api, showFieldErrors, clearFieldErrors, withBusy } from '../core.js';

const form = document.getElementById('login-form');
const button = document.getElementById('login-btn');

/** Only allow redirects to pages on this site (no open redirect). */
function safeNext() {
  const next = new URLSearchParams(window.location.search).get('next');
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFieldErrors(form);
  const body = { username: form.username.value.trim(), password: form.password.value };
  const missing = [];
  if (!body.username) missing.push({ field: 'username', message: 'Enter your username' });
  if (!body.password) missing.push({ field: 'password', message: 'Enter your password' });
  if (missing.length) return showFieldErrors(form, { message: 'Please fill in both fields.', details: missing });

  await withBusy(button, 'Logging in...', async () => {
    try {
      await api('/api/auth/login', { method: 'POST', body, redirectOn401: false });
      window.location.href = safeNext();
    } catch (err) {
      showFieldErrors(form, err);
      form.password.value = '';
    }
  });
});

form.username.focus();
