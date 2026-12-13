/**
 * Nama env di Vercel: RECRUITMENT_SUPABASE_* (sama dengan ERP). SUPABASE_* hanya dipakai bila tidak ada RECRUITMENT_* sama sekali.
 * Tanpa salah satunya, login kandidat gagal terkonfigurasi (503) — lihat SYS-202612-0008.
 */
export function resolveSupabaseConfig(env: Record<string, string | undefined> = process.env) {
  const val = (name: string) => (env[name] || "").trim();
  const fromPair = (urlName: string, keyName: string) => {
    const url = val(urlName).replace(/\/$/, "");
    const key = val(keyName);
    // Pasangan harus lengkap; setengah-terisi dianggap belum terkonfigurasi (fail closed).
    return url && key ? { url, key } : { url: "", key: "" };
  };
  // Satu pasangan utuh saja, tidak pernah dicampur: bila ada satu saja RECRUITMENT_*, hanya pasangan itu yang dipakai.
  if (val("RECRUITMENT_SUPABASE_URL") || val("RECRUITMENT_SUPABASE_SERVICE_ROLE_KEY")) {
    return fromPair("RECRUITMENT_SUPABASE_URL", "RECRUITMENT_SUPABASE_SERVICE_ROLE_KEY");
  }
  return fromPair("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY");
}
