import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/utils/requireAdmin";
import { isDatabaseConfigured } from "@/lib/storage/rest";
import { getCandidateRecord } from "@/lib/storage/resultStore";

export async function GET(request: NextRequest, context: { params: { id: string } }) {
  const auth = await requireAdmin(request);
  if ("response" in auth) return auth.response;
  if (!isDatabaseConfigured()) return NextResponse.json({ success: true, demo: true, candidate: null });

  try {
    return NextResponse.json({ success: true, candidate: await getCandidateRecord(context.params.id) });
  } catch (error) {
    console.error("[api/candidate]", error instanceof Error ? error.message : error);
    return NextResponse.json({ success: false, message: "Gagal mengambil detail kandidat." }, { status: 500 });
  }
}
