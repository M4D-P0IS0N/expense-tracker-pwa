import { createClient } from '@supabase/supabase-js';
import { isDemoMode } from '../demo/demoMode.js';
import { createDemoSupabaseClient } from '../demo/demoSupabaseClient.js';

const supabaseUrl = import.meta.env ? import.meta.env.VITE_SUPABASE_URL : (typeof process !== 'undefined' ? process.env?.VITE_SUPABASE_URL : '');
const supabaseAnonKey = import.meta.env ? import.meta.env.VITE_SUPABASE_ANON_KEY : (typeof process !== 'undefined' ? process.env?.VITE_SUPABASE_ANON_KEY : '');

const demoActive = isDemoMode();

if (!demoActive && (!supabaseUrl || !supabaseAnonKey) && typeof window !== 'undefined') {
    console.error("Supabase URL or Anon Key is missing. Please check your .env file.");
}

export const supabase = demoActive
    ? createDemoSupabaseClient()
    : createClient(supabaseUrl || 'https://placeholder.supabase.co', supabaseAnonKey || 'placeholder-anon-key');
