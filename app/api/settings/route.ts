import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/utils/requireAdmin";
import { getSettings, saveSetting } from "@/lib/storage/adminStore";
import { isDatabaseConfigured } from "@/lib/storage/rest";
import { DEFAULT_WHATSAPP_TEMPLATE } from "@/lib/utils/whatsapp";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if ("response" in auth) return auth.response;

  if (!isDatabaseConfigured()) {
    return NextResponse.json({
      success: true,
      demo: true,
      settings: { whatsapp_candidate_message_template: DEFAULT_WHATSAPP_TEMPLATE }
    });
  }

  try {
    const settings = await getSettings();
    return NextResponse.json({
      success: true,
      demo: false,
      settings: {
        ...settings,
        whatsapp_candidate_message_template: settings.whatsapp_candidate_message_template || DEFAULT_WHATSAPP_TEMPLATE
      }
    });
  } catch (error) {
    console.error("[api/settings]", error instanceof Error ? error.message : error);
    return NextResponse.json({ success: false, message: "Gagal mengambil settings." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if ("response" in auth) return auth.response;

  const body = await request.json().catch(() => ({}));
  const key = String(body.key || "").trim();
  const value = String(body.value || "");
  if (!key || key.length > 100) {
    return NextResponse.json({ success: false, message: "Key wajib diisi." }, { status: 400 });
  }
  if (!isDatabaseConfigured()) return NextResponse.json({ success: true, demo: true, key, value });

  try {
    await saveSetting(key, value);
    return NextResponse.json({ success: true, demo: false, key, value });
  } catch (error) {
    console.error("[api/settings]", error instanceof Error ? error.message : error);
    return NextResponse.json({ success: false, message: "Gagal menyimpan settings." }, { status: 500 });
  }
}
