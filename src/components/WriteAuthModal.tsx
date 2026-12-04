import React, { useState, useEffect } from 'react';
import { Lock, KeyRound, Eye, EyeOff, ShieldCheck, AlertCircle, X, Loader2 } from 'lucide-react';
import type { WriteAuthMode } from '../contexts/WriteAuthContext';

interface WriteAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUnlocked: (token: string, mode: WriteAuthMode) => void;
}

export const WriteAuthModal: React.FC<WriteAuthModalProps> = ({ isOpen, onClose, onUnlocked }) => {
  const [mode, setMode] = useState<WriteAuthMode>('env');
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setPasscode('');
    setConfirmPasscode('');
    setErrorMsg(null);
    setShowPasscode(false);

    let active = true;
    setCheckingStatus(true);
    fetch('/api/auth/status')
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (data?.mode === 'env' || data?.mode === 'claimed' || data?.mode === 'unclaimed') {
          setMode(data.mode);
        }
      })
      .catch(() => {
        // Fallback to standard unlock form
      })
      .finally(() => {
        if (active) setCheckingStatus(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const isSetupMode = mode === 'unclaimed';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!passcode.trim()) {
      setErrorMsg('Ingresa la contraseña de autorización.');
      return;
    }

    if (isSetupMode) {
      if (passcode.trim().length < 8) {
        setErrorMsg('La contraseña debe tener al menos 8 caracteres.');
        return;
      }
      if (passcode !== confirmPasscode) {
        setErrorMsg('Las contraseñas no coinciden.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = isSetupMode ? '/api/auth/setup-passcode' : '/api/auth/verify-passcode';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.token) {
        if (res.status === 409 && data?.mode === 'unclaimed') {
          setMode('unclaimed');
        } else if (res.status === 403 && data?.mode && data.mode !== 'unclaimed') {
          setMode(data.mode);
        }
        setErrorMsg(data?.error || 'No se pudo verificar la contraseña.');
        return;
      }

      onUnlocked(data.token, data.mode || (isSetupMode ? 'claimed' : mode));
    } catch {
      setErrorMsg('Error de conexión con el servidor de autorización.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600/30 border border-blue-400/40 flex items-center justify-center text-amber-400">
              {isSetupMode ? <KeyRound className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
            </div>
            <div>
              <h3 className="font-heading text-sm font-bold uppercase tracking-wider text-white">
                {isSetupMode ? 'Configurar Clave de Edición' : 'Acceso Protegido · JMAC'}
              </h3>
              <p className="text-[11px] text-slate-300">
                {isSetupMode
                  ? 'Define la contraseña inicial para carga y modificación'
                  : 'Autorización requerida para subir o modificar datos'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {checkingStatus ? (
            <div className="py-8 flex items-center justify-center gap-2 text-slate-500 font-medium">
              <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
              <span>Verificando estado de seguridad...</span>
            </div>
          ) : (
            <>
              <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3 text-slate-700 leading-relaxed flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                <span>
                  {isSetupMode
                    ? 'Aún no se ha configurado la variable ADMIN_ACCESS_PASSCODE en el entorno. Ingresa la clave autorizada para bloquear este entorno de forma segura.'
                    : 'La consulta y visualización del tablero siguen abiertas, pero cargar archivos, importar coordenadas Excel o limpiar registros requiere desbloqueo.'}
                </span>
              </div>

              <div className="space-y-1.5">
                <label className="block font-bold text-slate-700 uppercase tracking-wider text-[11px]">
                  {isSetupMode ? 'Nueva Contraseña de Consola' : 'Contraseña de Autorización'}
                </label>
                <div className="relative">
                  <input
                    type={showPasscode ? 'text' : 'password'}
                    autoFocus
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Ingresa tu contraseña..."
                    className="w-full px-3.5 py-2.5 pr-10 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 font-medium outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600"
                    autoComplete={isSetupMode ? 'new-password' : 'current-password'}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    tabIndex={-1}
                  >
                    {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {isSetupMode && (
                <div className="space-y-1.5">
                  <label className="block font-bold text-slate-700 uppercase tracking-wider text-[11px]">
                    Confirmar Contraseña
                  </label>
                  <input
                    type={showPasscode ? 'text' : 'password'}
                    value={confirmPasscode}
                    onChange={(e) => setConfirmPasscode(e.target.value)}
                    placeholder="Repite la contraseña..."
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 font-medium outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600"
                    autoComplete="new-password"
                  />
                </div>
              )}

              {errorMsg && (
                <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3.5 py-2.5 rounded-xl flex items-center gap-2 font-medium">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="pt-1 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-bold uppercase tracking-wider cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold uppercase tracking-wider shadow-xs cursor-pointer disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Verificando...</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      <span>{isSetupMode ? 'Guardar y Desbloquear' : 'Desbloquear Edición'}</span>
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
};
