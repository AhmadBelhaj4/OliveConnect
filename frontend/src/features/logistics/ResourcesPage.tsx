import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Boxes, CalendarCheck, Package, Plus, Truck, Users, Wrench } from 'lucide-react';
import { ApiClientError, apiFetch } from '../../api/http';
import { GlassCard } from '../../components/GlassCard';
import { StatusBadge } from '../../components/StatusBadge';
import { resourceStatusStyles, tourStatusStyles } from '../_shared/statusStyles';
import { cn } from '../../lib/utils';
import type {
  BinResponse,
  EquipmentResponse,
  EquipmentType,
  PageResponse,
  ResourceAvailabilityResponse,
  TourResponse,
  VehicleResponse,
  WorkerResponse,
} from '../../types/contract';

type ResourceTab = 'ouvriers' | 'vehicules' | 'bennes' | 'materiel' | 'calendrier';

const TABS: { id: ResourceTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'ouvriers', label: 'Ouvriers', icon: Users },
  { id: 'vehicules', label: 'Véhicules', icon: Truck },
  { id: 'bennes', label: 'Bennes', icon: Package },
  { id: 'materiel', label: 'Matériel', icon: Wrench },
  { id: 'calendrier', label: 'Calendrier tournées', icon: CalendarCheck },
];

const EQUIPMENT_LABELS: Record<EquipmentType, string> = {
  NET: 'Filet',
  VIBRATOR: 'Vibrateur',
  OTHER: 'Autre',
};

export function ResourcesPage() {
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState<ResourceTab>('ouvriers');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Date pour disponibilité & calendrier
  const [date, setDate] = useState(new Date(Date.now() + 86400000).toISOString().slice(0, 10));

  // Formulaire ouvrier
  const [workerName, setWorkerName] = useState('');
  const [workerPhone, setWorkerPhone] = useState('');
  const [workerSkills, setWorkerSkills] = useState('');

  // Formulaire véhicule
  const [registration, setRegistration] = useState('');
  const [capacityKg, setCapacityKg] = useState('3000');

  // Formulaire benne
  const [binCode, setBinCode] = useState('');
  const [binCapacityKg, setBinCapacityKg] = useState('500');

  // Formulaire matériel
  const [equipType, setEquipType] = useState<EquipmentType>('NET');
  const [equipLabel, setEquipLabel] = useState('');
  const [equipQty, setEquipQty] = useState('10');

  const workersQuery = useQuery({
    queryKey: ['resources', 'workers'],
    queryFn: () => apiFetch<PageResponse<WorkerResponse>>('/resources/workers'),
  });
  const vehiclesQuery = useQuery({
    queryKey: ['resources', 'vehicles'],
    queryFn: () => apiFetch<PageResponse<VehicleResponse>>('/resources/vehicles'),
  });
  const binsQuery = useQuery({
    queryKey: ['resources', 'bins'],
    queryFn: () => apiFetch<PageResponse<BinResponse>>('/resources/bins'),
  });
  const equipmentQuery = useQuery({
    queryKey: ['resources', 'equipment'],
    queryFn: () => apiFetch<PageResponse<EquipmentResponse>>('/resources/equipment'),
  });
  const availQuery = useQuery({
    queryKey: ['availability', date],
    queryFn: () => apiFetch<ResourceAvailabilityResponse>(`/resources/availability?date=${date}`),
  });
  const calendarToursQuery = useQuery({
    queryKey: ['tours', 'calendar', date],
    queryFn: () => apiFetch<PageResponse<TourResponse>>('/tours?size=50'),
    enabled: activeTab === 'calendrier',
  });

  const addWorker = useMutation({
    mutationFn: () =>
      apiFetch<WorkerResponse>('/resources/workers', {
        method: 'POST',
        body: JSON.stringify({
          fullName: workerName.trim(),
          phone: workerPhone.trim(),
          skills: workerSkills
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setWorkerName('');
      setWorkerPhone('');
      setWorkerSkills('');
      qc.invalidateQueries({ queryKey: ['resources', 'workers'] });
      qc.invalidateQueries({ queryKey: ['availability', date] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.apiError.message : "Erreur ajout ouvrier"),
  });

  const addVehicle = useMutation({
    mutationFn: () =>
      apiFetch<VehicleResponse>('/resources/vehicles', {
        method: 'POST',
        body: JSON.stringify({ type: 'TRACTOR', registration: registration.trim(), capacityKg: Number(capacityKg) }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setRegistration('');
      qc.invalidateQueries({ queryKey: ['resources', 'vehicles'] });
      qc.invalidateQueries({ queryKey: ['availability', date] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.apiError.message : 'Erreur ajout véhicule'),
  });

  const addBin = useMutation({
    mutationFn: () =>
      apiFetch<BinResponse>('/resources/bins', {
        method: 'POST',
        body: JSON.stringify({ code: binCode.trim(), capacityKg: Number(binCapacityKg) }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setBinCode('');
      qc.invalidateQueries({ queryKey: ['resources', 'bins'] });
      qc.invalidateQueries({ queryKey: ['availability', date] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.apiError.message : 'Erreur ajout benne'),
  });

  const addEquipment = useMutation({
    mutationFn: () =>
      apiFetch<EquipmentResponse>('/resources/equipment', {
        method: 'POST',
        body: JSON.stringify({ type: equipType, label: equipLabel.trim(), quantity: Number(equipQty) }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setEquipLabel('');
      qc.invalidateQueries({ queryKey: ['resources', 'equipment'] });
      qc.invalidateQueries({ queryKey: ['availability', date] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.apiError.message : 'Erreur ajout matériel'),
  });

  const toursOnDate =
    calendarToursQuery.data?.content.filter(
      (t) => t.tourDate === date && (t.status === 'PLANNED' || t.status === 'IN_PROGRESS'),
    ) ?? [];

  return (
    <GlassCard className="p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-lg bg-olive-600/15 text-olive-700 grid place-items-center">
            <Boxes className="h-4 w-4" />
          </div>
          <div>
            <h1 className="font-display font-bold text-xl text-olive-900">Gestion des ressources &amp; calendrier</h1>
            <p className="text-xs text-olive-700/75">Ouvriers saisonniers, tracteurs, bennes, matériel et tournées</p>
          </div>
        </div>

        <div className="inline-flex flex-wrap rounded-lg glass-subtle p-0.5 gap-0.5">
          {TABS.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setActiveTab(t.id);
                  setErrorMsg(null);
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 px-3 h-8 text-xs font-medium rounded-md transition-colors cursor-pointer',
                  activeTab === t.id ? 'bg-olive-600 text-cream-50' : 'text-olive-700 hover:bg-olive-900/5',
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {errorMsg && (
        <div className="px-3.5 py-2.5 rounded-lg bg-[#fee2e2] text-[#b33a3a] text-sm font-medium">{errorMsg}</div>
      )}

      {activeTab === 'ouvriers' && (
        <div className="space-y-4">
          <h2 className="font-display font-semibold text-base text-olive-900">
            Ouvriers saisonniers ({workersQuery.data?.totalElements ?? 0})
          </h2>
          <div className="flex flex-wrap gap-2">
            <input
              placeholder="Nom complet (ex. Ali Ben Salah)"
              value={workerName}
              onChange={(e) => setWorkerName(e.target.value)}
              className="flex-1 min-w-44 h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
            />
            <input
              placeholder="Téléphone (+216...)"
              value={workerPhone}
              onChange={(e) => setWorkerPhone(e.target.value)}
              className="w-40 h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
            />
            <input
              placeholder="Compétences (séparées par virgule)"
              value={workerSkills}
              onChange={(e) => setWorkerSkills(e.target.value)}
              className="flex-1 min-w-48 h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
            />
            <button
              type="button"
              onClick={() => addWorker.mutate()}
              disabled={addWorker.isPending || !workerName.trim() || !workerPhone.trim()}
              className="inline-flex items-center gap-1 px-4 h-9 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Ajouter ouvrier
            </button>
          </div>
          <div className="space-y-2">
            {workersQuery.data?.content.map((w) => (
              <div key={w.id} className="p-3 rounded-xl glass-subtle flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-sm text-olive-900">{w.fullName}</span>
                  <span className="text-xs text-olive-700/80 ml-2 tabnum">{w.phone}</span>
                  {w.skills.length > 0 && (
                    <span className="text-xs text-olive-700/80 ml-2">· {w.skills.join(', ')}</span>
                  )}
                </div>
                <StatusBadge style={resourceStatusStyles[w.status]} size="sm" />
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'vehicules' && (
        <div className="space-y-4">
          <h2 className="font-display font-semibold text-base text-olive-900">
            Véhicules ({vehiclesQuery.data?.totalElements ?? 0})
          </h2>
          <div className="flex flex-wrap gap-2">
            <input
              placeholder="Immatriculation (ex. 200 TUN 9999)"
              value={registration}
              onChange={(e) => setRegistration(e.target.value)}
              className="flex-1 min-w-48 h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
            />
            <input
              type="number"
              value={capacityKg}
              onChange={(e) => setCapacityKg(e.target.value)}
              className="w-28 h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 tabnum outline-none"
            />
            <button
              type="button"
              onClick={() => addVehicle.mutate()}
              disabled={addVehicle.isPending || !registration.trim()}
              className="inline-flex items-center gap-1 px-4 h-9 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Ajouter tracteur
            </button>
          </div>
          <div className="space-y-2">
            {vehiclesQuery.data?.content.map((v) => (
              <div key={v.id} className="p-3 rounded-xl glass-subtle flex items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-sm text-olive-900">{v.registration}</span>
                  <span className="text-xs text-olive-700/80 ml-2 tabnum">{v.type} · {v.capacityKg} kg</span>
                </div>
                <StatusBadge style={resourceStatusStyles[v.status]} size="sm" />
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'bennes' && (
        <div className="space-y-4">
          <h2 className="font-display font-semibold text-base text-olive-900">
            Bennes ({binsQuery.data?.totalElements ?? 0})
          </h2>
          <div className="flex flex-wrap gap-2">
            <input
              placeholder="Code benne (ex. BEN-003)"
              value={binCode}
              onChange={(e) => setBinCode(e.target.value)}
              className="flex-1 min-w-48 h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
            />
            <input
              type="number"
              value={binCapacityKg}
              onChange={(e) => setBinCapacityKg(e.target.value)}
              className="w-28 h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 tabnum outline-none"
            />
            <button
              type="button"
              onClick={() => addBin.mutate()}
              disabled={addBin.isPending || !binCode.trim()}
              className="inline-flex items-center gap-1 px-4 h-9 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Ajouter benne
            </button>
          </div>
          <div className="space-y-2">
            {binsQuery.data?.content.map((b) => (
              <div key={b.id} className="p-3 rounded-xl glass-subtle flex items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-sm text-olive-900">{b.code}</span>
                  <span className="text-xs text-olive-700/80 ml-2 tabnum">{b.capacityKg} kg</span>
                </div>
                <StatusBadge style={resourceStatusStyles[b.status]} size="sm" />
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'materiel' && (
        <div className="space-y-4">
          <h2 className="font-display font-semibold text-base text-olive-900">
            Matériel de récolte ({equipmentQuery.data?.totalElements ?? 0})
          </h2>
          <div className="flex flex-wrap gap-2">
            <select
              value={equipType}
              onChange={(e) => setEquipType(e.target.value as EquipmentType)}
              className="h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
            >
              <option value="NET">Filet</option>
              <option value="VIBRATOR">Vibrateur</option>
              <option value="OTHER">Autre</option>
            </select>
            <input
              placeholder="Désignation (ex. Filets 10x10m)"
              value={equipLabel}
              onChange={(e) => setEquipLabel(e.target.value)}
              className="flex-1 min-w-48 h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
            />
            <input
              type="number"
              min={1}
              value={equipQty}
              onChange={(e) => setEquipQty(e.target.value)}
              className="w-24 h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 tabnum outline-none"
            />
            <button
              type="button"
              onClick={() => addEquipment.mutate()}
              disabled={addEquipment.isPending || !equipLabel.trim()}
              className="inline-flex items-center gap-1 px-4 h-9 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Ajouter matériel
            </button>
          </div>
          <div className="space-y-2">
            {equipmentQuery.data?.content.map((eq) => (
              <div key={eq.id} className="p-3 rounded-xl glass-subtle flex items-center justify-between gap-2">
                <div>
                  <span className="px-2 py-0.5 rounded-md bg-olive-600/15 text-olive-900 text-[11px] font-semibold mr-2">
                    {EQUIPMENT_LABELS[eq.type]}
                  </span>
                  <span className="font-semibold text-sm text-olive-900">{eq.label}</span>
                  <span className="text-xs text-olive-700/80 ml-2 tabnum">Qté : {eq.quantity}</span>
                </div>
                <StatusBadge style={resourceStatusStyles[eq.status]} size="sm" />
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'calendrier' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display font-semibold text-base text-olive-900">
              Disponibilité &amp; calendrier des tournées
            </h2>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="h-9 px-3 rounded-lg glass-strong text-xs text-olive-900"
            />
          </div>

          {availQuery.data && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'Ouvriers libres', value: availQuery.data.workers.length },
                { label: 'Véhicules libres', value: availQuery.data.vehicles.length },
                { label: 'Bennes libres', value: availQuery.data.bins.length },
                { label: 'Matériel dispo', value: availQuery.data.equipment.length },
              ].map((kpi) => (
                <GlassCard key={kpi.label} variant="subtle" className="p-3.5">
                  <div className="text-xs text-olive-700/75">{kpi.label}</div>
                  <div className="font-display font-bold text-2xl text-olive-900 tabnum mt-0.5">{kpi.value}</div>
                </GlassCard>
              ))}
            </div>
          )}

          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-olive-800">
              Tournées planifiées / en cours le {date} ({toursOnDate.length})
            </h3>
            {calendarToursQuery.isLoading && <p className="text-xs text-olive-700/70">Chargement des tournées…</p>}
            {!calendarToursQuery.isLoading && toursOnDate.length === 0 && (
              <p className="text-xs text-olive-700/70">Aucune tournée planifiée ou en cours à cette date.</p>
            )}
            {toursOnDate.map((t) => (
              <div key={t.id} className="p-3 rounded-xl glass-subtle flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-sm text-olive-900 tabnum">{t.tourDate}</span>
                  <span className="text-xs text-olive-700/80 ml-2 tabnum">
                    {t.stops.length} arrêt(s) · {t.vehicleIds.length} véhicule(s) · {t.workerIds.length} ouvrier(s) · {t.binIds.length} benne(s)
                  </span>
                </div>
                <StatusBadge style={tourStatusStyles[t.status]} size="sm" />
              </div>
            ))}
          </div>
        </div>
      )}
    </GlassCard>
  );
}
