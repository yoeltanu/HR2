import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/utils/requireAdmin";
import { isDatabaseConfigured } from "@/lib/storage/rest";
import { listCandidateRows } from "@/lib/storage/resultStore";

export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if ("response" in auth) return auth.response;
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ success: true, source: "demo-mode", demo: true, candidates: [] });
  }

  try {
    return NextResponse.json({ success: true, source: "hr2", candidates: await listCandidateRows() });
  } catch (error) {
    console.error("[api/candidates]", error instanceof Error ? error.message : error);
    return NextResponse.json({ success: false, message: "Data hasil gagal dimuat. Coba lagi." }, { status: 500 });
  }
}
