import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { getServiceRoleEnv } from '@/lib/env';
import type { Database } from './database.types';

/**
 * Server-only Supabase client using SUPABASE_SERVICE_ROLE_KEY.
 * Bypasses RLS — use strictly inside validated Route Handlers / Server Actions
 * (e.g. token-verified customer ordering and signature-verified Razorpay webhooks).
 */
export function createSupabaseAdminClient() {
  const { NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } =
    getServiceRoleEnv();

  return createClient<Database>(
    NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    }
  );
}
