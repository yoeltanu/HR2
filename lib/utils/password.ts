// Server only. Hash password admin (scrypt bawaan Node). Format sama dengan scripts/hr2_export_to_sql.py.
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const N = 16384;
const R = 8;
const P = 1;
const LENGTH = 64;

export const BLOCKED_PASSWORDS = ["admin123", "admin", "password"];

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, LENGTH, { N, r: R, p: P });
  return ["scrypt", N, R, P, salt.toString("base64"), hash.toString("base64")].join("$");
}

export function verifyPassword(password: string, stored: string): boolean {
  const [kind, n, r, p, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  if (expected.length !== LENGTH) return false;
  const actual = scryptSync(password, Buffer.from(salt, "base64"), LENGTH, { N: Number(n), r: Number(r), p: Number(p) });
  return timingSafeEqual(actual, expected);
}
