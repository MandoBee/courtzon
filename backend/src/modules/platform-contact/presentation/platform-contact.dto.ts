import { z } from 'zod';

function normalizeText(value: unknown): unknown {
  if (value === undefined || value === null) return '';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return value.trim();
  return value;
}

function normalizeEmail(value: unknown): unknown {
  if (typeof value === 'string') return value.trim();
  return value;
}

export function isSafeMapUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (!parsed.hostname) return false;
    if (parsed.username || parsed.password) return false;
    return true;
  } catch {
    return false;
  }
}

const optionalString = (max: number, label: string) =>
  z.preprocess(
    normalizeText,
    z.string().max(max, `${label} must be at most ${max} characters`),
  );

const coordinate = (min: number, max: number, label: string) =>
  z.preprocess(
    normalizeText,
    z
      .string()
      .max(32, `${label} must be at most 32 characters`)
      .refine((value) => {
        if (value === '') return true;
        if (!/^-?\d{1,3}(?:\.\d+)?$/.test(value)) return false;
        const numeric = Number(value);
        return Number.isFinite(numeric) && numeric >= min && numeric <= max;
      }, `${label} must be a number between ${min} and ${max}`),
  );

export const UpdatePlatformContactSchema = z
  .object({
    supportEmail: z.preprocess(
      normalizeEmail,
      z
        .string()
        .min(1, 'Support email is required')
        .max(254, 'Support email must be at most 254 characters')
        .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid support email address'),
    ),
    supportPhone: z.preprocess(
      normalizeText,
      z
        .string()
        .max(40, 'Phone number must be at most 40 characters')
        .refine(
          (value) =>
            value === '' ||
            (/^\+?[\d(][\d()\-.\s]{4,39}$/.test(value) &&
              (value.match(/\d/g)?.length ?? 0) >= 5),
          'Enter a valid phone number (5-40 digits, spaces, +, -, parentheses, or dots)',
        ),
    ),
    address: optionalString(500, 'Physical address'),
    latitude: coordinate(-90, 90, 'Latitude'),
    longitude: coordinate(-180, 180, 'Longitude'),
    mapUrl: z.preprocess(
      normalizeText,
      z
        .string()
        .max(2048, 'Map URL must be at most 2048 characters')
        .refine(
          (value) => value === '' || isSafeMapUrl(value),
          'Map URL must be a valid http(s) URL',
        ),
    ),
  })
  .strict();

export type UpdatePlatformContactInput = z.infer<typeof UpdatePlatformContactSchema>;
