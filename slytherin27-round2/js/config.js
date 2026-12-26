// ============================================================================
// SLYTHERIN'27 – CODE SWAP ROUND 2
// Public Supabase Client Configuration (Anon Key Only — Zero Admin Secrets)
// ============================================================================

const DEFAULT_SUPABASE_URL = "https://YOUR_PROJECT_ID.supabase.co";
const DEFAULT_SUPABASE_ANON_KEY = "YOUR_SUPABASE_ANON_KEY";

window.SLYTHERIN_CONFIG = {
  getSupabaseUrl() {
    return localStorage.getItem("slytherin27_supabase_url") || DEFAULT_SUPABASE_URL;
  },
  getSupabaseAnonKey() {
    return localStorage.getItem("slytherin27_supabase_anon_key") || DEFAULT_SUPABASE_ANON_KEY;
  },
  isConfigured() {
    const url = this.getSupabaseUrl();
    const key = this.getSupabaseAnonKey();
    return (
      url &&
      key &&
      !url.includes("YOUR_PROJECT_ID") &&
      !key.includes("YOUR_SUPABASE_ANON_KEY")
    );
  },
  saveConfig(url, anonKey) {
    localStorage.setItem("slytherin27_supabase_url", url.trim());
    localStorage.setItem("slytherin27_supabase_anon_key", anonKey.trim());
  },
};

window.initSupabaseClient = function initSupabaseClient() {
  if (!window.supabase || !window.SLYTHERIN_CONFIG.isConfigured()) {
    return null;
  }
  return window.supabase.createClient(
    window.SLYTHERIN_CONFIG.getSupabaseUrl(),
    window.SLYTHERIN_CONFIG.getSupabaseAnonKey(),
    {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    }
  );
};

window.formatDuration = function formatDuration(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds || 0));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(rem)}` : `${pad(mins)}:${pad(rem)}`;
};
