// Server only. Untuk rute yang membuka atau mengubah data sensitif.
import { NextRequest, NextResponse } from "next/server";
import { readAdminUser } from "@/lib/utils/adminSession";
import { BOOTSTRAP_ACTOR, getUser, hasActiveSuperadmin, type AdminRole } from "@/lib/storage/adminStore";
import { isDatabaseConfigured } from "@/lib/storage/rest";

const fail = (status: number, message: string) => NextResponse.json({ success: false, message }, { status });

/**
 * Sesi sah DAN akun masih aktif, diperiksa setiap permintaan sehingga penonaktifan dan perubahan role berlaku seketika.
 * Tidak bisa diperiksa = ditolak. Tanpa database (mode demo) hanya ada akun env, tidak ada yang bisa dinonaktifkan.
 */
export async function requireAdmin(
  request: NextRequest
): Promise<{ actor: string; role: AdminRole } | { response: NextResponse }> {
  const actor = readAdminUser(request);
  if (!actor) return { response: fail(401, "Unauthorized") };
  if (!isDatabaseConfigured()) return { actor, role: "superadmin" };
  try {
    if (actor === BOOTSTRAP_ACTOR) {
      if (await hasActiveSuperadmin()) return { response: fail(401, "Sesi darurat berakhir. Silakan login dengan akun Anda.") };
      return { actor, role: "superadmin" };
    }
    const user = await getUser(actor);
    if (!user?.active) return { response: fail(401, "Akun tidak aktif. Silakan hubungi superadmin.") };
    return { actor, role: user.role };
  } catch (error) {
    console.error("[requireAdmin]", error instanceof Error ? error.message : error);
    return { response: fail(503, "Status akun admin tidak bisa diperiksa. Coba lagi beberapa saat.") };
  }
}
