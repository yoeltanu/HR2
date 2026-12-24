// Server only, tanpa I/O. Menyatukan hasil ERP, manual, dan data lama menjadi satu daftar tanpa duplikasi.
import type { CandidateSummaryRow } from "@/types/candidate";

export interface ResultRow {
  candidate_id: string;
  created_at: string;
  record: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

export interface LegacyRow {
  candidate_id: string;
  origin: "erp" | "lama";
  summary: Record<string, unknown>;
}

export function summaryRow(source: "erp" | "manual", { candidate_id, created_at, record }: ResultRow): CandidateSummaryRow {
  const c = record.candidate ?? {};
  return {
    result_source: source,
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
    assessment_level: String(c.assessmentLevel ?? ""),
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

/** Hasil ERP menang atas salinan lama dengan ID yang sama; yang dihapus (hidden) tidak muncul dari sumber mana pun. */
export function mergeRows(erp: ResultRow[], manual: ResultRow[], legacy: LegacyRow[], hidden: Set<string>) {
  const seen = new Set(hidden);
  const rows: CandidateSummaryRow[] = [];
  const add = (row: CandidateSummaryRow) => {
    if (seen.has(row.candidate_id)) return;
    seen.add(row.candidate_id);
    rows.push(row);
  };
  manual.forEach((item) => add(summaryRow("manual", item)));
  erp.forEach((item) => add(summaryRow("erp", item)));
  legacy.forEach((item) =>
    add({ ...item.summary, candidate_id: item.candidate_id, result_source: item.origin } as CandidateSummaryRow)
  );
  return rows.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))); // terlama dulu
}
