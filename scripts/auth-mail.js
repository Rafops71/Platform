#!/usr/bin/env node
'use strict';
// The emails the sign-in service (Supabase Auth) sends itself: a forgotten password and a changed address (docs/AGREED-2026-12-29-password-emails.md).
// This file is where their words and settings live; the service only holds a copy.
//   node scripts/auth-mail.js --self-test          the shape of the texts; no network (npm run check:auth-mail)
//   node scripts/auth-mail.js show                 the texts as JSON
//   SUPABASE_ACCESS_TOKEN=... node scripts/auth-mail.js check <project ref>      says what differs from this file; changes nothing
//   SUPABASE_ACCESS_TOKEN=... node scripts/auth-mail.js apply <project ref>      puts it in place
//   SUPABASE_ACCESS_TOKEN=... node scripts/auth-mail.js undo <project ref>       back to the texts and settings of before 29 Dec 2026
// Publish the pages first (confirm-email.html, js/reset.js), then apply: the links point at them.
// The connection to the mail service itself (smtp_*) is not set here, because it holds a key; how, and the way back: the AGREED file.
// Behind a proxy: NODE_USE_ENV_PROXY=1.

const para = (s) => `<p>${s}</p>`;
const small = (s) => `<p style="font-size:13px;color:#5a6b85">${s}</p>`;
const button = (href, s) => `<p><a href="${href}" style="display:inline-block;background:#1557c0;color:#ffffff;font-weight:bold;text-decoration:none;padding:12px 22px;border-radius:8px">${s}</a></p>`;
const mail = (...parts) => `<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#14213d">${parts.join('')}</div>`;
// The member's language is in the data of their sign-up. An account without it (made by hand) reads English; asking `eq` about nothing is an error.
const pick = (en, es) => `{{ if .Data.language }}{{ if eq .Data.language "es" }}${es}{{ else }}${en}{{ end }}{{ else }}${en}{{ end }}`;
// The token travels after the #, so no server log sees it, and opening the page spends nothing. SiteURL ends in a slash.
const RESET = '{{ .SiteURL }}reset.html#token_hash={{ .TokenHash }}&type=recovery';
const CONFIRM = '{{ .SiteURL }}confirm-email.html#token_hash={{ .TokenHash }}&type=email_change';

const WANTED = {
  mailer_secure_email_change_enabled: false,        // only the NEW address can confirm; with true, one press in either mailbox was enough
  mailer_notifications_email_changed_enabled: true, // the OLD address is told afterwards
  mailer_subjects_recovery: pick('Reset your MyPlatform password', 'Restablezca su contraseña de MyPlatform'),
  mailer_templates_recovery_content: pick(
    mail(para('We received a request to reset the password of your MyPlatform account.'), button(RESET, 'Choose a new password'),
      para('This link can be used once and expires after one hour.'), small('If you did not request this, no action is needed. Your password stays the same.')),
    mail(para('Hemos recibido una solicitud para restablecer la contraseña de su cuenta de MyPlatform.'), button(RESET, 'Elegir una nueva contraseña'),
      para('Este enlace solo puede utilizarse una vez y caduca al cabo de una hora.'), small('Si no ha solicitado este cambio, no es necesario que haga nada. Su contraseña no cambiará.'))),
  mailer_subjects_email_change: pick('Confirm your new MyPlatform email address', 'Confirme la nueva dirección de correo electrónico de su cuenta de MyPlatform'),
  mailer_templates_email_change_content: pick(
    mail(para('We received a request to use this address for your MyPlatform account.'), button(CONFIRM, 'Confirm new email address'),
      para('This link can be used once and expires after one hour.'), small('If you did not request this, no action is needed. Nothing changes.')),
    mail(para('Hemos recibido una solicitud para utilizar esta dirección en su cuenta de MyPlatform.'), button(CONFIRM, 'Confirmar la nueva dirección'),
      para('Este enlace solo puede utilizarse una vez y caduca al cabo de una hora.'), small('Si no ha solicitado este cambio, no es necesario que haga nada. No se realizará ninguna modificación.'))),
  mailer_subjects_email_changed_notification: pick('Your MyPlatform email address was changed', 'Se ha cambiado la dirección de correo electrónico de su cuenta de MyPlatform'),
  mailer_templates_email_changed_notification_content: pick(
    mail(para('The email address of your MyPlatform account was changed to <strong>{{ .Email }}</strong>.'), para('From now on, you sign in with the new address.'),
      small('If you did not make this change, contact the Operator.')),
    mail(para('La dirección de correo electrónico de su cuenta de MyPlatform se ha cambiado a <strong>{{ .Email }}</strong>.'), para('A partir de ahora, inicie sesión con la nueva dirección.'),
      small('Si no ha realizado este cambio, póngase en contacto con el Operador.'))),
};

// As read from the live project on 29 Dec 2026, before any change.
const BEFORE = {
  mailer_secure_email_change_enabled: true,
  mailer_notifications_email_changed_enabled: false,
  mailer_subjects_recovery: "Reset your password",
  mailer_templates_recovery_content: "<h2>Reset your password</h2>\n\n<p>We received a request to reset your password. Follow the link below to choose a new one.</p>\n<p><a href=\"{{ .ConfirmationURL }}\">Reset password</a></p>\n\n<p>If you didn't request this, you can safely ignore this email.</p>",
  mailer_subjects_email_change: "Confirm your new email address",
  mailer_templates_email_change_content: "<h2>Confirm your new email address</h2>\n\n<p>Follow the link below to confirm {{ .NewEmail }} as your new email address.</p>\n<p><a href=\"{{ .ConfirmationURL }}\">Confirm new email address</a></p>\n\n<p>If you didn't request this change, you can safely ignore this email.</p>",
  mailer_subjects_email_changed_notification: "Your email address was changed",
  mailer_templates_email_changed_notification_content: "<h2>Your email address was changed</h2>\n\n<p>The email address for your account was changed from {{ .OldEmail }} to {{ .Email }}.</p>\n\n<p>If you didn't make this change, contact support immediately.</p>",
};

function selfTest() {
  const problems = [];
  for (const [k, v] of Object.entries(WANTED)) {
    if (typeof v !== 'string') continue;
    const open = (v.match(/\{\{ if /g) || []).length, end = (v.match(/\{\{ end \}\}/g) || []).length;
    if (open !== 2 || end !== 2) problems.push(`${k}: the language choice is not closed`);
    if (/ConfirmationURL/.test(v)) problems.push(`${k}: carries the direct link, which a mail scanner uses up`);
  }
  for (const [k, page] of [['mailer_templates_recovery_content', 'reset.html#'], ['mailer_templates_email_change_content', 'confirm-email.html#']])
    if (WANTED[k].split(page).length !== 4) problems.push(`${k}: every language must link to ${page}`);
  if (Object.keys(WANTED).sort().join() !== Object.keys(BEFORE).sort().join()) problems.push('undo does not cover the same settings as apply');
  return problems;
}

async function api(ref, method, body) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/config/auth`, {
    method, headers: { Authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

(async () => {
  const [mode, ref] = process.argv.slice(2);
  if (mode === '--self-test') {
    const problems = selfTest();
    problems.forEach((p) => console.error(`FAIL  ${p}`));
    if (!problems.length) console.log('PASS  the sign-in service\'s emails: both languages, our own pages, and a complete way back');
    process.exit(problems.length ? 1 : 0);
  }
  if (mode === 'show') { console.log(JSON.stringify(WANTED, null, 1)); return; }
  if (!['check', 'apply', 'undo'].includes(mode) || !/^[a-z]{20}$/.test(ref || '') || !process.env.SUPABASE_ACCESS_TOKEN) { console.error('Usage: see the top of this file.'); process.exit(2); }
  const target = mode === 'undo' ? BEFORE : WANTED;
  if (mode !== 'check') await api(ref, 'PATCH', target);
  const now = await api(ref, 'GET');
  const differs = Object.keys(target).filter((k) => now[k] !== target[k]);
  if (mode === 'check' && !now.smtp_host) differs.push('smtp_host (no mail service: no member gets these emails)');
  console.log(differs.length ? `DIFFERENT: ${differs.join(', ')}` : 'As in this file.');
  process.exit(differs.length ? 1 : 0);
})().catch((e) => { console.error(e.message); process.exit(1); });
