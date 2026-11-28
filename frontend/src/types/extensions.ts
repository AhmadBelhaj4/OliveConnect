// Additive frontend types mirroring new backend endpoints (not part of frozen contract.ts v1)
import type { GeoPoint, ResourceStatus, StopStatus, TourStatus, VehicleType } from './contract';

export interface TourLeaderSummary {
  id: string;
  fullName: string | null;
  phone: string | null;
}

export interface TourVehicleSummary {
  id: string;
  type: VehicleType | null;
  registration: string;
  capacityKg: number;
  status: ResourceStatus | null;
}

export interface TourWorkerSummary {
  id: string;
  fullName: string;
  phone: string | null;
  skills: string[];
  status: ResourceStatus | null;
}

export interface TourBinSummary {
  id: string;
  code: string;
  capacityKg: number;
  status: ResourceStatus | null;
}

export interface TourStopDetailsResponse {
  stopId: string;
  sequence: number;
  harvestRequestId: string;
  orchardId: string;
  orchardName: string;
  farmerId: string | null;
  farmerName: string;
  farmerPhone: string | null;
  location: GeoPoint | null;
  plannedQuantityKg: number;
  actualQuantityKg: number | null;
  status: StopStatus;
  note: string | null;
}

export interface TourTotalsResponse {
  plannedKg: number;
  actualKg: number;
  vehicleCapacityKg: number;
  binCapacityKg: number;
}

export interface TourDetailsResponse {
  id: string;
  tourDate: string;
  status: TourStatus;
  startedAt: string | null;
  completedAt: string | null;
  teamLeader: TourLeaderSummary | null;
  vehicles: TourVehicleSummary[];
  workers: TourWorkerSummary[];
  bins: TourBinSummary[];
  stops: TourStopDetailsResponse[];
  totals: TourTotalsResponse;
}

export interface LeaderAvailabilityResponse {
  leaderId: string;
  fullName: string;
  phone: string | null;
  busy: boolean;
  tourId: string | null;
  tourStatus: TourStatus | null;
}
