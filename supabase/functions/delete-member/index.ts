// Delete a member's account, on the admin's or the senior stand-in's say-so.
//
// WRITTEN, NOT YET RUN. No test calls this function; running it against live
// members needs the owner's own yes (AGREED-2026-12-19-stand-in-operators, item 9).
//
// WHY A SERVER FUNCTION: profiles has no DELETE grant. A profile goes only when
// its auth.users row is deleted, and that needs the service role key, which
// can never be in a browser (same reason as operator-recovery-link).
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
  try {
    profileId = String(((await req.json()) ?? {}).profile_id ?? '').trim();
  } catch { /* handled below */ }
  if (!profileId) return reply(400, { error: 'Which member? No profile_id was sent.' });

  const asCaller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: userId, error: ruleError } = await asCaller.rpc('authorize_member_delete', { p_profile: profileId });
  if (ruleError) {
    const status = ruleError.code === '42501' ? 403 : ruleError.code === '22023' ? 404 : 502;
    return reply(status, { error: ruleError.message });
  }
  if (!userId) return reply(404, { error: 'No such member.' });

  // The acting profile, for the log. Looked up with the service key by user id.
  const { data: actor } = await admin.from('profiles').select('id').eq('user_id', caller.user.id).maybeSingle();

  // Log first: the profile row (and with it the link to the log) goes with the account.
  await admin.rpc('log_activity', {
    p_user_id: actor?.id ?? null,
    p_action: 'member_deleted',
    p_details: { profile: profileId },
  });

  const { error: delError } = await admin.auth.admin.deleteUser(userId as string);
  if (delError) return reply(502, { error: `Supabase would not delete the account: ${delError.message}` });

  return reply(200, { deleted: true });
});
