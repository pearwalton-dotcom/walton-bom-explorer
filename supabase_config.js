/**
 * Walton BOM Explorer — Supabase Public Client Configuration
 *
 * SECURITY:
 *   - ONLY place your public Project URL and public `anon` key here.
 *   - NEVER paste `service_role` key, database password, or Oracle EBS password here.
 *   - Data access is protected by PostgreSQL Row Level Security (RLS) in `supabase_schema.sql`.
 */
(function (window) {
  'use strict';

  window.WALTON_SUPABASE_CONFIG = {
    // Example: 'https://xxxxxxxxxxxx.supabase.co' (from Connect -> .env.local -> NEXT_PUBLIC_SUPABASE_URL)
    url: '',
    // Supports BOTH new 'sb_publishable_...' keys AND legacy 'eyJ...' anon keys (never paste sb_secret_... or service_role!)
    anonKey: '',
    // In-app notification polling interval (ms) — 100% free, zero external services
    pollIntervalMs: 30000,
    // Keep dashboard usable in Archive Snapshot Mode whenever EBS is unreachable/deactivated
    archiveFirstMode: true,
  };
})(window);
