import { getSupabaseServer } from '@/lib/supabase/server';

export function getSupabaseClient() {
  return getSupabaseServer();
}
