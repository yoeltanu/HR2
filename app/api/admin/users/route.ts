import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/utils/requireAdmin";
import { addUser, listUsers, updateUser } from "@/lib/storage/adminStore";
import { isDatabaseConfigured } from "@/lib/storage/rest";

function failed(error: unknown) {
  console.error("[api/admin/users]", error instanceof Error ? error.message : error);
  return NextResponse.json({ success: false, message: "Data akun belum bisa diproses. Coba lagi." }, { status: 503 });
}

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if ("response" in auth) return auth.response;
  if (!isDatabaseConfigured()) return NextResponse.json({ success: true, demo: true, users: [] });

  try {
    return NextResponse.json({ success: true, users: await listUsers() });
  } catch (error) {
    return failed(error);
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if ("response" in auth) return auth.response;
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ success: false, demo: true, message: "Database belum dikonfigurasi." }, { status: 400 });
  }

  const body = await request.json().catch(() => ({}));
  try {
    if (body.action === "add") {
      return NextResponse.json(
        await addUser(auth.role, String(body.username || ""), String(body.password || ""), String(body.role || "admin"))
      );
    }
    if (body.action === "update") {
      return NextResponse.json(
        await updateUser(auth.actor, auth.role, {
          username: String(body.username || ""),
          password: body.password ? String(body.password) : "",
          active: typeof body.active === "boolean" ? body.active : undefined,
          role: body.role ? String(body.role) : undefined
        })
      );
    }
  } catch (error) {
    return failed(error);
  }
  return NextResponse.json({ success: false, message: "Action tidak valid." }, { status: 400 });
}
