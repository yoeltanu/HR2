import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/utils/requireAdmin";
import { isDatabaseConfigured } from "@/lib/storage/rest";
import { deleteResults } from "@/lib/storage/resultStore";

export async function DELETE(request: NextRequest) {
  const auth = await requireAdmin(request);
  if ("response" in auth) return auth.response;

  const body = await request.json().catch(() => null);
  const candidateIds: string[] = Array.isArray(body?.candidateIds)
    ? body.candidateIds.filter((id: unknown) => typeof id === "string" && id && id.length <= 200)
    : [];
  if (!candidateIds.length) {
    return NextResponse.json({ success: false, message: "candidateIds wajib diisi." }, { status: 400 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ success: true, demo: true, deletedCount: candidateIds.length });
  }

  try {
    return NextResponse.json({ success: true, demo: false, deletedCount: await deleteResults(candidateIds, auth.actor) });
  } catch (error) {
    console.error("[api/candidates/delete]", error instanceof Error ? error.message : error);
    return NextResponse.json({ success: false, message: "Gagal menghapus kandidat." }, { status: 500 });
  }
}
