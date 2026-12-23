// Server-only. Database rekrutmen (sama dengan ERP & form pendaftaran) lewat PostgREST + service-role key.
// Google Sheets tetap jalan seperti biasa; ini hanya menambah salinan hasil ke tabel ERP.
import type { AssessmentPayload, AssessmentRecord } from "@/types/assessment";
import { normalizePhone, sameName } from "@/lib/utils/phone";
import { resolveSupabaseConfig } from "@/lib/utils/recruitmentEnv";

function cfg() {
  return resolveSupabaseConfig();
}

export function isSupabaseConfigured(): boolean {
  const c = cfg();
  return Boolean(c.url && c.key);
}

async function rest(path: string, init: RequestInit = {}) {
  const { url, key } = cfg();
  const res = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(init.headers || {})
    }
  });
  const text = await res.text();
  if (!res.ok) {
    let code = "";
    try {
      code = JSON.parse(text).code || "";
    } catch {}
    throw Object.assign(new Error(`Supabase ${res.status}: ${text.slice(0, 200)}`), { code });
  }
  return text ? JSON.parse(text) : null;
}

interface CandidateRow {
  id: string;
  full_name: string | null;
  email: string;
  phone_number: string;
  address: string | null;
  position_id: string;
}

export interface Hr2Assignment {
  id: string;
  candidate_id: string;
  status: "assigned" | "started";
  deadline_at: string | null;
  config: { level?: number };
}

const ACTIVE = "status=in.(assigned,started)";

/** Kesalahan validasi permanen (bukan gangguan jaringan): percobaan ulang tidak akan mengubahnya. */
export class PermanentSyncError extends Error {}

const ASSIGNMENT_ID_RE = /^[0-9a-f-]{36}$/i;

/** Level dan posisi resmi dari penugasan, dipakai untuk menimpa nilai yang dikirim klien. */
export async function getHr2AssignmentContext(
  assignmentId: string
): Promise<{ level: number; positionTitle: string }> {
  if (!ASSIGNMENT_ID_RE.test(assignmentId)) throw new PermanentSyncError("Penugasan tes tidak valid.");

  const [a] = await rest(
    `recruitment_test_assignments?select=id,candidate_id,test_type,config&id=eq.${assignmentId}`
  );
  if (!a || a.test_type !== "hr2") throw new PermanentSyncError("Penugasan tes tidak ditemukan.");

  const level = [1, 2, 3].includes(Number(a.config?.level)) ? Number(a.config.level) : 1;

  const [cand] = await rest(`recruitment_candidates?select=position_id&id=eq.${a.candidate_id}`);
  const pos = cand?.position_id
    ? await rest(`hiring_positions?select=title&id=eq.${cand.position_id}`)
    : null;

  return { level, positionTitle: (pos?.[0]?.title as string) || "" };
}

/** Cocokkan nama + nomor WhatsApp dengan pelamar. Bila ada beberapa baris, pilih yang punya penugasan HR2 aktif. */
export async function findHr2Candidate(fullName: string, whatsapp: string) {
  const phone = normalizePhone(whatsapp);
  if (phone.length < 10) return null;
  const rows: CandidateRow[] = await rest(
    `recruitment_candidates?select=id,full_name,email,phone_number,address,position_id&phone_number=in.(${phone},0${phone.slice(2)},620${phone.slice(2)})`
  );
  const matches = rows.filter((r) => r.full_name && sameName(r.full_name, fullName));
  if (matches.length === 0) return null;

  const ids = matches.map((m) => m.id).join(",");
  const assignments: Hr2Assignment[] = await rest(
    `recruitment_test_assignments?select=id,candidate_id,status,deadline_at,config&candidate_id=in.(${ids})&test_type=eq.hr2&${ACTIVE}&order=created_at.desc`
  );
  const assignment = assignments[0] ?? null;
  const candidate = (assignment && matches.find((m) => m.id === assignment.candidate_id)) || matches[0];
  const pos = await rest(`hiring_positions?select=title&id=eq.${candidate.position_id}`);
  return { candidate, assignment, positionTitle: (pos?.[0]?.title as string) || "" };
}

/**
 * Apakah orang ini sudah terdaftar sebagai pelamar di ERP (status apa pun)? Hanya membaca.
 * Gagal tertutup: galat, hasil tidak wajar, atau tabel terbaca kosong (mis. key salah + RLS) dilempar sebagai error.
 */
export async function isRegisteredInErp(whatsapp: string, email: string): Promise<boolean> {
  const list = async (query: string): Promise<Array<{ phone_number?: string; email?: string }>> => {
    const rows = await rest(`recruitment_candidates?${query}`);
    if (!Array.isArray(rows) || rows.length >= 1000) throw new Error("Status ERP tidak dapat diverifikasi.");
    return rows;
  };
  if ((await list("select=email&limit=1")).length === 0) throw new Error("Status ERP tidak dapat diverifikasi.");

  // Nomor tersimpan bisa bertanda baca (0812-345 …): cari digit berurutan, lalu pastikan setelah dinormalkan.
  const national = normalizePhone(whatsapp).slice(2);
  const byPhone = await list(`select=phone_number&phone_number=like.*${national.split("").join("*")}*&limit=1000`);
  if (byPhone.some((r) => String(r.phone_number).replace(/\D/g, "").includes(national))) return true;

  const wanted = email.trim().toLowerCase();
  const pattern = wanted.replace(/[\\%_]/g, "\\$&");
  const byEmail = await list(`select=email&email=ilike.${encodeURIComponent(`*${pattern}*`)}&limit=1000`);
  return byEmail.some((r) => String(r.email).trim().toLowerCase() === wanted);
}

export async function markAssignmentStarted(assignment: Hr2Assignment) {
  if (assignment.status !== "assigned") return;
  await rest(`recruitment_test_assignments?id=eq.${assignment.id}&status=eq.assigned`, {
    method: "PATCH",
    body: JSON.stringify({ status: "started", started_at: new Date().toISOString() })
  });
}

/**
 * Simpan hasil HR2 ke tabel ERP. Idempoten: penugasan yang sudah punya hasil dianggap berhasil.
 * Identitas di payload dicek ulang terhadap pelamar milik penugasan, karena klien tidak boleh dipercaya.
 */
export interface StoredHr2Result {
  id: string;
  source_ref: string | null;
  created_at: string;
  details: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const RESULT_COLS = "id,source_ref,created_at,details";
const SHEETS_CLAIM_TTL_MS = 2 * 60 * 1000;

async function readResult(assignmentId: string): Promise<StoredHr2Result | null> {
  const [row] = await rest(`recruitment_test_results?select=${RESULT_COLS}&assignment_id=eq.${assignmentId}`);
  return row ?? null;
}

/**
 * Simpan hasil HR2 ke ERP secara idempoten. Selalu mengembalikan baris hasil yang TERSIMPAN
 * (`result`); `already` = hasil sudah ada sebelum panggilan ini (submit ulang / kalah balapan).
 * - Identitas kandidat selalu diverifikasi, juga untuk penugasan yang sudah submitted.
 * - Status submitted tanpa baris hasil = data tidak konsisten → error permanen (tidak pernah "sukses").
 * - Konflik unique (submit bersamaan) → baca baris pemenang, bukan dianggap submit pertama.
 * - Insert berhasil tetapi update status gagal → error sementara; percobaan ulang memakai baris yang sama
 *   dan melengkapi update status.
 */
export async function saveHr2Result(payload: AssessmentPayload, record: AssessmentRecord) {
  const assignmentId = payload.candidate.assignmentId;
  if (!assignmentId || !ASSIGNMENT_ID_RE.test(assignmentId)) throw new PermanentSyncError("Penugasan tes tidak valid.");

  const [a] = await rest(
    `recruitment_test_assignments?select=id,candidate_id,test_type,status&id=eq.${assignmentId}`
  );
  if (!a || a.test_type !== "hr2") throw new PermanentSyncError("Penugasan tes tidak ditemukan.");
  if (a.status !== "assigned" && a.status !== "started" && a.status !== "submitted") {
    throw new PermanentSyncError("Penugasan tes sudah tidak aktif.");
  }

  const [cand] = await rest(`recruitment_candidates?select=full_name,phone_number&id=eq.${a.candidate_id}`);
  if (
    !cand ||
    !cand.full_name ||
    !sameName(cand.full_name, payload.candidate.fullName) ||
    normalizePhone(cand.phone_number) !== normalizePhone(payload.candidate.whatsapp)
  ) {
    throw new PermanentSyncError("Identitas tidak cocok dengan penugasan tes.");
  }

  let result = await readResult(a.id);
  let already = Boolean(result);

  if (!result && a.status === "submitted") {
    throw new PermanentSyncError("Penugasan tercatat selesai tetapi hasil tidak ditemukan. Hubungi HR.");
  }

  if (!result) {
    try {
      const [row] = await rest("recruitment_test_results", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          assignment_id: a.id,
          candidate_id: a.candidate_id,
          test_type: "hr2",
          score: record.combined.score,
          max_score: 100,
          started_at: payload.discMeta.startedAt,
          finished_at: payload.iqMeta.finishedAt,
          source_ref: record.candidate_id,
          details: {
            level: payload.candidate.assessmentLevel,
            record_created_at: record.created_at,
            sheets_state: "pending", // hanya hasil dari alur ini yang boleh disalin ke Sheets; hasil historis tidak punya penanda
            combined: record.combined,
            disc: record.disc,
            iq: record.iq,
            redFlags: record.redFlags,
            summary: record.summary,
            discAnswers: record.discAnswers,
            iqAnswers: record.iqAnswers
          }
        })
      });
      result = row;
    } catch (err) {
      if ((err as { code?: string }).code !== "23505") throw err;
      // Submit bersamaan: baris pemenang sudah ada; ini BUKAN submit pertama.
      result = await readResult(a.id);
      already = true;
      if (!result) throw err;
    }
  }

  if (a.status !== "submitted") {
    await rest(`recruitment_test_assignments?id=eq.${a.id}&status=in.(assigned,started)`, {
      method: "PATCH",
      body: JSON.stringify({ status: "submitted", submitted_at: new Date().toISOString() })
    });
  }
  return { already, result: result as StoredHr2Result };
}

/**
 * Klaim hak menulis salinan Google Sheets untuk satu hasil (compare-and-set atomik di PostgREST).
 * Hanya satu pemanggil yang menang; klaim yang menggantung > 2 menit boleh diambil alih.
 * Penanda disimpan di details.sheets_state (tanpa migrasi, hanya pada baris hasil milik alur ini).
 */
export async function claimSheetsCopy(result: StoredHr2Result): Promise<string | null> {
  const now = new Date();
  const stale = new Date(now.getTime() - SHEETS_CLAIM_TTL_MS).toISOString();
  const token = crypto.randomUUID();
  await rest(
    `recruitment_test_results?id=eq.${result.id}&or=(details->>sheets_state.eq.pending,and(details->>sheets_state.eq.claimed,details->>sheets_claimed_at.lt.${stale}))`,
    {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        details: { ...result.details, sheets_state: "claimed", sheets_claimed_at: now.toISOString(), sheets_claim_token: token }
      })
    }
  );
  // PATCH yang kalah mengubah 0 baris; hanya pemenang yang token-nya tersimpan.
  const [row] = await rest(`recruitment_test_results?select=details&id=eq.${result.id}`);
  return row?.details?.sheets_claim_token === token ? token : null;
}

/**
 * Selesaikan/lepas klaim. HANYA pemilik token klaim yang masih tersimpan yang berhasil (filter di DB):
 * klaim yang sudah diambil alih (kedaluwarsa) tidak bisa ditimpa oleh pemilik lamanya.
 * synced=true → "synced"; synced=false → klaim dilepas agar retry berikutnya mengulang.
 */
export async function finishSheetsCopy(result: StoredHr2Result, token: string, synced: boolean) {
  const [row] = await rest(`recruitment_test_results?select=details&id=eq.${result.id}`);
  if (row?.details?.sheets_claim_token !== token) return; // bukan pemilik klaim lagi
  const details = { ...row.details };
  delete details.sheets_claimed_at;
  delete details.sheets_claim_token;
  if (synced) {
    details.sheets_state = "synced";
    details.sheets_synced_at = new Date().toISOString();
  } else {
    details.sheets_state = "pending";
  }
  // Kondisi token di UPDATE yang sama menutup celah antara baca dan tulis.
  await rest(`recruitment_test_results?id=eq.${result.id}&details->>sheets_claim_token=eq.${token}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ details })
  });
}

/** Susun ulang record dari hasil TERSIMPAN (retry tidak membuat rekaman baru; source_ref tetap sama). */
export function recordFromStored(result: StoredHr2Result, candidate: AssessmentRecord["candidate"]): AssessmentRecord {
  const d = result.details;
  return {
    candidate_id: result.source_ref || result.id,
    created_at: d.record_created_at || result.created_at,
    candidate,
    disc: d.disc,
    iq: d.iq,
    combined: d.combined,
    discAnswers: d.discAnswers,
    iqAnswers: d.iqAnswers,
    redFlags: d.redFlags,
    summary: d.summary
  } as AssessmentRecord;
}
