import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createInvitationToken, hasAdminSecret } from "@/lib/utils/adminSession";
import { normalizePhone } from "@/lib/utils/phone";
import { clientIp, isBlocked, recordFailure } from "@/lib/utils/rateLimit";
import { callManual, type Invitation } from "@/lib/storage/manualInvitations";

const fail = (status: number, message: string) => NextResponse.json({ success: false, message }, { status });
const UNAVAILABLE = "Layanan login belum tersedia. Silakan coba lagi nanti atau hubungi HR.";

/** Login undangan manual: nomor WhatsApp + kode akses. Tidak membuat akun dan tidak bergantung pada ERP. */
export async function POST(request: Request) {
  if (!hasAdminSecret()) return fail(503, UNAVAILABLE);
  const key = `manual:${clientIp(request)}`;
  if (isBlocked(key)) return fail(429, "Terlalu banyak percobaan. Coba lagi dalam 10 menit.");

  const body = await request.json().catch(() => null);
  const whatsapp = normalizePhone(String(body?.whatsapp ?? ""));
  const code = String(body?.code ?? "").replace(/[\s-]/g, "").toUpperCase();
  if (!whatsapp || !code) return fail(400, "Nomor telepon dan kode akses wajib diisi.");

  try {
    const data = await callManual("findInvitation", {
      whatsapp,
      codeHash: createHash("sha256").update(code).digest("hex")
    });
    const inv = data.invitation as Invitation | undefined;
    if (!data.success || !inv) {
      recordFailure(key);
      return fail(404, "Nomor telepon atau kode akses salah.");
    }
    if (inv.status === "revoked") return fail(403, "Undangan sudah dicabut. Silakan hubungi HR.");
    if (inv.status !== "active") return fail(403, "Tes untuk undangan ini sudah dikirim.");
    if (!(Date.parse(inv.deadlineAt) > Date.now())) return fail(403, "Batas waktu pengerjaan sudah lewat. Silakan hubungi HR.");

    return NextResponse.json({
      success: true,
      candidate: {
        fullName: inv.fullName,
        whatsapp: inv.whatsapp,
        email: inv.email,
        positionApplied: inv.positionApplied,
        assessmentLevel: inv.level,
        invitationId: inv.id,
        invitationToken: createInvitationToken(inv.id),
        invitationDeadline: inv.deadlineAt
      }
    });
  } catch (error) {
    console.error("[api/manual/login]", error instanceof Error ? error.message : error);
    return fail(503, UNAVAILABLE);
  }
}
