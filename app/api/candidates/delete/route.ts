
import { NextRequest, NextResponse } from "next/server";
import { readAdminUser } from "@/lib/utils/adminSession";
import { isManualCandidateId, isManualStoreConfigured, softDeleteResults } from "@/lib/storage/manualStore";
import {
  deleteCandidatesFromGoogleSheets,
  isGoogleSheetsConfigured
} from "@/lib/storage/googleSheets";

export async function DELETE(request: NextRequest) {
  const actor = readAdminUser(request);

  if (!actor) {
    return NextResponse.json(
      { success: false, message: "Unauthorized" },
      { status: 401 }
    );
  }

  try {
    const body = await request.json();
    const candidateIds = Array.isArray(body.candidateIds)
      ? body.candidateIds.filter(Boolean)
      : [];

    if (!candidateIds.length) {
      return NextResponse.json(
        { success: false, message: "candidateIds wajib diisi." },
        { status: 400 }
      );
    }

    // Hasil manual dihapus (soft delete) di sumber utama dulu; salinan di Sheets menyusul.
    const manualIds: string[] = candidateIds.filter(isManualCandidateId);
    let manualDeleted = 0;
    if (manualIds.length && isManualStoreConfigured()) {
      manualDeleted = await softDeleteResults(manualIds, actor);
    } else if (manualIds.length) {
      throw new Error("Database rekrutmen belum dikonfigurasi.");
    }

    if (!isGoogleSheetsConfigured()) {
      if (manualIds.length === candidateIds.length) {
        return NextResponse.json({ success: true, demo: false, deletedCount: manualDeleted });
      }
      return NextResponse.json({
        success: true,
        demo: true,
        deletedCount: candidateIds.length
      });
    }

    try {
      const result = await deleteCandidatesFromGoogleSheets(candidateIds, "admin");
      return NextResponse.json({
        success: true,
        demo: false,
        deletedCount: manualIds.length === candidateIds.length ? manualDeleted : result.deletedCount || candidateIds.length
      });
    } catch (error) {
      // Untuk hasil manual, Sheets hanya salinan: sumber utama sudah terhapus.
      if (manualIds.length !== candidateIds.length) throw error;
      console.error("[api/candidates/delete] salinan", error instanceof Error ? error.message : error);
      return NextResponse.json({ success: true, demo: false, deletedCount: manualDeleted });
    }
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Gagal menghapus kandidat."
      },
      { status: 500 }
    );
  }
}
