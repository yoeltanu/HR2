// Server only. Peran Apps Script untuk jalur manual: cek wewenang admin HRGA dan SALINAN hasil ke Google Sheets.
import type { AssessmentRecord } from "@/types/assessment";
import { markSheetSynced } from "@/lib/storage/manualStore";

export const MANUAL_UNAVAILABLE_MESSAGE =
  "Layanan login manual belum tersedia (tabel manual, database, atau Apps Script belum siap).";

async function callScript(action: string, payload: Record<string, unknown>, timeoutMs: number) {
  const url = (process.env.GOOGLE_SCRIPT_URL || "").trim();
  const secret = (process.env.GOOGLE_SCRIPT_SECRET || "").trim();
  if (!url || !secret) throw new Error("Google Sheets belum dikonfigurasi.");
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ ...payload, action, secret }),
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs)
  });
  const data = await res.json();
  if (data?.success !== true && !data?.code) throw new Error(String(data?.message || "Jawaban Apps Script tidak sah."));
  return data as { success: boolean; code?: string };
}

/** Melempar bila status akun tidak bisa diperiksa (fail closed). */
export async function isActiveAdmin(actor: string): Promise<boolean> {
  return (await callScript("checkAdminActive", { actor }, 30000)).success;
}

/** Melempar bila wewenang tidak bisa diperiksa (fail closed). */
export async function isInvitationManager(actor: string): Promise<boolean> {
  return (await callScript("checkInvitationManager", { actor }, 30000)).success;
}

/** Best effort: kegagalan tidak menggagalkan apa pun; dicoba lagi nanti. ID tetap (MAN-…) mencegah baris ganda. */
export async function copyResultToSheet(record: AssessmentRecord, timeoutMs = 8000): Promise<boolean> {
  try {
    const data = await callScript("copyManualResult", { record }, timeoutMs);
    if (!data.success) return false;
    await markSheetSynced(record.candidate_id);
    return true;
  } catch (error) {
    console.error("[salinan Sheets]", record.candidate_id, error instanceof Error ? error.message : error);
    return false;
  }
}
