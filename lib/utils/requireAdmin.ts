// Server only. Untuk rute yang membuka atau mengubah data sensitif.
import { NextRequest, NextResponse } from "next/server";
import { readAdminUser } from "@/lib/utils/adminSession";
import { isGoogleSheetsConfigured } from "@/lib/storage/googleSheets";
import { isActiveAdmin } from "@/lib/storage/manualSheets";

const fail = (status: number, message: string) => NextResponse.json({ success: false, message }, { status });

/**
 * Sesi sah DAN akun masih aktif di AdminUsers, diperiksa setiap permintaan sehingga penonaktifan berlaku seketika.
 * Tidak bisa diperiksa = ditolak. Tanpa Google Sheets hanya ada akun env, tidak ada yang bisa dinonaktifkan.
 */
export async function requireAdmin(request: NextRequest): Promise<{ actor: string } | { response: NextResponse }> {
  const actor = readAdminUser(request);
  if (!actor) return { response: fail(401, "Unauthorized") };
  if (!isGoogleSheetsConfigured()) return { actor };
  try {
    if (!(await isActiveAdmin(actor))) return { response: fail(401, "Akun tidak aktif. Silakan hubungi superadmin.") };
  } catch (error) {
    console.error("[requireAdmin]", error instanceof Error ? error.message : error);
    return { response: fail(503, "Status akun admin tidak bisa diperiksa. Coba lagi beberapa saat.") };
  }
  return { actor };
}
