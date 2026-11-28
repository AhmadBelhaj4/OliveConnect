import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, LogIn, UserPlus } from 'lucide-react';
import { ApiClientError, apiFetch } from '../../api/http';
import { GlassCard } from '../../components/GlassCard';
import { SEEDED_ACCOUNTS } from '../../mocks/handlers';
import { cn } from '../../lib/utils';
import type { UserResponse } from '../../types/contract';
import { useAuth } from './AuthContext';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('farmer@example.test');
  const [password, setPassword] = useState('Secret#123');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const user = await login({ email, password });
      navigate(user.role === 'FARMER' ? '/farmer/orchards' : '/map');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.apiError.message : 'Erreur de connexion');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiFetch<UserResponse>('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ fullName, email, password, phone }),
      });
      await login({ email, password });
      navigate('/farmer/orchards');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.apiError.message : "Erreur lors de l'inscription");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-md mx-auto my-8">
      <GlassCard variant="strong" className="p-6 space-y-5">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl bg-olive-600 text-cream-50 grid place-items-center font-display font-bold text-base">
            OC
          </div>
          <div>
            <h1 className="font-display font-bold text-xl text-olive-900">
              {tab === 'login' ? 'Connexion OliveConnect' : 'Inscription OliveConnect'}
            </h1>
            <p className="text-xs text-olive-700/80">Coopérative oléicole de Sfax</p>
          </div>
        </div>

        <div className="grid grid-cols-2 rounded-xl glass-subtle p-1 gap-1">
          <button
            type="button"
            onClick={() => {
              setTab('login');
              setError(null);
            }}
            className={cn(
              'h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer',
              tab === 'login' ? 'bg-olive-600 text-cream-50 shadow-sm' : 'text-olive-700 hover:bg-olive-900/5',
            )}
          >
            Se connecter
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('register');
              setError(null);
              if (email === 'farmer@example.test') setEmail('');
              if (password === 'Secret#123') setPassword('');
            }}
            className={cn(
              'h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer',
              tab === 'register' ? 'bg-olive-600 text-cream-50 shadow-sm' : 'text-olive-700 hover:bg-olive-900/5',
            )}
          >
            S&apos;inscrire
          </button>
        </div>

        {error && (
          <div className="px-3.5 py-2.5 rounded-lg bg-[#fee2e2] text-[#b33a3a] text-sm font-medium">{error}</div>
        )}

        {tab === 'login' ? (
          <>
            <div className="p-3 rounded-xl glass-subtle">
              <label htmlFor="quick-role" className="flex items-center gap-1.5 text-xs font-medium text-olive-800 mb-1.5">
                <KeyRound className="h-3.5 w-3.5" /> Compte de démo (seed B6 / MSW)
              </label>
              <select
                id="quick-role"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setPassword('Secret#123');
                }}
                className="w-full h-9 px-3 rounded-lg glass-strong text-xs text-olive-900 outline-none"
              >
                {SEEDED_ACCOUNTS.map((acc) => (
                  <option key={acc.email} value={acc.email}>
                    {acc.label}
                  </option>
                ))}
              </select>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label htmlFor="email" className="block text-xs font-medium text-olive-800 mb-1">Email</label>
                <input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
                />
              </div>
              <div>
                <label htmlFor="password" className="block text-xs font-medium text-olive-800 mb-1">Mot de passe</label>
                <input
                  id="password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
              >
                <LogIn className="h-4 w-4" />
                {submitting ? 'Connexion…' : 'Se connecter'}
              </button>
            </form>
          </>
        ) : (
          <form onSubmit={handleRegister} className="space-y-3.5">
            <div>
              <label htmlFor="reg-fullname" className="block text-xs font-medium text-olive-800 mb-1">Nom complet</label>
              <input
                id="reg-fullname"
                type="text"
                required
                placeholder="Mohamed Ben Ali"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full h-10 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
              />
            </div>
            <div>
              <label htmlFor="reg-phone" className="block text-xs font-medium text-olive-800 mb-1">Téléphone</label>
              <input
                id="reg-phone"
                type="tel"
                required
                placeholder="+216 98 123 456"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full h-10 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
              />
            </div>
            <div>
              <label htmlFor="reg-email" className="block text-xs font-medium text-olive-800 mb-1">Email</label>
              <input
                id="reg-email"
                type="email"
                required
                placeholder="mohamed@exemple.tn"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-10 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
              />
            </div>
            <div>
              <label htmlFor="reg-password" className="block text-xs font-medium text-olive-800 mb-1">Mot de passe</label>
              <input
                id="reg-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-10 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
            >
              <UserPlus className="h-4 w-4" />
              {submitting ? 'Inscription…' : "S'inscrire"}
            </button>
          </form>
        )}
      </GlassCard>
    </div>
  );
}
