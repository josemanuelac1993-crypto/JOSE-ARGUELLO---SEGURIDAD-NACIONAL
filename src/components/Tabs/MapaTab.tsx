import React, { useState, useEffect, useRef, useMemo } from 'react';
import { MonthData, TacticalCategory, TacticalIncident } from '../../types/crime';
import { EcuadorGoogleMap } from '../EcuadorGoogleMap';
import { EcuadorVectorMap } from '../EcuadorVectorMap';
import { Chart, registerables } from 'chart.js';
import {
  AlertTriangle,
  Layers,
  Map as MapIcon,
  Globe,
  Maximize2,
  Columns,
  Upload,
  Download,
  Trash2,
  Search,
  Crosshair,
  UserX,
  Siren,
  ShieldAlert,
  MapPin,
  CheckCircle2,
  Info,
  Calendar,
  Car,
  FileSpreadsheet,
  X,
  Lock,
  Unlock,
  Cloud,
  RefreshCw,
  LogIn,
  AlertCircle,
} from 'lucide-react';
import { MESES_LABEL } from '../../data/initialDb';
import { useFirebase } from '../../contexts/FirebaseContext';
import { useWriteAuth } from '../../contexts/WriteAuthContext';
import {
  parseGeospatialFiles,
  downloadGeospatialTemplate,
  GeospatialParseResult,
} from '../../utils/geospatialExcelParser';

Chart.register(...registerables);

interface MapaTabProps {
  monthData: MonthData;
  currentYear: number;
  currentMonth: string;
  selectedProvince: string;
  onSelectProvince: (prov: string) => void;
}

const CATEGORY_TABS: Array<{
  id: 'all' | TacticalCategory;
  label: string;
  colorClass: string;
  dotClass: string;
}> = [
  { id: 'all', label: 'Todas las Hojas', colorClass: 'bg-slate-900 text-white', dotClass: 'bg-slate-400' },
  { id: 'homicidio', label: 'Homicidios', colorClass: 'bg-red-600 text-white', dotClass: 'bg-red-500' },
  { id: 'desaparecidos', label: 'Personas Desaparecidas', colorClass: 'bg-amber-600 text-white', dotClass: 'bg-amber-500' },
  { id: 'aprehendidos', label: 'Aprehendidos', colorClass: 'bg-blue-600 text-white', dotClass: 'bg-blue-500' },
  { id: 'armas', label: 'Armas Ilícitas', colorClass: 'bg-violet-600 text-white', dotClass: 'bg-violet-500' },
];

export const MapaTab: React.FC<MapaTabProps> = ({
  monthData,
  currentYear,
  currentMonth,
  selectedProvince,
  onSelectProvince
}) => {
  const {
    user,
    signingIn,
    authError,
    clearAuthError,
    tacticalIncidents,
    unsyncedTacticalCount,
    syncingCloud,
    signInWithGoogle,
    saveTacticalIncidents,
    syncPendingTacticalToCloud,
    clearTacticalIncidents,
  } = useFirebase();
  const { isWriteUnlocked, requestWriteAccess } = useWriteAuth();

  const [selectedField, setSelectedField] = useState<'total' | 'robo' | 'extorsion' | 'asesinato' | 'secuestro'>('total');
  const [mapEngine, setMapEngine] = useState<'google' | 'vector'>('google');
  const [cinemaMode, setCinemaMode] = useState<boolean>(true);
  const [layerMode, setLayerMode] = useState<'territorial' | 'excel' | 'combined'>('territorial');
  const [categoryFilter, setCategoryFilter] = useState<'all' | TacticalCategory>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [focusedIncident, setFocusedIncident] = useState<TacticalIncident | null>(null);
  const [importStatus, setImportStatus] = useState<GeospatialParseResult | null>(null);
  const [isImporting, setIsImporting] = useState<boolean>(false);
  const [replaceOnUpload, setReplaceOnUpload] = useState<boolean>(false);
  const [cloudFeedback, setCloudFeedback] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const showProvincesLayer = layerMode !== 'excel';
  const showTacticalLayer = layerMode !== 'territorial';

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mapSectionRef = useRef<HTMLDivElement | null>(null);
  const barCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const barChartInstance = useRef<Chart | null>(null);

  const fieldLabels: Record<string, string> = {
    total: 'Total General',
    robo: 'Robos',
    extorsion: 'Extorsiones',
    asesinato: 'Asesinatos',
    secuestro: 'Secuestros'
  };

  const sortedProvs = [...monthData.provincias].sort((a, b) => {
    const valA = selectedField === 'secuestro' ? a.secuestro + (a.secuestroExt || 0) : (a as any)[selectedField] || 0;
    const valB = selectedField === 'secuestro' ? b.secuestro + (b.secuestroExt || 0) : (b as any)[selectedField] || 0;
    return valB - valA;
  });

  const top5 = sortedProvs.slice(0, 5);
  const totalInField = monthData.provincias.reduce((acc, p) => {
    return acc + (selectedField === 'secuestro' ? p.secuestro + (p.secuestroExt || 0) : (p as any)[selectedField] || 0);
  }, 0) || 1;

  // Filtered Tactical Coordinates (by category, selected province, and canton/sector/motivation/weapon/mobilization/date search)
  const filteredIncidents = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return tacticalIncidents.filter((inc) => {
      if (categoryFilter !== 'all' && inc.category !== categoryFilter) return false;
      if (selectedProvince !== 'all') {
        const provNorm = inc.province.toLowerCase();
        const targetNorm = selectedProvince.toLowerCase();
        if (!provNorm.includes(targetNorm) && !targetNorm.includes(provNorm)) return false;
      }
      if (q) {
        const haystack = [
          inc.province,
          inc.canton,
          inc.sector,
          inc.title,
          inc.detail,
          inc.date,
          inc.time,
          inc.motivation,
          inc.weapon,
          inc.mobilization,
          inc.modusOperandi,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [tacticalIncidents, categoryFilter, selectedProvince, searchTerm]);

  const categoryCounts = useMemo(() => {
    const counts: Record<'all' | TacticalCategory, number> = {
      all: tacticalIncidents.length,
      homicidio: 0,
      desaparecidos: 0,
      aprehendidos: 0,
      armas: 0,
    };
    tacticalIncidents.forEach((inc) => {
      counts[inc.category] = (counts[inc.category] || 0) + 1;
    });
    return counts;
  }, [tacticalIncidents]);

  // Chart setup
  useEffect(() => {
    if (!barCanvasRef.current) return;
    if (barChartInstance.current) barChartInstance.current.destroy();

    const labels = top5.map((p) => p.name);
    const data = top5.map((p) =>
      selectedField === 'secuestro' ? p.secuestro + (p.secuestroExt || 0) : (p as any)[selectedField] || 0
    );

    barChartInstance.current = new Chart(barCanvasRef.current, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: fieldLabels[selectedField],
            data,
            backgroundColor: ['#2563EB', '#0D9488', '#D97706', '#DC2626', '#64748B'],
            borderRadius: 4
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#0F172A',
            padding: 10,
            callbacks: {
              label: (ctx) => ` ${Number(ctx.parsed.y).toLocaleString()} incidentes`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: '#475569', font: { size: 11, weight: 'bold' } }
          },
          y: {
            grid: { color: 'rgba(226, 232, 240, 0.8)' },
            ticks: {
              color: '#64748B',
              callback: (v) => Number(v).toLocaleString()
            }
          }
        }
      }
    });

    return () => {
      if (barChartInstance.current) barChartInstance.current.destroy();
    };
  }, [top5, selectedField]);

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length === 0) return;
    if (!isWriteUnlocked) {
      if (fileInputRef.current) fileInputRef.current.value = '';
      requestWriteAccess();
      return;
    }
    setIsImporting(true);
    setCloudFeedback(null);
    clearAuthError();
    try {
      const result = await parseGeospatialFiles(files);
      setImportStatus(result);
      if (result.incidents.length > 0) {
        const saveRes = await saveTacticalIncidents(result.incidents, replaceOnUpload);
        setLayerMode('excel');
        setMapEngine('google');
        setFocusedIncident(null);

        if (saveRes.cloudSynced) {
          setCloudFeedback({
            type: 'success',
            text: `Se guardaron y actualizaron ${saveRes.savedCloud} coordenadas en Firebase Firestore (no se borrarán al recargar ni publicar).`,
          });
        } else if (saveRes.needsLogin) {
          setCloudFeedback({
            type: 'warning',
            text: `Se cargaron ${saveRes.savedLocal} coordenadas en tu navegador. Conecta tu cuenta Google abajo ("Guardar en Firebase") para respaldarlas en la nube permanentemente.`,
          });
        } else if (saveRes.error) {
          setCloudFeedback({
            type: 'error',
            text: saveRes.error,
          });
        }
      }
    } catch (err) {
      console.error('Error importando coordenadas:', err);
      setCloudFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'No se pudo procesar o guardar el archivo seleccionado.',
      });
    } finally {
      setIsImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleManualCloudSync = async () => {
    setCloudFeedback(null);
    const res = await syncPendingTacticalToCloud();
    if (res.cloudSynced && res.savedCloud > 0) {
      setCloudFeedback({
        type: 'success',
        text: `¡Listo! Se respaldaron ${res.savedCloud} coordenadas pendientes en Firebase Firestore.`,
      });
    } else if (res.error) {
      setCloudFeedback({
        type: 'error',
        text: res.error,
      });
    }
  };

  const renderCategoryBadge = (cat: TacticalCategory) => {
    if (cat === 'homicidio') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-800 border border-red-200">
          <Crosshair className="w-3 h-3" /> Homicidio
        </span>
      );
    }
    if (cat === 'desaparecidos') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
          <UserX className="w-3 h-3" /> Desaparecido
        </span>
      );
    }
    if (cat === 'aprehendidos') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
          <Siren className="w-3 h-3" /> Aprehendido
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-100 text-violet-800 border border-violet-200">
        <ShieldAlert className="w-3 h-3" /> Arma Ilícita
      </span>
    );
  };

  const top1 = top5[0];
  const top2 = top5[1];
  const top1Val = top1 ? (selectedField === 'secuestro' ? top1.secuestro + (top1.secuestroExt || 0) : (top1 as any)[selectedField] || 0) : 0;
  const top2Val = top2 ? (selectedField === 'secuestro' ? top2.secuestro + (top2.secuestroExt || 0) : (top2 as any)[selectedField] || 0) : 0;

  return (
    <div className="space-y-6">
      {/* Control selector bar */}
      <div className="bg-white border border-slate-200/80 p-3.5 rounded-xl shadow-xs flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700">
            <Layers className="w-4 h-4" />
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
              Cartografía Operativa Nacional & Coordenadas Tácticas
            </span>
            <h3 className="font-heading text-sm font-bold text-slate-800 uppercase tracking-tight">
              Mapa de Calor Territorial · {MESES_LABEL[currentMonth] || currentMonth} {currentYear}
            </h3>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Separated Layer Mode Switcher */}
          <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs">
            <button
              onClick={() => {
                setLayerMode('territorial');
                setFocusedIncident(null);
              }}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-md font-semibold transition-all cursor-pointer ${
                layerMode === 'territorial'
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Mostrar únicamente consolidado territorial de las 24 provincias"
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>Info Territorial</span>
            </button>
            <button
              onClick={() => {
                setLayerMode('excel');
                setMapEngine('google');
              }}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-md font-semibold transition-all cursor-pointer ${
                layerMode === 'excel'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Mostrar únicamente pines cargados desde Excel"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Datos Excel ({tacticalIncidents.length})</span>
            </button>
            <button
              onClick={() => {
                setLayerMode('combined');
                setMapEngine('google');
              }}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-md font-semibold transition-all cursor-pointer ${
                layerMode === 'combined'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Superponer información territorial y datos Excel"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Combinado</span>
            </button>
          </div>

          {/* Modo Cine vs Vista Dividida Toggle */}
          <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs">
            <button
              onClick={() => setCinemaMode(true)}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-md font-semibold transition-all cursor-pointer ${
                cinemaMode ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Vista amplia tipo Modo Cine"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Modo Cine</span>
            </button>
            <button
              onClick={() => setCinemaMode(false)}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-md font-semibold transition-all cursor-pointer ${
                !cinemaMode ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Vista dividida con panel lateral"
            >
              <Columns className="w-3.5 h-3.5" />
              <span>Vista Dividida</span>
            </button>
          </div>

          {/* Map Engine Toggle */}
          {showProvincesLayer && (
            <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs">
              <button
                onClick={() => setMapEngine('google')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md font-semibold transition-all cursor-pointer ${
                  mapEngine === 'google'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Google Maps</span>
              </button>
              <button
                onClick={() => setMapEngine('vector')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md font-semibold transition-all cursor-pointer ${
                  mapEngine === 'vector'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" />
                <span>Vector 2D</span>
              </button>
            </div>
          )}

          {showProvincesLayer && (
            <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
              <span className="text-[11px] text-slate-500 font-semibold uppercase">Variable Prov.:</span>
              <select
                value={selectedField}
                onChange={(e) => setSelectedField(e.target.value as any)}
                className="bg-slate-50 border border-slate-300 text-slate-800 text-xs font-bold px-3 py-1.5 rounded-lg outline-none cursor-pointer focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="total">Total General</option>
                <option value="robo">Robos</option>
                <option value="extorsion">Extorsiones</option>
                <option value="asesinato">Asesinatos</option>
                <option value="secuestro">Secuestros</option>
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Individual Excel Item Filter Bar directly above the map when Excel layer is active */}
      {showTacticalLayer && (
        <div className="bg-white border border-slate-200/90 rounded-xl p-3.5 shadow-xs space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mr-1">
                Mostrar ítem individual:
              </span>
              {CATEGORY_TABS.map((tab) => {
                const active = categoryFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => {
                      setCategoryFilter(tab.id);
                      setFocusedIncident(null);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                      active
                        ? `${tab.colorClass} border-transparent shadow-xs`
                        : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${active ? 'bg-white' : tab.dotClass}`} />
                    <span>{tab.label}</span>
                    <span
                      className={`font-mono-numbers text-[10px] px-1.5 py-0.2 rounded-full ${
                        active ? 'bg-black/20 text-white' : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {categoryCounts[tab.id]}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedProvince !== 'all' && (
                <button
                  onClick={() => onSelectProvince('all')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 text-[11px] font-bold cursor-pointer hover:bg-blue-100"
                  title="Quitar filtro provincial"
                >
                  <span>Prov: {selectedProvince}</span>
                  <X className="w-3 h-3" />
                </button>
              )}

              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filtrar cantón, motivación, arma..."
                  className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400"
                />
              </div>

              <button
                onClick={() => requestWriteAccess(() => fileInputRef.current?.click())}
                disabled={isImporting}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold uppercase tracking-wider transition-all shadow-xs cursor-pointer disabled:opacity-60"
                title={isWriteUnlocked ? 'Subir libro Excel o HTML de coordenadas' : 'Requiere contraseña de autorización'}
              >
                {isWriteUnlocked ? <Upload className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5 text-amber-300" />}
                <span>{isImporting ? 'Cargando...' : 'Subir Excel'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Map Area: Full-Width Cinema Mode (default) OR 7/5 Split View */}
      <div ref={mapSectionRef} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className={cinemaMode ? 'lg:col-span-12' : 'lg:col-span-7'}>
          {mapEngine === 'google' || !showProvincesLayer ? (
            <EcuadorGoogleMap
              provincias={monthData.provincias}
              selectedField={selectedField}
              onSelectProvince={onSelectProvince}
              selectedProvince={selectedProvince}
              tacticalIncidents={showTacticalLayer ? filteredIncidents : []}
              focusedIncident={focusedIncident}
              onSelectIncident={setFocusedIncident}
              cinemaMode={cinemaMode}
              showProvincesLayer={showProvincesLayer}
              showTacticalLayer={showTacticalLayer}
            />
          ) : (
            <EcuadorVectorMap
              provincias={monthData.provincias}
              selectedField={selectedField}
              onSelectProvince={onSelectProvince}
              selectedProvince={selectedProvince}
            />
          )}
        </div>

        {/* Analytics Section: Below Map in Cinema Mode, Right Column in Split Mode */}
        <div className={cinemaMode ? 'lg:col-span-12 grid grid-cols-1 lg:grid-cols-12 gap-6' : 'lg:col-span-5 space-y-4'}>
          <div className={cinemaMode ? 'lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4.5 shadow-xs' : 'bg-white border border-slate-200 rounded-xl p-4.5 shadow-xs'}>
            <div className="border-b border-slate-100 pb-3 mb-3 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Foco Territorial
                </span>
                <h4 className="font-heading text-base font-bold text-slate-900 uppercase">
                  Top 5 Provincias · {fieldLabels[selectedField]}
                </h4>
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-blue-50 text-blue-800 border border-blue-200">
                Consolidado Provincial
              </span>
            </div>

            <div className="relative h-60">
              <canvas ref={barCanvasRef} />
            </div>
          </div>

          <div className={cinemaMode ? 'lg:col-span-5 space-y-4' : 'space-y-4'}>
            {top1 && top2 && (
              <div className="bg-linear-to-br from-amber-50/60 to-white border-l-4 border-amber-500 border border-amber-200/60 p-4.5 rounded-xl shadow-xs text-xs space-y-2.5">
                <div className="flex items-center gap-2 font-bold uppercase text-amber-900 tracking-wider">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  <span>Índice de Focalización Territorial</span>
                </div>
                <p className="text-slate-700 leading-relaxed">
                  <strong className="text-amber-800 font-bold">{top1.name}</strong> acumula el{' '}
                  <strong className="text-slate-900 font-mono-numbers font-bold">
                    {((top1Val / totalInField) * 100).toFixed(1)}%
                  </strong>{' '}
                  del total nacional de {fieldLabels[selectedField].toLowerCase()} ({top1Val.toLocaleString()} casos).
                </p>
                <p className="text-slate-700 leading-relaxed">
                  En conjunto con <strong className="text-blue-700 font-bold">{top2.name}</strong> (
                  {((top2Val / totalInField) * 100).toFixed(1)}%), ambas provincias concentran más del{' '}
                  <strong className="text-amber-800 font-mono-numbers font-bold">
                    {(((top1Val + top2Val) / totalInField) * 100).toFixed(1)}%
                  </strong>{' '}
                  de los incidentes registrados en el país.
                </p>
              </div>
            )}

            {selectedProvince !== 'all' && (
              <div className="bg-blue-50/80 border border-blue-200 rounded-xl p-3.5 text-xs shadow-xs">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-heading font-bold text-blue-900 uppercase text-sm">
                    Provincia Seleccionada: {selectedProvince}
                  </span>
                  <button
                    onClick={() => onSelectProvince('all')}
                    className="text-[11px] font-bold text-blue-700 hover:text-blue-900 hover:underline cursor-pointer"
                  >
                    Restablecer Filtro
                  </button>
                </div>
                <p className="text-blue-800/80 text-[11px] leading-relaxed">
                  Todos los paneles y pines georreferenciados muestran exclusivamente la actividad registrada en {selectedProvince}.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Geospatial Multi-Sheet Excel / Web HTML Importer & Coordinate Filter Panel */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
              Georreferenciación Multi-Hoja (Homicidios · Desaparecidos · Aprehendidos · Armas Ilícitas)
            </span>
            <h4 className="font-heading text-base font-bold text-slate-900 uppercase">
              Importador y Filtro de Coordenadas para Google Maps
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Carga tu libro Excel (.xlsx/.xls), CSV o las hojas HTML exportadas (sheet001.htm–sheet004.htm).{' '}
              {user
                ? 'Las coordenadas válidas en Ecuador se sincronizan automáticamente con Firebase Firestore.'
                : 'Conecta tu cuenta en el encabezado si deseas respaldar tus coordenadas en la nube.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".xlsx,.xls,.csv,.htm,.html"
              onChange={handleFilesSelected}
              className="hidden"
            />
            <button
              onClick={() => requestWriteAccess(() => fileInputRef.current?.click())}
              disabled={isImporting}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold uppercase tracking-wider transition-all shadow-xs cursor-pointer disabled:opacity-60"
              title={isWriteUnlocked ? 'Cargar Excel o hojas web HTML' : 'Protegido: requiere contraseña'}
            >
              {isWriteUnlocked ? <Upload className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5 text-amber-300" />}
              <span>{isImporting ? 'Procesando...' : 'Cargar Excel / Hojas Web'}</span>
            </button>

            <button
              onClick={() => downloadGeospatialTemplate()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold uppercase tracking-wider transition-all border border-slate-200 cursor-pointer"
              title="Descargar plantilla .xlsx con las 4 hojas oficiales"
            >
              <Download className="w-3.5 h-3.5 text-slate-600" />
              <span>Plantilla 4 Hojas</span>
            </button>

            {tacticalIncidents.length > 0 && (
              <button
                onClick={() =>
                  requestWriteAccess(() => {
                    setFocusedIncident(null);
                    setCloudFeedback(null);
                    void clearTacticalIncidents();
                  })
                }
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold uppercase tracking-wider transition-all border border-rose-200 cursor-pointer"
                title={isWriteUnlocked ? 'Eliminar coordenadas cargadas' : 'Protegido: requiere contraseña'}
              >
                {isWriteUnlocked ? <Trash2 className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                <span>Limpiar ({tacticalIncidents.length})</span>
              </button>
            )}
          </div>
        </div>

        {/* Upload Mode + Cloud Persistence & Lock Bar */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
          <div className="lg:col-span-5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-600 bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2">
            <div className="flex items-center gap-2">
              {isWriteUnlocked ? (
                <>
                  <Unlock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span className="text-emerald-800">Edición desbloqueada</span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>Carga protegida con clave</span>
                </>
              )}
            </div>

            <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-md p-0.5 text-[10px]">
              <button
                type="button"
                onClick={() => setReplaceOnUpload(false)}
                className={`px-2 py-1 rounded font-bold transition-colors cursor-pointer ${
                  !replaceOnUpload ? 'bg-blue-700 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Actualiza coincidencias y conserva coordenadas ya cargadas"
              >
                Combinar / Actualizar
              </button>
              <button
                type="button"
                onClick={() => setReplaceOnUpload(true)}
                className={`px-2 py-1 rounded font-bold transition-colors cursor-pointer ${
                  replaceOnUpload ? 'bg-rose-600 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Reemplaza todas las coordenadas previas por el nuevo archivo"
              >
                Reemplazar Todo
              </button>
            </div>
          </div>

          <div
            className={`lg:col-span-7 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold rounded-lg px-3 py-2 border ${
              user && user.emailVerified
                ? unsyncedTacticalCount > 0
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-emerald-50/80 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-200 text-amber-950'
            }`}
          >
            <div className="flex items-center gap-2">
              <Cloud
                className={`w-4 h-4 shrink-0 ${
                  user && user.emailVerified
                    ? unsyncedTacticalCount > 0
                      ? 'text-amber-600'
                      : 'text-emerald-600'
                    : 'text-amber-600'
                }`}
              />
              <span>
                {syncingCloud
                  ? 'Guardando coordenadas en Firebase Firestore...'
                  : user && user.emailVerified
                    ? unsyncedTacticalCount > 0
                      ? `${unsyncedTacticalCount} coordenadas locales pendientes de guardar en Firebase.`
                      : `${tacticalIncidents.length} coordenadas respaldadas en Firebase Firestore (persistentes al actualizar).`
                    : unsyncedTacticalCount > 0
                      ? `${unsyncedTacticalCount} coordenadas solo en este navegador. Conecta Google para guardarlas en Firebase.`
                      : 'Conecta tu cuenta Google para que tus coordenadas se guarden permanentemente en Firebase.'}
              </span>
            </div>

            {user && user.emailVerified ? (
              unsyncedTacticalCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleManualCloudSync()}
                  disabled={syncingCloud}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3 h-3 ${syncingCloud ? 'animate-spin' : ''}`} />
                  <span>Sincronizar ahora</span>
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                disabled={signingIn}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-900 hover:bg-blue-800 text-white text-[10px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-60"
              >
                <LogIn className="w-3 h-3 text-amber-400" />
                <span>{signingIn ? 'Conectando...' : 'Guardar en Firebase'}</span>
              </button>
            )}
          </div>
        </div>

        {(cloudFeedback || authError) && (
          <div
            className={`rounded-xl px-3.5 py-2.5 text-xs border flex items-start justify-between gap-3 ${
              authError || cloudFeedback?.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-900'
                : cloudFeedback?.type === 'warning'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            <div className="flex items-start gap-2 font-medium">
              {authError || cloudFeedback?.type === 'error' ? (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              ) : cloudFeedback?.type === 'warning' ? (
                <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              )}
              <span>{authError || cloudFeedback?.text}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setCloudFeedback(null);
                clearAuthError();
              }}
              className="p-0.5 rounded hover:bg-black/5 cursor-pointer"
              title="Cerrar aviso"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Frameset Warning or Sheet Import Summary */}
        {importStatus && importStatus.warnings.length > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-950 space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-amber-900">
              <Info className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Aviso de Archivo Excel Web (.htm)</span>
            </div>
            {importStatus.warnings.map((w, idx) => (
              <p key={idx} className="leading-relaxed">
                {w}
              </p>
            ))}
          </div>
        )}

        {importStatus && importStatus.sheetSummaries.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {importStatus.sheetSummaries.map((sum, idx) => (
              <div
                key={`${sum.sheetName}_${idx}`}
                className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-3 text-xs flex items-start justify-between gap-2"
              >
                <div>
                  <div className="font-bold text-emerald-950 truncate max-w-[180px]" title={sum.sheetName}>
                    {sum.sheetName}
                  </div>
                  <div className="text-[11px] text-emerald-800 mt-0.5">
                    {sum.mappedCount} coordenadas mapeadas · {sum.skippedCount} omitidas
                  </div>
                </div>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              </div>
            ))}
          </div>
        )}

        {/* Category Filter Tabs & Search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORY_TABS.map((tab) => {
              const active = categoryFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    setCategoryFilter(tab.id);
                    if (layerMode === 'territorial') setLayerMode('excel');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                    active
                      ? `${tab.colorClass} border-transparent shadow-xs`
                      : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${active ? 'bg-white' : tab.dotClass}`} />
                  <span>{tab.label}</span>
                  <span className={`font-mono-numbers text-[10px] px-1.5 py-0.2 rounded-full ${active ? 'bg-black/20 text-white' : 'bg-slate-200 text-slate-700'}`}>
                    {categoryCounts[tab.id]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar cantón, motivación, arma, fecha..."
              className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400"
            />
          </div>
        </div>

        {/* Filtered Coordinate Records Table */}
        {filteredIncidents.length > 0 ? (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900 text-white uppercase font-heading text-[11px] tracking-wider">
                <tr>
                  <th className="px-3 py-2.5">Categoría</th>
                  <th className="px-3 py-2.5">Fecha / Hora</th>
                  <th className="px-3 py-2.5">Provincia / Cantón / Sector</th>
                  <th className="px-3 py-2.5">Evento / Motivación</th>
                  <th className="px-3 py-2.5">Arma / Movilización</th>
                  <th className="px-3 py-2.5 text-right">Coordenadas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredIncidents.slice(0, 60).map((inc) => {
                  const isFocused = focusedIncident?.id === inc.id;
                  return (
                    <tr
                      key={inc.id}
                      onClick={() => {
                        setMapEngine('google');
                        if (layerMode === 'territorial') setLayerMode('excel');
                        setFocusedIncident(inc);
                        mapSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      className={`cursor-pointer transition-colors ${
                        isFocused ? 'bg-blue-50/90' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-3 py-2 whitespace-nowrap">{renderCategoryBadge(inc.category)}</td>
                      <td className="px-3 py-2 font-mono-numbers text-[11px] text-slate-700 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1 font-semibold text-slate-900">
                          <Calendar className="w-3 h-3 text-amber-600" />
                          <span>{inc.date || `${inc.month || ''} ${inc.year}`}</span>
                        </div>
                        {inc.time && <div className="text-[10px] text-slate-500">{inc.time}</div>}
                      </td>
                      <td className="px-3 py-2 max-w-[200px]">
                        <div className="font-bold text-slate-900">
                          {inc.province}
                          {inc.canton ? ` · ${inc.canton}` : ''}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate" title={inc.sector}>
                          {inc.sector || '—'}
                        </div>
                      </td>
                      <td className="px-3 py-2 max-w-[240px]">
                        <div className="font-semibold text-slate-800 truncate" title={inc.title}>
                          {inc.title}
                        </div>
                        <div className="text-[11px] text-rose-700 truncate" title={inc.motivation}>
                          {inc.motivation || inc.detail || 'Por determinar'}
                        </div>
                      </td>
                      <td className="px-3 py-2 max-w-[210px]">
                        <div className="text-[11px] font-semibold text-slate-800 truncate" title={inc.weapon}>
                          {inc.weapon || 'No especificado'}
                        </div>
                        {inc.mobilization && (
                          <div className="text-[10px] text-blue-700 inline-flex items-center gap-1 truncate max-w-full" title={inc.mobilization}>
                            <Car className="w-3 h-3 shrink-0" />
                            <span className="truncate">{inc.mobilization}</span>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-numbers text-[11px] text-blue-700 font-semibold whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3" />
                          {inc.lat.toFixed(4)}, {inc.lng.toFixed(4)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filteredIncidents.length > 60 && (
              <div className="bg-slate-50 px-3 py-2 text-[11px] text-slate-500 text-center border-t border-slate-200">
                Mostrando los primeros 60 de {filteredIncidents.length} registros filtrados (hasta 350 pines activos en Google Maps).
              </div>
            )}
          </div>
        ) : (
          <div className="bg-slate-50 border border-dashed border-slate-300 rounded-xl p-6 text-center text-xs text-slate-600 space-y-2">
            <div className="font-bold text-slate-800 text-sm">
              Sin coordenadas tácticas cargadas para los filtros actuales
            </div>
            <p className="max-w-2xl mx-auto leading-relaxed">
              Sube tu archivo Excel completo (<strong>.xlsx</strong>) con las 4 pestañas (<em>INFORMACION HOMICIDIO MAPA DE C</em>, <em>PERSONAS DESAPARECIDAS</em>, <em>APRENDIDOS</em>, <em>ARMAS ILICITAS</em>) o selecciona las hojas HTML <code>sheet001.htm</code>–<code>sheet004.htm</code> de la carpeta <code>*_archivos</code> para proyectar cada coordenada directamente sobre Google Maps.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

