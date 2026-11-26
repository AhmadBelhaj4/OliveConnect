import type {
  HarvestStatus,
  AlertStatus,
  AlertPriority,
  TourStatus,
  MaturityStatus,
  QualityGrade,
  ResourceStatus,
} from '../../types/contract';

export interface StatusStyle {
  label: string;
  fg: string;
  bg: string;
  dot?: string;
}

export const harvestStatusStyles: Record<HarvestStatus, StatusStyle> = {
  SUBMITTED: { label: 'Soumise', fg: '#3d6fa8', bg: '#dbeafe' },
  APPROVED: { label: 'Approuvée', fg: '#2e7d32', bg: '#d1f0d3' },
  REJECTED: { label: 'Rejetée', fg: '#b33a3a', bg: '#fee2e2' },
  SCHEDULED: { label: 'Planifiée', fg: '#b45309', bg: '#fef3c7' },
  IN_PROGRESS: {
    label: 'En cours',
    fg: '#b07f1f',
    bg: '#f7eccf',
    dot: '#b07f1f',
  },
  COMPLETED: { label: 'Terminée', fg: '#1b5e20', bg: '#d1fae5' },
  CANCELLED: { label: 'Annulée', fg: '#5e6650', bg: '#ecebe3' },
};

export const alertStatusStyles: Record<AlertStatus, StatusStyle> = {
  OPEN: {
    label: 'Ouverte',
    fg: '#b33a3a',
    bg: '#fee2e2',
    dot: '#b33a3a',
  },
  ACKNOWLEDGED: {
    label: 'Prise en charge',
    fg: '#b45309',
    bg: '#fef3c7',
    dot: '#b45309',
  },
  RESOLVED: {
    label: 'Résolue',
    fg: '#2e7d32',
    bg: '#d1f0d3',
    dot: '#2e7d32',
  },
  DISMISSED: { label: 'Écartée', fg: '#5e6650', bg: '#ecebe3' },
};

export const alertPriorityStyles: Record<AlertPriority, StatusStyle> = {
  LOW: { label: 'Basse', fg: '#5e6650', bg: '#ecebe3' },
  MEDIUM: { label: 'Moyenne', fg: '#3d6fa8', bg: '#dbeafe' },
  HIGH: { label: 'Haute', fg: '#b33a3a', bg: '#fee2e2' },
};

export const tourStatusStyles: Record<TourStatus, StatusStyle> = {
  DRAFT: { label: 'Brouillon', fg: '#5e6650', bg: '#ecebe3' },
  PLANNED: { label: 'Planifiée', fg: '#b45309', bg: '#fef3c7' },
  IN_PROGRESS: {
    label: 'En cours',
    fg: '#b07f1f',
    bg: '#f7eccf',
    dot: '#b07f1f',
  },
  COMPLETED: { label: 'Terminée', fg: '#1b5e20', bg: '#d1fae5' },
  CANCELLED: { label: 'Annulée', fg: '#5e6650', bg: '#ecebe3' },
};

export const maturityStyles: Record<
  MaturityStatus,
  { label: string; color: string }
> = {
  UNKNOWN: { label: 'Inconnue', color: '#8b917c' },
  IMMATURE: { label: 'Immature', color: '#a8be72' },
  APPROACHING: { label: 'En maturation', color: '#e0b856' },
  OPTIMAL: { label: 'Optimale', color: '#4a6b2a' },
  OVERRIPE: { label: 'Surmûre', color: '#b33a3a' },
};

export const qualityGradeStyles: Record<QualityGrade, StatusStyle> = {
  A: { label: 'Grade A', fg: '#1b5e20', bg: '#d1fae5' },
  B: { label: 'Grade B', fg: '#b45309', bg: '#fef3c7' },
  C: { label: 'Grade C', fg: '#b33a3a', bg: '#fee2e2' },
};

export const resourceStatusStyles: Record<ResourceStatus, StatusStyle> = {
  AVAILABLE:   { label: 'Disponible',  fg: '#1b5e20', bg: '#d1fae5', dot: '#1b5e20' },
  IN_USE:      { label: 'En tournée',  fg: '#b07f1f', bg: '#f7eccf', dot: '#b07f1f' },
  MAINTENANCE: { label: 'Maintenance', fg: '#b33a3a', bg: '#fee2e2', dot: '#b33a3a' },
};
