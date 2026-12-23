// Server only. Undangan login manual disimpan lewat Apps Script HR2 (google-apps-script/ManualAccess.gs), tidak di ERP.
export interface Invitation {
  id: string;
  fullName: string;
  whatsapp: string;
  email: string;
  positionApplied: string;
  level: 1 | 2 | 3;
  deadlineAt: string;
  status: "active" | "used" | "revoked";
  createdAt: string;
}

/** Layanan manual tidak sehat / belum dipasang. Tidak pernah dianggap sukses. */
export class ManualUnavailableError extends Error {}

export const MANUAL_UNAVAILABLE_MESSAGE =
  "Layanan login manual belum tersedia (Google Sheets/Apps Script belum dikonfigurasi atau belum diperbarui).";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ManualReply = { success: boolean; code?: string; [key: string]: any };

export async function callManual(action: string, payload: Record<string, unknown> = {}): Promise<ManualReply> {
  const url = (process.env.GOOGLE_SCRIPT_URL || "").trim();
  const secret = (process.env.GOOGLE_SCRIPT_SECRET || "").trim();
  if (!url || !secret) throw new ManualUnavailableError(MANUAL_UNAVAILABLE_MESSAGE);

  let data: ManualReply;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ ...payload, action, secret }),
      cache: "no-store",
      signal: AbortSignal.timeout(30000)
    });
    data = await res.json();
  } catch (error) {
    throw new ManualUnavailableError(error instanceof Error ? error.message : String(error));
  }
  // Jawaban sah selalu success=true atau punya kode alasan; selain itu (Unknown action, Unauthorized, galat) = tidak sehat.
  if (data?.success !== true && !data?.code) throw new ManualUnavailableError(String(data?.message || MANUAL_UNAVAILABLE_MESSAGE));
  return data;
}
