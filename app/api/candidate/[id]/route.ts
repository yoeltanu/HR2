import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/utils/adminSession";
import { fetchCandidateDetailFromGoogleSheets } from "@/lib/storage/googleSheets";
import { getResult, isManualStoreConfigured } from "@/lib/storage/manualStore";

export async function GET(
  request: NextRequest,
  context: {
    params: {
      id: string;
    };
  }
) {
  const isAdmin = isAdminRequest(request);

  if (!isAdmin) {
    return NextResponse.json(
      {
        success: false,
        message: "Unauthorized"
      },
      { status: 401 }
    );
  }

  // Hasil manual hanya dibaca dari database HR2, bukan dari salinan Sheets.
  if (context.params.id.startsWith("MAN-")) {
    try {
      if (!isManualStoreConfigured()) throw new Error("Database rekrutmen belum dikonfigurasi.");
      const result = await getResult(context.params.id);
      return NextResponse.json({ success: true, candidate: result?.record ?? null });
    } catch (error) {
      console.error("[api/candidate]", error instanceof Error ? error.message : error);
      return NextResponse.json({ success: false, message: "Gagal mengambil detail kandidat." }, { status: 500 });
    }
  }

  try {
    const data = await fetchCandidateDetailFromGoogleSheets(context.params.id);

    return NextResponse.json(data);
  } catch (error) {
    if (process.env.NEXT_PUBLIC_DEMO_MODE === "true") {
      return NextResponse.json({
        success: true,
        demo: true,
        warning:
          error instanceof Error
            ? error.message
            : "Google Sheets error, fallback demo.",
        candidate: null
      });
    }

    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Gagal mengambil detail kandidat."
      },
      { status: 500 }
    );
  }
}
