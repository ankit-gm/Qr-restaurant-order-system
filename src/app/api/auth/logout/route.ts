import { NextResponse } from 'next/server';
import { isSupabasePublicEnvConfigured } from '@/lib/auth';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export async function POST() {
  if (!isSupabasePublicEnvConfigured()) {
    return NextResponse.json({ ok: true });
  }

  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  return NextResponse.json({ ok: true });
}
