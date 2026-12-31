// Restore a member a senior stand-in deleted, within 30 days. ADMIN ONLY.
//
// Run for real every night on staging, with made-up members (scripts/delete-restore-scan.js); on live since 31 Dec 2026. The rule is in the database (restore_member, sql/093), asked with the caller's own token:
// anybody but the admin gets 42501. The database puts the profile back as it was; this function then lifts the
// login block that delete-member set. The unban value 'none' was read in the GoTrue source (supabase/auth, admin.go and
// user.go: 'none' gives a zero duration, which sets banned_until to null), and on 29 Dec 2026 it worked on the hosted version:
// a restored member signed in again.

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
  const { data: userId, error: ruleError } = await asCaller.rpc('restore_member', { p_profile: profileId });
  if (ruleError) {
    const status = ruleError.code === '42501' ? 403 : ruleError.code === '22023' ? 404 : 502;
    return reply(status, { error: ruleError.message });
  }

  const { error: unbanError } = await admin.auth.admin.updateUserById(userId as string, { ban_duration: 'none' });
  if (unbanError) return reply(502, { error: `The member is restored but the login block was not lifted: ${unbanError.message}` });

  return reply(200, { restored: true });
});
