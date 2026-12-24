import type { AssessmentPayload, AssessmentRecord } from "@/types/assessment";

export const RETRY_MESSAGE =
  "Hasil belum tersimpan karena gangguan koneksi. Jawaban Anda tetap aman di perangkat ini. Klik Submit Final sekali lagi.";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type StoredResult = { id: string; source_ref: string | null; created_at: string; details: Record<string, any> };

export type SubmitDeps = {
  isErpConfigured: () => boolean;
  getContext: (assignmentId: string) => Promise<{ level: number; positionTitle?: string | null }>;
  saveToErp: (payload: AssessmentPayload, record: AssessmentRecord) => Promise<{ already: boolean; result: StoredResult }>;
  recordFromStored: (result: StoredResult, candidate: AssessmentPayload["candidate"]) => AssessmentRecord;
  buildRecord: (payload: AssessmentPayload) => AssessmentRecord;
  isPermanent: (error: unknown) => boolean;
};

export type SubmitOutcome = { status: number; body: Record<string, unknown> };

/**
 * Alur submit: ERP adalah sumber kebenaran. Tanpa penugasan ERP yang valid tidak ada hasil yang diterima.
 * Urutan: validasi penugasan -> simpan ke ERP (idempoten; satu penugasan = satu hasil).
 */
export async function processSubmit(payload: AssessmentPayload, deps: SubmitDeps): Promise<SubmitOutcome> {
  const assignmentId = payload.candidate.assignmentId;
  if (!assignmentId) {
    return { status: 400, body: { success: false, message: "Penugasan tes tidak ditemukan. Silakan login ulang atau hubungi HR." } };
  }
  if (!deps.isErpConfigured()) {
    return { status: 503, body: { success: false, message: "Koneksi ke sistem HR belum tersedia. Jawaban Anda tetap aman, coba lagi nanti." } };
  }

  try {
    const context = await deps.getContext(assignmentId);
    if (Number(payload.candidate.assessmentLevel) !== context.level) {
      return { status: 403, body: { success: false, message: "Level tes tidak sesuai penugasan. Hubungi HR." } };
    }
    if (context.positionTitle) payload.candidate.positionApplied = context.positionTitle;
  } catch (error) {
    if (deps.isPermanent(error)) {
      return { status: 403, body: { success: false, message: "Penugasan tes tidak valid atau sudah tidak aktif. Hubungi HR." } };
    }
    console.error("[submit] assignment", error instanceof Error ? error.message : error);
    return { status: 503, body: { success: false, message: RETRY_MESSAGE } };
  }

  const built = deps.buildRecord(payload);

  let already = false;
  let result: StoredResult;
  try {
    ({ already, result } = await deps.saveToErp(payload, built));
  } catch (error) {
    if (deps.isPermanent(error)) {
      return { status: 403, body: { success: false, message: error instanceof Error ? error.message : "Hasil ditolak oleh sistem HR. Hubungi HR." } };
    }
    console.error("[submit] erp", error instanceof Error ? error.message : error);
    return { status: 503, body: { success: false, message: RETRY_MESSAGE } };
  }

  // Jawaban memakai hasil yang TERSIMPAN (bukan rekaman baru), jadi retry identik.
  const record = deps.recordFromStored(result, payload.candidate);
  return { status: 200, body: { success: true, erp: { saved: true, already }, record } };
}
