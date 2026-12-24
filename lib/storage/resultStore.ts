// Server only. Daftar, detail, dan hapus hasil untuk dashboard; semuanya dari Supabase.
// Hasil ERP dibaca langsung dari recruitment_test_results (tidak pernah diubah/dihapus dari sini).
import { db, dbAll } from "@/lib/storage/rest";
import { mergeRows, type LegacyRow, type ResultRow } from "@/lib/storage/candidateList";
import { getResult, isManualCandidateId, isUuid, listResults, softDeleteResults } from "@/lib/storage/manualStore";
import { recordFromStored } from "@/lib/storage/supabaseResults";
import type { CandidateInfo } from "@/types/candidate";

const eq = (value: string) => `eq.${encodeURIComponent(value)}`;
const inList = (values: string[]) => `in.(${values.map((v) => encodeURIComponent(`"${v.replace(/["\\]/g, "\\$&")}"`)).join(",")})`;

/** Hasil ERP lama tidak menyimpan profil: ambil dari salinan lama, lalu dari data pelamar. */
async function erpProfiles(ids: string[]): Promise<Map<string, Partial<CandidateInfo>>> {
  const found = new Map<string, Partial<CandidateInfo>>();
  for (let i = 0; i < ids.length; i += 100) {
    const people = await db(
      `recruitment_candidates?select=id,full_name,email,phone_number,address,position_id&id=${inList(ids.slice(i, i + 100))}`
    );
    const positions = [...new Set(people.map((p: any) => p.position_id).filter(Boolean))] as string[]; // eslint-disable-line @typescript-eslint/no-explicit-any
    const titles = new Map<string, string>(
      positions.length
        ? (await db(`hiring_positions?select=id,title&id=${inList(positions)}`)).map((p: any) => [p.id, p.title]) // eslint-disable-line @typescript-eslint/no-explicit-any
        : []
    );
    for (const p of people) {
      found.set(p.id, {
        fullName: p.full_name,
        email: p.email,
        whatsapp: p.phone_number,
        domicile: p.address ?? "",
        positionApplied: titles.get(p.position_id) ?? ""
      });
    }
  }
  return found;
}

export async function listCandidateRows() {
  const [erp, manual, legacy, hidden] = await Promise.all([
    dbAll(
      "recruitment_test_results?select=id,candidate_id,source_ref,created_at,candidate:details->candidate,combined:details->combined,disc:details->disc,iq:details->iq,redFlags:details->redFlags,summary:details->summary,level:details->level,record_created_at:details->record_created_at&test_type=eq.hr2&order=created_at.asc,id"
    ),
    listResults(),
    dbAll("hr2_legacy_results?select=candidate_id,origin,summary,candidate:record->candidate&order=candidate_id"),
    dbAll("hr2_hidden_results?select=candidate_id&order=candidate_id")
  ]);

  const legacyProfiles = new Map(legacy.filter((row) => row.candidate).map((row) => [row.candidate_id, row.candidate]));
  const id = (row: { source_ref: string | null; id: string }) => row.source_ref || row.id;
  const missing = erp.filter((row) => !row.candidate && !legacyProfiles.has(id(row))).map((row) => row.candidate_id);
  const profiles = await erpProfiles([...new Set(missing)] as string[]);

  const erpRows: ResultRow[] = erp.map((row) => ({
    candidate_id: id(row),
    created_at: row.created_at,
    record: {
      created_at: row.record_created_at,
      candidate: {
        assessmentLevel: row.level,
        ...(row.candidate ?? legacyProfiles.get(id(row)) ?? profiles.get(row.candidate_id))
      },
      combined: row.combined,
      disc: row.disc,
      iq: row.iq,
      redFlags: row.redFlags,
      summary: row.summary
    }
  }));

  return mergeRows(erpRows, manual, legacy as LegacyRow[], new Set(hidden.map((row) => row.candidate_id)));
}

export async function getCandidateRecord(candidateId: string) {
  if (isManualCandidateId(candidateId)) return (await getResult(candidateId))?.record ?? null;
  if ((await db(`hr2_hidden_results?select=candidate_id&candidate_id=${eq(candidateId)}`)).length) return null;

  const columns = "recruitment_test_results?select=id,candidate_id,source_ref,created_at,details&test_type=eq.hr2";
  let [erp] = await db(`${columns}&source_ref=${eq(candidateId)}&limit=1`);
  if (!erp && isUuid(candidateId)) [erp] = await db(`${columns}&source_ref=is.null&id=${eq(candidateId)}`);
  const [legacy] = await db(`hr2_legacy_results?select=summary,record&candidate_id=${eq(candidateId)}`);

  if (erp) {
    const candidate =
      erp.details.candidate ?? legacy?.record?.candidate ?? (await erpProfiles([erp.candidate_id])).get(erp.candidate_id) ?? {};
    return recordFromStored(erp, { assessmentLevel: erp.details.level, ...candidate } as CandidateInfo);
  }
  // Baris tanpa JSON valid dikembalikan apa adanya; halaman detail menyusun tampilan dari kolom-kolomnya.
  return legacy ? legacy.record ?? legacy.summary : null;
}

/** Soft delete. Hasil ERP dan data lama hanya disembunyikan dari HR2. */
export async function deleteResults(ids: string[], actor: string): Promise<number> {
  const manual = ids.filter(isManualCandidateId);
  const others = ids.filter((id) => !isManualCandidateId(id));
  const deleted = manual.length ? await softDeleteResults(manual, actor) : 0;
  if (!others.length) return deleted;
  const rows = await db("hr2_hidden_results?on_conflict=candidate_id", {
    method: "POST",
    headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
    body: JSON.stringify(others.map((candidate_id) => ({ candidate_id, deleted_by: actor })))
  });
  return deleted + rows.length;
}
