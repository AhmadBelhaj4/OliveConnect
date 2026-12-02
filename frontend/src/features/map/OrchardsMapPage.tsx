import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import L from 'leaflet';
import { MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import MarkerClusterGroup from 'react-leaflet-cluster';
import 'leaflet/dist/leaflet.css';
import 'react-leaflet-cluster/lib/assets/MarkerCluster.css';
import 'react-leaflet-cluster/lib/assets/MarkerCluster.Default.css';
import { ArrowLeft, Filter, Map as MapIcon, RotateCcw } from 'lucide-react';
import { apiFetch } from '../../api/http';
import { GlassCard } from '../../components/GlassCard';
import { harvestStatusStyles, maturityStyles } from '../_shared/statusStyles';
import type { HarvestStatus, MaturityStatus, OrchardMapFeatureCollection } from '../../types/contract';

const SFAX_CENTER: [number, number] = [34.73, 10.76];
const SFAX_ZOOM = 11;
const DEFAULT_BBOX = '10.50,34.50,11.05,35.00';

const markerIcons: Record<string, L.DivIcon> = {};
function getMarkerIcon(color: string) {
  if (!markerIcons[color]) {
    markerIcons[color] = L.divIcon({
      className: 'custom-orchard-marker',
      html: `<div style="background-color: ${color}; width: 16px; height: 16px; border-radius: 50%; border: 2px solid white; box-shadow: 0 2px 6px rgba(0,0,0,0.42);"></div>`,
      iconSize: [16, 16],
      iconAnchor: [8, 8],
    });
  }
  return markerIcons[color];
}

function createClusterIcon(cluster: { getChildCount: () => number }) {
  const count = cluster.getChildCount();
  const size = count < 10 ? 36 : count < 50 ? 44 : 52;
  const bg =
    count < 10
      ? 'rgba(85, 107, 47, 0.90)'
      : count < 50
        ? 'rgba(65, 86, 33, 0.92)'
        : 'rgba(46, 64, 22, 0.95)';
  return L.divIcon({
    className: 'olive-cluster-icon',
    html: `<div style="
      width: ${size}px;
      height: ${size}px;
      border-radius: 9999px;
      background: ${bg};
      border: 2.5px solid rgba(255, 255, 255, 0.9);
      outline: 4px solid rgba(85, 107, 47, 0.22);
      color: #ffffff;
      font-weight: 700;
      font-size: ${count < 10 ? 13 : 14}px;
      font-variant-numeric: tabular-nums;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.28);
    ">${count}</div>`,
    iconSize: L.point(size, size, true),
    iconAnchor: [size / 2, size / 2],
  });
}

const highlightIcon = L.divIcon({
  className: 'highlight-orchard-marker',
  html: `<div style="position:relative;width:28px;height:28px;display:grid;place-items:center;">
    <span style="position:absolute;inset:0;border-radius:9999px;background:rgba(179,58,58,0.28);border:2px solid #b33a3a;animation:ping 1.5s cubic-bezier(0,0,0.2,1) infinite;"></span>
    <span style="width:14px;height:14px;border-radius:9999px;background:#b33a3a;border:2px solid white;box-shadow:0 2px 8px rgba(0,0,0,0.45);"></span>
  </div>`,
  iconSize: [28, 28],
  iconAnchor: [14, 14],
});

function clamp(val: number, min: number, max: number) {
  return Math.max(min, Math.min(max, val));
}

function BboxWatcher({ onChange }: { onChange: (bbox: string) => void }) {
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  useMapEvents({
    moveend: (e) => {
      const b = e.target.getBounds();
      const west = clamp(b.getWest(), -179.9, 179.8);
      const south = clamp(b.getSouth(), -89.9, 89.8);
      const east = clamp(b.getEast(), west + 0.001, 179.9);
      const north = clamp(b.getNorth(), south + 0.001, 89.9);
      const next = `${west.toFixed(4)},${south.toFixed(4)},${east.toFixed(4)},${north.toFixed(4)}`;

      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        onChange(next);
      }, 300);
    },
  });
  return null;
}

function FlyToTarget({ lat, lon, zoom }: { lat: number; lon: number; zoom: number }) {
  const map = useMap();
  useEffect(() => {
    map.flyTo([lat, lon], zoom, { animate: true });
  }, [map, lat, lon, zoom]);
  return null;
}

function RecenterControl({ onReset }: { onReset: () => void }) {
  const map = useMap();
  return (
    <button
      type="button"
      onClick={() => {
        map.setView(SFAX_CENTER, SFAX_ZOOM, { animate: true });
        onReset();
      }}
      className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg glass-strong text-xs font-semibold text-olive-900 hover:bg-white/90 transition-colors cursor-pointer"
    >
      <RotateCcw className="h-3.5 w-3.5 text-olive-700" />
      Recentrer Sfax
    </button>
  );
}

export function OrchardsMapPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const deepTarget = useMemo(() => {
    const rawLat = searchParams.get('lat');
    const rawLon = searchParams.get('lon');
    if (rawLat === null || rawLon === null) return null;
    const lat = Number(rawLat);
    const lon = Number(rawLon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return null;
    }
    const rawZoom = Number(searchParams.get('zoom') ?? '17');
    const zoom = Number.isFinite(rawZoom) ? clamp(Math.round(rawZoom), 6, 18) : 17;
    return {
      lat,
      lon,
      zoom,
      orchardId: searchParams.get('orchard') ?? '',
      label: searchParams.get('label') ?? 'Verger ciblé',
    };
  }, [searchParams]);

  const [bbox, setBbox] = useState(DEFAULT_BBOX);
  const [maturity, setMaturity] = useState<MaturityStatus | ''>('');
  const [variety, setVariety] = useState('');
  const [harvestStatus, setHarvestStatus] = useState<HarvestStatus | ''>('');
  const [mapInstanceKey, setMapInstanceKey] = useState(0);
  const highlightMarkerRef = useRef<L.Marker>(null);

  useEffect(() => {
    if (deepTarget && highlightMarkerRef.current) {
      highlightMarkerRef.current.openPopup();
    }
  }, [deepTarget]);

  const params = new URLSearchParams({ bbox });
  if (maturity) params.set('maturity', maturity);
  if (variety) params.set('variety', variety);
  if (harvestStatus) params.set('harvestStatus', harvestStatus);

  const { data, isFetching, isError } = useQuery({
    queryKey: ['orchards-map', bbox, maturity, variety, harvestStatus],
    queryFn: () => apiFetch<OrchardMapFeatureCollection>(`/orchards/map?${params.toString()}`),
    placeholderData: keepPreviousData,
  });

  return (
    <GlassCard className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {deepTarget && (
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg glass-strong text-xs font-semibold text-olive-900 hover:bg-white/90 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Retour
            </button>
          )}
          <div className="h-9 w-9 rounded-lg bg-olive-600/15 text-olive-700 grid place-items-center">
            <MapIcon className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-display font-bold text-xl text-olive-900">Carte des vergers — Sfax</h1>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-olive-600/15 text-olive-900 tabnum">
                {data?.features.length ?? 0} verger(s)
              </span>
              {isFetching && (
                <span className="text-[11px] text-olive-700/80 animate-pulse">Actualisation…</span>
              )}
            </div>
            <p className="text-xs text-olive-700/75 tabnum">Zone visible : {bbox}</p>
          </div>
        </div>

        {/* Légende */}
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(maturityStyles) as MaturityStatus[]).map((m) => (
            <span
              key={m}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium glass-subtle text-olive-900"
            >
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: maturityStyles[m].color }} />
              {maturityStyles[m].label}
            </span>
          ))}
        </div>
      </div>

      {/* Barre de filtres */}
      <div className="flex flex-wrap items-center gap-2.5 p-3 rounded-xl glass-subtle">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-olive-800 mr-1">
          <Filter className="h-3.5 w-3.5" />
          Filtres :
        </div>
        <select
          aria-label="Filtrer par maturité"
          value={maturity}
          onChange={(e) => setMaturity(e.target.value as MaturityStatus | '')}
          className="h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900 outline-none"
        >
          <option value="">Toutes maturités</option>
          {(Object.keys(maturityStyles) as MaturityStatus[]).map((m) => (
            <option key={m} value={m}>{maturityStyles[m].label}</option>
          ))}
        </select>
        <select
          aria-label="Filtrer par variété"
          value={variety}
          onChange={(e) => setVariety(e.target.value)}
          className="h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900 outline-none"
        >
          <option value="">Toutes variétés</option>
          {['Chemlali', 'Chetoui', 'Oueslati', 'Zalmati'].map((v) => (
            <option key={v} value={v}>{v}</option>
          ))}
        </select>
        <select
          aria-label="Filtrer par statut de récolte"
          value={harvestStatus}
          onChange={(e) => setHarvestStatus(e.target.value as HarvestStatus | '')}
          className="h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900 outline-none"
        >
          <option value="">Tous statuts récolte</option>
          {(['SUBMITTED', 'APPROVED', 'SCHEDULED', 'IN_PROGRESS'] as HarvestStatus[]).map((st) => (
            <option key={st} value={st}>{harvestStatusStyles[st].label}</option>
          ))}
        </select>
        {(maturity || variety || harvestStatus) && (
          <button
            type="button"
            onClick={() => {
              setMaturity('');
              setVariety('');
              setHarvestStatus('');
            }}
            className="px-2.5 h-8 rounded-lg text-xs font-medium text-[#b33a3a] hover:bg-[#fee2e2] transition-colors cursor-pointer"
          >
            Réinitialiser filtres
          </button>
        )}
      </div>

      {isError && (
        <div className="px-3.5 py-2.5 rounded-lg bg-[#fee2e2] text-[#b33a3a] text-xs font-medium">
          Impossible de charger les vergers sur la zone demandée.
        </div>
      )}
      {data?.truncated && (
        <div className="px-3.5 py-2.5 rounded-lg bg-[#fef3c7] text-[#b45309] text-xs font-medium">
          Résultat limité à 500 vergers : zoomez sur la carte ou appliquez un filtre.
        </div>
      )}

      <div className="relative isolate z-0 rounded-xl overflow-hidden border border-white/60 shadow-sm">
        {/* Leaflet attend [lat, lon] alors que le contrat GeoJSON renvoie [lon, lat] */}
        <MapContainer
          key={mapInstanceKey}
          center={deepTarget ? [deepTarget.lat, deepTarget.lon] : SFAX_CENTER}
          zoom={deepTarget ? deepTarget.zoom : SFAX_ZOOM}
          minZoom={6}
          maxZoom={18}
          worldCopyJump={false}
          maxBounds={[[-85, -180], [85, 180]]}
          maxBoundsViscosity={1.0}
          style={{ height: 540, width: '100%' }}
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          {deepTarget && <FlyToTarget lat={deepTarget.lat} lon={deepTarget.lon} zoom={deepTarget.zoom} />}
          <div className="leaflet-top leaflet-right" style={{ margin: '10px', pointerEvents: 'auto' }}>
            <RecenterControl
              onReset={() => {
                setBbox(DEFAULT_BBOX);
                setMapInstanceKey((k) => k + 1);
              }}
            />
          </div>
          <BboxWatcher onChange={setBbox} />

          {deepTarget && (
            <Marker
              ref={highlightMarkerRef}
              position={[deepTarget.lat, deepTarget.lon]}
              icon={highlightIcon}
              zIndexOffset={1000}
            >
              <Popup>
                <div className="text-xs space-y-0.5">
                  <div className="font-bold text-sm text-[#b33a3a]">{deepTarget.label}</div>
                  <div className="tabnum text-olive-700">
                    [{deepTarget.lon.toFixed(4)}, {deepTarget.lat.toFixed(4)}]
                  </div>
                </div>
              </Popup>
            </Marker>
          )}

          <MarkerClusterGroup
            chunkedLoading
            removeOutsideVisibleBounds={false}
            iconCreateFunction={createClusterIcon}
            showCoverageOnHover={false}
            spiderfyOnMaxZoom
          >
            {(data?.features ?? []).map((f) => {
              const [lon, lat] = f.geometry.coordinates;
              const mat = maturityStyles[f.properties.maturityStatus] ?? maturityStyles.UNKNOWN;
              const hStatus = f.properties.harvestStatus
                ? harvestStatusStyles[f.properties.harvestStatus]
                : null;
              return (
                <Marker
                  key={f.properties.orchardId}
                  position={[lat, lon]}
                  icon={getMarkerIcon(mat.color)}
                >
                  <Popup>
                    <div className="space-y-1 text-xs">
                      <div className="font-bold text-sm text-olive-900">
                        {f.properties.name ?? 'Verger public'}
                      </div>
                      <div>Variété : <strong>{f.properties.oliveVariety}</strong></div>
                      <div>
                        Maturité : <strong style={{ color: mat.color }}>{mat.label}</strong>
                      </div>
                      {f.properties.areaHectares != null && (
                        <div>Surface : <strong>{f.properties.areaHectares} ha</strong></div>
                      )}
                      {hStatus && (
                        <div>Récolte active : <strong>{hStatus.label}</strong></div>
                      )}
                    </div>
                  </Popup>
                </Marker>
              );
            })}
          </MarkerClusterGroup>
        </MapContainer>
      </div>
    </GlassCard>
  );
}
