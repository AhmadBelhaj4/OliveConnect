import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { GlassCard } from './GlassCard';

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMessage: error?.message || 'Erreur inattendue' };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('ErrorBoundary caught:', error, info);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <GlassCard className="p-6 max-w-lg mx-auto mt-10 text-center space-y-4">
          <div className="h-11 w-11 rounded-full bg-[#fee2e2] text-[#b33a3a] grid place-items-center mx-auto">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display font-bold text-lg text-olive-900">
              Une erreur d&apos;affichage est survenue
            </h2>
            <p className="text-xs text-olive-700/80">{this.state.errorMessage}</p>
          </div>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="inline-flex items-center gap-1.5 px-4 h-9 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Réessayer
            </button>
            <a
              href="/map"
              className="inline-flex items-center px-4 h-9 rounded-lg glass-subtle text-olive-900 text-xs font-semibold"
            >
              Retour à la carte
            </a>
          </div>
        </GlassCard>
      );
    }
    return this.props.children;
  }
}
