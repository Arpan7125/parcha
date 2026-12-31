import { z } from 'zod';

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  DEMO_MODE: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  DATABASE_URL: z.string().optional(),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
}).refine((env) => env.DEMO_MODE || env.DATABASE_URL, { message: 'Set DATABASE_URL, or DEMO_MODE=true to run without a database.' });

export function readConfig(env = process.env) {
  const result = schema.safeParse(env);
  if (!result.success) throw new Error(`Settings are wrong. ${z.prettifyError(result.error)}`);
  return result.data;
}
