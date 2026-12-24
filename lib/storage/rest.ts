// Server only. Akses PostgREST project Supabase Rekrutmen dengan kunci service_role (tidak pernah dikirim ke browser).
import { resolveSupabaseConfig } from "@/lib/utils/recruitmentEnv";

export class StoreError extends Error {
  readonly code: string;
  constructor(message: string, code = "") {
    super(message);
    this.code = code;
  }
}

export function isDatabaseConfigured(): boolean {
  const { url, key } = resolveSupabaseConfig();
  return Boolean(url && key);
}

export async function db(path: string, init: RequestInit = {}) {
  const { url, key } = resolveSupabaseConfig();
  if (!url || !key) throw new StoreError("Database rekrutmen belum dikonfigurasi.");
  const res = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(init.headers || {})
    }
  });
  const text = await res.text();
  if (!res.ok) {
    let code = "";
    try {
      code = JSON.parse(text).code || "";
    } catch {}
    throw new StoreError(`Database ${res.status}: ${text.slice(0, 200)}`, code);
  }
  return text ? JSON.parse(text) : null;
}

/** PostgREST membatasi jumlah baris per permintaan; baca per halaman agar tidak terpotong diam-diam. */
export async function dbAll(path: string) {
  const rows: any[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  for (let offset = 0; ; offset += 500) {
    const page = await db(`${path}&limit=500&offset=${offset}`);
    rows.push(...page);
    if (page.length < 500) return rows;
  }
}
