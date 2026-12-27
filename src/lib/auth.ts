import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { resolve } from 'path';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { eq, lte } from 'drizzle-orm';
import { db } from '../db';
import { authSessions } from '../db/schema';

const SESSION_COOKIE = 'armory_session';
const DEFAULT_PASSWORD = 'changeme';
const SESSION_MAX_AGE_S = 60 * 60 * 24 * 30;

// Random per install and persisted alongside the DB — never hardcoded, never committed.
// Keys the session hashes below; it is never sent to a client.
function loadOrCreateSessionSecret(): string {
  const dbPath = process.env.DB_PATH ?? resolve(process.cwd(), 'data/armory.db');
  const dataDir = resolve(dbPath, '..');
  mkdirSync(dataDir, { recursive: true });

  const secretPath = resolve(dataDir, 'session-secret');
  if (existsSync(secretPath)) {
    const existing = readFileSync(secretPath, 'utf-8').trim();
    if (existing) return existing;
  }
  const secret = randomBytes(32).toString('hex');
  writeFileSync(secretPath, secret, { mode: 0o600 });
  return secret;
}

const SESSION_SECRET = loadOrCreateSessionSecret();

// `||` rather than `??`: a blank ARMORY_PASSWORD must not mean "no password".
function currentPassword(): string {
  return process.env.ARMORY_PASSWORD || DEFAULT_PASSWORD;
}

// The password is part of the hash, so changing it invalidates every existing session.
function hashToken(token: string): string {
  return createHmac('sha256', SESSION_SECRET).update(`${token}\0${currentPassword()}`).digest('hex');
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    // Compare against itself to avoid a length-based timing short-circuit.
    timingSafeEqual(bufA, bufA);
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

export function checkPassword(input: string): boolean {
  return timingSafeStringEqual(input, currentPassword());
}

function readSessionToken(request: Request): string | null {
  const cookie = request.headers.get('cookie') ?? '';
  const match = cookie.split(';').find(c => c.trim().startsWith(`${SESSION_COOKIE}=`));
  return match?.split('=')[1]?.trim() || null;
}

export function createSession(): string {
  const now = Date.now();
  db.delete(authSessions).where(lte(authSessions.expiresAt, now)).run();

  const token = randomBytes(32).toString('hex');
  db.insert(authSessions).values({ tokenHash: hashToken(token), expiresAt: now + SESSION_MAX_AGE_S * 1000 }).run();
  return token;
}

export function destroySession(request: Request): void {
  const token = readSessionToken(request);
  if (token) db.delete(authSessions).where(eq(authSessions.tokenHash, hashToken(token))).run();
}

export function isAuthenticated(request: Request): boolean {
  const token = readSessionToken(request);
  if (!token) return false;
  const session = db.select().from(authSessions).where(eq(authSessions.tokenHash, hashToken(token))).get();
  return session !== undefined && session.expiresAt > Date.now();
}

export function isUsingDefaultPassword(): boolean {
  return currentPassword() === DEFAULT_PASSWORD;
}

export function makeSessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_MAX_AGE_S}`;
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;
}
