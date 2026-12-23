import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/utils/adminSession";
import {
  fetchCandidatesFromGoogleSheets,
  isGoogleSheetsConfigured
} from "@/lib/storage/googleSheets";
import { isManualStoreConfigured, listResults } from "@/lib/storage/manualStore";
import { copyResultToSheet } from "@/lib/storage/manualSheets";
import { mergeRows } from "@/lib/storage/candidateList";

export const maxDuration = 40;

export async function GET(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return NextResponse.json(
      {
        success: false,
        source: "next-auth-cookie",
        message: "Unauthorized"
      },
      { status: 401 }
    );
  }

  const sheets = isGoogleSheetsConfigured();
  const store = isManualStoreConfigured();
  if (!sheets && !store) {
    return NextResponse.json({ success: true, source: "demo-mode", demo: true, candidates: [] });
  }

  const [sheet, manual] = await Promise.allSettled([
    sheets ? fetchCandidatesFromGoogleSheets() : Promise.resolve({ candidates: [] }),
    store ? listResults() : Promise.resolve([])
  ]);

  // Salah satu sumber gagal: tampilkan yang lain dengan peringatan, jangan diam-diam memakai salinan atau data demo.
  const warnings: string[] = [];
  if (sheet.status === "rejected") warnings.push("Data Google Sheets (ERP dan data lama) gagal dimuat.");
  if (manual.status === "rejected") warnings.push("Hasil manual gagal dimuat.");
  for (const result of [sheet, manual]) {
    if (result.status === "rejected") console.error("[api/candidates]", result.reason instanceof Error ? result.reason.message : result.reason);
  }
  if ((!sheets || sheet.status === "rejected") && (!store || manual.status === "rejected")) {
    return NextResponse.json({ success: false, message: warnings.join(" ") }, { status: 500 });
  }

  const results = manual.status === "fulfilled" ? manual.value : [];
  // Coba lagi salinan Sheets yang tertunda (paralel, maksimal 5, batas 8 detik).
  if (sheets) {
    await Promise.all(results.filter((item) => !item.sheet_synced_at).slice(0, 5).map((item) => copyResultToSheet(item.record)));
  }

  return NextResponse.json({
    success: true,
    source: "hr2",
    warning: warnings.join(" "),
    candidates: mergeRows(sheet.status === "fulfilled" ? sheet.value.candidates || [] : [], results)
  });
}
