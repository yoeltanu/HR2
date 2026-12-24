// Server only. Penyimpanan utama undangan & hasil manual: tabel hr2_manual_* di project Supabase Rekrutmen
// (supabase/hr2_manual_access.sql; keputusan Owner). Koneksinya sama dengan jalur ERP, tetapi modul ini HANYA
// menyentuh tabel hr2_manual_* dan fungsinya: data manual tidak masuk tabel maupun alur rekrutmen ERP.
import type { AssessmentRecord } from "@/types/assessment";
import { resolveSupabaseConfig } from "@/lib/utils/recruitmentEnv";

export interface Invitation {
  id: string;
  fullName: string;
  whatsapp: string;
  email: string;
  positionApplied: string;
  level: 1 | 2 | 3;
  deadlineAt: string;
  status: "active" | "used" | "revoked" | "expired";
  createdAt: string;
  startedAt: string | null;
}

export interface StoredResult {
  candidate_id: string;
  record: AssessmentRecord;
  created_at: string;
  sheet_synced_at: string | null;
  deleted_at: string | null;
}

export class ManualStoreError extends Error {
  readonly code: string;
  constructor(message: string, code = "") {
    super(message);
    this.code = code;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Semua nilai yang masuk ke filter URL harus lolos pemeriksaan ini. */
export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);
export const isManualCandidateId = (value: unknown): value is string =>
  typeof value === "string" && value.startsWith("MAN-") && UUID.test(value.slice(4));

function config() {
  const { url, key } = resolveSupabaseConfig();
  return url && key ? { url, key } : null;
}

export const isManualStoreConfigured = () => config() !== null;

async function db(path: string, init: RequestInit = {}) {
  const cfg = config();
  if (!cfg) throw new ManualStoreError("Database rekrutmen belum dikonfigurasi.");
  const res = await fetch(`${cfg.url}/rest/v1/${path}`, {
    ...init,
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
    headers: {
      apikey: cfg.key,
      Authorization: `Bearer ${cfg.key}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(init.headers || {})
    }
  });
  const text = await res.text();
  if (!res.ok) {
    let code = "";
    try {
      code = JSON.parse(text).code || "";
    } catch {}
    throw new ManualStoreError(`Database manual ${res.status}: ${text.slice(0, 200)}`, code);
  }
  return text ? JSON.parse(text) : null;
}

/** PostgREST membatasi jumlah baris per permintaan; baca per halaman agar tidak terpotong diam-diam. */
async function all(path: string) {
  const rows: any[] = [];
  for (let offset = 0; ; offset += 500) {
    const page = await db(`${path}&limit=500&offset=${offset}`);
    rows.push(...page);
    if (page.length < 500) return rows;
  }
}

const toInvitation = (row: any): Invitation => ({
  id: row.id,
  fullName: row.full_name,
  whatsapp: row.whatsapp,
  email: row.email,
  positionApplied: row.position_applied,
  level: row.level,
  deadlineAt: row.deadline_at,
  status: row.status,
  createdAt: row.created_at,
  startedAt: row.started_at ?? null
});

/** null = nomor ini masih punya undangan aktif. */
export async function createInvitation(
  inv: Omit<Invitation, "status" | "createdAt" | "startedAt">,
  codeHash: string,
  actor: string
): Promise<Invitation | null> {
  // Undangan aktif yang sudah lewat batas waktu tidak boleh menghalangi undangan baru.
  await db(`hr2_manual_invitations?whatsapp=eq.${encodeURIComponent(inv.whatsapp)}&status=eq.active&deadline_at=lt.${new Date().toISOString()}`, {
    method: "PATCH",
    body: JSON.stringify({ status: "expired" })
  });
  try {
    const [row] = await db("hr2_manual_invitations", {
      method: "POST",
      body: JSON.stringify({
        id: inv.id,
        code_hash: codeHash,
        full_name: inv.fullName,
        whatsapp: inv.whatsapp,
        email: inv.email,
        position_applied: inv.positionApplied,
        level: inv.level,
        deadline_at: inv.deadlineAt,
        created_by: actor
      })
    });
    return toInvitation(row);
  } catch (error) {
    if (error instanceof ManualStoreError && error.code === "23505") return null;
    throw error;
  }
}

export async function listInvitations(): Promise<Invitation[]> {
  return (await all("hr2_manual_invitations?select=*&order=created_at.desc")).map(toInvitation);
}

export async function getInvitation(id: string): Promise<Invitation | null> {
  if (!isUuid(id)) return null;
  const [row] = await db(`hr2_manual_invitations?id=eq.${id}`);
  return row ? toInvitation(row) : null;
}

export async function findInvitation(codeHash: string, whatsapp: string): Promise<Invitation | null> {
  const [row] = await db(`hr2_manual_invitations?code_hash=eq.${encodeURIComponent(codeHash)}&whatsapp=eq.${encodeURIComponent(whatsapp)}`);
  return row ? toInvitation(row) : null;
}

/** Hanya login pertama yang dicatat. */
export async function markStarted(id: string): Promise<void> {
  if (!isUuid(id)) return;
  await db(`hr2_manual_invitations?id=eq.${id}&status=eq.active&started_at=is.null`, {
    method: "PATCH",
    body: JSON.stringify({ started_at: new Date().toISOString() })
  });
}

export async function revokeInvitation(id: string): Promise<"ok" | "used" | "not_found"> {
  if (!isUuid(id)) return "not_found";
  const rows = await db(`hr2_manual_invitations?id=eq.${id}&status=eq.active`, {
    method: "PATCH",
    body: JSON.stringify({ status: "revoked", revoked_at: new Date().toISOString() })
  });
  if (rows.length) return "ok";
  const current = await getInvitation(id);
  if (!current) return "not_found";
  return current.status === "used" ? "used" : "ok"; // sudah dicabut / kedaluwarsa
}

export interface SubmitReply {
  code?: string;
  already?: boolean;
  record?: AssessmentRecord;
  sheet_synced_at?: string | null;
  deleted_at?: string | null;
}

export function submitResult(id: string, record: AssessmentRecord): Promise<SubmitReply> {
  return db("rpc/hr2_submit_manual_result", { method: "POST", body: JSON.stringify({ p_id: id, p_record: record }) });
}

const RESULT_COLUMNS = "select=candidate_id,record,created_at,sheet_synced_at,deleted_at";

export function listResults(): Promise<StoredResult[]> {
  return all(`hr2_manual_results?${RESULT_COLUMNS}&deleted_at=is.null&order=created_at.desc,candidate_id`);
}

export async function getResult(candidateId: string): Promise<StoredResult | null> {
  if (!isManualCandidateId(candidateId)) return null;
  const [row] = await db(`hr2_manual_results?${RESULT_COLUMNS}&candidate_id=eq.${candidateId}&deleted_at=is.null`);
  return row ?? null;
}

export async function softDeleteResults(ids: string[], actor: string): Promise<number> {
  const safe = ids.filter(isManualCandidateId);
  if (!safe.length) return 0;
  const rows = await db(`hr2_manual_results?candidate_id=in.(${safe.join(",")})&deleted_at=is.null`, {
    method: "PATCH",
    body: JSON.stringify({ deleted_at: new Date().toISOString(), deleted_by: actor })
  });
  return rows.length;
}

export async function markSheetSynced(candidateId: string): Promise<void> {
  if (!isManualCandidateId(candidateId)) return;
  await db(`hr2_manual_results?candidate_id=eq.${candidateId}`, {
    method: "PATCH",
    body: JSON.stringify({ sheet_synced_at: new Date().toISOString() })
  });
}
