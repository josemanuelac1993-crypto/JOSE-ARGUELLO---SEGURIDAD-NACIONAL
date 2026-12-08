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
import { MonthData, TacticalCategory, TacticalIncident } from '../types/crime';

const LOCAL_TACTICAL_KEY = 'jmac_tactical_incidents_v1';
const ROOT_ADMIN_EMAIL = 'josemanuelac1993@gmail.com';
const FIRESTORE_BATCH_CHUNK = 350;
const FIRESTORE_QUERY_LIMIT = 1500;

interface CloudMonthEntry {
  year: number;
  month: string;
  data: MonthData;
}

export interface TacticalSaveResult {
  savedLocal: number;
  savedCloud: number;
  cloudSynced: boolean;
  needsLogin: boolean;
  error?: string;
}

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  signingIn: boolean;
  authError: string | null;
  clearAuthError: () => void;
  isAdminUser: boolean;
  cloudMonths: CloudMonthEntry[];
  tacticalIncidents: TacticalIncident[];
  unsyncedTacticalCount: number;
  syncingCloud: boolean;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  saveCrimeMonthToCloud: (year: number, monthKey: string, data: MonthData) => Promise<void>;
  saveTacticalIncidents: (
    incidents: TacticalIncident[],
    replaceExisting?: boolean
  ) => Promise<TacticalSaveResult>;
  syncPendingTacticalToCloud: () => Promise<TacticalSaveResult>;
  clearTacticalIncidents: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

const sanitizeId = (raw: string, fallbackPrefix = 'id'): string => {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned.length > 0 ? cleaned : `${fallbackPrefix}_${Date.now()}`;
};

const clampStr = (val: unknown, maxLen: number, fallback = ''): string => {
  const raw = val === undefined || val === null ? '' : typeof val === 'string' ? val : String(val);
  const trimmed = raw.trim();
  const resolved = trimmed.length > 0 ? trimmed : fallback.trim();
  return resolved.slice(0, maxLen);
};

const clampNum = (val: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

const normalizeCategory = (raw: unknown): TacticalCategory => {
  if (raw === 'homicidio' || raw === 'desaparecidos' || raw === 'aprehendidos' || raw === 'armas') {
    return raw;
  }
  return 'homicidio';
};

const normalizeSeverity = (raw: unknown): TacticalIncident['severity'] => {
  if (raw === 'crítico' || raw === 'alto' || raw === 'medio' || raw === 'bajo') {
    return raw;
  }
  return 'alto';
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
    category: normalizeCategory(d.category),
    province: d.province || 'Ecuador',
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
    severity: normalizeSeverity(d.severity),
  };
}

function formatGoogleAuthError(err: any): string {
  const code = String(err?.code || '');
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  if (code === 'auth/unauthorized-domain') {
    return `El dominio "${host}" no está autorizado en Firebase Auth. Agrégalo en Firebase Console → Authentication → Settings → Authorized domains para guardar en la nube.`;
  }
  if (code === 'auth/popup-blocked') {
    return 'El navegador bloqueó la ventana emergente de Google. Habilita los popups para este sitio e intenta nuevamente.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Se cerró la ventana de Google Sign-In antes de completar el acceso.';
  }
  return err?.message || 'No se pudo iniciar sesión con Google.';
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
  const [publishedLoaded, setPublishedLoaded] = useState(false);
  const [ownerLoaded, setOwnerLoaded] = useState(false);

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
  const existingIncidentMetaRef = useRef<Map<string, { createdAt: unknown; ownerId: string }>>(new Map());
  const tacticalIncidentsRef = useRef<TacticalIncident[]>(tacticalIncidents);

  useEffect(() => {
    tacticalIncidentsRef.current = tacticalIncidents;
  }, [tacticalIncidents]);

  const unsyncedTacticalCount = tacticalIncidents.filter((inc) => !inc.ownerId).length;

  // Merge published + owner months cleanly
  useEffect(() => {
    const merged = new globalThis.Map<string, CloudMonthEntry>();
    publishedMonths.forEach((m) => merged.set(`${m.year}_${m.month}`, m));
    ownerMonths.forEach((m) => merged.set(`${m.year}_${m.month}`, m));
    setCloudMonths(Array.from(merged.values()));
  }, [publishedMonths, ownerMonths]);

  // Merge published + owner tactical incidents cleanly WITHOUT overwriting unsynced local uploads
  useEffect(() => {
    if (!publishedLoaded) return;
    if (user && !ownerLoaded) return;

    setTacticalIncidents((prev) => {
      const merged = new globalThis.Map<string, TacticalIncident>();
      publishedIncidents.forEach((inc) => merged.set(inc.id, inc));
      ownerIncidents.forEach((inc) => merged.set(inc.id, inc));

      // Preserve any locally uploaded coordinates not yet pushed to Firestore
      prev.forEach((inc) => {
        if (!inc.ownerId && !merged.has(inc.id)) {
          merged.set(inc.id, inc);
        }
      });

      return Array.from(merged.values());
    });
  }, [publishedIncidents, ownerIncidents, publishedLoaded, ownerLoaded, user]);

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
      limit(FIRESTORE_QUERY_LIMIT)
    );

    const unsubPubIncidents = onSnapshot(
      pubIncidentsQ,
      (snapshot) => {
        const items: TacticalIncident[] = [];
        snapshot.forEach((docSnap) => {
          const raw = docSnap.data();
          if (raw?.createdAt && raw?.ownerId) {
            existingIncidentMetaRef.current.set(docSnap.id, {
              createdAt: raw.createdAt,
              ownerId: raw.ownerId,
            });
          }
          const mapped = mapIncidentDoc(docSnap.id, raw);
          if (mapped) items.push(mapped);
        });
        setPublishedIncidents(items);
        setPublishedLoaded(true);
      },
      (error) => {
        setPublishedLoaded(true);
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
      setOwnerLoaded(false);
      syncedLocalOnSignInRef.current = null;
      return;
    }

    setOwnerLoaded(false);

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
      limit(FIRESTORE_QUERY_LIMIT)
    );

    const unsubIncidents = onSnapshot(
      incidentsQuery,
      (snapshot) => {
        const items: TacticalIncident[] = [];
        snapshot.forEach((docSnap) => {
          const raw = docSnap.data();
          if (raw?.createdAt && raw?.ownerId) {
            existingIncidentMetaRef.current.set(docSnap.id, {
              createdAt: raw.createdAt,
              ownerId: raw.ownerId,
            });
          }
          const mapped = mapIncidentDoc(docSnap.id, raw);
          if (mapped) items.push(mapped);
        });
        setOwnerIncidents(items);
        setOwnerLoaded(true);
      },
      (error) => {
        setOwnerLoaded(true);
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

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      console.error('Google Sign-In error:', err);
      setAuthError(formatGoogleAuthError(err));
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
          ownerId: existingSnap.exists() ? existingSnap.data().ownerId || user.uid : user.uid,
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
    async (incidents: TacticalIncident[], replaceExisting = false): Promise<TacticalSaveResult> => {
      const validIncidents = incidents
        .filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lng))
        .map((item, idx) => ({
          ...item,
          id: sanitizeId(item.id || `inc_${idx}`, 'inc'),
          category: normalizeCategory(item.category),
          province: clampStr(item.province, 80, 'Sin Especificar'),
          canton: clampStr(item.canton, 100, ''),
          sector: clampStr(item.sector, 160, ''),
          date: clampStr(item.date, 40, ''),
          time: item.time ? clampStr(item.time, 32, '') : undefined,
          month: clampStr(item.month, 32, ''),
          year: clampNum(item.year, 2020, 2035, 2026),
          lat: clampNum(item.lat, -90, 90, -1.8312),
          lng: clampNum(item.lng, -180, 180, -78.1834),
          title: clampStr(item.title, 180, 'Evento Georreferenciado'),
          detail: clampStr(item.detail, 500, 'Registro georreferenciado'),
          motivation: item.motivation ? clampStr(item.motivation, 160, '') : undefined,
          weapon: item.weapon ? clampStr(item.weapon, 160, '') : undefined,
          mobilization: item.mobilization ? clampStr(item.mobilization, 160, '') : undefined,
          modusOperandi: item.modusOperandi ? clampStr(item.modusOperandi, 160, '') : undefined,
          severity: normalizeSeverity(item.severity),
        }));

      // Update local state immediately so mapping works even before cloud login
      setTacticalIncidents((prev) => {
        if (replaceExisting) return validIncidents;
        const mapById = new globalThis.Map<string, TacticalIncident>();
        prev.forEach((item) => mapById.set(item.id, item));
        validIncidents.forEach((item) => mapById.set(item.id, item));
        return Array.from(mapById.values());
      });

      if (validIncidents.length === 0) {
        return { savedLocal: 0, savedCloud: 0, cloudSynced: true, needsLogin: false };
      }

      if (!user || !user.emailVerified) {
        return {
          savedLocal: validIncidents.length,
          savedCloud: 0,
          cloudSynced: false,
          needsLogin: true,
        };
      }

      const publishFlag = user.email === ROOT_ADMIN_EMAIL;
      const collectionPath = 'tactical_incidents';
      setSyncingCloud(true);

      try {
        // Fetch current owner documents from Firestore so updates preserve createdAt & ownerId
        const existingDocsSnap = await getDocs(
          query(
            collection(db, collectionPath),
            where('ownerId', '==', user.uid),
            limit(FIRESTORE_QUERY_LIMIT)
          )
        );
        const existingOwnerDocs = new Map<string, { createdAt: unknown; ownerId: string; ref: any }>();
        existingDocsSnap.forEach((d) => {
          const data = d.data();
          existingOwnerDocs.set(d.id, {
            createdAt: data.createdAt,
            ownerId: data.ownerId || user.uid,
            ref: d.ref,
          });
          if (data.createdAt && data.ownerId) {
            existingIncidentMetaRef.current.set(d.id, {
              createdAt: data.createdAt,
              ownerId: data.ownerId,
            });
          }
        });

        const prepared = validIncidents.map((item, idx) => {
          const rawId = item.id || `${idx}`;
          const safeId = rawId.startsWith(`${user.uid}_`)
            ? sanitizeId(rawId, 'inc')
            : sanitizeId(`${user.uid}_${rawId}`, 'inc');
          return { safeId, item };
        });

        const newIdsSet = new Set(prepared.map((p) => p.safeId));

        // If replacing existing dataset, delete old Firestore docs belonging to this user not in the new batch
        if (replaceExisting) {
          const staleRefs = Array.from(existingOwnerDocs.entries())
            .filter(([docId]) => !newIdsSet.has(docId))
            .map(([, meta]) => meta.ref);

          for (let i = 0; i < staleRefs.length; i += FIRESTORE_BATCH_CHUNK) {
            const delChunk = staleRefs.slice(i, i + FIRESTORE_BATCH_CHUNK);
            const delBatch = writeBatch(db);
            delChunk.forEach((ref) => delBatch.delete(ref));
            await delBatch.commit();
          }
        }

        // Write all incidents in chunks of 350 (supports > 400 rows across 4 Excel sheets)
        for (let i = 0; i < prepared.length; i += FIRESTORE_BATCH_CHUNK) {
          const chunk = prepared.slice(i, i + FIRESTORE_BATCH_CHUNK);
          const batch = writeBatch(db);

          chunk.forEach(({ safeId, item }) => {
            const ref = doc(db, collectionPath, safeId);
            const existingMeta =
              existingOwnerDocs.get(safeId) || existingIncidentMetaRef.current.get(safeId);

            const isExisting = Boolean(existingMeta?.createdAt);
            const payload: Record<string, unknown> = {
              ownerId: isExisting ? existingMeta!.ownerId : user.uid,
              category: item.category,
              province: item.province,
              canton: item.canton,
              sector: item.sector,
              date: item.date,
              month: item.month,
              year: item.year,
              lat: item.lat,
              lng: item.lng,
              title: item.title,
              detail: item.detail,
              severity: item.severity,
              isPublished: publishFlag,
              createdAt: isExisting ? existingMeta!.createdAt : serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            if (item.time) payload.time = item.time;
            if (item.motivation) payload.motivation = item.motivation;
            if (item.weapon) payload.weapon = item.weapon;
            if (item.mobilization) payload.mobilization = item.mobilization;
            if (item.modusOperandi) payload.modusOperandi = item.modusOperandi;

            batch.set(ref, payload);
          });

          await batch.commit();
        }

        // Mark synced items locally with canonical IDs and ownerId immediately
        const syncedItems: TacticalIncident[] = prepared.map(({ safeId, item }) => ({
          ...item,
          id: safeId,
          ownerId: existingOwnerDocs.get(safeId)?.ownerId || user.uid,
        }));

        setTacticalIncidents((prev) => {
          if (replaceExisting) return syncedItems;
          const mapById = new globalThis.Map<string, TacticalIncident>();
          const oldUnsyncedToCanonical = new Set(validIncidents.map((v) => v.id));
          prev.forEach((p) => {
            if (!oldUnsyncedToCanonical.has(p.id)) {
              mapById.set(p.id, p);
            }
          });
          syncedItems.forEach((s) => mapById.set(s.id, s));
          return Array.from(mapById.values());
        });

        return {
          savedLocal: validIncidents.length,
          savedCloud: prepared.length,
          cloudSynced: true,
          needsLogin: false,
        };
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.WRITE, collectionPath);
        } catch (wrappedErr: any) {
          const rawMsg = error instanceof Error ? error.message : String(error);
          return {
            savedLocal: validIncidents.length,
            savedCloud: 0,
            cloudSynced: false,
            needsLogin: false,
            error: rawMsg.includes('Missing or insufficient permissions')
              ? 'Firebase rechazó el guardado por permisos insuficientes. Verifica que tu sesión de Google esté verificada.'
              : wrappedErr?.message || rawMsg,
          };
        }
      } finally {
        setSyncingCloud(false);
      }
    },
    [user]
  );

  const syncPendingTacticalToCloud = useCallback(async (): Promise<TacticalSaveResult> => {
    const unsynced = tacticalIncidentsRef.current.filter((inc) => !inc.ownerId);
    if (unsynced.length === 0) {
      return {
        savedLocal: 0,
        savedCloud: 0,
        cloudSynced: true,
        needsLogin: !user || !user.emailVerified,
      };
    }
    return saveTacticalIncidents(unsynced, false);
  }, [saveTacticalIncidents, user]);

  // Automatically push locally uploaded tactical coordinates to Firestore once user signs in & owner snapshot settles
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified || !ownerLoaded) return;
    if (syncedLocalOnSignInRef.current === user.uid) return;
    syncedLocalOnSignInRef.current = user.uid;

    const unsyncedLocal = tacticalIncidentsRef.current.filter((inc) => !inc.ownerId);
    if (unsyncedLocal.length > 0) {
      void saveTacticalIncidents(unsyncedLocal, false);
    }
  }, [authReady, user, ownerLoaded, saveTacticalIncidents]);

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
        limit(FIRESTORE_QUERY_LIMIT)
      );
      const snap = await getDocs(q);
      if (!snap.empty) {
        for (let i = 0; i < snap.docs.length; i += FIRESTORE_BATCH_CHUNK) {
          const chunk = snap.docs.slice(i, i + FIRESTORE_BATCH_CHUNK);
          const batch = writeBatch(db);
          chunk.forEach((d) => batch.delete(d.ref));
          await batch.commit();
        }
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
        clearAuthError,
        isAdminUser,
        cloudMonths,
        tacticalIncidents,
        unsyncedTacticalCount,
        syncingCloud,
        signInWithGoogle,
        signOutUser,
        saveCrimeMonthToCloud,
        saveTacticalIncidents,
        syncPendingTacticalToCloud,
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
