import { NextResponse } from "next/server";
import type { AssessmentPayload } from "@/types/assessment";
import { buildAssessmentRecord } from "@/lib/combined/combinedScoring";
import { RETRY_MESSAGE } from "@/lib/submit/processSubmit";
import { readInvitationToken } from "@/lib/utils/adminSession";
import { validateAssessmentPayload } from "@/lib/utils/validation";
import { getInvitation, submitResult } from "@/lib/storage/manualStore";
import { copyResultToSheet } from "@/lib/storage/manualSheets";

export const maxDuration = 30;

const fail = (status: number, message: string) => NextResponse.json({ success: false, message }, { status });

const REJECTED: Record<string, string> = {
  not_found: "Undangan tidak ditemukan. Hubungi HR.",
  revoked: "Undangan sudah dicabut. Silakan hubungi HR.",
  expired: "Batas waktu pengerjaan sudah lewat. Silakan hubungi HR.",
  inconsistent: "Undangan tercatat selesai tetapi hasil tidak ditemukan. Hubungi HR.",
  invalid: "Hasil ditolak. Hubungi HR."
};

/**
 * Submit jalur undangan manual. Mesin skor sama dengan jalur ERP. Hasil disimpan di database HR2 (tidak dikirim ke ERP);
 * salinan ke Google Sheets best effort: kegagalannya tidak menggagalkan submit.
 */
export async function POST(request: Request) {
  const payload = (await request.json().catch(() => null)) as AssessmentPayload | null;
  const errors = validateAssessmentPayload(payload as AssessmentPayload, false);
  if (!payload || errors.length > 0) return fail(400, errors.join(" ") || "Format data tidak valid.");

  const invitationId = readInvitationToken(payload.candidate.invitationToken);
  if (!invitationId || invitationId !== payload.candidate.invitationId) {
    return fail(403, "Sesi tes tidak valid. Hubungi HR.");
  }

  try {
    const inv = await getInvitation(invitationId);
    if (!inv) return fail(403, REJECTED.not_found);
    if (Number(payload.candidate.assessmentLevel) !== Number(inv.level)) return fail(403, "Level tes tidak sesuai undangan. Hubungi HR.");

    // Identitas, posisi, dan level selalu dari undangan; isian lain dari peserta dibatasi panjangnya.
    const text = (value: unknown) => String(value ?? "").slice(0, 200);
    const c = payload.candidate;
    payload.candidate = {
      fullName: inv.fullName,
      whatsapp: inv.whatsapp,
      email: inv.email,
      positionApplied: inv.positionApplied,
      assessmentLevel: inv.level,
      domicile: text(c.domicile),
      age: text(c.age),
      education: text(c.education),
      lastExperience: text(c.lastExperience),
      source: "Undangan manual",
      consent: true
    };

    const data = await submitResult(invitationId, buildAssessmentRecord(payload));
    if (!data.record) return fail(403, REJECTED[data.code ?? ""] ?? REJECTED.invalid);
    if (!data.sheet_synced_at && !data.deleted_at) await copyResultToSheet(data.record);
    return NextResponse.json({ success: true, already: Boolean(data.already), record: data.record });
  } catch (error) {
    console.error("[api/manual/submit]", error instanceof Error ? error.message : error);
    return fail(503, RETRY_MESSAGE);
  }
}
