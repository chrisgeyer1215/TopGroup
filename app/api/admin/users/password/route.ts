import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  const authorization = request.headers.get('authorization') ?? '';
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) {
    return NextResponse.json({ error: 'Authentication is required.' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'A valid JSON request is required.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }

  if (!payload || typeof payload !== 'object') {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }

  const { userId, password } = payload as { userId?: unknown; password?: unknown };
  if (typeof userId !== 'string' || !UUID_RE.test(userId)) {
    return NextResponse.json({ error: 'A valid member ID is required.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }
  if (typeof password !== 'string' || password.length < 6 || password.length > 128 || password.includes('\0')) {
    return NextResponse.json({ error: 'Use a password between 6 and 128 characters.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anonKey || !serviceRoleKey) {
    return NextResponse.json(
      { error: 'Server configuration is incomplete. Configure the Supabase service-role key on the server.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const caller = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${tokenMatch[1]}` } },
  });
  const { data: authData, error: authError } = await caller.auth.getUser(tokenMatch[1]);
  if (authError || !authData.user) {
    return NextResponse.json({ error: 'Your session is invalid or expired. Sign in again.' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }

  const { data: role, error: roleError } = await caller.rpc('staff_role');
  if (roleError) {
    return NextResponse.json({ error: 'Unable to verify administrator permissions.' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  if (role !== 'admin' && role !== 'moderator') {
    return NextResponse.json({ error: 'Active administrator or moderator access is required to reset member passwords.' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  if (authData.user.id === userId) {
    return NextResponse.json({ error: 'Use your own account security settings to change your password.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }

  const service = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  // The profiles lookup is deliberately avoided here. Auth user IDs are the
  // canonical UUIDs used by profiles.id, and the Auth Admin API is the source
  // of truth for password changes. A PostgREST schema/query issue must not
  // prevent an administrator from resetting an otherwise valid Auth account.
  const { data: authUserResult, error: lookupError } = await service.auth.admin.getUserById(userId);
  if (lookupError) {
    const authStatus = 'status' in lookupError && typeof lookupError.status === 'number'
      ? lookupError.status
      : 502;
    const status = authStatus >= 400 && authStatus <= 599 ? authStatus : 502;
    return NextResponse.json(
      { error: status === 404
        ? 'The selected member was not found in Supabase Authentication. Refresh the Users list and try again.'
        : `Supabase could not verify the selected member: ${lookupError.message}` },
      { status, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  if (!authUserResult.user) {
    return NextResponse.json(
      { error: 'The selected member was not found in Supabase Authentication. Refresh the Users list and try again.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const { error: updateError } = await service.auth.admin.updateUserById(authUserResult.user.id, { password });
  if (updateError) {
    return NextResponse.json({ error: updateError.message || 'Supabase could not update this password.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }

  // Never include the new password in audit details or application logs.
  const { error: auditError } = await service.from('admin_audit').insert({
    actor: authData.user.id,
    action: 'password_reset',
    target: userId,
    details: { method: 'administrator_set_password' },
  });

  return NextResponse.json({
    ok: true,
    warning: auditError ? 'Password was changed, but the audit entry could not be recorded.' : undefined,
  }, { headers: { 'Cache-Control': 'no-store' } });
}
