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
  if (typeof password !== 'string' || password.length < 12 || password.length > 128 || password.includes('\0')) {
    return NextResponse.json({ error: 'Use a password between 12 and 128 characters.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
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
  if (role !== 'admin') {
    return NextResponse.json({ error: 'Only an active administrator can reset member passwords.' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  if (authData.user.id === userId) {
    return NextResponse.json({ error: 'Use your own account security settings to change your password.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }

  const service = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: profile, error: profileError } = await service
    .from('profiles')
    .select('id,username')
    .eq('id', userId)
    .maybeSingle();
  if (profileError) {
    return NextResponse.json({ error: 'Unable to locate the selected member.' }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
  if (!profile) {
    return NextResponse.json({ error: 'The selected member account was not found.' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }

  const { error: updateError } = await service.auth.admin.updateUserById(userId, { password });
  if (updateError) {
    return NextResponse.json({ error: updateError.message || 'Supabase could not update this password.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }

  // Never include the new password in audit details or application logs.
  const { error: auditError } = await service.from('admin_audit').insert({
    actor: authData.user.id,
    action: 'password_reset',
    target: userId,
    details: { username: profile.username ?? null, method: 'administrator_set_password' },
  });

  return NextResponse.json({
    ok: true,
    warning: auditError ? 'Password was changed, but the audit entry could not be recorded.' : undefined,
  }, { headers: { 'Cache-Control': 'no-store' } });
}
