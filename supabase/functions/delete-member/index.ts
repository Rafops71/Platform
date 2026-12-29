// Delete a member's account, on the admin's or the senior stand-in's say-so.
//
// Run for real every night on staging, with made-up members (scripts/delete-restore-scan.js). NOT deployed on live:
// that needs the owner's own yes (AGREED-2026-12-19-stand-in-operators, item 9).
//
// WHY A SERVER FUNCTION: profiles has no DELETE grant. A profile goes only when
// its auth.users row is deleted, and that needs the service role key, which
// can never be in a browser (same reason as operator-recovery-link).
//
// TWO WAYS TO END (owner, 19 Dec 2026): the admin's delete is instant and final. A senior stand-in's delete looks the same to the
// senior, but the member is kept for 30 days and only the admin can restore them (restore-member). Nothing in the answer says so.
//
// WHO MAY CALL IT: the rule lives in the database, in authorize_member_delete()
// (sql/093). It is asked with the CALLER'S OWN token, so auth.uid() inside it is
// the caller. Only the admin and the senior stand-in pass; never the admin's
// own account, never your own, never an Operator of equal or higher rank. A
// junior stand-in is refused (they can suspend, not delete).
// The database also refuses to delete the admin's profile row, whoever asks.

import { createClient } from 'jsr:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'Use POST.' });

  const url = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: caller, error: callerError } = await admin.auth.getUser(token);
  if (callerError || !caller?.user) return reply(401, { error: 'Not signed in.' });

  let profileId = '';
  let reason = '';
  try {
    const sent = (await req.json()) ?? {};
    profileId = String(sent.profile_id ?? '').trim();
    reason = String(sent.reason ?? '');   // every delete needs one, the admin's too; the database checks it (sql/096, sql/097)
  } catch { /* handled below */ }
  if (!profileId) return reply(400, { error: 'Which member? No profile_id was sent.' });

  const asCaller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: ruling, error: ruleError } = await asCaller.rpc('authorize_member_delete', { p_profile: profileId });
  if (ruleError) {
    const status = ruleError.code === '42501' ? 403 : ruleError.code === '22023' ? 404 : 502;
    return reply(status, { error: ruleError.message });
  }
  const userId = ruling?.user_id as string | undefined;
  if (!userId) return reply(404, { error: 'No such member.' });

  if (ruling.hard) {
    // THE ADMIN'S DELETE: final at once. It needs a reason too (owner, 19 Dec 2026). The one e-mail to the member is queued FIRST,
    // while the address is still known (sql/097; the row has no link to the profile, so it survives the delete). Reply-To is the owner's address.
    const { data: noticeId, error: noticeError } = await asCaller.rpc('queue_admin_delete_notice', { p_profile: profileId, p_reason: reason });
    if (noticeError) return reply(noticeError.code === '42501' ? 403 : noticeError.code === '22023' ? 400 : 502, { error: noticeError.message });
    // The actor is looked up now (the caller's profile stays), but the log row is written only AFTER the delete has succeeded:
    // a failed delete leaves the member in place and must leave no 'member_deleted' entry saying otherwise.
    const { data: actor } = await admin.from('profiles').select('id').eq('user_id', caller.user.id).maybeSingle();
    const { error: delError } = await admin.auth.admin.deleteUser(userId);
    if (delError) {
      // The member is still here, so the notice must not go out: take it back if the sender has not sent it yet.
      if (noticeId) await admin.from('email_outbox').delete().eq('id', noticeId).is('sent_at', null);
      return reply(502, { error: `Supabase would not delete the account: ${delError.message}` });
    }
    // The log row names the profile by id only, so it does not need the (now deleted) profile row.
    await admin.rpc('log_activity', {
      p_user_id: actor?.id ?? null,
      p_action: 'member_deleted',
      p_details: { profile: profileId },
    });
  } else {
    // A SENIOR'S DELETE: the member is hidden and locked out at once (the database rule), the login is blocked,
    // and nothing is removed for 30 days (purge_removed_members, daily). The answer below is the SAME as the admin's.
    const { error: holdError } = await asCaller.rpc('soft_remove_member', { p_profile: profileId, p_reason: reason });
    if (holdError) return reply(holdError.code === '42501' ? 403 : holdError.code === '22023' ? 400 : 502, { error: holdError.message });
    const { error: banError } = await admin.auth.admin.updateUserById(userId, { ban_duration: '876000h' });
    if (banError) return reply(502, { error: `Supabase would not delete the account: ${banError.message}` });
  }

  return reply(200, { deleted: true });
});
