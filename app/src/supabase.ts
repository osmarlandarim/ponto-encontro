import { createClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL } from './config';
import { armazenamentoSeguro } from './armazenamento';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    storage: armazenamentoSeguro,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});
