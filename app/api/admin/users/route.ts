
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/utils/requireAdmin";
import {
  addAdminUserToGoogleSheets,
  getAdminUsersFromGoogleSheets,
  isGoogleSheetsConfigured,
  updateAdminUserToGoogleSheets
} from "@/lib/storage/googleSheets";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if ("response" in auth) return auth.response;

  if (!isGoogleSheetsConfigured()) {
    return NextResponse.json({
      success: true,
      demo: true,
      users: []
    });
  }

  const data = await getAdminUsersFromGoogleSheets();
  return NextResponse.json(data);
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if ("response" in auth) return auth.response;

  const body = await request.json();

  if (!isGoogleSheetsConfigured()) {
    return NextResponse.json({
      success: false,
      demo: true,
      message: "Google Sheets belum dikonfigurasi."
    }, { status: 400 });
  }

  const { actor } = auth;

  if (body.action === "add") {
    const data = await addAdminUserToGoogleSheets({
      username: String(body.username || ""),
      password: String(body.password || ""),
      role: String(body.role || "admin"),
      actor
    });

    return NextResponse.json(data);
  }

  if (body.action === "update") {
    const data = await updateAdminUserToGoogleSheets({
      username: String(body.username || ""),
      password: body.password ? String(body.password) : "",
      active: typeof body.active === "boolean" ? body.active : undefined,
      role: body.role ? String(body.role) : undefined,
      actor
    });

    return NextResponse.json(data);
  }

  return NextResponse.json(
    { success: false, message: "Action tidak valid." },
    { status: 400 }
  );
}
