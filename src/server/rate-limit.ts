import { createHmac } from 'node:crypto';
import { AppError } from '@/lib/errors';
import { appSecret } from './authcore';
import { withSystem } from './db';

/** Limits per bucket: at most `max` accepted requests per key in a rolling window. Staff paths are never limited. */
export const RATE_LIMITS = {
  enquiryIp: { max: 10, windowSec: 3600 },      // public enquiry form, per client IP
  otpIp: { max: 20, windowSec: 3600 },          // OTP requests, per client IP (the per-phone limit lives in authcore)
  leadPhone: { max: 5, windowSec: 86_400 },     // public enquiries for one phone number per day
  leadCustomer: { max: 10, windowSec: 86_400 }, // leads / lift-shop projects a signed-in customer creates per day
} as const;
export type RateBucket = keyof typeof RATE_LIMITS;

/**
 * Records one request and refuses it with RATE_LIMITED when the key is over its limit. Runs in its own
 * transaction so the hit counts even if the request then fails; an advisory lock serialises parallel
 * requests for the same key. A missing key (e.g. no client IP behind a misconfigured proxy) is not limited.
 */
export async function enforceRateLimit(bucket: RateBucket, key: string | null | undefined): Promise<void> {
  if (!key) return;
  const { max, windowSec } = RATE_LIMITS[bucket];
  const keyHash = createHmac('sha256', appSecret()).update(`${bucket}:${key}`).digest('hex');
  const allowed = await withSystem(async (tx) => {
    await tx.query('select pg_advisory_xact_lock(hashtext($1))', [`${bucket}:${keyHash}`]);
    const { n } = await tx.one<{ n: number }>(
      'select count(*) as n from rate_limit_hits where bucket = $1 and key_hash = $2 and created_at > now() - make_interval(secs => $3)', [bucket, keyHash, windowSec]);
    if (n >= max) return false;
    await tx.exec('insert into rate_limit_hits (bucket, key_hash) values ($1, $2)', [bucket, keyHash]);
    return true;
  });
  if (!allowed) throw new AppError('RATE_LIMITED');
}

/** Housekeeping: drops hits older than the longest window. */
export async function pruneRateLimits(): Promise<number> {
  return withSystem(async (tx) => (await tx.query('delete from rate_limit_hits where created_at < now() - interval \'2 days\' returning 1')).length);
}
