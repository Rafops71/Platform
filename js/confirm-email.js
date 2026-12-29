// Confirming a new email address from the link in the email (docs/AGREED-2026-12-29-password-emails.md).
//
// The link opens this page with the one-time token after the #, where no server log sees it. Opening the page uses nothing up: the token is
// spent only when the person selects the button, so a mail scanner that opens every link cannot spend it first.
// Afterwards the page signs out, as js/reset.js does: a link in an inbox must not be a way in.

'use strict';

let CONFIRM_STATE = 'explain';

document.addEventListener('DOMContentLoaded', () => {
  applyTranslations();
  renderLanguageToggle('lang-toggle');
  const link = openedWithLink();
  const token = link.get('type') === 'email_change' ? link.get('token_hash') : null;
  if (token) history.replaceState(null, '', window.location.pathname);   // off the screen and the history
  else CONFIRM_STATE = 'invalid';
  const button = document.getElementById('confirm-btn');
  button.addEventListener('click', () => confirmNewEmail(token, button));
  showConfirmState();
});

window.onLanguageChange = showConfirmState;

function showConfirmState() {
  document.getElementById('confirm-status').textContent = t(`confirmEmail.${CONFIRM_STATE}`);
  document.getElementById('confirm-btn').classList.toggle('hidden', CONFIRM_STATE !== 'explain');
}

async function confirmNewEmail(token, button) {
  button.disabled = true;
  const { error } = await myplatform.auth.verifyOtp({ token_hash: token, type: 'email_change' });
  button.disabled = false;
  // Only the server's own "this link is no longer good" is told as that. Anything else (no connection, too many tries) may work a moment later.
  if (error && error.code !== 'otp_expired') { showError(errorMessage(error)); return; }
  if (!error) await myplatform.auth.signOut({ scope: 'local' });
  CONFIRM_STATE = error ? 'invalid' : 'done';
  showConfirmState();
}
