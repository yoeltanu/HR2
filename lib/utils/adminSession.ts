// Server only. Tidak mengimpor alias "@/..." agar bisa dites langsung dengan Node.
import { createHmac, timingSafeEqual } from "node:crypto";

export const ADMIN_COOKIE_NAME = "hr_admin_session";
export const ADMIN_UI_COOKIE_NAME = "hr_admin_ui";
export const ADMIN_MAX_AGE_SECONDS = 60 * 60 * 12;

const MAX_AGE_MS = ADMIN_MAX_AGE_SECONDS * 1000;
const MAX_CLOCK_SKEW_MS = 60 * 1000;

function getSecret(): string {
  return (
    (process.env.ADMIN_SESSION_SECRET || "").trim() ||
    (process.env.GOOGLE_SCRIPT_SECRET || "").trim() ||
    (process.env.ADMIN_PASSWORD || "").trim()
  );
}

function sign(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload).digest("hex");
}

/** Token peserta undangan manual: terikat ke satu undangan; formatnya tidak bisa dipakai sebagai sesi admin. */
export function createInvitationToken(invitationId: string): string {
  const secret = getSecret();
  if (!secret) throw new Error("Secret admin belum dikonfigurasi.");
  return `${invitationId}.${sign(secret, `manual:${invitationId}`)}`;
}

/** Mengembalikan id undangan bila tanda tangan sah, selain itu "". */
export function readInvitationToken(token: unknown): string {
  const secret = getSecret();
  const parts = String(token ?? "").split(".");
  if (!secret || parts.length !== 2 || !parts[0]) return "";
  const expected = Buffer.from(sign(secret, `manual:${parts[0]}`));
  const actual = Buffer.from(parts[1]);
  return expected.length === actual.length && timingSafeEqual(expected, actual) ? parts[0] : "";
}

export function hasAdminSecret(): boolean {
  return getSecret().length > 0;
}

/** Format: `waktu.sig` atau, bila ada identitas, `waktu.username(base64url).sig`. */
export function createAdminToken(now: number = Date.now(), username = ""): string {
  const secret = getSecret();
  if (!secret) throw new Error("Secret admin belum dikonfigurasi.");
  const payload = username ? `${now}.${Buffer.from(username).toString("base64url")}` : String(now);
  return `${payload}.${sign(secret, payload)}`;
}

export function verifyAdminToken(token: string, now: number = Date.now()): boolean {
  const secret = getSecret();
  if (!secret || !token) return false;

  const parts = token.split(".");
  if ((parts.length !== 2 && parts.length !== 3) || !/^\d+$/.test(parts[0])) return false;

  const issuedAt = Number(parts[0]);
  if (issuedAt - now > MAX_CLOCK_SKEW_MS) return false;
  if (now - issuedAt > MAX_AGE_MS) return false;

  const actual = Buffer.from(parts.pop() as string);
  const expected = Buffer.from(sign(secret, parts.join(".")));
  if (expected.length !== actual.length) return false;

  return timingSafeEqual(expected, actual);
}

/** Username pemilik sesi yang sah; "" bila tidak sah atau sesi lama tanpa identitas (harus login ulang). */
export function readAdminUser(request: { cookies: { get(name: string): { value: string } | undefined } }): string {
  const token = request.cookies.get(ADMIN_COOKIE_NAME)?.value ?? "";
  const parts = token.split(".");
  return parts.length === 3 && verifyAdminToken(token) ? Buffer.from(parts[1], "base64url").toString() : "";
}

/** Sesi lama tanpa identitas (termasuk yang dibuat sebelum aktivasi) ditolak: admin harus login ulang. */
export function isAdminRequest(request: { cookies: { get(name: string): { value: string } | undefined } }): boolean {
  return readAdminUser(request) !== "";
}
