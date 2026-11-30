import { z } from 'zod';

const PLATE_REGEX = /^(\d{1,3})\s*TUN\s*(\d{1,4})$/i;
const NAME_REGEX = /^[\p{L}\p{N}\s'-]{2,100}$/u;
const PHONE_REGEX = /^(\+216)?([2-9]\d{7})$/;
const BIN_CODE_REGEX = /^BIN-(\d{1,4})$/i;

export const WORKER_SKILLS = [
  { value: 'PICKING', label: 'PICKING (Cueillette)' },
  { value: 'PRUNING', label: 'PRUNING (Taille)' },
  { value: 'TRACTOR', label: 'TRACTOR (Conduite tracteur)' },
];

export function normalizeRegistration(raw: string): string {
  const m = raw.trim().match(PLATE_REGEX);
  return m ? `${m[1]} TUN ${m[2]}` : raw.trim().toUpperCase();
}

export function normalizePhone(raw: string): string {
  const compact = raw.replace(/[\s.-]/g, '');
  const m = compact.match(PHONE_REGEX);
  if (!m) return raw.trim();
  const d = m[2];
  return `+216 ${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5, 8)}`;
}

export function normalizeBinCode(raw: string): string {
  const m = raw.trim().match(BIN_CODE_REGEX);
  return m ? `BIN-${m[1]}` : raw.trim().toUpperCase();
}

export const vehicleSchema = z.object({
  type: z.enum(['TRACTOR', 'TRUCK']),
  registration: z
    .string()
    .trim()
    .refine((v) => PLATE_REGEX.test(v), 'Format attendu : 123 TUN 4567'),
  capacityKg: z.coerce
    .number()
    .int('Nombre entier requis')
    .min(100, 'Min 100 kg')
    .max(30000, 'Max 30 000 kg'),
});

export const workerSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Min 2 caractères')
    .max(100, 'Max 100 caractères')
    .refine((v) => NAME_REGEX.test(v), 'Caractères autorisés : lettres, chiffres, espaces, \' et -'),
  phone: z
    .string()
    .trim()
    .refine((v) => PHONE_REGEX.test(v.replace(/[\s.-]/g, '')), 'Numéro tunisien invalide (ex. +216 98 123 456)'),
  skills: z.array(z.string()).min(1, 'Au moins 1 compétence').max(10, 'Max 10 compétences'),
});

export const binSchema = z.object({
  code: z
    .string()
    .trim()
    .refine((v) => BIN_CODE_REGEX.test(v), 'Format attendu : BIN-001 (1 à 4 chiffres)'),
  capacityKg: z.coerce
    .number()
    .int('Nombre entier requis')
    .min(50, 'Min 50 kg')
    .max(2000, 'Max 2 000 kg'),
});

export type VehicleFormValues = z.infer<typeof vehicleSchema>;
export type WorkerFormValues = z.infer<typeof workerSchema>;
export type BinFormValues = z.infer<typeof binSchema>;
