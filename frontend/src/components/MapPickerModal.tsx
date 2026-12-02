import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import { MapContainer, Marker, TileLayer, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { Check, MapPin, X } from 'lucide-react';

interface MapPickerModalProps {
  open: boolean;
  initialLat?: number;
  initialLng?: number;
  onConfirm: (coords: { lat: number; lng: number }) => void;
  onClose: () => void;
}

const pickerIcon = L.divIcon({
  className: 'map-picker-marker',
  html: `<div style="width:20px;height:20px;border-radius:50%;background:#556b2f;border:3px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.4);"></div>`,
  iconSize: [20, 20],
  iconAnchor: [10, 10],
});

function ClickHandler({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({
    click: (e) => {
      onPick(Number(e.latlng.lat.toFixed(5)), Number(e.latlng.lng.toFixed(5)));
    },
  });
  return null;
}

export function MapPickerModal({
  open,
  initialLat = 34.73,
  initialLng = 10.76,
  onConfirm,
  onClose,
}: MapPickerModalProps) {
  const [picked, setPicked] = useState<{ lat: number; lng: number }>({
    lat: Number.isFinite(initialLat) ? initialLat : 34.73,
    lng: Number.isFinite(initialLng) ? initialLng : 10.76,
  });

  useEffect(() => {
    if (!open) return;
    setPicked({
      lat: Number.isFinite(initialLat) ? initialLat : 34.73,
      lng: Number.isFinite(initialLng) ? initialLng : 10.76,
    });
  }, [open, initialLat, initialLng]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] bg-black/45 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl glass-strong border border-olive-900/15 shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-olive-900/10">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-olive-700" />
            <div>
              <h3 className="font-display font-bold text-sm text-olive-900">
                Choisir la position sur la carte
              </h3>
              <p className="text-[11px] text-olive-700/80">
                Cliquez sur la carte pour placer le repère du verger
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 rounded-lg hover:bg-olive-900/10 text-olive-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="h-[380px] w-full relative isolate z-0">
          <MapContainer
            center={[picked.lat, picked.lng]}
            zoom={11}
            className="h-full w-full"
          >
            <TileLayer
              attribution="&copy; OpenStreetMap"
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <ClickHandler onPick={(lat, lng) => setPicked({ lat, lng })} />
            <Marker position={[picked.lat, picked.lng]} icon={pickerIcon} />
          </MapContainer>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-olive-900/10 bg-white/60">
          <span className="text-xs text-olive-800 tabnum">
            Position sélectionnée : <strong>[{picked.lng}, {picked.lat}]</strong> (lon, lat)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 h-9 rounded-lg glass-subtle text-xs font-semibold text-olive-900 hover:bg-olive-900/10 cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={() => {
                onConfirm(picked);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-4 h-9 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-xs font-semibold cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" /> Confirmer cette position
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
