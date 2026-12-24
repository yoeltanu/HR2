// Server only. Akun admin/HRGA dan pengaturan HR2 (tabel hr2_admin_users, hr2_settings).
import { db, dbAll } from "@/lib/storage/rest";
import { BLOCKED_PASSWORDS, hashPassword, verifyPassword } from "@/lib/utils/password";

export const ADMIN_ROLES = ["admin", "hrga", "superadmin"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export interface AdminUser {
  username: string;
  role: AdminRole;
  active: boolean;
  created_at?: string;
  updated_at?: string;
}

/** Sesi darurat (ADMIN_PASSWORD), hanya berlaku selama belum ada superadmin aktif. Username asli tidak boleh diawali "@". */
export const BOOTSTRAP_ACTOR = "@bootstrap";

const PUBLIC_COLUMNS = "select=username,role,active,created_at,updated_at";
const normalize = (username: string) => username.trim().toLowerCase();
const byName = (username: string) => `username=eq.${encodeURIComponent(normalize(username))}`;

export async function getUser(username: string): Promise<AdminUser | null> {
  const [row] = await db(`hr2_admin_users?${PUBLIC_COLUMNS}&${byName(username)}`);
  return row ?? null;
}

export function listUsers(): Promise<AdminUser[]> {
  return dbAll(`hr2_admin_users?${PUBLIC_COLUMNS}&order=username`);
}

export async function hasActiveSuperadmin(): Promise<boolean> {
  const rows = await db("hr2_admin_users?select=username&role=eq.superadmin&active=is.true&limit=1");
  return rows.length > 0;
}

// Dipakai saat username tidak ada, agar lama respons tidak membedakannya.
const DUMMY_HASH = hashPassword("tidak-dipakai");

export async function checkLogin(username: string, password: string): Promise<AdminUser | null> {
  const [row] = await db(`hr2_admin_users?select=username,role,active,password_hash&${byName(username)}`);
  const valid = verifyPassword(password, row?.password_hash ?? DUMMY_HASH);
  return row && row.active && valid ? { username: row.username, role: row.role, active: true } : null;
}

type Outcome = { success: true } | { success: false; message: string };
const deny = (message: string): Outcome => ({ success: false, message });
const badPassword = (password: string) => BLOCKED_PASSWORDS.includes(password.trim().toLowerCase()) || !password.trim();

export async function addUser(actorRole: AdminRole, username: string, password: string, role: string): Promise<Outcome> {
  if (actorRole !== "superadmin") return deny("Hanya superadmin yang boleh menambah admin.");
  const name = normalize(username);
  if (!name || name.startsWith("@") || name.length > 60 || !password) return deny("Username dan password wajib diisi.");
  if (badPassword(password) || !ADMIN_ROLES.includes(role as AdminRole)) return deny("Password atau role tidak diizinkan.");
  try {
    await db("hr2_admin_users", {
      method: "POST",
      body: JSON.stringify({ username: name, password_hash: hashPassword(password), role })
    });
    return { success: true };
  } catch (error) {
    if ((error as { code?: string }).code === "23505") return deny("Username sudah ada.");
    throw error;
  }
}

/** Selain superadmin, admin hanya boleh mengganti password miliknya sendiri. */
export async function updateUser(
  actor: string,
  actorRole: AdminRole,
  change: { username: string; password?: string; active?: boolean; role?: string }
): Promise<Outcome> {
  const name = normalize(change.username);
  const ownPasswordOnly = name === actor && typeof change.active !== "boolean" && !change.role;
  if (actorRole !== "superadmin" && !ownPasswordOnly) return deny("Hanya superadmin yang boleh mengubah akun admin.");
  if ((change.password && badPassword(change.password)) || (change.role && !ADMIN_ROLES.includes(change.role as AdminRole))) {
    return deny("Password atau role tidak diizinkan.");
  }
  const rows = await db(`hr2_admin_users?${byName(name)}`, {
    method: "PATCH",
    body: JSON.stringify({
      ...(change.password ? { password_hash: hashPassword(change.password) } : {}),
      ...(typeof change.active === "boolean" ? { active: change.active } : {}),
      ...(change.role ? { role: change.role } : {}),
      imported: false,
      updated_at: new Date().toISOString()
    })
  });
  return rows.length ? { success: true } : deny("Admin tidak ditemukan.");
}

export async function getSettings(): Promise<Record<string, string>> {
  const rows = await dbAll("hr2_settings?select=key,value&order=key");
  return Object.fromEntries(rows.map((row) => [row.key, row.value]));
}

export async function saveSetting(key: string, value: string): Promise<void> {
  await db("hr2_settings?on_conflict=key", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ key, value, imported: false, updated_at: new Date().toISOString() })
  });
}
