import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  APIProvider,
  Map,
  AdvancedMarker,
  InfoWindow,
  useMap,
  useApiLoadingStatus,
  APILoadingStatus,
} from '@vis.gl/react-google-maps';
import { ProvinceData, TacticalCategory, TacticalIncident } from '../types/crime';
import { EcuadorVectorMap } from './EcuadorVectorMap';
import {
  MapPin,
  Navigation,
  Building2,
  Trees,
  Crosshair,
  UserX,
  ShieldAlert,
  Siren,
  Calendar,
  Clock,
  AlertCircle,
  Car,
  FileText,
  AlertTriangle,
  RefreshCw,
  Loader2,
} from 'lucide-react';

interface Props {
  provincias: ProvinceData[];
  selectedField: 'total' | 'robo' | 'extorsion' | 'asesinato' | 'secuestro';
  selectedProvince?: string;
  onSelectProvince?: (provName: string) => void;
  apiKey?: string;
  tacticalIncidents?: TacticalIncident[];
  focusedIncident?: TacticalIncident | null;
  onSelectIncident?: (incident: TacticalIncident | null) => void;
  cinemaMode?: boolean;
  showProvincesLayer?: boolean;
  showTacticalLayer?: boolean;
}

// Coordinates for the 24 provinces of Ecuador
const PROVINCE_COORDINATES: Record<string, { lat: number; lng: number }> = {
  'guayas': { lat: -2.1894, lng: -79.8891 },
  'pichincha': { lat: -0.1807, lng: -78.4678 },
  'manabí': { lat: -1.0543, lng: -80.4526 },
  'manabi': { lat: -1.0543, lng: -80.4526 },
  'los ríos': { lat: -1.5598, lng: -79.4588 },
  'los rios': { lat: -1.5598, lng: -79.4588 },
  'el oro': { lat: -3.2581, lng: -79.9554 },
  'esmeraldas': { lat: 0.9682, lng: -79.6517 },
  'santa elena': { lat: -2.2262, lng: -80.8587 },
  'sto. domingo': { lat: -0.2530, lng: -79.1754 },
  'santo domingo': { lat: -0.2530, lng: -79.1754 },
  'azuay': { lat: -2.9001, lng: -79.0059 },
  'loja': { lat: -3.9931, lng: -79.2042 },
  'chimborazo': { lat: -1.6636, lng: -78.6546 },
  'tungurahua': { lat: -1.2491, lng: -78.6168 },
  'imbabura': { lat: 0.3517, lng: -78.1223 },
  'cotopaxi': { lat: -0.9316, lng: -78.6155 },
  'cañar': { lat: -2.5597, lng: -78.9386 },
  'canar': { lat: -2.5597, lng: -78.9386 },
  'bolívar': { lat: -1.5916, lng: -79.0041 },
  'bolivar': { lat: -1.5916, lng: -79.0041 },
  'carchi': { lat: 0.8123, lng: -77.7173 },
  'napo': { lat: -0.9938, lng: -77.8129 },
  'pastaza': { lat: -1.4883, lng: -77.9986 },
  'morona s.': { lat: -2.3087, lng: -78.1186 },
  'morona santiago': { lat: -2.3087, lng: -78.1186 },
  'zamora c.': { lat: -4.0692, lng: -78.9566 },
  'zamora chinchipe': { lat: -4.0692, lng: -78.9566 },
  'sucumbíos': { lat: 0.0847, lng: -76.8828 },
  'sucumbios': { lat: 0.0847, lng: -76.8828 },
  'orellana': { lat: -0.4636, lng: -76.9875 },
  'galápagos': { lat: -0.9538, lng: -90.9656 },
  'galapagos': { lat: -0.9538, lng: -90.9656 }
};

const TACTICAL_CATEGORY_META: Record<
  TacticalCategory,
  { label: string; pinBg: string; border: string; badge: string }
> = {
  homicidio: {
    label: 'Homicidio',
    pinBg: 'bg-red-600 text-white',
    border: 'border-white ring-2 ring-red-600/80',
    badge: 'bg-red-100 text-red-800 border-red-300',
  },
  desaparecidos: {
    label: 'Desaparecido',
    pinBg: 'bg-amber-500 text-white',
    border: 'border-white ring-2 ring-amber-500/80',
    badge: 'bg-amber-100 text-amber-800 border-amber-300',
  },
  aprehendidos: {
    label: 'Aprehendido',
    pinBg: 'bg-blue-600 text-white',
    border: 'border-white ring-2 ring-blue-600/80',
    badge: 'bg-blue-100 text-blue-800 border-blue-300',
  },
  armas: {
    label: 'Armas Ilícitas',
    pinBg: 'bg-violet-600 text-white',
    border: 'border-white ring-2 ring-violet-600/80',
    badge: 'bg-violet-100 text-violet-800 border-violet-300',
  },
};

function describeMapsFailure(code: string | null): { title: string; detail: string } {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'este dominio';
  switch (code) {
    case 'MISSING_API_KEY':
      return {
        title: 'Falta configurar VITE_GOOGLE_MAPS_API_KEY en el despliegue',
        detail:
          'Agrega VITE_GOOGLE_MAPS_API_KEY en Vercel → Project Settings → Environment Variables y vuelve a ejecutar un Redeploy (o asegúrate de que /api/maps-config responda con la clave).',
      };
    case 'RefererNotAllowedMapError':
      return {
        title: 'Dominio no autorizado en Google Cloud (RefererNotAllowedMapError)',
        detail: `Tu API Key de Google Maps restringe el acceso y no incluye "${origin}/*". Agrégalo en Google Cloud Console → APIs & Services → Credentials → HTTP referrers.`,
      };
    case 'InvalidKeyMapError':
    case 'ExpiredKeyMapError':
    case 'DeletedApiProjectMapError':
      return {
        title: `Clave de Google Maps inválida o expirada (${code})`,
        detail:
          'Verifica en Vercel que VITE_GOOGLE_MAPS_API_KEY contenga una API Key activa de Google Cloud (sin espacios extras ni comillas).',
      };
    case 'ApiNotActivatedMapError':
      return {
        title: 'Maps JavaScript API no está habilitada (ApiNotActivatedMapError)',
        detail:
          'Activa "Maps JavaScript API" en tu proyecto de Google Cloud Console → APIs & Services → Library.',
      };
    case 'BillingNotEnabledMapError':
      return {
        title: 'Facturación no habilitada en Google Cloud (BillingNotEnabledMapError)',
        detail:
          'Vincula una cuenta de facturación activa al proyecto de Google Cloud donde creaste la API Key para habilitar los mapas en producción.',
      };
    case 'OverQuotaMapError':
    case 'QuotaExceededError':
      return {
        title: 'Límite de cuota de Google Maps alcanzado',
        detail:
          'La cuota diaria de la clave actual se agotó. Usa una API Key de tu propio proyecto de Google Cloud en producción.',
      };
    default:
      return {
        title: 'No se pudo inicializar Google Maps en este navegador',
        detail:
          'Revisa la consola del navegador (F12) y verifica que VITE_GOOGLE_MAPS_API_KEY sea válida y autorice el dominio actual. Mientras tanto, el mapa vectorial de respaldo sigue operativo.',
      };
  }
}

// Monitor @vis.gl/react-google-maps loading lifecycle inside APIProvider
const ApiStatusWatcher: React.FC<{ onFailure: (code: string) => void }> = ({ onFailure }) => {
  const status = useApiLoadingStatus();

  useEffect(() => {
    if (status === APILoadingStatus.AUTH_FAILURE) {
      onFailure('AuthFailureMapError');
    } else if (status === APILoadingStatus.FAILED) {
      onFailure('ScriptLoadFailed');
    }
  }, [status, onFailure]);

  return null;
};

// Component to handle map camera center controls and coordinate bounds fitting
const MapController: React.FC<{
  selectedProvince?: string;
  resetVersion: number;
  tacticalIncidents: TacticalIncident[];
  focusedIncident?: TacticalIncident | null;
  showTacticalLayer: boolean;
}> = ({
  selectedProvince,
  resetVersion,
  tacticalIncidents,
  focusedIncident,
  showTacticalLayer,
}) => {
  const map = useMap('ecuador-main-map');
  const prevProvinceRef = useRef<string | undefined>(selectedProvince);
  const prevShowTacticalRef = useRef<boolean>(showTacticalLayer);

  useEffect(() => {
    if (!map) return;
    if (selectedProvince && selectedProvince !== 'all') {
      const coords = PROVINCE_COORDINATES[selectedProvince.toLowerCase().trim()];
      if (coords) {
        map.panTo(coords);
        map.setZoom(9);
      }
    } else if (prevProvinceRef.current && prevProvinceRef.current !== 'all') {
      map.panTo({ lat: -1.8312, lng: -78.1834 });
      map.setZoom(7);
    }
    prevProvinceRef.current = selectedProvince;
  }, [map, selectedProvince]);

  useEffect(() => {
    if (!map || !focusedIncident) return;
    if (Number.isFinite(focusedIncident.lat) && Number.isFinite(focusedIncident.lng)) {
      map.panTo({ lat: focusedIncident.lat, lng: focusedIncident.lng });
      map.setZoom(14);
    }
  }, [map, focusedIncident]);

  useEffect(() => {
    if (!map) return;
    if (showTacticalLayer && tacticalIncidents.length > 0) {
      const gMaps = (window as any).google?.maps;
      if (!gMaps?.LatLngBounds) return;
      if (tacticalIncidents.length === 1) {
        map.panTo({ lat: tacticalIncidents[0].lat, lng: tacticalIncidents[0].lng });
        map.setZoom(13);
      } else {
        const bounds = new gMaps.LatLngBounds();
        tacticalIncidents.slice(0, 350).forEach((inc) => {
          if (Number.isFinite(inc.lat) && Number.isFinite(inc.lng)) {
            bounds.extend({ lat: inc.lat, lng: inc.lng });
          }
        });
        map.fitBounds(bounds, 60);
      }
    } else if (prevShowTacticalRef.current && (!showTacticalLayer || tacticalIncidents.length === 0)) {
      if (!selectedProvince || selectedProvince === 'all') {
        map.panTo({ lat: -1.8312, lng: -78.1834 });
        map.setZoom(7);
      }
    }
    prevShowTacticalRef.current = showTacticalLayer;
  }, [map, tacticalIncidents, showTacticalLayer, selectedProvince]);

  useEffect(() => {
    if (!map || resetVersion === 0) return;
    map.panTo({ lat: -1.8312, lng: -78.1834 });
    map.setZoom(7);
  }, [map, resetVersion]);

  return null;
};

export const EcuadorGoogleMap: React.FC<Props> = ({
  provincias,
  selectedField,
  selectedProvince,
  onSelectProvince,
  apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '',
  tacticalIncidents = [],
  focusedIncident = null,
  onSelectIncident,
  cinemaMode = true,
  showProvincesLayer = true,
  showTacticalLayer = true,
}) => {
  const buildTimeKey = (apiKey || '').trim();
  const [resolvedApiKey, setResolvedApiKey] = useState<string>(buildTimeKey);
  const [checkingRuntimeKey, setCheckingRuntimeKey] = useState<boolean>(() => !buildTimeKey);
  const [activeMarkerProv, setActiveMarkerProv] = useState<ProvinceData | null>(null);
  const [activeIncident, setActiveIncident] = useState<TacticalIncident | null>(null);
  const [mapType, setMapType] = useState<'roadmap' | 'satellite' | 'hybrid' | 'terrain'>('roadmap');
  const [mapsUnavailable, setMapsUnavailable] = useState<boolean>(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [resetVersion, setResetVersion] = useState<number>(0);
  const [retryCount, setRetryCount] = useState<number>(0);

  // If Vite build-time VITE_GOOGLE_MAPS_API_KEY was empty (e.g. set in Vercel after build or named GOOGLE_MAPS_API_KEY), check runtime /api/maps-config
  useEffect(() => {
    if (buildTimeKey) {
      setResolvedApiKey(buildTimeKey);
      setCheckingRuntimeKey(false);
      return;
    }

    let cancelled = false;
    setCheckingRuntimeKey(true);
    fetch('/api/maps-config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        const runtimeKey = typeof data?.apiKey === 'string' ? data.apiKey.trim() : '';
        if (runtimeKey) {
          setResolvedApiKey(runtimeKey);
          setMapsUnavailable(false);
          setErrorCode(null);
        } else {
          setErrorCode('MISSING_API_KEY');
          setMapsUnavailable(true);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setErrorCode('MISSING_API_KEY');
        setMapsUnavailable(true);
      })
      .finally(() => {
        if (!cancelled) setCheckingRuntimeKey(false);
      });

    return () => {
      cancelled = true;
    };
  }, [buildTimeKey, retryCount]);

  useEffect(() => {
    if (focusedIncident) {
      setActiveIncident(focusedIncident);
      setActiveMarkerProv(null);
    }
  }, [focusedIncident]);

  useEffect(() => {
    if (!showProvincesLayer) setActiveMarkerProv(null);
  }, [showProvincesLayer]);

  useEffect(() => {
    if (!showTacticalLayer) setActiveIncident(null);
  }, [showTacticalLayer]);

  useEffect(() => {
    const handleQuotaExceeded = () => {
      setErrorCode((prev) => prev || 'OverQuotaMapError');
      setMapsUnavailable(true);
    };
    const handleMapsError = (ev: Event) => {
      const code = (ev as CustomEvent<{ code?: string }>).detail?.code || 'AuthFailureMapError';
      setErrorCode((prev) =>
        prev && prev !== 'AuthFailureMapError' && code === 'AuthFailureMapError' ? prev : code
      );
      setMapsUnavailable(true);
    };
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    window.addEventListener('gmp-maps-error', handleMapsError);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
      window.removeEventListener('gmp-maps-error', handleMapsError);
    };
  }, []);

  const totalDelitos = useMemo(() => {
    return provincias.reduce((acc, p) => acc + ((p as any)[selectedField] || 0), 0) || 1;
  }, [provincias, selectedField]);

  const maxVal = useMemo(() => {
    return Math.max(...provincias.map((p) => (p as any)[selectedField] || 0), 1);
  }, [provincias, selectedField]);

  const visibleTactical = useMemo(() => {
    if (!showTacticalLayer) return [];
    return tacticalIncidents
      .filter((inc) => Number.isFinite(inc.lat) && Number.isFinite(inc.lng))
      .slice(0, 350);
  }, [tacticalIncidents, showTacticalLayer]);

  if (checkingRuntimeKey) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 flex items-center justify-center gap-3 text-slate-600 text-xs font-semibold shadow-xs">
        <Loader2 className="w-5 h-5 animate-spin text-blue-700" />
        <span>Inicializando configuración de Google Maps...</span>
      </div>
    );
  }

  if (mapsUnavailable || !resolvedApiKey) {
    const diag = describeMapsFailure(errorCode || (!resolvedApiKey ? 'MISSING_API_KEY' : null));
    return (
      <div className="space-y-3">
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 text-xs text-amber-950 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4.5 h-4.5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-heading font-bold text-sm text-amber-950">{diag.title}</div>
              <p className="text-amber-900/90 mt-0.5 leading-relaxed">{diag.detail}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setMapsUnavailable(false);
              setErrorCode(null);
              setRetryCount((c) => c + 1);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-900 hover:bg-amber-800 text-white font-bold uppercase tracking-wider text-[11px] shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Reintentar</span>
          </button>
        </div>

        <EcuadorVectorMap
          provincias={provincias}
          selectedField={selectedField}
          selectedProvince={selectedProvince}
          onSelectProvince={onSelectProvince}
        />
      </div>
    );
  }

  // Color & intensity mapping for security level
  const getMarkerRiskStyle = (val: number, isSelected: boolean) => {
    const ratio = val / maxVal;
    if (isSelected) {
      return {
        bg: 'bg-amber-500 text-white border-2 border-white ring-2 ring-amber-500 shadow-xl',
        badge: 'bg-amber-600 text-white',
        level: 'Seleccionado'
      };
    }
    if (ratio > 0.6) {
      return {
        bg: 'bg-red-600 text-white border border-red-700 shadow-lg',
        badge: 'bg-red-700 text-white',
        level: 'Crítico'
      };
    }
    if (ratio > 0.3) {
      return {
        bg: 'bg-orange-500 text-white border border-orange-600 shadow-md',
        badge: 'bg-orange-600 text-white',
        level: 'Alto'
      };
    }
    if (ratio > 0.1) {
      return {
        bg: 'bg-blue-600 text-white border border-blue-700 shadow-sm',
        badge: 'bg-blue-700 text-white',
        level: 'Medio'
      };
    }
    return {
      bg: 'bg-slate-700 text-slate-100 border border-slate-600',
      badge: 'bg-slate-800 text-slate-200',
      level: 'Bajo'
    };
  };

  const renderCategoryIcon = (cat: TacticalCategory) => {
    if (cat === 'homicidio') return <Crosshair className="w-3 h-3" />;
    if (cat === 'desaparecidos') return <UserX className="w-3 h-3" />;
    if (cat === 'aprehendidos') return <Siren className="w-3 h-3" />;
    return <ShieldAlert className="w-3 h-3" />;
  };

  const resetCenter = () => {
    if (onSelectProvince) onSelectProvince('all');
    if (onSelectIncident) onSelectIncident(null);
    setActiveMarkerProv(null);
    setActiveIncident(null);
    setResetVersion((v) => v + 1);
  };

  return (
    <div className="bg-white border border-slate-200/90 rounded-xl overflow-hidden shadow-sm flex flex-col">
      {/* Map Control Header */}
      <div className="bg-slate-50/80 px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded bg-blue-100 text-blue-800 flex items-center justify-center font-bold text-xs">
            <MapPin className="w-4 h-4" />
          </div>
          <div>
            <div className="font-heading text-sm font-bold uppercase tracking-wider text-slate-900 leading-none flex flex-wrap items-center gap-2">
              <span>Mapa Operacional Google Maps · Ecuador</span>
              {showProvincesLayer && !showTacticalLayer && (
                <span className="text-[10px] font-mono-numbers bg-blue-100 text-blue-800 border border-blue-200 px-2 py-0.5 rounded-full">
                  Capa Territorial (24 Provincias)
                </span>
              )}
              {!showProvincesLayer && showTacticalLayer && (
                <span className="text-[10px] font-mono-numbers bg-rose-100 text-rose-800 border border-rose-200 px-2 py-0.5 rounded-full">
                  Capa Datos Excel ({visibleTactical.length} sucesos)
                </span>
              )}
              {showProvincesLayer && showTacticalLayer && (
                <span className="text-[10px] font-mono-numbers bg-indigo-100 text-indigo-800 border border-indigo-200 px-2 py-0.5 rounded-full">
                  Vista Combinada ({visibleTactical.length} pines + 24 Provincias)
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {showTacticalLayer && !showProvincesLayer
                ? 'Mostrando exclusivamente registros georreferenciados cargados desde Excel · Haz clic en un pin para ver fecha, motivación, arma y movilización'
                : showProvincesLayer && !showTacticalLayer
                  ? 'Mostrando consolidado estadístico territorial por provincia · Haz clic en una provincia para inspeccionar'
                  : 'Georreferenciación provincial y pines tácticos por coordenadas · Haz clic en un marcador para inspeccionar'}
            </div>
          </div>
        </div>

        {/* View Controls */}
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5 text-xs font-semibold">
            <button
              onClick={() => setMapType('roadmap')}
              className={`px-2.5 py-1 rounded text-[11px] font-heading uppercase tracking-wider transition-colors cursor-pointer ${
                mapType === 'roadmap' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Estándar
            </button>
            <button
              onClick={() => setMapType('terrain')}
              className={`px-2.5 py-1 rounded text-[11px] font-heading uppercase tracking-wider transition-colors cursor-pointer ${
                mapType === 'terrain' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Relieve
            </button>
            <button
              onClick={() => setMapType('hybrid')}
              className={`px-2.5 py-1 rounded text-[11px] font-heading uppercase tracking-wider transition-colors cursor-pointer ${
                mapType === 'hybrid' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Satélite
            </button>
          </div>

          <button
            onClick={resetCenter}
            className="flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 transition-colors shadow-2xs cursor-pointer"
            title="Centrar mapa en Ecuador"
          >
            <Navigation className="w-3.5 h-3.5 text-blue-600" />
            <span>Centrar</span>
          </button>
        </div>
      </div>

      {/* Map Container — Cinema Mode uses extra wide + tall viewport */}
      <div className={`relative w-full transition-all duration-300 ${cinemaMode ? 'h-[600px] xl:h-[680px]' : 'h-[520px]'}`}>
        <APIProvider
          key={`${resolvedApiKey}_${retryCount}`}
          apiKey={resolvedApiKey}
          language="es"
          region="EC"
          libraries={['marker']}
          onError={(err) => {
            console.error('Error al cargar Google Maps JavaScript API:', err);
            setErrorCode((prev) => prev || 'ScriptLoadFailed');
            setMapsUnavailable(true);
          }}
        >
          <ApiStatusWatcher
            onFailure={(code) => {
              setErrorCode((prev) =>
                prev && prev !== 'AuthFailureMapError' && code === 'AuthFailureMapError' ? prev : code
              );
              setMapsUnavailable(true);
            }}
          />
          <Map
            id="ecuador-main-map"
            mapId="DEMO_MAP_ID"
            defaultCenter={{ lat: -1.8312, lng: -78.1834 }}
            defaultZoom={7}
            minZoom={5}
            maxZoom={18}
            mapTypeId={mapType}
            gestureHandling="cooperative"
            disableDefaultUI={false}
            internalUsageAttributionIds={["gmp_mcp_codeassist_v1_aistudio"]}
            style={{ width: '100%', height: '100%' }}
            className="w-full h-full"
          >
            <MapController
              selectedProvince={selectedProvince}
              resetVersion={resetVersion}
              tacticalIncidents={visibleTactical}
              focusedIncident={focusedIncident}
              showTacticalLayer={showTacticalLayer}
            />

            {/* Provincial Statistical Markers */}
            {showProvincesLayer &&
              provincias.map((prov) => {
                const coords = PROVINCE_COORDINATES[prov.name.toLowerCase().trim()];
                if (!coords) return null;

                const val = (prov as any)[selectedField] || 0;
                const isSelected = selectedProvince?.toLowerCase() === prov.name.toLowerCase();
                const style = getMarkerRiskStyle(val, isSelected);

                return (
                  <AdvancedMarker
                    key={prov.name}
                    position={coords}
                    title={`${prov.name}: ${val.toLocaleString()}`}
                    onClick={() => {
                      setActiveIncident(null);
                      setActiveMarkerProv(prov);
                      if (onSelectProvince) {
                        onSelectProvince(isSelected ? 'all' : prov.name);
                      }
                    }}
                  >
                    <div
                      className={`cursor-pointer rounded-full flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold transition-all transform hover:scale-110 active:scale-95 ${style.bg}`}
                    >
                      <span className="font-heading text-xs uppercase tracking-tight">{prov.name}</span>
                      <span className="font-mono-numbers text-[11px] px-1.5 py-0.2 rounded-full bg-black/25">
                        {val.toLocaleString()}
                      </span>
                    </div>
                  </AdvancedMarker>
                );
              })}

            {/* Georeferenced Tactical Incident Coordinate Pins */}
            {visibleTactical.map((inc) => {
              const meta = TACTICAL_CATEGORY_META[inc.category] || TACTICAL_CATEGORY_META.homicidio;
              const isFocused = activeIncident?.id === inc.id;
              return (
                <AdvancedMarker
                  key={inc.id}
                  position={{ lat: inc.lat, lng: inc.lng }}
                  title={`${meta.label}: ${inc.title}`}
                  onClick={() => {
                    setActiveMarkerProv(null);
                    setActiveIncident(inc);
                    if (onSelectIncident) onSelectIncident(inc);
                  }}
                >
                  <div
                    className={`cursor-pointer w-7 h-7 rounded-full flex items-center justify-center shadow-lg transition-transform hover:scale-125 ${meta.pinBg} ${meta.border} ${
                      isFocused ? 'scale-125 ring-4 ring-slate-900' : ''
                    }`}
                  >
                    {renderCategoryIcon(inc.category)}
                  </div>
                </AdvancedMarker>
              );
            })}

            {/* InfoWindow for Clicked Province */}
            {activeMarkerProv && PROVINCE_COORDINATES[activeMarkerProv.name.toLowerCase().trim()] && (
              <InfoWindow
                position={PROVINCE_COORDINATES[activeMarkerProv.name.toLowerCase().trim()]}
                onCloseClick={() => setActiveMarkerProv(null)}
                pixelOffset={[0, -32]}
              >
                <div className="p-1 max-w-[260px] text-slate-800 font-body">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-1.5 mb-2">
                    <div>
                      <h4 className="font-heading text-base font-bold text-slate-900 uppercase leading-none">
                        {activeMarkerProv.name}
                      </h4>
                      <span className="text-[10px] text-slate-500 font-mono-numbers">
                        {(((activeMarkerProv as any)[selectedField] || 0) / totalDelitos * 100).toFixed(1)}% del total nacional
                      </span>
                    </div>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200">
                      Total: {activeMarkerProv.total.toLocaleString()}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs font-mono-numbers mb-2.5">
                    <div className="bg-slate-50 p-1.5 rounded border border-slate-100">
                      <span className="text-[10px] text-slate-500 uppercase block">Robos</span>
                      <span className="font-bold text-slate-800">{activeMarkerProv.robo.toLocaleString()}</span>
                    </div>
                    <div className="bg-slate-50 p-1.5 rounded border border-slate-100">
                      <span className="text-[10px] text-slate-500 uppercase block">Extorsiones</span>
                      <span className="font-bold text-amber-700">{activeMarkerProv.extorsion.toLocaleString()}</span>
                    </div>
                    <div className="bg-slate-50 p-1.5 rounded border border-slate-100">
                      <span className="text-[10px] text-slate-500 uppercase block">Asesinatos</span>
                      <span className="font-bold text-red-600">{activeMarkerProv.asesinato.toLocaleString()}</span>
                    </div>
                    <div className="bg-slate-50 p-1.5 rounded border border-slate-100">
                      <span className="text-[10px] text-slate-500 uppercase block">Secuestros</span>
                      <span className="font-bold text-slate-800">
                        {(activeMarkerProv.secuestro + (activeMarkerProv.secuestroExt || 0)).toLocaleString()}
                      </span>
                    </div>
                  </div>

                  {activeMarkerProv.urbano !== undefined && activeMarkerProv.rural !== undefined && (
                    <div className="flex items-center justify-between text-[11px] text-slate-600 border-t border-slate-100 pt-1.5 mb-2">
                      <span className="flex items-center gap-1">
                        <Building2 className="w-3 h-3 text-blue-600" /> Urbano: {activeMarkerProv.urbano}
                      </span>
                      <span className="flex items-center gap-1">
                        <Trees className="w-3 h-3 text-emerald-600" /> Rural: {activeMarkerProv.rural}
                      </span>
                    </div>
                  )}

                  <button
                    onClick={() => {
                      if (onSelectProvince) {
                        onSelectProvince(activeMarkerProv.name);
                      }
                      setActiveMarkerProv(null);
                    }}
                    className="w-full py-1 rounded bg-slate-900 hover:bg-slate-800 text-white font-heading text-xs font-bold uppercase tracking-wider transition-colors text-center cursor-pointer"
                  >
                    Filtrar Todo el Tablero
                  </button>
                </div>
              </InfoWindow>
            )}

            {/* InfoWindow for Clicked Georeferenced Tactical Incident */}
            {activeIncident && (
              <InfoWindow
                position={{ lat: activeIncident.lat, lng: activeIncident.lng }}
                onCloseClick={() => {
                  setActiveIncident(null);
                  if (onSelectIncident) onSelectIncident(null);
                }}
                pixelOffset={[0, -28]}
              >
                <div className="p-2 max-w-[310px] min-w-[250px] text-slate-800 font-body space-y-2">
                  {/* Category Badge & Coordinates */}
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                        (TACTICAL_CATEGORY_META[activeIncident.category] || TACTICAL_CATEGORY_META.homicidio).badge
                      }`}
                    >
                      {(TACTICAL_CATEGORY_META[activeIncident.category] || TACTICAL_CATEGORY_META.homicidio).label}
                    </span>
                    <span className="text-[10px] font-mono-numbers text-slate-500">
                      {activeIncident.lat.toFixed(5)}, {activeIncident.lng.toFixed(5)}
                    </span>
                  </div>

                  {/* Event Title & Modus Operandi */}
                  <div>
                    <h4 className="font-heading text-sm font-bold text-slate-900 leading-snug">
                      {activeIncident.title}
                    </h4>
                    {activeIncident.modusOperandi &&
                      activeIncident.modusOperandi.trim().toLowerCase() !== activeIncident.title.trim().toLowerCase() && (
                        <div className="text-[11px] font-semibold text-slate-600 mt-0.5">
                          Modalidad: {activeIncident.modusOperandi}
                        </div>
                      )}
                  </div>

                  {/* Date & Time Highlight */}
                  <div className="flex flex-wrap items-center gap-2 bg-slate-900 text-white rounded-md px-2.5 py-1.5 text-[11px] font-mono-numbers">
                    <span className="inline-flex items-center gap-1 font-bold">
                      <Calendar className="w-3.5 h-3.5 text-amber-400" />
                      <span>
                        {activeIncident.date ||
                          `${activeIncident.month ? activeIncident.month + ' ' : ''}${activeIncident.year}` ||
                          'Fecha no registrada'}
                      </span>
                    </span>
                    {activeIncident.time && (
                      <span className="inline-flex items-center gap-1 text-slate-300 border-l border-slate-700 pl-2">
                        <Clock className="w-3 h-3 text-sky-400" />
                        <span>{activeIncident.time}</span>
                      </span>
                    )}
                  </div>

                  {/* Location */}
                  <div className="text-[11px] text-slate-700 leading-snug">
                    <div>
                      <strong className="text-slate-900">{activeIncident.province}</strong>
                      {activeIncident.canton ? ` · ${activeIncident.canton}` : ''}
                    </div>
                    {activeIncident.sector && (
                      <div className="text-slate-500 mt-0.5">Sector: {activeIncident.sector}</div>
                    )}
                  </div>

                  {/* Tactical Fields Grid: Motivación, Arma / Objeto, Movilización */}
                  <div className="grid grid-cols-1 gap-1.5 text-[11px] bg-slate-50 border border-slate-200/80 rounded-lg p-2">
                    <div className="flex items-start gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block leading-none">
                          Motivación
                        </span>
                        <span className="font-semibold text-slate-800">
                          {activeIncident.motivation || 'Por determinar'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-start gap-1.5 pt-1 border-t border-slate-200/70">
                      <ShieldAlert className="w-3.5 h-3.5 text-violet-600 shrink-0 mt-0.5" />
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block leading-none">
                          Tipo de Arma / Objeto
                        </span>
                        <span className="font-semibold text-slate-800">
                          {activeIncident.weapon || 'No especificado'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-start gap-1.5 pt-1 border-t border-slate-200/70">
                      <Car className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block leading-none">
                          Movilización
                        </span>
                        <span className="font-semibold text-slate-800">
                          {activeIncident.mobilization || 'No especificada'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Additional Detail */}
                  {activeIncident.detail &&
                    activeIncident.detail !== 'Registro georreferenciado' && (
                      <div className="flex items-start gap-1.5 text-[11px] text-slate-700 bg-amber-50/70 border border-amber-200/80 rounded p-1.5 leading-relaxed">
                        <FileText className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                        <span>{activeIncident.detail}</span>
                      </div>
                    )}
                </div>
              </InfoWindow>
            )}
          </Map>
        </APIProvider>

        {/* Floating Legend */}
        <div className="absolute bottom-4 left-4 z-10 bg-white/95 backdrop-blur-xs border border-slate-200/90 rounded-lg p-2.5 shadow-md text-xs space-y-1.5">
          {showProvincesLayer && (
            <div>
              <div className="font-heading text-[11px] font-bold text-slate-800 uppercase tracking-wider mb-1">
                Severidad Provincial ({selectedField.toUpperCase()})
              </div>
              <div className="flex items-center gap-2 font-mono-numbers text-[10px] text-slate-600">
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-slate-700 inline-block"></span> Bajo</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-blue-600 inline-block"></span> Medio</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-orange-500 inline-block"></span> Alto</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-red-600 inline-block"></span> Crítico</span>
              </div>
            </div>
          )}

          {showTacticalLayer && (
            <div className={showProvincesLayer ? 'pt-1.5 border-t border-slate-200/80' : ''}>
              <div className="font-heading text-[10px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                Coordenadas Georreferenciadas (4 Hojas)
              </div>
              <div className="flex flex-wrap items-center gap-2 font-mono-numbers text-[10px] text-slate-600">
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-red-600 inline-block"></span> Homicidio</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block"></span> Desaparecidos</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-blue-600 inline-block"></span> Aprehendidos</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-violet-600 inline-block"></span> Armas Ilícitas</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
