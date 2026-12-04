import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  onSnapshot,
  query,
  where,
  limit,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  OperationType,
  handleFirestoreError,
} from '../firebase';
import { MonthData, TacticalIncident } from '../types/crime';

const LOCAL_TACTICAL_KEY = 'jmac_tactical_incidents_v1';
const ROOT_ADMIN_EMAIL = 'josemanuelac1993@gmail.com';

interface CloudMonthEntry {
  year: number;
  month: string;
  data: MonthData;
}

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  signingIn: boolean;
  authError: string | null;
  isAdminUser: boolean;
  cloudMonths: CloudMonthEntry[];
  tacticalIncidents: TacticalIncident[];
  syncingCloud: boolean;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  saveCrimeMonthToCloud: (year: number, monthKey: string, data: MonthData) => Promise<void>;
  saveTacticalIncidents: (incidents: TacticalIncident[], replaceExisting?: boolean) => Promise<void>;
  clearTacticalIncidents: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

const sanitizeId = (raw: string, fallbackPrefix = 'id'): string => {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned.length > 0 ? cleaned : `${fallbackPrefix}_${Date.now()}`;
};

const clampStr = (val: unknown, maxLen: number, fallback = ''): string => {
  const str = typeof val === 'string' ? val.trim() : String(val ?? fallback).trim();
  return str.slice(0, maxLen);
};

const clampNum = (val: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

function mapMonthDoc(d: Record<string, any>): CloudMonthEntry | null {
  if (typeof d.year !== 'number' || typeof d.month !== 'string' || !Array.isArray(d.provincias) || !d.grand) {
    return null;
  }
  return {
    year: d.year,
    month: d.month,
    data: {
      provincias: d.provincias,
      grand: d.grand,
      horarios: d.horarios || {
        madrugada: { robo: 0, secuestro: 0, asesinato: 0, extorsion: 0 },
        manana: { robo: 0, secuestro: 0, asesinato: 0, extorsion: 0 },
        tarde: { robo: 0, secuestro: 0, asesinato: 0, extorsion: 0 },
        noche: { robo: 0, secuestro: 0, asesinato: 0, extorsion: 0 },
      },
      flagrancia: d.flagrancia,
      tentativa: d.tentativa,
      zonaNacional: d.zonaNacional,
      cantones: Array.isArray(d.cantones) ? d.cantones : undefined,
      horariosProv: Array.isArray(d.horariosProv) ? d.horariosProv : undefined,
      notes: d.notes,
      isAiImported: true,
    },
  };
}

function mapIncidentDoc(docId: string, d: Record<string, any>): TacticalIncident | null {
  if (typeof d.lat !== 'number' || typeof d.lng !== 'number') return null;
  return {
    id: docId,
    ownerId: d.ownerId,
    category: d.category,
    province: d.province,
    canton: d.canton || '',
    sector: d.sector || '',
    date: d.date || '',
    time: d.time || undefined,
    month: d.month || '',
    year: typeof d.year === 'number' ? d.year : 2026,
    lat: d.lat,
    lng: d.lng,
    title: d.title || 'Evento Georreferenciado',
    detail: d.detail || '',
    motivation: d.motivation || undefined,
    weapon: d.weapon || undefined,
    mobilization: d.mobilization || undefined,
    modusOperandi: d.modusOperandi || undefined,
    severity: d.severity || 'alto',
  };
}

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [syncingCloud, setSyncingCloud] = useState(false);

  const [publishedMonths, setPublishedMonths] = useState<CloudMonthEntry[]>([]);
  const [ownerMonths, setOwnerMonths] = useState<CloudMonthEntry[]>([]);
  const [cloudMonths, setCloudMonths] = useState<CloudMonthEntry[]>([]);

  const [publishedIncidents, setPublishedIncidents] = useState<TacticalIncident[]>([]);
  const [ownerIncidents, setOwnerIncidents] = useState<TacticalIncident[]>([]);
  const [tacticalIncidents, setTacticalIncidents] = useState<TacticalIncident[]>(() => {
    try {
      const stored = localStorage.getItem(LOCAL_TACTICAL_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.error('Error loading cached tactical incidents:', e);
    }
    return [];
  });

  const isAdminUser = Boolean(user && user.emailVerified && user.email === ROOT_ADMIN_EMAIL);
  const syncedLocalOnSignInRef = useRef<string | null>(null);

  // Merge published + owner months cleanly
  useEffect(() => {
    const merged = new globalThis.Map<string, CloudMonthEntry>();
    publishedMonths.forEach((m) => merged.set(`${m.year}_${m.month}`, m));
    ownerMonths.forEach((m) => merged.set(`${m.year}_${m.month}`, m));
    setCloudMonths(Array.from(merged.values()));
  }, [publishedMonths, ownerMonths]);

  // Merge published + owner tactical incidents cleanly (preserving local offline entries if cloud is empty)
  useEffect(() => {
    const merged = new globalThis.Map<string, TacticalIncident>();
    publishedIncidents.forEach((inc) => merged.set(inc.id, inc));
    ownerIncidents.forEach((inc) => merged.set(inc.id, inc));
    if (merged.size > 0) {
      setTacticalIncidents(Array.from(merged.values()));
    }
  }, [publishedIncidents, ownerIncidents]);

  // Persist tactical incidents locally as well
  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_TACTICAL_KEY, JSON.stringify(tacticalIncidents.slice(0, 1500)));
    } catch (e) {
      console.warn('Error saving tactical incidents to localStorage:', e);
    }
  }, [tacticalIncidents]);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);

      if (firebaseUser && firebaseUser.emailVerified) {
        const userDocPath = `users/${firebaseUser.uid}`;
        try {
          const userRef = doc(db, 'users', firebaseUser.uid);
          const snap = await getDoc(userRef);
          const displayName = clampStr(firebaseUser.displayName || 'Analista JMAC', 120, 'Analista JMAC');

          if (!snap.exists()) {
            await setDoc(userRef, {
              uid: firebaseUser.uid,
              displayName,
              role: firebaseUser.email === ROOT_ADMIN_EMAIL ? 'admin' : 'analyst',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(
              userRef,
              {
                displayName,
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            );
          }
        } catch (err) {
          try {
            handleFirestoreError(err, OperationType.WRITE, userDocPath);
          } catch {
            // logged cleanly
          }
        }
      }
    });

    return () => unsubscribe();
  }, []);

  // Subscribe to published institutional datasets once authReady is true (works on Vercel/published URLs without login)
  useEffect(() => {
    if (!authReady) return;

    const pubMonthsQ = query(
      collection(db, 'crime_months'),
      where('isPublished', '==', true),
      limit(100)
    );

    const unsubPubMonths = onSnapshot(
      pubMonthsQ,
      (snapshot) => {
        const loaded: CloudMonthEntry[] = [];
        snapshot.forEach((docSnap) => {
          const mapped = mapMonthDoc(docSnap.data());
          if (mapped) loaded.push(mapped);
        });
        setPublishedMonths(loaded);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, 'crime_months[published]');
        } catch {
          // surfaced cleanly
        }
      }
    );

    const pubIncidentsQ = query(
      collection(db, 'tactical_incidents'),
      where('isPublished', '==', true),
      limit(400)
    );

    const unsubPubIncidents = onSnapshot(
      pubIncidentsQ,
      (snapshot) => {
        const items: TacticalIncident[] = [];
        snapshot.forEach((docSnap) => {
          const mapped = mapIncidentDoc(docSnap.id, docSnap.data());
          if (mapped) items.push(mapped);
        });
        setPublishedIncidents(items);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, 'tactical_incidents[published]');
        } catch {
          // surfaced cleanly
        }
      }
    );

    return () => {
      unsubPubMonths();
      unsubPubIncidents();
    };
  }, [authReady]);

  // Subscribe to owner-private collections when authenticated
  useEffect(() => {
    if (!authReady || !user) {
      setOwnerMonths([]);
      setOwnerIncidents([]);
      syncedLocalOnSignInRef.current = null;
      return;
    }

    const monthsQuery = query(
      collection(db, 'crime_months'),
      where('ownerId', '==', user.uid),
      limit(100)
    );

    const unsubMonths = onSnapshot(
      monthsQuery,
      (snapshot) => {
        const loaded: CloudMonthEntry[] = [];
        snapshot.forEach((docSnap) => {
          const mapped = mapMonthDoc(docSnap.data());
          if (mapped) loaded.push(mapped);
        });
        setOwnerMonths(loaded);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, 'crime_months[owner]');
        } catch {
          // surfaced cleanly
        }
      }
    );

    const incidentsQuery = query(
      collection(db, 'tactical_incidents'),
      where('ownerId', '==', user.uid),
      limit(400)
    );

    const unsubIncidents = onSnapshot(
      incidentsQuery,
      (snapshot) => {
        const items: TacticalIncident[] = [];
        snapshot.forEach((docSnap) => {
          const mapped = mapIncidentDoc(docSnap.id, docSnap.data());
          if (mapped) items.push(mapped);
        });
        setOwnerIncidents(items);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, 'tactical_incidents[owner]');
        } catch {
          // surfaced cleanly
        }
      }
    );

    return () => {
      unsubMonths();
      unsubIncidents();
    };
  }, [authReady, user]);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      console.error('Google Sign-In error:', err);
      setAuthError(err?.message || 'No se pudo iniciar sesión con Google.');
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    try {
      await signOut(auth);
    } catch (err) {
      console.error('Sign-Out error:', err);
    }
  }, []);

  const saveCrimeMonthToCloud = useCallback(
    async (year: number, monthKey: string, data: MonthData) => {
      if (!user || !user.emailVerified) return;
      const safeMonth = clampStr(monthKey.toUpperCase().replace(/[^A-Z_]/g, ''), 32, 'ENERO');
      const docId = sanitizeId(`${user.uid}_${year}_${safeMonth}`, 'month');
      const path = `crime_months/${docId}`;
      const publishFlag = user.email === ROOT_ADMIN_EMAIL;

      setSyncingCloud(true);
      try {
        const ref = doc(db, 'crime_months', docId);
        const existingSnap = await getDoc(ref);
        const boundedProvincias = (data.provincias || []).slice(0, 30).map((p) => ({
          name: clampStr(p.name, 80, 'Provincia'),
          robo: Number(p.robo) || 0,
          secuestro: Number(p.secuestro) || 0,
          asesinato: Number(p.asesinato) || 0,
          extorsion: Number(p.extorsion) || 0,
          secuestroExt: Number(p.secuestroExt) || 0,
          total: Number(p.total) || 0,
          rural: Number(p.rural) || 0,
          urbano: Number(p.urbano) || 0,
        }));

        const grandPayload = {
          robo: Number(data.grand?.robo) || 0,
          secuestro: Number(data.grand?.secuestro) || 0,
          asesinato: Number(data.grand?.asesinato) || 0,
          extorsion: Number(data.grand?.extorsion) || 0,
          secuestroExt: Number(data.grand?.secuestroExt) || 0,
          total: Number(data.grand?.total) || 0,
        };

        const payload: Record<string, unknown> = {
          ownerId: user.uid,
          year: clampNum(year, 2020, 2035, 2026),
          month: safeMonth,
          provincias: boundedProvincias,
          grand: grandPayload,
          horarios: data.horarios || {
            madrugada: { robo: 0, secuestro: 0, asesinato: 0, extorsion: 0 },
            manana: { robo: 0, secuestro: 0, asesinato: 0, extorsion: 0 },
            tarde: { robo: 0, secuestro: 0, asesinato: 0, extorsion: 0 },
            noche: { robo: 0, secuestro: 0, asesinato: 0, extorsion: 0 },
          },
          notes: clampStr(data.notes || `Importado ${safeMonth} ${year}`, 2000),
          isPublished: publishFlag,
          updatedAt: serverTimestamp(),
        };

        if (data.flagrancia) payload.flagrancia = data.flagrancia;
        if (data.tentativa) payload.tentativa = data.tentativa;
        if (data.zonaNacional) payload.zonaNacional = data.zonaNacional;
        if (Array.isArray(data.cantones)) {
          payload.cantones = data.cantones.slice(0, 250).map((c) => ({
            prov: clampStr(c.prov, 80, ''),
            canton: clampStr(c.canton, 100, ''),
            robo: Number(c.robo) || 0,
            extorsion: Number(c.extorsion) || 0,
            asesinato: Number(c.asesinato) || 0,
            secuestro: Number(c.secuestro) || 0,
            secuestroExt: Number(c.secuestroExt) || 0,
            total: Number(c.total) || 0,
          }));
        }
        if (Array.isArray(data.horariosProv)) {
          payload.horariosProv = data.horariosProv.slice(0, 30).map((hp) => ({
            prov: clampStr(hp.prov, 80, ''),
            mad: Number(hp.mad) || 0,
            man: Number(hp.man) || 0,
            tar: Number(hp.tar) || 0,
            noc: Number(hp.noc) || 0,
            tot: Number(hp.tot) || 0,
          }));
        }

        if (!existingSnap.exists()) {
          payload.createdAt = serverTimestamp();
        } else {
          payload.createdAt = existingSnap.data().createdAt || serverTimestamp();
        }
        await setDoc(ref, payload);
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, path);
      } finally {
        setSyncingCloud(false);
      }
    },
    [user]
  );

  const saveTacticalIncidents = useCallback(
    async (incidents: TacticalIncident[], replaceExisting = false) => {
      // Update local state immediately so mapping works offline or before sign-in
      setTacticalIncidents((prev) => {
        if (replaceExisting) return incidents;
        const mapById = new globalThis.Map<string, TacticalIncident>();
        prev.forEach((item) => mapById.set(item.id, item));
        incidents.forEach((item) => mapById.set(item.id, item));
        return Array.from(mapById.values());
      });

      if (!user || !user.emailVerified || incidents.length === 0) return;

      const publishFlag = user.email === ROOT_ADMIN_EMAIL;
      setSyncingCloud(true);
      const collectionPath = 'tactical_incidents';
      try {
        // Batch write up to 400 records per batch (safe under Firestore 500 write limit)
        const maxToSync = incidents.slice(0, 400);
        const batch = writeBatch(db);
        maxToSync.forEach((item, idx) => {
          const rawId = item.id || `${idx}`;
          const safeId = rawId.startsWith(`${user.uid}_`)
            ? sanitizeId(rawId, 'inc')
            : sanitizeId(`${user.uid}_${rawId}`, 'inc');
          const ref = doc(db, collectionPath, safeId);
          const payload: Record<string, unknown> = {
            ownerId: user.uid,
            category: item.category,
            province: clampStr(item.province, 80, 'Ecuador'),
            canton: clampStr(item.canton, 100, ''),
            sector: clampStr(item.sector, 160, ''),
            date: clampStr(item.date, 40, ''),
            month: clampStr(item.month, 32, ''),
            year: clampNum(item.year, 2020, 2035, 2026),
            lat: clampNum(item.lat, -90, 90, -1.8312),
            lng: clampNum(item.lng, -180, 180, -78.1834),
            title: clampStr(item.title, 180, 'Incidente'),
            detail: clampStr(item.detail, 500, ''),
            severity: item.severity,
            isPublished: publishFlag,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (item.time) payload.time = clampStr(item.time, 32);
          if (item.motivation) payload.motivation = clampStr(item.motivation, 160);
          if (item.weapon) payload.weapon = clampStr(item.weapon, 160);
          if (item.mobilization) payload.mobilization = clampStr(item.mobilization, 160);
          if (item.modusOperandi) payload.modusOperandi = clampStr(item.modusOperandi, 160);

          batch.set(ref, payload);
        });
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, collectionPath);
      } finally {
        setSyncingCloud(false);
      }
    },
    [user]
  );

  // If the analyst uploaded local tactical coordinates before signing in, automatically push them to Firestore on sign-in
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) return;
    if (syncedLocalOnSignInRef.current === user.uid) return;
    syncedLocalOnSignInRef.current = user.uid;

    const unsyncedLocal = tacticalIncidents.filter((inc) => !inc.ownerId);
    if (unsyncedLocal.length > 0) {
      void saveTacticalIncidents(unsyncedLocal, false).catch(() => {});
    }
  }, [authReady, user, tacticalIncidents, saveTacticalIncidents]);

  const clearTacticalIncidents = useCallback(async () => {
    setTacticalIncidents([]);
    setOwnerIncidents([]);
    if (isAdminUser) setPublishedIncidents([]);
    localStorage.removeItem(LOCAL_TACTICAL_KEY);

    if (!user || !user.emailVerified) return;
    setSyncingCloud(true);
    try {
      const q = query(
        collection(db, 'tactical_incidents'),
        where('ownerId', '==', user.uid),
        limit(400)
      );
      const snap = await getDocs(q);
      if (!snap.empty) {
        const batch = writeBatch(db);
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'tactical_incidents');
    } finally {
      setSyncingCloud(false);
    }
  }, [user, isAdminUser]);

  return (
    <FirebaseContext.Provider
      value={{
        user,
        authReady,
        signingIn,
        authError,
        isAdminUser,
        cloudMonths,
        tacticalIncidents,
        syncingCloud,
        signInWithGoogle,
        signOutUser,
        saveCrimeMonthToCloud,
        saveTacticalIncidents,
        clearTacticalIncidents,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
};

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase debe utilizarse dentro de FirebaseProvider');
  }
  return ctx;
}
