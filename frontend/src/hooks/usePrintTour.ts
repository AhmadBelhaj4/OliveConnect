import { useEffect, useState } from 'react';
import { ApiClientError, apiFetch } from '../api/http';
import type { TourDetailsResponse } from '../types/extensions';

export function usePrintTour() {
  const [printingTourId, setPrintingTourId] = useState<string | null>(null);
  const [tourToPrint, setTourToPrint] = useState<TourDetailsResponse | null>(null);
  const [printError, setPrintError] = useState<string | null>(null);

  useEffect(() => {
    const onAfterPrint = () => {
      setTourToPrint(null);
    };
    window.addEventListener('afterprint', onAfterPrint);
    return () => window.removeEventListener('afterprint', onAfterPrint);
  }, []);

  useEffect(() => {
    if (!tourToPrint) return;
    const id = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.print();
      });
    });
    return () => cancelAnimationFrame(id);
  }, [tourToPrint]);

  const printTour = async (tourId: string) => {
    setPrintError(null);
    setPrintingTourId(tourId);
    try {
      const details = await apiFetch<TourDetailsResponse>(`/tours/${tourId}/details`);
      setTourToPrint(details);
    } catch (err) {
      setPrintError(
        err instanceof ApiClientError ? err.apiError.message : 'Impossible de préparer la feuille de route.',
      );
    } finally {
      setPrintingTourId(null);
    }
  };

  return { printingTourId, tourToPrint, printError, printTour };
}
