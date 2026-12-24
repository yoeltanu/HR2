// Server only. Daftar dashboard = baris Google Sheets (ERP & data lama) + hasil manual dari tabel hr2_manual_results.
// Baris "MAN-…" di Sheets hanyalah salinan dan tidak pernah dipakai sebagai sumber.
import type { CandidateSummaryRow } from "@/types/candidate";
import type { StoredResult } from "@/lib/storage/manualStore";

export function manualSummaryRow({ candidate_id, created_at, record }: StoredResult): CandidateSummaryRow {
  const c = record.candidate;
  return {
    result_source: "manual",
    candidate_id,
    created_at: record.created_at || created_at,
    full_name: c.fullName,
    whatsapp: c.whatsapp,
    email: c.email,
    position_applied: c.positionApplied,
    domicile: c.domicile,
    age: c.age,
    education: c.education,
    last_experience: c.lastExperience,
    source: c.source,
    assessment_level: String(c.assessmentLevel),
    disc_type: record.disc?.type,
    disc_fit_score: record.disc?.fitScore,
    iq_score: record.iq?.percentageScore,
    iq_fit_score: record.iq?.fitScore,
    combined_score: record.combined?.score,
    combined_category: record.combined?.category,
    final_recommendation: record.combined?.recommendation,
    red_flags: record.redFlags?.join(" | "),
    summary: record.summary
  };
}

export function mergeRows(sheetRows: { candidate_id?: unknown; created_at?: unknown }[], manual: StoredResult[]) {
  return [...sheetRows.filter((row) => !String(row.candidate_id).startsWith("MAN-")), ...manual.map(manualSummaryRow)].sort(
    (a, b) => String(a.created_at).localeCompare(String(b.created_at)) // urutan seperti sheet: terlama dulu
  );
}
