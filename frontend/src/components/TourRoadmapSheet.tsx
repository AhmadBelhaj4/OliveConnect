import { createPortal } from 'react-dom';
import { tourStatusStyles } from '../features/_shared/statusStyles';
import type { TourDetailsResponse } from '../types/extensions';

interface TourRoadmapSheetProps {
  tour: TourDetailsResponse | null;
}

function getPrintRoot(): HTMLElement {
  let root = document.getElementById('print-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'print-root';
    document.body.appendChild(root);
  }
  return root;
}

export function TourRoadmapSheet({ tour }: TourRoadmapSheetProps) {
  if (!tour) return null;

  const statusLabel = tourStatusStyles[tour.status]?.label ?? tour.status;
  const generatedAt = new Date().toLocaleString('fr-FR');

  return createPortal(
    <div className="p-2 text-black bg-white font-sans text-xs leading-relaxed">
      <div className="border-b-2 border-black pb-2 mb-4 flex items-baseline justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold">Feuille de route — Tournée du {tour.tourDate}</h1>
          <p className="text-xs">Statut : {statusLabel}</p>
        </div>
        <div className="text-right text-[11px]">
          <div>Réf. : {tour.id}</div>
          <div>Générée le : {generatedAt}</div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 mb-4">
        <div className="border border-black/40 p-2.5">
          <div className="font-bold uppercase text-[11px] mb-1">Chef d&apos;équipe</div>
          <div>
            {tour.teamLeader ? (
              <>
                <span className="font-semibold">{tour.teamLeader.fullName ?? '(supprimé)'}</span>
                {tour.teamLeader.phone ? ` · ${tour.teamLeader.phone}` : ''}
              </>
            ) : (
              'Non assigné'
            )}
          </div>
        </div>

        <div className="border border-black/40 p-2.5">
          <div className="font-bold uppercase text-[11px] mb-1">Totaux</div>
          <div>
            Prévu : <strong>{tour.totals.plannedKg} kg</strong> · Récolté :{' '}
            <strong>{tour.totals.actualKg} kg</strong>
          </div>
          <div>
            Capacité véhicules : {tour.totals.vehicleCapacityKg} kg · Bennes : {tour.totals.binCapacityKg} kg
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3 mb-4">
        <div className="border border-black/40 p-2">
          <div className="font-bold uppercase text-[11px] mb-1">Véhicules ({tour.vehicles.length})</div>
          <ul className="space-y-0.5">
            {tour.vehicles.map((v) => (
              <li key={v.id}>
                {v.registration} ({v.capacityKg} kg)
              </li>
            ))}
          </ul>
        </div>

        <div className="border border-black/40 p-2">
          <div className="font-bold uppercase text-[11px] mb-1">Ouvriers ({tour.workers.length})</div>
          <ul className="space-y-0.5">
            {tour.workers.map((w) => (
              <li key={w.id}>
                {w.fullName}
                {w.phone ? ` · ${w.phone}` : ''}
              </li>
            ))}
          </ul>
        </div>

        <div className="border border-black/40 p-2">
          <div className="font-bold uppercase text-[11px] mb-1">Bennes ({tour.bins.length})</div>
          <ul className="space-y-0.5">
            {tour.bins.map((b) => (
              <li key={b.id}>
                {b.code} ({b.capacityKg} kg)
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mb-4">
        <div className="font-bold uppercase text-[11px] mb-1.5">Arrêts ({tour.stops.length})</div>
        <table className="w-full border-collapse border border-black text-xs">
          <thead>
            <tr className="bg-gray-100">
              <th className="border border-black px-2 py-1.5 text-left w-10">N°</th>
              <th className="border border-black px-2 py-1.5 text-left">Verger</th>
              <th className="border border-black px-2 py-1.5 text-left">Agriculteur &amp; Tél.</th>
              <th className="border border-black px-2 py-1.5 text-right">Prévu (kg)</th>
              <th className="border border-black px-2 py-1.5 text-right w-28">Récolté (kg)</th>
              <th className="border border-black px-2 py-1.5 text-left">Observations</th>
            </tr>
          </thead>
          <tbody>
            {tour.stops.length === 0 ? (
              <tr>
                <td colSpan={6} className="border border-black px-2 py-2 text-center">
                  Aucun arrêt enregistré.
                </td>
              </tr>
            ) : (
              tour.stops.map((s) => (
                <tr key={s.stopId} className="print-avoid-break">
                  <td className="border border-black px-2 py-1.5 font-semibold">{s.sequence}</td>
                  <td className="border border-black px-2 py-1.5 font-semibold">{s.orchardName}</td>
                  <td className="border border-black px-2 py-1.5">
                    {s.farmerName}
                    {s.farmerPhone ? ` (${s.farmerPhone})` : ''}
                  </td>
                  <td className="border border-black px-2 py-1.5 text-right">{s.plannedQuantityKg}</td>
                  <td className="border border-black px-2 py-1.5 text-right">
                    {s.actualQuantityKg != null ? s.actualQuantityKg : ''}
                  </td>
                  <td className="border border-black px-2 py-1.5">{s.note ?? ''}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="border border-black/40 p-3 h-20 print-avoid-break">
        <div className="font-bold uppercase text-[11px]">Signature chef d&apos;équipe &amp; remarques terrain</div>
      </div>
    </div>,
    getPrintRoot(),
  );
}
