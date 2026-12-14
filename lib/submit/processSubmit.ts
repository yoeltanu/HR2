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
  claimSheets: (result: StoredResult) => Promise<string | null>;
  finishSheets: (result: StoredResult, token: string, synced: boolean) => Promise<void>;
  buildRecord: (payload: AssessmentPayload) => AssessmentRecord;
  isSheetsConfigured: () => boolean;
  saveToSheets: (record: AssessmentRecord) => Promise<unknown>;
  isPermanent: (error: unknown) => boolean;
};

export type SubmitOutcome = { status: number; body: Record<string, unknown> };

/**
 * Alur submit: ERP adalah sumber kebenaran. Tanpa penugasan ERP yang valid tidak ada hasil yang diterima.
 * Urutan: validasi penugasan -> simpan ke ERP (idempoten) -> salin ke Google Sheets (hanya sekali,
 * dilewati bila penugasan sudah pernah tersubmit sehingga percobaan ulang tidak menggandakan baris).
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

  // Semua langkah berikutnya memakai hasil yang TERSIMPAN (bukan rekaman baru), jadi retry identik.
  const record = deps.recordFromStored(result, payload.candidate);

  // Hasil sudah aman di ERP. Salinan Sheets: hanya pemenang klaim yang menulis; kegagalan tidak membatalkan hasil
  // dan akan dicoba lagi pada submit ulang (rekonsiliasi) tanpa menggandakan baris.
  let googleSheets: "saved" | "already_synced_or_in_progress" | "not_configured" | "failed" = "not_configured";
  if (deps.isSheetsConfigured()) {
    try {
      const token = await deps.claimSheets(result);
      if (token) {
        try {
          await deps.saveToSheets(record);
        } catch (error) {
          googleSheets = "failed";
          console.error("[submit] sheets (hasil sudah tersimpan di ERP)", error instanceof Error ? error.message : error);
          await deps.finishSheets(result, token, false);
        }
        if (googleSheets !== "failed") {
          googleSheets = "saved";
          await deps.finishSheets(result, token, true);
        }
      } else {
        googleSheets = "already_synced_or_in_progress";
      }
    } catch (error) {
      if (googleSheets !== "saved") googleSheets = "failed";
      console.error("[submit] sheets bookkeeping", error instanceof Error ? error.message : error);
    }
  }

  return { status: 200, body: { success: true, erp: { saved: true, already }, googleSheets, record } };
}
