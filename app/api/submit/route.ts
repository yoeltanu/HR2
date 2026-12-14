import { NextResponse } from "next/server";
import type { AssessmentPayload } from "@/types/assessment";
import { buildAssessmentRecord } from "@/lib/combined/combinedScoring";
import { validateAssessmentPayload } from "@/lib/utils/validation";
import {
  PermanentSyncError,
  getHr2AssignmentContext,
  isSupabaseConfigured,
  saveHr2Result,
  recordFromStored,
  claimSheetsCopy,
  finishSheetsCopy
} from "@/lib/storage/supabaseResults";
import { isGoogleSheetsConfigured, submitToGoogleSheets } from "@/lib/storage/googleSheets";
import { processSubmit } from "@/lib/submit/processSubmit";

export async function POST(request: Request) {
  try {
    let payload: AssessmentPayload;
    try {
      payload = (await request.json()) as AssessmentPayload;
    } catch {
      return NextResponse.json({ success: false, message: "Format data tidak valid." }, { status: 400 });
    }
    const errors = validateAssessmentPayload(payload);
    if (errors.length > 0) {
      return NextResponse.json({ success: false, errors, message: errors.join(" ") }, { status: 400 });
    }

    const outcome = await processSubmit(payload, {
      isErpConfigured: isSupabaseConfigured,
      getContext: getHr2AssignmentContext,
      saveToErp: saveHr2Result,
      recordFromStored,
      claimSheets: claimSheetsCopy,
      finishSheets: finishSheetsCopy,
      buildRecord: buildAssessmentRecord,
      isSheetsConfigured: isGoogleSheetsConfigured,
      saveToSheets: submitToGoogleSheets,
      isPermanent: (error) => error instanceof PermanentSyncError
    });
    return NextResponse.json(outcome.body, { status: outcome.status });
  } catch (error) {
    console.error("[api/submit]", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { success: false, message: "Hasil belum tersimpan. Jawaban Anda tetap aman, klik Submit Final sekali lagi." },
      { status: 500 }
    );
  }
}
