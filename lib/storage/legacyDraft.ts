import { normalizePhone, sameName } from "@/lib/utils/phone";

type Draft = {
  fullName?: string;
  whatsapp?: string;
  assessmentLevel?: number;
  assignmentId?: string;
  invitationId?: string;
} | null;
type Login = { fullName: string; whatsapp: string; level: number; assignmentId: string };

export type LegacyDraftDecision =
  | { action: "none" }
  | { action: "migrate"; owner: string }
  | { action: "level_conflict"; draftLevel: number };

/** Pemilik pengerjaan di localStorage (harus sama dengan attemptOwner di halaman IQ). */
export const attemptOwnerKey = (assignmentId: string, fullName: string, level: number) =>
  [assignmentId, fullName, level].join("|");

/**
 * Draft lama (dibuat sebelum login ERP wajib) tidak punya assignmentId. Saat kandidat yang SAMA login ulang:
 * - level sama  → pengerjaan (jawaban + sisa waktu) dipindahkan ke penugasan ERP, tidak dihapus;
 * - level beda  → jangan ubah/hapus apa pun, tampilkan pesan agar kandidat menghubungi HR;
 * - orang lain / draft sudah punya assignmentId → perilaku lama, tidak disentuh.
 */
export function decideLegacyDraft(draft: Draft, login: Login): LegacyDraftDecision {
  // Draft undangan manual bukan draft lama: tidak pernah dipindahkan.
  if (!draft || draft.assignmentId || draft.invitationId) return { action: "none" };
  const same =
    !!draft.fullName &&
    !!draft.whatsapp &&
    sameName(draft.fullName, login.fullName) &&
    normalizePhone(draft.whatsapp) === normalizePhone(login.whatsapp);
  if (!same) return { action: "none" };
  const draftLevel = Number(draft.assessmentLevel);
  if (draftLevel !== Number(login.level)) return { action: "level_conflict", draftLevel };
  return { action: "migrate", owner: attemptOwnerKey(login.assignmentId, login.fullName, login.level) };
}
