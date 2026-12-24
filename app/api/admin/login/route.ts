import { NextRequest, NextResponse } from "next/server";
import { createAdminSessionResponse } from "@/lib/utils/adminSessionResponse";
import { hasAdminSecret } from "@/lib/utils/adminSession";
import { clientIp, isBlocked, recordFailure } from "@/lib/utils/rateLimit";
import { BOOTSTRAP_ACTOR, checkLogin, hasActiveSuperadmin } from "@/lib/storage/adminStore";
import { isDatabaseConfigured } from "@/lib/storage/rest";

const NOT_CONFIGURED = { success: false, message: "Login admin belum dikonfigurasi." };
const BLOCKED = { success: false, message: "Terlalu banyak percobaan. Coba lagi dalam 10 menit." };

export async function POST(request: NextRequest) {
  if (!hasAdminSecret()) {
    return NextResponse.json(NOT_CONFIGURED, { status: 503 });
  }

  const key = `admin:${clientIp(request)}`;
  if (isBlocked(key)) {
    return NextResponse.json(BLOCKED, { status: 429 });
  }

  const body = await request.json().catch(() => ({}));
  const username = String(body.username || "admin");
  const password = String(body.password || "");

  const fallbackPassword = process.env.ADMIN_PASSWORD || "";
  const matchesFallback =
    username === "admin" && Boolean(fallbackPassword) && password === fallbackPassword && password !== "admin123";

  try {
    if (isDatabaseConfigured()) {
      const user = await checkLogin(username, password);
      if (user) return createAdminSessionResponse({ success: true, user: { username: user.username, role: user.role } });
      // Akun darurat: hanya selama belum ada superadmin aktif di database.
      if (matchesFallback && !(await hasActiveSuperadmin())) {
        return createAdminSessionResponse({ success: true, user: { username: BOOTSTRAP_ACTOR, role: "superadmin" } });
      }
    } else if (!fallbackPassword) {
      return NextResponse.json(NOT_CONFIGURED, { status: 503 });
    } else if (matchesFallback) {
      return createAdminSessionResponse({ success: true, user: { username: "admin", role: "superadmin" } });
    }
  } catch (error) {
    console.error("[api/admin/login]", error instanceof Error ? error.message : error);
    return NextResponse.json({ success: false, message: "Login belum bisa diproses. Coba lagi beberapa saat." }, { status: 503 });
  }

  recordFailure(key);
  return NextResponse.json({ success: false, message: "Username atau password salah." }, { status: 401 });
}
