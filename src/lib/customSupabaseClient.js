import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://fpiocfqsroszjgesleat.supabase.co';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZwaW9jZnFzcm9zempnZXNsZWF0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzEyMDk1NTQsImV4cCI6MjA4Njc4NTU1NH0.G6ZUIcQu37pM9EMQTGuD81sBl3DlDf93darkyL0Xed8';

const customSupabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
});

export default customSupabaseClient;

export { 
    customSupabaseClient,
    customSupabaseClient as supabase,
};
