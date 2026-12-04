import React, { createContext, useContext, useState, useCallback, useRef, useEffect } from 'react';
import { WriteAuthModal } from '../components/WriteAuthModal';

export type WriteAuthMode = 'env' | 'claimed' | 'unclaimed';

interface WriteAuthContextValue {
  isWriteUnlocked: boolean;
  authMode: WriteAuthMode;
  authToken: string | null;
  requestWriteAccess: (onAuthorized?: () => void) => void;
  openAuthModal: () => void;
  lockWriteAccess: () => Promise<void>;
  getAuthHeaders: () => Record<string, string>;
  refreshAuthStatus: () => Promise<void>;
}

const WriteAuthContext = createContext<WriteAuthContextValue | null>(null);

export const WriteAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Token kept strictly in React memory (never persisted to localStorage/sessionStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<WriteAuthMode>('env');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const pendingActionRef = useRef<(() => void) | null>(null);

  const isWriteUnlocked = Boolean(authToken);

  const refreshAuthStatus = useCallback(async () => {
    try {
      const headers: Record<string, string> = {};
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      const res = await fetch('/api/auth/status', { headers });
      if (res.ok) {
        const data = await res.json();
        if (data.mode === 'env' || data.mode === 'claimed' || data.mode === 'unclaimed') {
          setAuthMode(data.mode);
        }
        if (authToken && !data.authenticated) {
          setAuthToken(null);
        }
      }
    } catch {
      // Ignore transient network errors
    }
  }, [authToken]);

  useEffect(() => {
    void refreshAuthStatus();
  }, [refreshAuthStatus]);

  const requestWriteAccess = useCallback(
    (onAuthorized?: () => void) => {
      if (authToken) {
        onAuthorized?.();
        return;
      }
      pendingActionRef.current = onAuthorized || null;
      setIsModalOpen(true);
    },
    [authToken]
  );

  const openAuthModal = useCallback(() => {
    pendingActionRef.current = null;
    setIsModalOpen(true);
  }, []);

  const handleSuccessUnlock = useCallback((token: string, mode: WriteAuthMode) => {
    setAuthToken(token);
    setAuthMode(mode);
    setIsModalOpen(false);
    const pending = pendingActionRef.current;
    pendingActionRef.current = null;
    if (pending) {
      setTimeout(() => pending(), 0);
    }
  }, []);

  const handleCloseModal = useCallback(() => {
    pendingActionRef.current = null;
    setIsModalOpen(false);
  }, []);

  const lockWriteAccess = useCallback(async () => {
    setAuthToken(null);
    pendingActionRef.current = null;
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Stateless token cleared in memory
    }
  }, []);

  const getAuthHeaders = useCallback((): Record<string, string> => {
    return authToken ? { Authorization: `Bearer ${authToken}` } : {};
  }, [authToken]);

  return (
    <WriteAuthContext.Provider
      value={{
        isWriteUnlocked,
        authMode,
        authToken,
        requestWriteAccess,
        openAuthModal,
        lockWriteAccess,
        getAuthHeaders,
        refreshAuthStatus,
      }}
    >
      {children}
      <WriteAuthModal
        isOpen={isModalOpen}
        onClose={handleCloseModal}
        onUnlocked={handleSuccessUnlock}
      />
    </WriteAuthContext.Provider>
  );
};

export function useWriteAuth(): WriteAuthContextValue {
  const ctx = useContext(WriteAuthContext);
  if (!ctx) {
    throw new Error('useWriteAuth debe utilizarse dentro de WriteAuthProvider');
  }
  return ctx;
}
