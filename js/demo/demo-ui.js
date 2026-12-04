// DEMO BUILD ONLY - added to every page by scripts/build-demo.js.
//
// Two things, both for the demo only:
//   1. The fixed ribbon at the foot of every page, saying the data is example
//      data and is not saved.
//   2. On the start page, ONE button that enters the demo as the one seeded
//      member (the Operator demo: one button as the Operator), with no
//      password and no login form on the page (owner, 23 and 29 Nov 2026).
//      No film in the panel.

(function () {
  'use strict';

  // The live site has no favicon, so the browser asks for /favicon.ico and
  // gets a 404 in the console. An empty inline icon stops that request here,
  // in the demo only.
  if (!document.querySelector('link[rel="icon"]')) {
    const icon = document.createElement('link');
    icon.rel = 'icon';
    icon.href = 'data:,';
    document.head.appendChild(icon);
  }

  const ribbon = document.createElement('div');
  ribbon.id = 'demo-ribbon';
  ribbon.setAttribute('role', 'status');
  ribbon.textContent = 'DEMO — example data, nothing is saved';
  ribbon.style.cssText = [
    'position:fixed', 'left:0', 'right:0', 'bottom:0', 'z-index:2147483000',
    'background:#7c2d12', 'color:#fff', 'text-align:center',
    'font:600 13px/1.3 system-ui,-apple-system,Segoe UI,Roboto,sans-serif',
    'letter-spacing:0.02em', 'padding:6px 12px', 'box-shadow:0 -2px 8px rgba(0,0,0,0.2)',
  ].join(';');
  document.body.appendChild(ribbon);
  document.body.style.paddingBottom = (ribbon.offsetHeight + 8) + 'px';

  // The start page is the one with the logo row; scripts/build-demo.js has taken the real login form out of it (no email
  // box, no password box, no forgotten-password link: owner, 29 Nov 2026), so the enter button(s) go under the logo row.
  const logoRow = document.querySelector('.auth-shell .logo-row');
  if (!logoRow) return;

  // The Operator demo (window.DEMO_KIND set by scripts/build-demo.js) has its
  // own single button; the member demo has one button too (no film in the panel).
  const OPERATOR_DEMO = window.DEMO_KIND === 'operator';
  // English only: the Operator demo has no language switch (owner's rule for the
  // Operator side). The member demo keeps its switch.
  if (OPERATOR_DEMO) {
    document.querySelectorAll('#lang-toggle').forEach((el) => el.remove());
  }

  const panel = document.createElement('div');
  panel.id = 'demo-enter';
  panel.className = 'card';
  panel.style.cssText = 'display:flex;flex-direction:column;gap:10px;';

  const buttons = OPERATOR_DEMO
    ? [['operator', 'Enter as Operator', 'btn-primary']]
    : [['member', 'Enter the demo', 'btn-primary']];
  buttons.forEach(([key, label, cls]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn ' + cls + ' btn-block';
    btn.textContent = label;
    btn.addEventListener('click', () => window.demoEnterAs(key));
    panel.appendChild(btn);
  });

  // Owner, 4 Dec 2026 (option B): the two demos stay separate sites; this one line says so, in these exact words.
  const note = document.createElement('p');
  note.id = 'demo-note';
  note.className = 'muted';
  note.style.cssText = 'margin:0;text-align:center;font-size:13px;';
  note.textContent = 'messages stay in this demo only';
  panel.appendChild(note);

  logoRow.parentNode.insertBefore(panel, logoRow.nextSibling);
})();
