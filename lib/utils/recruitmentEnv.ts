/**
 * Nama env di Vercel: RECRUITMENT_SUPABASE_* (sama dengan ERP). SUPABASE_* tetap diterima sebagai cadangan.
 * Tanpa salah satunya, login kandidat gagal terkonfigurasi (503) — lihat SYS-202612-0008.
 */
export function resolveSupabaseConfig(env: Record<string, string | undefined> = process.env) {
  const pick = (a: string, b: string) => (env[a] || env[b] || "").trim();
  return {
    url: pick("RECRUITMENT_SUPABASE_URL", "SUPABASE_URL").replace(/\/$/, ""),
    key: pick("RECRUITMENT_SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SERVICE_ROLE_KEY")
  };
}
