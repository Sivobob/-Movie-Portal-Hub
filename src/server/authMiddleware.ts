import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { adminAuth, adminDb } from './firebaseAdmin.ts';

export const AUTHORIZED_ADMIN_EMAILS = [
  'riteshdahiyajaat00@gmail.com',
  'adityaantil260@gmail.com',
  'amandabasladpuriya@gmail.com',
  'movieboxproapk007711@gmail.com',
  'movieboxproapp0011@gmail.com',
];

export interface AuthRequest extends Request {
  user?: any;
}

const ADMIN_SESSION_PREFIX = 'admin_sess_';
const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function getAdminSigningSecret(): string | null {
  const configuredPasscode = (process.env.ADMIN_PASSCODE || '').trim();
  const configuredSecret = (process.env.ADMIN_SESSION_SECRET || '').trim();
  if (!configuredPasscode && !configuredSecret) {
    return null;
  }
  return configuredSecret || crypto.createHash('sha256').update(`mp_admin_hmac_${configuredPasscode}`).digest('hex');
}

export function isAdminPasscodeConfigured(): boolean {
  return Boolean((process.env.ADMIN_PASSCODE || '').trim());
}

export function verifyAdminPasscode(candidate: string): boolean {
  const expected = (process.env.ADMIN_PASSCODE || '').trim();
  const submitted = String(candidate || '').trim();
  if (!expected || !submitted) {
    return false;
  }
  const expectedDigest = crypto.createHash('sha256').update(expected).digest();
  const submittedDigest = crypto.createHash('sha256').update(submitted).digest();
  return crypto.timingSafeEqual(expectedDigest, submittedDigest);
}

export function createAdminSessionToken(): string {
  const secret = getAdminSigningSecret();
  if (!secret) {
    throw new Error('Admin session signing secret not configured');
  }
  const payload = {
    role: 'admin',
    iat: Date.now(),
    exp: Date.now() + ADMIN_SESSION_TTL_MS,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
  return `${ADMIN_SESSION_PREFIX}${payloadB64}.${sigB64}`;
}

export function verifyAdminSessionToken(token: string): { uid: string; email: string; admin: true } | null {
  const secret = getAdminSigningSecret();
  if (!secret || !token.startsWith(ADMIN_SESSION_PREFIX)) {
    return null;
  }
  const raw = token.slice(ADMIN_SESSION_PREFIX.length);
  const dotIdx = raw.indexOf('.');
  if (dotIdx <= 0) return null;

  const payloadB64 = raw.slice(0, dotIdx);
  const sigB64 = raw.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64) return null;

  const expectedSigB64 = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
  const sigBuf = Buffer.from(sigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSigB64, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!parsed || parsed.role !== 'admin' || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return {
      uid: `admin-session-${String(parsed.jti || 'active')}`,
      email: AUTHORIZED_ADMIN_EMAILS[0],
      admin: true,
    };
  } catch {
    return null;
  }
}

/**
 * Middleware to verify Firebase ID Token or HMAC-signed server admin session token.
 */
export async function requireAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required. No token provided.' });
  }

  const idToken = authHeader.split('Bearer ')[1]?.trim();
  if (!idToken) {
    return res.status(401).json({ error: 'Authentication required. Empty token provided.' });
  }

  try {
    if (idToken.startsWith(ADMIN_SESSION_PREFIX)) {
      const sessionUser = verifyAdminSessionToken(idToken);
      if (!sessionUser) {
        return res.status(401).json({ error: 'Admin session expired or invalid. Please unlock again.' });
      }
      req.user = sessionUser;
      return next();
    }

    const decodedToken = await adminAuth.verifyIdToken(idToken);
    const email = decodedToken.email?.toLowerCase().trim();
    const isAllowlistedEmail = Boolean(
      email &&
        AUTHORIZED_ADMIN_EMAILS.includes(email) &&
        (decodedToken.email_verified === true || decodedToken.admin === true)
    );

    let hasAdminDoc = false;
    if (!isAllowlistedEmail && !decodedToken.admin && decodedToken.uid) {
      try {
        const adminDocSnap = await adminDb.collection('admins').doc(decodedToken.uid).get();
        hasAdminDoc = adminDocSnap.exists;
      } catch {}
    }

    if (!isAllowlistedEmail && !decodedToken.admin && !hasAdminDoc) {
      console.warn(`[requireAdmin] Access denied for email: ${decodedToken.email || decodedToken.uid}`);
      return res.status(403).json({
        error: 'Access denied. You are not an authorized administrator.',
        email: decodedToken.email,
      });
    }

    req.user = decodedToken;
    return next();
  } catch (error: any) {
    console.error('[requireAdmin] Error verifying token:', error?.message || error);
    if (error?.code === 'auth/id-token-expired') {
      return res.status(401).json({ error: 'Authentication expired. Please sign in again.' });
    }
    return res.status(401).json({ error: 'Invalid authentication token.' });
  }
}
