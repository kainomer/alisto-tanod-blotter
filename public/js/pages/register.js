// Tanod self-registration page (account stays pending until the captain approves)
import { api, esc, getPuroks, showFieldErrors, clearFieldErrors, withBusy } from '../core.js';

const form = document.getElementById('register-form');
const button = document.getElementById('register-btn');

getPuroks()
  .then((puroks) => {
    form.purok_id.insertAdjacentHTML('beforeend', puroks.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join(''));
  })
  .catch(() => {
    form.purok_id.innerHTML = '<option value="">Purok list unavailable</option>';
  });

/** Quick checks in the browser; the server checks everything again. */
function localProblems(body) {
  const problems = [];
  if (body.full_name.length < 3) problems.push({ field: 'full_name', message: 'Enter your full name' });
  if (!/^[a-z0-9._]{4,30}$/i.test(body.username)) problems.push({ field: 'username', message: 'Use 4 to 30 letters, numbers, dots or underscores' });
  if (body.password.length < 8 || !/[a-z]/i.test(body.password) || !/\d/.test(body.password)) {
    problems.push({ field: 'password', message: 'At least 8 characters with letters and numbers' });
  }
  if (body.password !== body.confirm_password) problems.push({ field: 'confirm_password', message: 'Passwords do not match' });
  return problems;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFieldErrors(form);
  const body = Object.fromEntries(new FormData(form));
  for (const key of ['full_name', 'username', 'email', 'phone']) body[key] = body[key].trim();
  const problems = localProblems(body);
  if (problems.length) return showFieldErrors(form, { message: 'Please check the highlighted fields.', details: problems });

  await withBusy(button, 'Creating account...', async () => {
    try {
      const result = await api('/api/auth/register', { method: 'POST', body, redirectOn401: false });
      form.hidden = true;
      document.getElementById('register-done-text').textContent = result.message;
      const done = document.getElementById('register-done');
      done.hidden = false;
      done.focus();
    } catch (err) {
      showFieldErrors(form, err);
    }
  });
});
