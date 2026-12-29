// Setting a new password from a recovery link.
//
// The other half of "Forgotten your password?" on index.html. Before these two
// files there was no way back into an account at all: no link, no flow, and an
// Operator with nobody else to ask. The owner lost his own password and it took
// an administrator with a service key to let him back in - which is not a
// recovery path, it is a person.
//
// HOW THE LINK WORKS
//
// Supabase Auth sends the email itself, so this does not depend on
// RESEND_API_KEY or the outbox. Recovery must not rest on the part of the
// system that is broken, or the first time anybody needs it is the time it
// cannot help.
//
// The email's link opens this page with a one-time token after the # (#token_hash=...&type=recovery). Nothing is spent by opening it: a mail
// scanner opens every link before the member does. The form shows at once, and the token is spent when the new password is SAVED; a used or
// expired one is told then, and nothing is changed (docs/AGREED-2026-12-29-password-emails.md).
//
// The Operator's own link (operator-recovery-link) is the older kind, and still works:
// it goes to Supabase, which verifies the token and then redirects here
// with a session in the URL fragment. The supabase-js client reads that
// fragment on load and raises PASSWORD_RECOVERY. That session can change the
// password and nothing else useful - it is a one-use key to one door.
//
// WHY THE FORM IS HIDDEN UNTIL THE LINK IS ACCEPTED (the older kind of link)
//
// A page that shows the form first and fails afterwards invites somebody to
// type a new password into something that was never going to save it. So the
// form appears only once there is a session to save it with, and a bad or
// expired link says so plainly and sends them back to ask for another.
//
// WHY IT SIGNS OUT AFTERWARDS
//
// The recovery session arrived from a link in an inbox. Leaving it signed in
// means a recovery link is also a way in without the new password - and the
// person may be on a machine that is not theirs. Signing out and asking them
// to sign in properly costs one extra step and proves the new password works
// while they are still sitting there.

'use strict';

document.addEventListener('DOMContentLoaded', () => {
  // applyTranslations() + renderLanguageToggle() is what every other page
  // calls. This file called initLanguage(), which does not exist anywhere in
  // the codebase: a ReferenceError on load, thrown BEFORE initReset() ever
  // ran. The page therefore never checked the link and never wrote a verdict,
  // so it sat on the HTML's own "Checking the link…" forever - which is
  // exactly what Item54 caught twice. A clean parse proves nothing; nothing
  // here is called until a browser calls it.
  applyTranslations();
  renderLanguageToggle('lang-toggle');
  initReset();
});

/** The session token the recovery link itself carried, or null when the page was not opened by one. A session that was already open in this
 *  browser is NOT a recovery: a signed-in member changes the password under My Profile, which asks for the current one (Item 13). */
function recoveryToken() {
  const link = openedWithLink();
  return link.get('type') === 'recovery' ? link.get('access_token') : null;
}

/** The one-time token of the emailed link, until it is spent on Save; null for any other way of opening the page. */
let EMAILED_TOKEN = openedWithLink().get('type') === 'recovery' ? openedWithLink().get('token_hash') : null;

/** True once the form may be shown: a recovery session exists, or the page was opened with an emailed token. */
let RECOVERY_READY = false;

async function initReset() {
  try {
    await checkLinkAndWireForm();
  } catch (err) {
    // Anything unexpected still has to end in an honest sentence. A page that
    // throws halfway through looks identical to one that is still working,
    // and a person waits on it indefinitely. Refusing the link is the safe
    // failure: it costs them one more link, not a password typed into a form
    // that was never going to save it.
    console.error(err);
    const status = document.getElementById('reset-status');
    const form = document.getElementById('reset-form');
    status.textContent = t('reset.linkInvalid');
    status.classList.remove('hidden');
    form.classList.add('hidden');
  }
}

async function checkLinkAndWireForm() {
  const form = document.getElementById('reset-form');
  const status = document.getElementById('reset-status');

  if (EMAILED_TOKEN) {
    // Off the screen, the history and any copied address; the page keeps it in memory.
    history.replaceState(null, '', window.location.pathname);
    form.addEventListener('submit', saveNewPassword);
    showForm();
    return;
  }

  // Written here rather than carried on a data-i18n attribute, because this
  // line changes and an attribute would let the translation pass overwrite
  // whatever this function decides. See the comment in reset.html.
  status.textContent = t('reset.checking');

  // The client reads the fragment on load, but the event can land before or
  // after this listener depending on timing, so BOTH paths are handled: the
  // event below, and the explicit check after it.
  myplatform.auth.onAuthStateChange((event) => {
    if (event === 'PASSWORD_RECOVERY') showForm();
  });

  // Give the client a moment to consume the fragment, then ask it directly.
  // Polling rather than a fixed sleep: a fast machine should not wait, and a
  // slow one should not fail.
  const token = recoveryToken();
  const deadline = Date.now() + (token ? 8000 : 0);
  while (Date.now() < deadline && !RECOVERY_READY) {
    const { data } = await myplatform.auth.getSession();
    if (data && data.session && data.session.access_token === token) { showForm(); break; }
    await new Promise(r => setTimeout(r, 150));
  }

  if (!RECOVERY_READY) {
    // No recovery session. Either the link is old, already used, or somebody
    // opened this page directly, signed in or not. All of them get the same honest sentence and a way
    // to ask for a new link.
    status.textContent = t('reset.linkInvalid');
    status.classList.remove('hidden');
    form.classList.add('hidden');
    return;
  }

  form.addEventListener('submit', saveNewPassword);
}

function showForm() {
  if (RECOVERY_READY) return;
  RECOVERY_READY = true;
  document.getElementById('reset-form').classList.remove('hidden');
  document.getElementById('reset-status').classList.add('hidden');
}

async function saveNewPassword(e) {
  e.preventDefault();
  const pw = document.getElementById('new-password').value;
  const again = document.getElementById('confirm-password').value;
  const btn = document.getElementById('reset-btn');

  // Checked here as well as by the browser's own minlength, because a browser
  // that does not enforce it would otherwise send a password Supabase rejects
  // with a message written for developers.
  if (pw.length < 6) { showError(t('reset.tooShort')); return; }
  if (pw !== again) { showError(t('reset.mismatch')); return; }

  btn.disabled = true;
  btn.textContent = t('reset.saving');

  if (EMAILED_TOKEN) {
    const { error: refused } = await myplatform.auth.verifyOtp({ token_hash: EMAILED_TOKEN, type: 'recovery' });
    if (refused) {
      btn.disabled = false;
      btn.textContent = t('reset.save');
      // Only the server's own "no longer good" ends it. No connection, or too many tries, may work a moment later.
      if (refused.code !== 'otp_expired') { showError(errorMessage(refused)); return; }
      document.getElementById('reset-form').classList.add('hidden');
      const status = document.getElementById('reset-status');
      status.textContent = t('reset.linkInvalid');
      status.classList.remove('hidden');
      return;
    }
    EMAILED_TOKEN = null;   // spent; a second try at saving uses the session it opened
  }

  const { error } = await myplatform.auth.updateUser({ password: pw });
  if (error) {
    showError(errorMessage(error));
    btn.disabled = false;
    btn.textContent = t('reset.save');
    return;
  }

  // Out, deliberately. See the note at the top of this file.
  await myplatform.auth.signOut();

  showSuccess(t('reset.done'));
  setTimeout(() => { window.location.href = 'index.html?reset=1'; }, 1200);
}
