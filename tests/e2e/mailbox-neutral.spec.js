// Item138 (MUST NOT): a member never learns the Operator's handling of a message they sent (owner, 8 Dec 2026, Q1 = A;
// docs/AGREED-2026-12-08-mailbox-neutral.md). Messages are written straight into the database in every status; the point is what
// the member is shown and what the database interface hands them. The database half is sql/tests/60. Written, not yet run: needs CI.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured, RUN_TAG } = require('./helpers/fixtures');
const { signIn, openScreen } = require('./helpers/session');
const { query } = require('../../scripts/db');

const STATUSES = ['pending_review', 'forwarded', 'ignored', 'on_hold', 'denied', 'replied'];
// The message text names no status word (a letter per status), so the assertions below can search the page for those words strictly.
const LABEL = Object.fromEntries(STATUSES.map((s, i) => [s, 'abcdef'[i]]));
let member;

test.describe('mailbox shows only neutral states for sent messages', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    assertConfigured();
    await cleanup();
    member = await createAccount({ label: 'mbneutral', role: 'participant', status: 'approved' });
    for (const status of STATUSES) {
      await query(`insert into public.messages (sender_id, body, status) values ($1, $2, $3)`, [member.profileId, `Neutral ${RUN_TAG} ${LABEL[status]}`, status]);
    }
  });

  test.afterAll(async () => { await cleanup(); });

  test('Item138 the Mailbox badge on a sent message is Sent to the Operator or The Operator replied, never an Operator decision', async ({ page }) => {
    await signIn(page, member, 'app.html');
    await openScreen(page, 'mailbox');
    const rows = page.locator('#mailbox-list .list-row');
    await expect(rows).toHaveCount(STATUSES.length - 1, { timeout: 15_000 });   // the denied one is not listed, as before
    for (const status of STATUSES.filter(s => s !== 'denied')) {
      const row = rows.filter({ hasText: `Neutral ${RUN_TAG} ${LABEL[status]}` });
      await expect(row).toHaveCount(1);
      await expect(row.locator('.badge')).toHaveText(status === 'replied' ? /^The Operator replied$/i : /^Sent to the Operator$/i);
    }
    expect(await page.locator('#mailbox-list').innerText()).not.toMatch(/Ignored|On hold|Denied|Pending Review|Forwarded/i);
  });

  test('Item138 the database interface returns none of the member\'s own sent rows from the messages table, and no status from the function', async ({ page }) => {
    await signIn(page, member, 'app.html');
    const out = await page.evaluate(async () => {
      const t = await myplatform.from('messages').select('id,status,body');
      const f = await myplatform.rpc('my_sent_messages');
      return { tableRows: (t.data || []).length, tableError: !!t.error, fn: f.data || [], fnError: !!f.error };
    });
    expect(out.tableError).toBe(false);
    expect(out.tableRows).toBe(0);
    expect(out.fnError).toBe(false);
    expect(out.fn.length).toBe(STATUSES.length - 1);
    for (const row of out.fn) {
      expect(Object.keys(row)).not.toContain('status');
      expect(['sent', 'replied']).toContain(row.state);
    }
  });
});
