import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

type VaultEvent = Parameters<typeof getCookie>[0];

export const AUTH_COOKIE_NAME = "ecg_racer_unlocked";
export const FIXED_PIN_LENGTH = 6;
const DEFAULT_DEV_PIN = "676767";
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

let cachedEnvFileValues: Record<string, string> | null = null;

function parseDotEnvFile(filePath: string): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    if (!fs.existsSync(filePath)) return out;
    const raw = fs.readFileSync(filePath, "utf-8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      out[key] = val;
    }
  } catch {
    // Ignore unreadable .env files
  }
  return out;
}

function readEnvFallback(key: string): string | undefined {
  const direct = process.env[key];
  if (typeof direct === "string" && direct.trim().length > 0) {
    return direct.trim();
  }

  // Fallback for local `pnpm dev` inside frontend/ reading parent ../.env
  if (!cachedEnvFileValues) {
    const parentEnv = parseDotEnvFile(
      path.resolve(process.cwd(), "..", ".env"),
    );
    const localEnv = parseDotEnvFile(path.resolve(process.cwd(), ".env"));
    cachedEnvFileValues = { ...parentEnv, ...localEnv };
  }
  const val = cachedEnvFileValues[key];
  return typeof val === "string" && val.trim().length > 0
    ? val.trim()
    : undefined;
}

export function getConfiguredPassword(): string {
  return readEnvFallback("ACCESS_PASSWORD") || DEFAULT_DEV_PIN;
}

function getSigningSecret(): string {
  return (
    readEnvFallback("COOKIE_SECRET") ||
    `ecg-racer-vault:${getConfiguredPassword()}`
  );
}

function computeExpectedToken(): string {
  const password = getConfiguredPassword();
  const secret = getSigningSecret();
  const hmac = crypto
    .createHmac("sha256", secret)
    .update(`unlocked:${password}`)
    .digest("hex");
  return `v1.${hmac}`;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf-8");
  const bufB = Buffer.from(b, "utf-8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyAccessPassword(candidate: string): boolean {
  const expected = getConfiguredPassword();
  return safeEqual(candidate.trim(), expected);
}

export function isValidAuthToken(token: string | undefined | null): boolean {
  if (!token || typeof token !== "string") return false;
  return safeEqual(token.trim(), computeExpectedToken());
}

export function parseCookieHeader(
  cookieHeader: string | null | undefined,
  name: string,
): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return null;
}

export function isRequestUnlocked(event: VaultEvent): boolean {
  const token = getCookie(event, AUTH_COOKIE_NAME);
  return isValidAuthToken(token);
}

export function isCookieHeaderUnlocked(
  cookieHeader: string | null | undefined,
): boolean {
  const token = parseCookieHeader(cookieHeader, AUTH_COOKIE_NAME);
  return isValidAuthToken(token);
}

export function grantAuthCookie(event: VaultEvent): void {
  const token = computeExpectedToken();
  setCookie(event, AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: COOKIE_MAX_AGE_SECONDS,
  });
}

export function clearAuthCookie(event: VaultEvent): void {
  deleteCookie(event, AUTH_COOKIE_NAME, {
    path: "/",
  });
}
