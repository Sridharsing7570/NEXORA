import { z } from 'zod';
import 'dotenv/config';

const csv = z
  .string()
  .optional()
  .transform((value) =>
    (value ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );

/** "true"/"false" (also 1/0, yes/no) from an environment variable. */
const booleanString = z
  .enum(['true', 'false', '1', '0', 'yes', 'no'])
  .transform((value) => ['true', '1', 'yes'].includes(value));

const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  DATABASE_URL: z.string().min(1),

  /** HMAC key for access tokens. Generate with: node -e "console.log(crypto.randomBytes(48).toString('base64url'))" */
  JWT_ACCESS_SECRET: z
    .string()
    .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 60),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),

  /** HMAC key for one-time codes, so a database leak does not reveal live codes. */
  CODE_HASH_SECRET: z
    .string()
    .min(32, 'CODE_HASH_SECRET must be at least 32 characters'),

  /** OAuth client IDs whose Google ID tokens are accepted (iOS, Android, web). */
  GOOGLE_CLIENT_IDS: csv,

  /**
   * How email is delivered. `log` writes codes to the server log (development only);
   * `smtp` sends real email through the SMTP_* settings below.
   */
  MAIL_TRANSPORT: z.enum(['log', 'smtp']).default('log'),
  /** Sender shown to recipients, e.g. `Nexora <no-reply@yourdomain.com>`. Required for smtp. */
  MAIL_FROM: z.string().trim().min(1).optional(),
  SMTP_HOST: z.string().trim().min(1).optional(),
  /** 587 (STARTTLS) is the usual choice; 465 needs SMTP_SECURE=true. */
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  /** true = TLS from the first byte (port 465). false = upgrade with STARTTLS (port 587). */
  SMTP_SECURE: booleanString.default(false),
  SMTP_USER: z.string().trim().min(1).optional(),
  SMTP_PASS: z.string().min(1).optional(),

  /** How SMS codes are delivered. Only `log` exists until an SMS provider is chosen. */
  SMS_TRANSPORT: z.enum(['log']).default('log'),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `  - ${issue.path.join('.')}: ${issue.message}`,
    );
    throw new Error(
      `Invalid environment configuration:\n${problems.join('\n')}`,
    );
  }

  const env = result.data;
  if (env.MAIL_TRANSPORT === 'smtp') {
    const missing: string[] = [];
    if (!env.SMTP_HOST) missing.push('SMTP_HOST');
    if (!env.MAIL_FROM) missing.push('MAIL_FROM');
    // Credentials come as a pair: a user without a password (or the reverse) is a typo, not "no auth".
    if (env.SMTP_USER && !env.SMTP_PASS) missing.push('SMTP_PASS');
    if (env.SMTP_PASS && !env.SMTP_USER) missing.push('SMTP_USER');
    if (missing.length > 0) {
      throw new Error(
        `MAIL_TRANSPORT=smtp needs these settings: ${missing.join(', ')}`,
      );
    }
  }
  if (
    env.NODE_ENV === 'production' &&
    (env.MAIL_TRANSPORT === 'log' || env.SMS_TRANSPORT === 'log')
  ) {
    throw new Error(
      'MAIL_TRANSPORT/SMS_TRANSPORT "log" would leak sign-in codes into logs in production.',
    );
  }
  return env;
}

/** Injection token for the validated environment. */
export const ENV = Symbol('ENV');
