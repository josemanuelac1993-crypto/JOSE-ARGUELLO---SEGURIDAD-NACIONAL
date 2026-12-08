import React from 'react';
import { Shield, ShieldAlert, Target, AlertTriangle, Cloud, LogIn, LogOut, Loader2, Lock, Unlock } from 'lucide-react';
import { HandcuffsIcon } from './HandcuffsIcon';
import { useFirebase } from '../contexts/FirebaseContext';
import { useWriteAuth } from '../contexts/WriteAuthContext';

interface HeaderProps {
  currentYear?: number;
  currentMonth?: string;
  onOpenUpload?: () => void;
  onOpenAiAdvisor?: () => void;
  activeTab?: string;
  onSelectTab?: (tabId: string) => void;
  availableMonths?: string[];
}

export const Header: React.FC<HeaderProps> = () => {
  const {
    user,
    authReady,
    signingIn,
    authError,
    clearAuthError,
    syncingCloud,
    isAdminUser,
    cloudMonths,
    tacticalIncidents,
    unsyncedTacticalCount,
    signInWithGoogle,
    signOutUser,
  } = useFirebase();
  const { isWriteUnlocked, openAuthModal, lockWriteAccess } = useWriteAuth();
  const hasCloudData = cloudMonths.length > 0 || tacticalIncidents.length > 0;

  return (
    <header
      className="relative overflow-hidden z-10 border-b border-slate-200/70"
      style={{
        background: 'linear-gradient(180deg, rgba(255, 255, 255, 0.85) 0%, rgba(247, 251, 255, 0.75) 100%)',
        backdropFilter: 'blur(10px)',
      }}
    >
      {/* Large Decorative Diagonal Ecuadorian Flag from Corner (Amarillo, Azul, Rojo) */}
      <div className="absolute -top-16 -left-16 sm:-top-14 sm:-left-14 w-64 sm:w-80 h-32 pointer-events-none rotate-[-35deg] origin-center z-0 opacity-70">
        <div className="w-full h-1/2 bg-[#FFD100] shadow-[0_4px_16px_rgba(255,209,0,0.35)]" />
        <div className="w-full h-1/4 bg-[#005AB5] shadow-[0_3px_12px_rgba(0,90,181,0.3)]" />
        <div className="w-full h-1/4 bg-[#DA121A] shadow-[0_3px_12px_rgba(218,18,26,0.3)]" />
      </div>

      {/* Subtle crime icons watermark in header background with refined transparency */}
      <div className="absolute inset-0 pointer-events-none flex items-center justify-between px-10 sm:px-24 opacity-[0.06] overflow-hidden">
        <ShieldAlert className="w-14 h-14 text-blue-900 -rotate-12" />
        <HandcuffsIcon className="w-12 h-12 text-blue-800 rotate-6 hidden sm:block" />
        <Target className="w-14 h-14 text-red-900 -rotate-6 hidden md:block" />
        <AlertTriangle className="w-12 h-12 text-amber-800 rotate-12 hidden lg:block" />
        <Shield className="w-14 h-14 text-blue-900 -rotate-12 hidden sm:block" />
      </div>

      {/* Subtle tech dot matrix */}
      <div
        className="absolute inset-0 pointer-events-none opacity-[0.035]"
        style={{
          backgroundImage: 'radial-gradient(#1E40AF 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      />

      <div className="w-[92%] 2xl:w-[94%] max-w-[1650px] mx-auto py-3.5 sm:py-4 flex flex-col md:flex-row items-center justify-between gap-2 relative z-10">
        {/* Left status indicators: Cloud Sync + Write-Access Lock */}
        <div className="hidden md:flex md:w-64 items-center gap-1.5">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100/90 border border-slate-200/80 text-[10px] font-bold uppercase tracking-wider text-slate-600">
            <Cloud className={`w-3.5 h-3.5 ${user || hasCloudData ? 'text-emerald-600' : 'text-slate-400'}`} />
            <span>
              {syncingCloud
                ? 'Sincronizando...'
                : isAdminUser
                ? 'Publicado Nube'
                : user
                ? 'Firebase Activo'
                : hasCloudData
                ? 'Nube Activa'
                : 'Modo Local'}
            </span>
          </div>

          <button
            type="button"
            onClick={() => (isWriteUnlocked ? void lockWriteAccess() : openAuthModal())}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
              isWriteUnlocked
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
            }`}
            title={
              isWriteUnlocked
                ? 'Edición desbloqueada — haz clic para volver a bloquear carga y cambios'
                : 'Carga y modificación protegidas — haz clic para desbloquear con contraseña'
            }
          >
            {isWriteUnlocked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
            <span>{isWriteUnlocked ? 'Edición' : 'Protegido'}</span>
          </button>
        </div>

        {/* Centered Title with Institutional Shield and Crime Category Badges */}
        <div className="flex flex-col items-center text-center">
          <div className="flex items-center justify-center gap-3 mb-1">
            {/* Subtle crime indicators pill on the left */}
            <div className="hidden xl:flex items-center gap-2 pr-3 py-1 border-r border-slate-200/80">
              <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-blue-700/80 bg-blue-50/80 px-2 py-0.5 rounded border border-blue-200/60">
                <ShieldAlert className="w-3 h-3 text-blue-600" /> Robos
              </span>
              <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-rose-700/80 bg-rose-50/80 px-2 py-0.5 rounded border border-rose-200/60">
                <Target className="w-3 h-3 text-rose-600" /> Asesinatos
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-linear-to-br from-blue-700 via-blue-800 to-slate-900 flex items-center justify-center text-white shadow-xs ring-1 ring-blue-900/20">
                <Shield className="w-4.5 h-4.5 text-amber-400" />
              </div>
              <h1 className="font-heading text-xl sm:text-2xl font-bold tracking-tight uppercase text-slate-900 leading-none">
                Dirección Nacional <span className="text-blue-700">de Seguridad</span>
              </h1>
            </div>

            {/* Subtle crime indicators pill on the right */}
            <div className="hidden xl:flex items-center gap-2 pl-3 py-1 border-l border-slate-200/80">
              <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-amber-700/80 bg-amber-50/80 px-2 py-0.5 rounded border border-amber-200/60">
                <AlertTriangle className="w-3 h-3 text-amber-600" /> Extorsiones
              </span>
              <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700/80 bg-emerald-50/80 px-2 py-0.5 rounded border border-emerald-200/60">
                <HandcuffsIcon className="w-3 h-3 text-emerald-600" /> Secuestros
              </span>
            </div>
          </div>

          {/* Requested Administration Subtitle */}
          <p className="text-xs sm:text-sm font-semibold text-slate-600 tracking-wide">
            Administrado por JMAC -Jose Manuel Arguello - Seguridad Física
          </p>
        </div>

        {/* Right: Firebase Auth / Analyst Cloud Sync Control */}
        <div className="flex md:w-64 items-center justify-end gap-2">
          {!authReady ? (
            <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 font-medium px-2.5 py-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
              <span>Verificando...</span>
            </div>
          ) : user ? (
            <div className="flex items-center gap-2 bg-white/90 border border-slate-200/90 rounded-lg px-2.5 py-1 shadow-2xs">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Analista'}
                  className="w-6 h-6 rounded-full border border-slate-200"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="w-6 h-6 rounded-full bg-blue-700 text-white text-[10px] font-bold flex items-center justify-center">
                  {(user.displayName || 'A').charAt(0).toUpperCase()}
                </div>
              )}
              <div className="text-left leading-tight max-w-[115px]">
                <div className="text-[11px] font-bold text-slate-800 truncate">
                  {user.displayName || 'Analista'}
                </div>
                <div className="text-[9px] font-semibold text-emerald-700 truncate">
                  {syncingCloud ? 'Guardando...' : 'Sincronizado'}
                </div>
              </div>
              <button
                onClick={() => void signOutUser()}
                className="p-1 text-slate-400 hover:text-rose-600 rounded transition-colors cursor-pointer"
                title="Cerrar sesión en la nube"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              onClick={() => void signInWithGoogle()}
              disabled={signingIn}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-blue-800 text-white text-[11px] font-bold uppercase tracking-wider transition-all shadow-xs cursor-pointer disabled:opacity-60"
              title="Conectar con Google para sincronizar datos y coordenadas en Firebase Firestore"
            >
              {signingIn ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <LogIn className="w-3.5 h-3.5 text-amber-400" />
              )}
              <span>
                {signingIn
                  ? 'Conectando...'
                  : unsyncedTacticalCount > 0
                    ? `Respaldar (${unsyncedTacticalCount})`
                    : 'Sincronizar Nube'}
              </span>
            </button>
          )}
        </div>
      </div>

      {authError && (
        <div className="bg-rose-50 border-t border-rose-200 px-4 py-2 text-xs text-rose-900 relative z-10">
          <div className="w-[92%] 2xl:w-[94%] max-w-[1650px] mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{authError}</span>
            </div>
            <button
              type="button"
              onClick={clearAuthError}
              className="text-[11px] font-bold uppercase tracking-wider text-rose-700 hover:underline cursor-pointer shrink-0"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}
    </header>
  );
};


