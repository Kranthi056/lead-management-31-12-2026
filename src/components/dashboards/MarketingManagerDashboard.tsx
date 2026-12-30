import * as React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  FileSpreadsheet,
  Filter,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  RotateCcw,
  Target,
  Trophy,
  Upload,
  UserCheck,
  Users,
  UserX,
  Video,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { PageId } from '@/src/lib/config';
import type { Lead, LeadFilters, TeamMember } from '@/src/lib/types';
import { cn, fmtD } from '@/src/lib/utils';
import {
  marketingApi,
  type MarketingDashboardFilters,
  type MarketingDashboardResponse,
} from '@/src/services/marketingApi';
import { getLifecycleStatusMeta } from '@/src/lib/sheetRules';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/src/components/ui/card';
import { Input, SelectNative } from '@/src/components/ui/input';

interface MarketingManagerDashboardProps {
  leads: Lead[];
  team?: TeamMember[];
  allLeads?: Lead[];
  onGoLeads: (patch: Partial<LeadFilters>) => void;
  onNavigate: (page: PageId) => void;
  onNavigateSheets?: (tab: 'overview' | 'all' | 'my' | 'allocations') => void;
  onNavigateSchedule?: (tab: 'meetings' | 'visits' | 'calendar') => void;
  onNavigateFollowUps?: (tab: 'overdue' | 'due_today' | 'upcoming' | 'no_followup' | 'completed') => void;
  onOpenLead?: (leadId: string) => void;
  onOpenNewLead?: () => void;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}

const EMPTY_FILTERS: MarketingDashboardFilters = {
  from: '',
  to: '',
  productId: '',
  sheetId: '',
  campaign: '',
  source: '',
  status: '',
  enquiry: '',
  executive: '',
};

const BAR_COLORS = ['#1240e0', '#0f7a3a', '#0284c7', '#0d9488', '#d97706', '#475569', '#dc2626', '#7c3aed'];

function EmptyPanel({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-8 px-4 text-center rounded-lg border border-dashed border-slate-200 bg-slate-50/50">
      <p className="text-xs font-medium text-slate-500">{text}</p>
    </div>
  );
}

function BreakdownChart({
  title,
  subtitle,
  data,
  color = '#1240e0',
  onBarClick,
}: {
  title: string;
  subtitle: string;
  data: Array<{ label: string; count: number }>;
  color?: string;
  onBarClick?: (label: string) => void;
}) {
  return (
    <Card className="border-slate-200/90 shadow-xs">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-semibold text-slate-900">{title}</CardTitle>
        <CardDescription className="text-xs">{subtitle}</CardDescription>
      </CardHeader>
      <CardContent>
        {data.length === 0 ? (
          <EmptyPanel text="No matching records for the selected filters." />
        ) : (
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} layout="vertical" margin={{ top: 4, right: 18, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={108}
                  tick={{ fontSize: 11, fill: '#334155' }}
                  tickFormatter={(v: string) => (v.length > 16 ? `${v.slice(0, 15)}…` : v)}
                />
                <Tooltip
                  cursor={{ fill: '#f1f5f9' }}
                  contentStyle={{
                    fontSize: 12,
                    borderRadius: 8,
                    border: '1px solid #e2e8f0',
                    boxShadow: '0 4px 12px rgba(15,23,42,0.08)',
                  }}
                />
                <Bar
                  dataKey="count"
                  name="Unique Leads"
                  radius={[0, 4, 4, 0]}
                  className={onBarClick ? 'cursor-pointer' : undefined}
                  onClick={(entry) => {
                    const label = (entry as unknown as { payload?: { label?: string } })?.payload?.label;
                    if (onBarClick && typeof label === 'string' && label !== 'Unspecified') {
                      onBarClick(label);
                    }
                  }}
                >
                  {data.map((entry, idx) => (
                    <Cell key={entry.label} fill={color === 'multi' ? BAR_COLORS[idx % BAR_COLORS.length] : color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function MarketingManagerDashboard({
  leads,
  onGoLeads,
  onNavigate,
  onNavigateSheets,
  onNavigateSchedule,
  onNavigateFollowUps,
  onOpenLead,
  onOpenNewLead,
  onNotify,
}: MarketingManagerDashboardProps) {
  const [filters, setFilters] = React.useState<MarketingDashboardFilters>(EMPTY_FILTERS);
  const [data, setData] = React.useState<MarketingDashboardResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');

  const loadDashboard = React.useCallback(
    async (f: MarketingDashboardFilters) => {
      setLoading(true);
      setError('');
      try {
        const res = await marketingApi.getDashboard(f);
        setData(res);
      } catch (err) {
        const msg = (err as Error).message || 'Could not load Marketing Manager dashboard.';
        setError(msg);
        onNotify?.(msg, 'error');
      } finally {
        setLoading(false);
      }
    },
    [onNotify],
  );

  // Refresh when filters change or central leads array length changes (e.g. after import/edit)
  React.useEffect(() => {
    void loadDashboard(filters);
  }, [filters, leads.length, loadDashboard]);

  // Strict cascading reset when parent filter changes
  const updateFilter = (key: keyof MarketingDashboardFilters, value: string) => {
    setFilters((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'productId') {
        next.sheetId = '';
        next.campaign = '';
        next.source = '';
        next.status = '';
        next.enquiry = '';
      } else if (key === 'sheetId') {
        next.campaign = '';
        next.source = '';
        next.status = '';
        next.enquiry = '';
      } else if (key === 'campaign') {
        next.source = '';
        next.status = '';
        next.enquiry = '';
      } else if (key === 'source') {
        next.status = '';
        next.enquiry = '';
      } else if (key === 'status') {
        next.enquiry = '';
      }
      return next;
    });
  };

  const hasActiveFilters = Object.values(filters).some(Boolean);
  const selectedProductName = React.useMemo(() => {
    if (!filters.productId || !data) return '';
    return data.filterOptions.products.find((p) => p.id === filters.productId)?.name || '';
  }, [filters.productId, data]);

  const applyLeadDrilldown = (extra: Partial<LeadFilters>) => {
    onGoLeads({
      product: selectedProductName,
      sheetId: filters.sheetId || '',
      campaign: filters.campaign || '',
      source: filters.source || '',
      status: filters.status || '',
      enquiry: filters.enquiry || '',
      owner: filters.executive || '',
      from: filters.from || '',
      to: filters.to || '',
      ...extra,
    });
  };

  const kpis = data?.kpis;
  const cards = [
    {
      label: 'Total Leads',
      value: kpis?.totalLeads ?? 0,
      note: 'Unique Central Lead IDs',
      icon: Users,
      tone: 'text-[var(--color-brand)] bg-blue-50',
      onClick: () => applyLeadDrilldown({}),
    },
    {
      label: 'Total Uploaded Sheets',
      value: kpis?.totalUploadedSheets ?? 0,
      note: 'Sheet count (not lead rows)',
      icon: FileSpreadsheet,
      tone: 'text-slate-700 bg-slate-100',
      onClick: () => (onNavigateSheets ? onNavigateSheets('overview') : onNavigate('sheets')),
    },
    {
      label: 'Allocated Leads',
      value: kpis?.allocatedLeads ?? 0,
      note: 'Assigned to employees',
      icon: UserCheck,
      tone: 'text-emerald-700 bg-emerald-50',
      onClick: () => (onNavigateSheets ? onNavigateSheets('allocations') : applyLeadDrilldown({})),
    },
    {
      label: 'Pending Allocation',
      value: kpis?.pendingAllocationSheets ?? 0,
      note: 'Sheets awaiting full allocation',
      icon: Target,
      tone: 'text-amber-700 bg-amber-50',
      onClick: () => (onNavigateSheets ? onNavigateSheets('allocations') : onNavigate('sheets')),
    },
    {
      label: 'Unassigned Leads',
      value: kpis?.unassignedLeads ?? 0,
      note: 'Unique leads needing owner',
      icon: UserX,
      tone: 'text-orange-700 bg-orange-50',
      onClick: () => applyLeadDrilldown({ owner: '__unassigned__' }),
    },
    {
      label: 'Contacted Leads',
      value: kpis?.contactedLeads ?? 0,
      note: 'Unique leads engaged',
      icon: Activity,
      tone: 'text-sky-700 bg-sky-50',
      onClick: () => applyLeadDrilldown({ status: 'Contacted' }),
    },
    {
      label: 'Interested Leads',
      value: kpis?.interestedLeads ?? 0,
      note: 'Interested, Demo, Proposal',
      icon: CheckCircle2,
      tone: 'text-teal-700 bg-teal-50',
      onClick: () => applyLeadDrilldown({ status: 'Interested' }),
    },
    {
      label: 'Won Leads',
      value: kpis?.wonLeads ?? 0,
      note: 'Converted unique leads',
      icon: Trophy,
      tone: 'text-emerald-700 bg-emerald-50',
      onClick: () => applyLeadDrilldown({ status: 'Won' }),
    },
    {
      label: 'Pending Follow-ups',
      value: kpis?.pendingFollowUps ?? 0,
      note: 'Scheduled + active dates',
      icon: CalendarClock,
      tone: 'text-blue-700 bg-blue-50',
      onClick: () => (onNavigateFollowUps ? onNavigateFollowUps('due_today') : onNavigate('followups')),
    },
    {
      label: 'Overdue Follow-ups',
      value: kpis?.overdueFollowUps ?? 0,
      note: 'Due before today',
      icon: AlertTriangle,
      tone: 'text-red-700 bg-red-50',
      onClick: () => (onNavigateFollowUps ? onNavigateFollowUps('overdue') : onNavigate('followups')),
    },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            Marketing Manager Dashboard
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Operational overview of marketing leads, uploaded sheets, allocations, campaigns, and executive progress. All lead counts use unique Central Lead IDs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadDashboard(filters)}
            disabled={loading}
          >
            <RefreshCw className={cn('w-3.5 h-3.5 mr-1.5', loading && 'animate-spin')} />
            Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={() => onNavigate('import')}>
            <Upload className="w-3.5 h-3.5 mr-1.5" />
            Upload Sheet
          </Button>
          {onOpenNewLead && (
            <Button size="sm" onClick={onOpenNewLead}>
              <Plus className="w-3.5 h-3.5 mr-1.5" />
              New Enquiry
            </Button>
          )}
        </div>
      </div>

      {/* Cascading Filter Bar */}
      <Card className="border-slate-200/90 shadow-xs">
        <CardContent className="pt-4 pb-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <Filter className="w-3.5 h-3.5 text-[var(--color-brand)]" />
              Cascading Dashboard Filters
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => setFilters(EMPTY_FILTERS)}
                className="text-xs font-medium text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" /> Reset filters
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-2.5">
            <div>
              <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">From Date</label>
              <Input
                type="date"
                value={filters.from || ''}
                onChange={(e) => updateFilter('from', e.target.value)}
                className="h-8 text-xs mt-0.5"
              />
            </div>
            <div>
              <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">To Date</label>
              <Input
                type="date"
                value={filters.to || ''}
                onChange={(e) => updateFilter('to', e.target.value)}
                className="h-8 text-xs mt-0.5"
              />
            </div>
            <div>
              <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Product</label>
              <SelectNative
                value={filters.productId || ''}
                onChange={(e) => updateFilter('productId', e.target.value)}
                className="h-8 text-xs mt-0.5"
              >
                <option value="">All Products</option>
                {(data?.filterOptions.products || []).map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </SelectNative>
            </div>
            <div>
              <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Uploaded Sheet</label>
              <SelectNative
                value={filters.sheetId || ''}
                onChange={(e) => updateFilter('sheetId', e.target.value)}
                className="h-8 text-xs mt-0.5"
              >
                <option value="">All Sheets</option>
                {(data?.filterOptions.sheets || []).map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.sheetCode})</option>
                ))}
              </SelectNative>
            </div>
            <div>
              <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Campaign</label>
              <SelectNative
                value={filters.campaign || ''}
                onChange={(e) => updateFilter('campaign', e.target.value)}
                className="h-8 text-xs mt-0.5"
              >
                <option value="">All Campaigns</option>
                {(data?.filterOptions.campaigns || []).map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </SelectNative>
            </div>
            <div>
              <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Source</label>
              <SelectNative
                value={filters.source || ''}
                onChange={(e) => updateFilter('source', e.target.value)}
                className="h-8 text-xs mt-0.5"
              >
                <option value="">All Sources</option>
                {(data?.filterOptions.sources || []).map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </SelectNative>
            </div>
            <div>
              <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Lead Status</label>
              <SelectNative
                value={filters.status || ''}
                onChange={(e) => updateFilter('status', e.target.value)}
                className="h-8 text-xs mt-0.5"
              >
                <option value="">All Statuses</option>
                {(data?.filterOptions.statuses || []).map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </SelectNative>
            </div>
            <div>
              <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Enquiry</label>
              <SelectNative
                value={filters.enquiry || ''}
                onChange={(e) => updateFilter('enquiry', e.target.value)}
                className="h-8 text-xs mt-0.5"
              >
                <option value="">All Enquiries</option>
                {(data?.filterOptions.enquiries || []).map((enq) => (
                  <option key={enq} value={enq}>{enq}</option>
                ))}
              </SelectNative>
            </div>
            <div>
              <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Executive</label>
              <SelectNative
                value={filters.executive || ''}
                onChange={(e) => updateFilter('executive', e.target.value)}
                className="h-8 text-xs mt-0.5"
              >
                <option value="">All Executives</option>
                <option value="__unassigned__">Unassigned</option>
                {(data?.filterOptions.executives || []).map((exec) => (
                  <option key={exec.id} value={exec.name}>{exec.name}</option>
                ))}
              </SelectNative>
            </div>
          </div>
        </CardContent>
      </Card>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* 10 Clickable Overview KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={card.onClick}
              className="text-left rounded-xl border border-slate-200/90 bg-white p-4 shadow-xs hover:border-[var(--color-brand)]/40 hover:shadow-sm transition-all cursor-pointer group"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 leading-snug">{card.label}</span>
                <span className={cn('w-7 h-7 rounded-lg flex items-center justify-center shrink-0', card.tone)}>
                  <Icon className="w-3.5 h-3.5" />
                </span>
              </div>
              <div className="font-display text-2xl font-bold text-slate-900 mt-2 tabular-nums">
                {loading && !data ? '—' : card.value.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-400 mt-1 flex items-center justify-between gap-1">
                <span className="truncate">{card.note}</span>
                <ArrowRight className="w-3 h-3 opacity-0 group-hover:opacity-100 text-[var(--color-brand)] transition-opacity shrink-0" />
              </div>
            </button>
          );
        })}
      </div>

      {loading && !data ? (
        <div className="flex items-center justify-center py-16 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin mr-2" /> Loading marketing metrics…
        </div>
      ) : data ? (
        <>
          {/* 4 Core Breakdown Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <BreakdownChart
              title="Leads by Product"
              subtitle="Unique Central Lead IDs per product (click a bar to drill down)"
              data={data.breakdowns.leadsByProduct}
              color="#1240e0"
              onBarClick={(label) => onGoLeads({ product: label })}
            />
            <BreakdownChart
              title="Leads by Campaign"
              subtitle="Unique Central Lead IDs per campaign"
              data={data.breakdowns.leadsByCampaign}
              color="#0d9488"
              onBarClick={(label) => onGoLeads({ campaign: label })}
            />
            <BreakdownChart
              title="Leads by Source"
              subtitle="Unique Central Lead IDs per lead source"
              data={data.breakdowns.leadsBySource}
              color="#0284c7"
              onBarClick={(label) => onGoLeads({ source: label })}
            />
            <BreakdownChart
              title="Leads by Status"
              subtitle="Current pipeline distribution (unique Central Lead IDs)"
              data={data.breakdowns.leadsByStatus}
              color="multi"
              onBarClick={(label) => onGoLeads({ status: label })}
            />
          </div>

          {/* Sheet Upload Overview, Allocation Overview & Follow-up Overview */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Card className="border-slate-200/90 shadow-xs">
              <CardHeader className="pb-2 flex flex-row items-start justify-between">
                <div>
                  <CardTitle className="text-sm font-semibold text-slate-900">Sheet Upload Overview</CardTitle>
                  <CardDescription className="text-xs">Row counts separated from unique central leads</CardDescription>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs h-7"
                  onClick={() => (onNavigateSheets ? onNavigateSheets('overview') : onNavigate('sheets'))}
                >
                  Open
                </Button>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-slate-50 border border-slate-100 p-2.5">
                    <div className="text-slate-500">Uploaded Sheets</div>
                    <div className="font-display text-lg font-bold text-slate-900 tabular-nums">{data.sheetUploadOverview.totalSheets}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-100 p-2.5">
                    <div className="text-slate-500">Sheet Rows</div>
                    <div className="font-display text-lg font-bold text-slate-900 tabular-nums">{data.sheetUploadOverview.totalSheetRows}</div>
                  </div>
                  <div className="rounded-lg bg-blue-50/60 border border-blue-100 p-2.5">
                    <div className="text-blue-700">Unique Central Leads</div>
                    <div className="font-display text-lg font-bold text-blue-900 tabular-nums">{data.sheetUploadOverview.uniqueCentralLeads}</div>
                  </div>
                  <div className="rounded-lg bg-amber-50/60 border border-amber-100 p-2.5">
                    <div className="text-amber-800">Duplicates / Matched</div>
                    <div className="font-display text-lg font-bold text-amber-900 tabular-nums">
                      {data.sheetUploadOverview.duplicateRowsCount + data.sheetUploadOverview.existingMatchedCount}
                    </div>
                  </div>
                </div>
                {data.sheetUploadOverview.recentSheets.length === 0 ? (
                  <EmptyPanel text="No uploaded marketing sheets yet." />
                ) : (
                  <div className="space-y-1.5">
                    {data.sheetUploadOverview.recentSheets.slice(0, 4).map((s) => {
                      const meta = getLifecycleStatusMeta(s.effectiveStatus);
                      return (
                        <div key={s.id} className="flex items-center justify-between gap-2 text-xs border-b border-slate-100 pb-1.5 last:border-0">
                          <div className="min-w-0">
                            <div className="font-medium text-slate-800 truncate">{s.name}</div>
                            <div className="text-[11px] text-slate-400">
                              {s.productName || '—'} · {s.totalRows} rows / {s.uniqueLeads} unique
                            </div>
                          </div>
                          <span className={cn('text-[10px] font-semibold px-1.5 py-0.5 rounded border shrink-0', meta.badgeClass)}>
                            {meta.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="border-slate-200/90 shadow-xs">
              <CardHeader className="pb-2 flex flex-row items-start justify-between">
                <div>
                  <CardTitle className="text-sm font-semibold text-slate-900">Allocation Overview</CardTitle>
                  <CardDescription className="text-xs">Live assignment health across uploaded sheets</CardDescription>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs h-7"
                  onClick={() => (onNavigateSheets ? onNavigateSheets('allocations') : onNavigate('sheets'))}
                >
                  Manage
                </Button>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-600">Allocated Unique Leads</span>
                  <span className="font-bold text-emerald-700 tabular-nums">{data.allocationOverview.allocatedLeads}</span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-600">Unassigned Unique Leads</span>
                  <span className="font-bold text-orange-700 tabular-nums">{data.allocationOverview.unassignedLeads}</span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-600">Sheets Fully Allocated</span>
                  <span className="font-semibold text-slate-900 tabular-nums">{data.allocationOverview.sheetsFullyAllocated}</span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-600">Sheets Partially Allocated</span>
                  <span className="font-semibold text-amber-700 tabular-nums">{data.allocationOverview.sheetsPartiallyAllocated}</span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-600">Sheets Unassigned</span>
                  <span className="font-semibold text-slate-700 tabular-nums">{data.allocationOverview.sheetsUnassigned}</span>
                </div>
                <div className="flex items-center justify-between py-1.5">
                  <span className="text-slate-600">Allocation Failed</span>
                  <span className="font-semibold text-red-700 tabular-nums">{data.allocationOverview.sheetsFailed}</span>
                </div>
              </CardContent>
            </Card>

            <Card className="border-slate-200/90 shadow-xs">
              <CardHeader className="pb-2 flex flex-row items-start justify-between">
                <div>
                  <CardTitle className="text-sm font-semibold text-slate-900">Follow-up Overview</CardTitle>
                  <CardDescription className="text-xs">Central scheduled & active lead follow-ups</CardDescription>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs h-7"
                  onClick={() => (onNavigateFollowUps ? onNavigateFollowUps('overdue') : onNavigate('followups'))}
                >
                  Open
                </Button>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                <button
                  type="button"
                  onClick={() => (onNavigateFollowUps ? onNavigateFollowUps('overdue') : onNavigate('followups'))}
                  className="w-full flex items-center justify-between py-2 px-2.5 rounded-lg bg-red-50/70 border border-red-100 hover:bg-red-50 cursor-pointer"
                >
                  <span className="font-medium text-red-800">Overdue (&lt; today)</span>
                  <span className="font-bold text-red-700 tabular-nums">{data.followUpOverview.overdue}</span>
                </button>
                <button
                  type="button"
                  onClick={() => (onNavigateFollowUps ? onNavigateFollowUps('due_today') : onNavigate('followups'))}
                  className="w-full flex items-center justify-between py-2 px-2.5 rounded-lg bg-amber-50/70 border border-amber-100 hover:bg-amber-50 cursor-pointer"
                >
                  <span className="font-medium text-amber-800">Due Today</span>
                  <span className="font-bold text-amber-700 tabular-nums">{data.followUpOverview.dueToday}</span>
                </button>
                <button
                  type="button"
                  onClick={() => (onNavigateFollowUps ? onNavigateFollowUps('upcoming') : onNavigate('followups'))}
                  className="w-full flex items-center justify-between py-2 px-2.5 rounded-lg bg-blue-50/70 border border-blue-100 hover:bg-blue-50 cursor-pointer"
                >
                  <span className="font-medium text-blue-800">Upcoming (&gt; today)</span>
                  <span className="font-bold text-blue-700 tabular-nums">{data.followUpOverview.upcoming}</span>
                </button>
                <div className="flex items-center justify-between py-1.5 px-2.5 text-slate-600">
                  <span>Open leads without follow-up</span>
                  <span className="font-semibold text-slate-900 tabular-nums">{data.followUpOverview.noFollowUpScheduled}</span>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Executive-wise Lead Allocation & Progress */}
          <Card className="border-slate-200/90 shadow-xs">
            <CardHeader className="pb-2 flex flex-row items-start justify-between">
              <div>
                <CardTitle className="text-sm font-semibold text-slate-900">
                  Executive-wise Lead Allocation &amp; Progress
                </CardTitle>
                <CardDescription className="text-xs">
                  Active, email-verified Executive accounts loaded dynamically from Account Control
                </CardDescription>
              </div>
              <Button variant="ghost" size="sm" className="text-xs h-7" onClick={() => onNavigate('team')}>
                Executive Management
              </Button>
            </CardHeader>
            <CardContent>
              {data.executiveSummary.length === 0 ? (
                <EmptyPanel text="No active, verified Executive accounts found in Account Control yet." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-[11px] font-semibold text-slate-500">
                        <th className="py-2 pr-3">Executive</th>
                        <th className="py-2 px-2 text-right">Allocated</th>
                        <th className="py-2 px-2 text-right">New</th>
                        <th className="py-2 px-2 text-right">Contacted</th>
                        <th className="py-2 px-2 text-right">Interested</th>
                        <th className="py-2 px-2 text-right">Won</th>
                        <th className="py-2 px-2 text-right">Pending F/U</th>
                        <th className="py-2 px-2 text-right">Due Today</th>
                        <th className="py-2 px-2 text-right">Overdue</th>
                        <th className="py-2 pl-3">Last Activity</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.executiveSummary.map((exec) => (
                        <tr
                          key={exec.id}
                          onClick={() => onGoLeads({ owner: exec.name })}
                          className="hover:bg-slate-50 cursor-pointer"
                        >
                          <td className="py-2 pr-3">
                            <div className="font-semibold text-slate-900">{exec.name}</div>
                            <div className="text-[11px] text-slate-400">{exec.userCode}</div>
                          </td>
                          <td className="py-2 px-2 text-right font-semibold tabular-nums">{exec.allocated}</td>
                          <td className="py-2 px-2 text-right tabular-nums text-slate-600">{exec.newUncontacted}</td>
                          <td className="py-2 px-2 text-right tabular-nums text-sky-700">{exec.contacted}</td>
                          <td className="py-2 px-2 text-right tabular-nums text-teal-700">{exec.interested}</td>
                          <td className="py-2 px-2 text-right tabular-nums font-semibold text-emerald-700">{exec.won}</td>
                          <td className="py-2 px-2 text-right tabular-nums">{exec.pendingFollowUps}</td>
                          <td className="py-2 px-2 text-right tabular-nums text-amber-700">{exec.dueToday}</td>
                          <td className="py-2 px-2 text-right tabular-nums font-semibold text-red-700">{exec.overdue}</td>
                          <td className="py-2 pl-3 text-slate-500 whitespace-nowrap">
                            {exec.lastActivityAt ? fmtD(exec.lastActivityAt) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Recent Lead Activity, Upcoming Meetings, Upcoming Visits */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Card className="border-slate-200/90 shadow-xs">
              <CardHeader className="pb-2 flex flex-row items-start justify-between">
                <div>
                  <CardTitle className="text-sm font-semibold text-slate-900">Recent Lead Activity</CardTitle>
                  <CardDescription className="text-xs">Latest updates across marketing leads</CardDescription>
                </div>
                <Button variant="ghost" size="sm" className="text-xs h-7" onClick={() => onNavigate('activity')}>
                  View All
                </Button>
              </CardHeader>
              <CardContent>
                {data.recentActivity.length === 0 ? (
                  <EmptyPanel text="No recent lead activity recorded yet." />
                ) : (
                  <div className="space-y-2.5 max-h-[280px] overflow-y-auto pr-1">
                    {data.recentActivity.map((act) => (
                      <button
                        key={act.id}
                        type="button"
                        onClick={() => onOpenLead?.(act.leadId)}
                        className="w-full text-left border-b border-slate-100 pb-2 last:border-0 hover:bg-slate-50 rounded px-1.5 py-1 cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-slate-800 truncate">
                            {act.leadName || act.leadToken || 'Lead'}
                          </span>
                          <span className="text-slate-400 shrink-0">{fmtD(act.at)}</span>
                        </div>
                        <p className="text-xs text-slate-600 line-clamp-2 mt-0.5">{act.text}</p>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          {act.by} {act.ch ? `· ${act.ch}` : ''} {act.st ? `· ${act.st}` : ''}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="border-slate-200/90 shadow-xs">
              <CardHeader className="pb-2 flex flex-row items-start justify-between">
                <div>
                  <CardTitle className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                    <Video className="w-3.5 h-3.5 text-emerald-600" />
                    Upcoming Meetings
                  </CardTitle>
                  <CardDescription className="text-xs">Scheduled meetings (Green on Calendar)</CardDescription>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs h-7"
                  onClick={() => (onNavigateSchedule ? onNavigateSchedule('meetings') : onNavigate('schedule'))}
                >
                  Open
                </Button>
              </CardHeader>
              <CardContent>
                {data.upcomingMeetings.length === 0 ? (
                  <EmptyPanel text="No upcoming meetings scheduled." />
                ) : (
                  <div className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
                    {data.upcomingMeetings.map((m) => (
                      <div key={m.id} className="rounded-lg border border-emerald-100 bg-emerald-50/40 p-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 truncate">{m.title}</span>
                          <span className="text-[10px] font-semibold text-emerald-800 shrink-0">{m.status}</span>
                        </div>
                        <div className="text-[11px] text-slate-600 mt-1 flex items-center gap-1.5">
                          <CalendarDays className="w-3 h-3 text-emerald-600" />
                          {m.meetingDate} {m.startTime ? `· ${m.startTime}` : ''} · {m.mode}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                          {m.leadName || m.institutionName || '—'} · Owner: {m.ownerName || '—'}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="border-slate-200/90 shadow-xs">
              <CardHeader className="pb-2 flex flex-row items-start justify-between">
                <div>
                  <CardTitle className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-orange-600" />
                    Upcoming Visits
                  </CardTitle>
                  <CardDescription className="text-xs">Scheduled site visits (Orange on Calendar)</CardDescription>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs h-7"
                  onClick={() => (onNavigateSchedule ? onNavigateSchedule('visits') : onNavigate('schedule'))}
                >
                  Open
                </Button>
              </CardHeader>
              <CardContent>
                {data.upcomingVisits.length === 0 ? (
                  <EmptyPanel text="No upcoming site visits scheduled." />
                ) : (
                  <div className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
                    {data.upcomingVisits.map((v) => (
                      <div key={v.id} className="rounded-lg border border-orange-100 bg-orange-50/40 p-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 truncate">{v.title}</span>
                          <span className="text-[10px] font-semibold text-orange-800 shrink-0">{v.status}</span>
                        </div>
                        <div className="text-[11px] text-slate-600 mt-1 flex items-center gap-1.5">
                          <CalendarDays className="w-3 h-3 text-orange-600" />
                          {v.visitDate} {v.startTime ? `· ${v.startTime}` : ''} {v.city ? `· ${v.city}` : ''}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                          {v.leadName || v.institutionName || '—'} · Owner: {v.ownerName || '—'}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}
