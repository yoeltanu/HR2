import { createHash, randomInt, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { readAdminUser } from "@/lib/utils/adminSession";
import { normalizePhone } from "@/lib/utils/phone";
import { isRegisteredInErp, isSupabaseConfigured } from "@/lib/storage/supabaseResults";
import { MANUAL_UNAVAILABLE_MESSAGE, callManual } from "@/lib/storage/manualInvitations";

// Tanpa 0/O, 1/I/L agar tidak salah ketik.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

const fail = (status: number, message: string) => NextResponse.json({ success: false, message }, { status });

const RELOGIN = "Silakan login ulang.";
const FORBIDDEN = "Hanya administrator HRGA yang boleh mengelola undangan.";

function unavailable(error: unknown) {
  console.error("[api/admin/invitations]", error instanceof Error ? error.message : error);
  return fail(503, MANUAL_UNAVAILABLE_MESSAGE);
}

export async function GET(request: NextRequest) {
  const actor = readAdminUser(request);
  if (!actor) return fail(401, RELOGIN);
  try {
    const data = await callManual("listInvitations", { actor });
    if (data.code === "forbidden") return fail(403, FORBIDDEN);
    if (!Array.isArray(data.invitations)) return fail(503, MANUAL_UNAVAILABLE_MESSAGE);
    return NextResponse.json({ success: true, invitations: data.invitations });
  } catch (error) {
    return unavailable(error);
  }
}

export async function POST(request: NextRequest) {
  const actor = readAdminUser(request);
  if (!actor) return fail(401, RELOGIN);
  // Periksa wewenang sebelum menyentuh ERP, agar admin lain tidak bisa memakai form ini untuk menanyakan data ERP.
  try {
    const allowed = await callManual("checkInvitationManager", { actor });
    if (!allowed.success) return fail(403, FORBIDDEN);
  } catch (error) {
    return unavailable(error);
  }

  const body = await request.json().catch(() => null);
  const fullName = String(body?.fullName ?? "").trim();
  const email = String(body?.email ?? "").trim().toLowerCase();
  const whatsapp = normalizePhone(String(body?.whatsapp ?? ""));
  const positionApplied = String(body?.positionApplied ?? "").trim();
  const level = Number(body?.level);
  const deadline = new Date(String(body?.deadlineAt ?? ""));

  if (!fullName || !positionApplied || fullName.length > 100 || positionApplied.length > 100) {
    return fail(400, "Nama dan posisi wajib diisi (maksimal 100 karakter).");
  }
  if (!/^62\d{8,13}$/.test(whatsapp)) return fail(400, "Nomor WhatsApp tidak valid.");
  if (!/^[^\s@*]+@[^\s@*]+\.[^\s@*]+$/.test(email) || email.length > 100) return fail(400, "Email wajib diisi dengan format yang benar.");
  if (![1, 2, 3].includes(level)) return fail(400, "Level tes tidak valid.");
  if (!(deadline.getTime() > Date.now())) return fail(400, "Batas waktu harus di masa depan.");

  // Aturan bisnis: hanya untuk yang BELUM terdaftar di ERP; bila tidak bisa dipastikan, tahan.
  if (!isSupabaseConfigured()) return fail(503, "Status ERP tidak dapat diverifikasi, undangan ditahan.");
  try {
    if (await isRegisteredInErp(whatsapp, email)) {
      return fail(409, "Kandidat sudah terdaftar di ERP. Gunakan jalur ERP (tugaskan tes dari ERP).");
    }
  } catch (error) {
    console.error("[api/admin/invitations] erp", error instanceof Error ? error.message : error);
    return fail(503, "Status ERP tidak dapat diverifikasi, undangan ditahan. Coba lagi nanti.");
  }

  const code = Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  try {
    const data = await callManual("createInvitation", {
      actor,
      codeHash: createHash("sha256").update(code).digest("hex"),
      invitation: {
        id: randomUUID(),
        fullName,
        whatsapp,
        email,
        positionApplied,
        level,
        deadlineAt: deadline.toISOString(),
        createdAt: new Date().toISOString()
      }
    });
    if (data.code === "forbidden") return fail(403, FORBIDDEN);
    if (data.code === "duplicate_active") {
      return fail(409, "Nomor ini masih punya undangan aktif. Cabut undangan lama sebelum membuat yang baru.");
    }
    if (!data.success || !data.invitation) return fail(503, MANUAL_UNAVAILABLE_MESSAGE);
    // Kode hanya dikirim sekali di sini; yang tersimpan hanya hash-nya.
    return NextResponse.json({ success: true, invitation: data.invitation, code });
  } catch (error) {
    return unavailable(error);
  }
}

/** Cabut undangan. */
export async function PATCH(request: NextRequest) {
  const actor = readAdminUser(request);
  if (!actor) return fail(401, RELOGIN);
  const body = await request.json().catch(() => null);
  if (!body?.id) return fail(400, "id wajib diisi.");
  try {
    const data = await callManual("revokeInvitation", { actor, id: String(body.id) });
    if (data.code === "forbidden") return fail(403, FORBIDDEN);
    if (data.code === "used") return fail(409, "Undangan sudah dipakai (hasil sudah masuk), tidak bisa dicabut.");
    if (data.code === "not_found") return fail(404, "Undangan tidak ditemukan.");
    if (!data.success) return fail(503, MANUAL_UNAVAILABLE_MESSAGE);
    return NextResponse.json({ success: true });
  } catch (error) {
    return unavailable(error);
  }
}
