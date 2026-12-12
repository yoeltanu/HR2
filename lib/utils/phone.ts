/** Seragam berawalan 62 (format yang disimpan portal pendaftaran): 0812…, +62812…, 812… → 62812…. */
export function normalizePhone(raw: string): string {
  const digits = (raw || "").replace(/\D/g, "").replace(/^620+/, "62");
  if (digits.startsWith("62")) return digits;
  if (digits.startsWith("0")) return `62${digits.slice(1)}`;
  if (digits.startsWith("8")) return `62${digits}`;
  return digits;
}

export const sameName = (a: string, b: string) =>
  a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Pilih penugasan aktif milik pelamar yang nama + nomornya cocok setelah dinormalisasi (murni, bisa dites).
 * Menutup nomor tersimpan dengan tanda baca/spasi ("+62 812-3456-7890") yang lolos dari filter `in.()` persis.
 * Tetap wajib cocok nama DAN nomor; hanya penugasan aktif yang dipertimbangkan.
 */
export function pickAssignmentByIdentity<C extends { full_name: string | null; phone_number: string }, A extends object>(
  rows: (A & { recruitment_candidates?: C | null })[],
  fullName: string,
  whatsapp: string
): { candidate: C; assignment: A } | null {
  const phone = normalizePhone(whatsapp);
  if (phone.length < 10) return null;
  for (const row of rows || []) {
    const { recruitment_candidates: c, ...assignment } = row;
    if (c && c.full_name && sameName(c.full_name, fullName) && normalizePhone(c.phone_number) === phone) {
      return { candidate: c, assignment: assignment as unknown as A };
    }
  }
  return null;
}
