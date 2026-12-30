import * as React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Info,
  RefreshCw,
  Users,
  X,
} from 'lucide-react';
import { STATUS_NAMES, type PageId } from '@/src/lib/config';
import type { AppSettings, Lead, LeadFilters, TeamMember, UploadedSheetOption } from '@/src/lib/types';
import type { UserRole } from '@/src/lib/roles';
import {
  performanceApi,
  type EmployeePerformanceRow,
  type PerformanceMetrics,
  type PerformanceResponse,
} from '@/src/services/performanceApi';
import { cn, today } from '@/src/lib/utils';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/src/components/ui/card';
import { FieldLabel, Input, SelectNative } from '@/src/components/ui/input';
import { OwnerChip } from '@/src/components/ui/crm-badges';

interface PerformancePageProps {
  leads: Lead[];
  team: TeamMember[];
  settings: AppSettings;
  role: UserRole;
  sheetOptions?: UploadedSheetOption[];
  currentUser: string;
  onGoLeads: (patch: Partial<LeadFilters>) => void;
  onNavigate?: (page: PageId) => void;
  onNavigateSchedule?: (tab: 'meetings' | 'visits' | 'calendar') => void;
  onNavigateFollowUps?: (tab: 'all' | 'overdue' | 'due_today' | 'upcoming' | 'no_followup' | 'completed') => void;
}

const TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: '#ffffff',
  border: '1px solid #e2e8f0',
  borderRadius: '10px',
  boxShadow: '0 8px 24px rgba(15,23,42,0.1)',
  fontSize: '12px',
  color: '#0f172a',
};

const ROLE_LABEL: Record<string, string> = {
  executive: 'Executive',
  marketing_manager: 'Marketing Manager',
  seo_manager: 'SEO Manager',
  director: 'Director',
  super_admin: 'Super Admin',
};

type RoleTab = 'all' | 'executive' | 'marketing_manager' | 'seo_manager' | 'director';

export function PerformancePage({
  settings,
  role,
  sheetOptions = [],
  currentUser,
  onGoLeads,
  onNavigateSchedule,
  onNavigateFollowUps,
}: PerformancePageProps) {
  const isSelfOnly = role === 'executive' || role === 'seo_manager';
  const [period, setPeriod] = React.useState('month');
  const [customFrom, setCustomFrom] = React.useState(today());
  const [customTo, setCustomTo] = React.useState(today());
  const [roleTab, setRoleTab] = React.useState<RoleTab>('all');
  const [execFilter, setExecFilter] = React.useState('all');
  const [productFilter, setProductFilter] = React.useState('all');
  const [campaignFilter, setCampaignFilter] = React.useState('all');
  const [sheetFilter, setSheetFilter] = React.useState('all');
  const [statusFilter, setStatusFilter] = React.useState('all');
  const [defsOpen, setDefsOpen] = React.useState(false);
  const [selectedEmp, setSelectedEmp] = React.useState<EmployeePerformanceRow | null>(null);

  const [data, setData] = React.useState<PerformanceResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');

  const filterParams = React.useMemo(
    () => ({
      period,
      from: period === 'custom' ? customFrom : undefined,
      to: period === 'custom' ? customTo : undefined,
      product: productFilter,
      campaign: campaignFilter,
      sheetId: sheetFilter,
      status: statusFilter,
      ...(isSelfOnly ? {} : { executive: execFilter, role: roleTab }),
    }),
    [isSelfOnly, period, customFrom, customTo, productFilter, campaignFilter, sheetFilter, statusFilter, execFilter, roleTab],
  );

  const load = React.useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = isSelfOnly
        ? await performanceApi.me(filterParams)
        : await performanceApi.overview(filterParams);
      setData(res);
    } catch (e) {
      setError((e as Error).message || 'Could not load performance metrics.');
    } finally {
      setLoading(false);
    }
  }, [isSelfOnly, filterParams]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const totals: PerformanceMetrics | null = data?.totals || null;
  const rows = data?.byExecutive || [];
  const employees = data?.employees || [];
  const employeeCounts = data?.employeeCounts;
  const orgTotals = data?.orgTotals;
  const roleMetrics = data?.roleMetrics;
  const marketing = data?.marketingAnalytics;

  const execOptions = React.useMemo(() => {
    const names = new Set<string>();
    rows.forEach((r) => names.add(r.ownerName));
    settings.owners.forEach((o) => names.add(o));
    return Array.from(names).filter(Boolean).sort();
  }, [rows, settings.owners]);

  const drillOwner = role === 'executive' ? currentUser : execFilter !== 'all' ? execFilter : '';

  const exportCsv = () => {
    const url = performanceApi.exportUrl(filterParams);
    const a = document.createElement('a');
    a.href = url;
    a.download = `iae-performance-${period}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const kpiCards =
    role === 'seo_manager' && roleMetrics
      ? [
          { label: 'Sheets Uploaded', value: roleMetrics.sheetsUploaded, cls: 'text-slate-900', onClick: undefined },
          { label: 'Leads Uploaded', value: roleMetrics.leadsUploaded, cls: 'text-blue-700', onClick: undefined },
          { label: 'Leads Approved', value: roleMetrics.leadsApproved, cls: 'text-emerald-700', onClick: undefined },
          { label: 'Pending Review', value: roleMetrics.leadsPendingReview, cls: 'text-amber-700', onClick: undefined },
          { label: 'Assigned to Me', value: roleMetrics.totalAssignedLeads ?? 0, cls: 'text-slate-900', onClick: undefined },
          { label: 'Completed Follow-ups', value: roleMetrics.completedFollowUps, cls: 'text-emerald-700', onClick: () => onNavigateFollowUps?.('completed') },
          { label: 'Overdue Follow-ups', value: roleMetrics.overdueFollowUps, cls: roleMetrics.overdueFollowUps ? 'text-red-600' : 'text-slate-500', onClick: () => onNavigateFollowUps?.('overdue') },
          { label: 'GA4 / Organic Traffic', value: 'Not Available', cls: 'text-slate-400 text-base', onClick: undefined },
          { label: 'Search Console Clicks', value: 'Not Available', cls: 'text-slate-400 text-base', onClick: undefined },
          { label: 'Keyword Rankings', value: 'Not Available', cls: 'text-slate-400 text-base', onClick: undefined },
        ]
      : totals
        ? [
            { label: 'Total Assigned Leads', value: orgTotals?.totalAssignedLeads ?? totals.totalAssignedLeads, cls: 'text-slate-900', onClick: () => onGoLeads({ owner: drillOwner, product: productFilter !== 'all' ? productFilter : '', campaign: campaignFilter !== 'all' ? campaignFilter : '', sheetId: sheetFilter !== 'all' ? sheetFilter : '', status: '' }) },
            { label: 'Total Leads Contacted', value: orgTotals?.totalLeadsContacted ?? totals.contactedLeads, cls: 'text-slate-800', onClick: () => onGoLeads({ owner: drillOwner, status: 'Contacted' }) },
            { label: 'Total Interested Leads', value: orgTotals?.totalInterestedLeads ?? totals.interestedLeads, cls: 'text-teal-700', onClick: () => onGoLeads({ owner: drillOwner, status: 'Interested' }) },
            { label: 'Total Won Leads', value: orgTotals?.totalWonLeads ?? totals.wonLeads, cls: 'text-emerald-700', onClick: () => onGoLeads({ owner: drillOwner, status: 'Won' }) },
            { label: 'Conversion Rate', value: `${totals.conversionRate.toFixed(1)}%`, cls: 'text-emerald-700', onClick: () => onGoLeads({ owner: drillOwner, status: 'Won' }) },
            { label: 'Pending Follow-ups', value: orgTotals?.pendingFollowUps ?? totals.pendingFollowUps, cls: 'text-amber-700', onClick: () => onNavigateFollowUps?.('due_today') },
            { label: 'Overdue Follow-ups', value: orgTotals?.overdueFollowUps ?? totals.overdueFollowUps, cls: (orgTotals?.overdueFollowUps ?? totals.overdueFollowUps) ? 'text-red-600' : 'text-slate-500', onClick: () => onNavigateFollowUps?.('overdue') },
            { label: 'Completed Follow-ups', value: orgTotals?.completedFollowUps ?? totals.completedFollowUps, cls: 'text-emerald-700', onClick: () => onNavigateFollowUps?.('completed') },
            { label: 'Meetings Conducted', value: orgTotals?.meetingsConducted ?? totals.meetingsCompleted, cls: 'text-blue-700', onClick: () => onNavigateSchedule?.('meetings') },
            { label: 'Visits Completed', value: orgTotals?.visitsCompleted ?? totals.visitsCompleted, cls: 'text-teal-700', onClick: () => onNavigateSchedule?.('visits') },
          ]
        : [];

  const roleTabs: Array<{ id: RoleTab; label: string; count: number }> = [
    { id: 'all', label: 'All Employees', count: employeeCounts?.totalActive ?? employees.length },
    { id: 'executive', label: 'Executives', count: employeeCounts?.executives ?? 0 },
    { id: 'marketing_manager', label: 'Marketing Managers', count: employeeCounts?.marketingManagers ?? 0 },
    { id: 'seo_manager', label: 'SEO Managers', count: employeeCounts?.seoManagers ?? 0 },
    { id: 'director', label: 'Directors', count: employeeCounts?.directors ?? 0 },
  ];

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            {role === 'executive'
              ? 'My Performance'
              : role === 'seo_manager'
                ? 'SEO Manager Performance (CRM Records)'
                : 'Organisation Performance Oversight'}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {data
              ? `Period: ${data.range.label} (${data.range.from} to ${data.range.to}, ${data.timezone}) · Active accounts & distinct Lead IDs only.`
              : 'Loading live performance metrics…'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={exportCsv}>
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
            Refresh
          </Button>
        </div>
      </div>

      {role === 'seo_manager' && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
          External SEO analytics (Google Analytics / Search Console traffic, clicks, and keyword rankings) are not connected and are shown strictly as <b>Not Available</b>. All other counts reflect live CRM records.
        </div>
      )}

      {/* Organisation Employee Headcount Summary Cards */}
      {!isSelfOnly && employeeCounts && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {[
            { label: 'Total Active Employees', value: employeeCounts.totalActive, tab: 'all' as RoleTab },
            { label: 'Active Executives', value: employeeCounts.executives, tab: 'executive' as RoleTab },
            { label: 'Active Marketing Managers', value: employeeCounts.marketingManagers, tab: 'marketing_manager' as RoleTab },
            { label: 'Active SEO Managers', value: employeeCounts.seoManagers, tab: 'seo_manager' as RoleTab },
            { label: 'Active Directors', value: employeeCounts.directors, tab: 'director' as RoleTab },
          ].map((card) => (
            <button
              key={card.label}
              type="button"
              onClick={() => setRoleTab(card.tab)}
              className={cn(
                'rounded-xl border p-3.5 text-left transition-all cursor-pointer',
                roleTab === card.tab
                  ? 'border-[var(--color-brand)] bg-blue-50/70'
                  : 'border-slate-200 bg-white hover:bg-slate-50',
              )}
            >
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
                <Users className="w-3.5 h-3.5 text-slate-400" />
                {card.label}
              </div>
              <div className="font-display text-2xl font-bold text-slate-900 tabular-nums mt-1">{card.value}</div>
            </button>
          ))}
        </div>
      )}

      {/* Filters */}
      <Card>
        <CardContent className="p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end">
          <FieldLabel>
            <span>Date Period</span>
            <SelectNative value={period} onChange={(e) => setPeriod(e.target.value)} className="h-9 text-xs">
              <option value="today">Today</option>
              <option value="week">This Week</option>
              <option value="month">This Month</option>
              <option value="quarter">This Quarter</option>
              <option value="custom">Custom Date Range</option>
            </SelectNative>
          </FieldLabel>
          {period === 'custom' && (
            <>
              <FieldLabel>
                <span>From</span>
                <Input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className="h-9 text-xs" />
              </FieldLabel>
              <FieldLabel>
                <span>To</span>
                <Input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className="h-9 text-xs" />
              </FieldLabel>
            </>
          )}
          {!isSelfOnly && (
            <FieldLabel>
              <span>Executive</span>
              <SelectNative value={execFilter} onChange={(e) => setExecFilter(e.target.value)} className="h-9 text-xs">
                <option value="all">All executives</option>
                {execOptions.map((o) => <option key={o} value={o}>{o}</option>)}
              </SelectNative>
            </FieldLabel>
          )}
          <FieldLabel>
            <span>Product</span>
            <SelectNative value={productFilter} onChange={(e) => setProductFilter(e.target.value)} className="h-9 text-xs">
              <option value="all">All products</option>
              {settings.products.map((p) => <option key={p} value={p}>{p}</option>)}
            </SelectNative>
          </FieldLabel>
          <FieldLabel>
            <span>Campaign</span>
            <SelectNative value={campaignFilter} onChange={(e) => setCampaignFilter(e.target.value)} className="h-9 text-xs">
              <option value="all">All campaigns</option>
              {settings.campaigns.map((c) => <option key={c} value={c}>{c}</option>)}
            </SelectNative>
          </FieldLabel>
          <FieldLabel>
            <span>Uploaded Sheet</span>
            <SelectNative value={sheetFilter} onChange={(e) => setSheetFilter(e.target.value)} className="h-9 text-xs">
              <option value="all">All sheets</option>
              {sheetOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </SelectNative>
          </FieldLabel>
          <FieldLabel>
            <span>Lead Status</span>
            <SelectNative value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-9 text-xs">
              <option value="all">All statuses</option>
              {STATUS_NAMES.map((s) => <option key={s} value={s}>{s}</option>)}
            </SelectNative>
          </FieldLabel>
        </CardContent>
      </Card>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      {/* KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {kpiCards.map((c) => (
          <button
            key={c.label}
            type="button"
            disabled={!c.onClick}
            onClick={c.onClick}
            className={cn(
              'rounded-xl border border-slate-200 bg-white p-3.5 text-left transition-all',
              c.onClick ? 'hover:border-[var(--color-brand)]/50 hover:bg-blue-50/30 cursor-pointer' : 'cursor-default',
            )}
          >
            <div className="text-[11px] font-medium text-slate-500">{c.label}</div>
            <div className={cn('font-display text-2xl font-bold tabular-nums mt-1', c.cls)}>{c.value}</div>
            {c.onClick && <div className="text-[10px] text-slate-400 mt-0.5">Click to view records</div>}
          </button>
        ))}
      </div>

      {/* Role-Based Employee Performance Table */}
      {!isSelfOnly && (
        <Card className="overflow-hidden">
          <CardHeader className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">Role-Based Employee Performance</CardTitle>
              <CardDescription>Click any employee row to view detailed role-specific metrics.</CardDescription>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {roleTabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setRoleTab(t.id)}
                  className={cn(
                    'rounded-lg border px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors',
                    roleTab === t.id
                      ? 'border-[var(--color-brand)] bg-[var(--color-brand)] text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                  )}
                >
                  {t.label} ({t.count})
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-y border-slate-200 bg-slate-50/90 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="text-left px-4 py-2.5">Employee</th>
                    <th className="text-left px-2.5 py-2.5">Role</th>
                    <th className="text-right px-2.5 py-2.5">Assigned / Uploaded</th>
                    <th className="text-right px-2.5 py-2.5">Contacted</th>
                    <th className="text-right px-2.5 py-2.5">Interested</th>
                    <th className="text-right px-2.5 py-2.5">Won</th>
                    <th className="text-right px-2.5 py-2.5">FU Done/Pend/Over</th>
                    <th className="text-right px-2.5 py-2.5">Meetings</th>
                    <th className="text-right px-2.5 py-2.5">Visits</th>
                    <th className="text-right px-4 py-2.5">Sheets / Alloc</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {employees.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="text-center py-8 text-slate-400">
                        No active employees in this role yet. Add accounts via Account Control → Add Roles.
                      </td>
                    </tr>
                  ) : (
                    employees.map((e) => (
                      <tr
                        key={e.userId}
                        onClick={() => setSelectedEmp(e)}
                        className="hover:bg-slate-50 cursor-pointer tabular-nums"
                      >
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-900">{e.name}</div>
                          <div className="text-[10px] text-slate-400">{e.email}</div>
                        </td>
                        <td className="px-2.5 py-2.5 whitespace-nowrap text-slate-600">{ROLE_LABEL[e.role] || e.role}</td>
                        <td className="px-2.5 py-2.5 text-right font-semibold">{e.totalAssignedLeads ?? '—'}</td>
                        <td className="px-2.5 py-2.5 text-right">{e.contactedLeads ?? 'N/A'}</td>
                        <td className="px-2.5 py-2.5 text-right text-teal-700">{e.interestedLeads ?? '—'}</td>
                        <td className="px-2.5 py-2.5 text-right font-semibold text-emerald-700">{e.wonLeads ?? '—'}</td>
                        <td className="px-2.5 py-2.5 text-right">
                          <span className="text-emerald-700">{e.completedFollowUps}</span>/
                          <span className="text-amber-700">{e.pendingFollowUps}</span>/
                          <span className={e.overdueFollowUps ? 'text-red-600 font-semibold' : 'text-slate-400'}>{e.overdueFollowUps}</span>
                        </td>
                        <td className="px-2.5 py-2.5 text-right">{e.meetingsCompleted}/{e.meetingsScheduled}</td>
                        <td className="px-2.5 py-2.5 text-right">{e.visitsCompleted}/{e.visitsScheduled}</td>
                        <td className="px-4 py-2.5 text-right">{e.sheetsUploaded} / {e.leadsAllocated}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Executive Comparison Table (preserves drill-down) */}
      {!isSelfOnly && (roleTab === 'all' || roleTab === 'executive') && rows.length > 0 && (
        <Card className="overflow-hidden">
          <CardHeader>
            <CardTitle className="text-base">Executive-wise Pipeline Breakdown</CardTitle>
            <CardDescription>Click an executive row to filter leads assigned to that person.</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-y border-slate-200 bg-slate-50/90 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="text-left px-4 py-2.5">Executive</th>
                    <th className="text-right px-2.5 py-2.5">Assigned</th>
                    <th className="text-right px-2.5 py-2.5">New</th>
                    <th className="text-right px-2.5 py-2.5">Contacted</th>
                    <th className="text-right px-2.5 py-2.5">Interested</th>
                    <th className="text-right px-2.5 py-2.5">Won</th>
                    <th className="text-right px-2.5 py-2.5">Lost</th>
                    <th className="text-right px-2.5 py-2.5">Conv.</th>
                    <th className="text-right px-2.5 py-2.5">FU Done/Pend/Over</th>
                    <th className="text-right px-2.5 py-2.5">Meetings</th>
                    <th className="text-right px-4 py-2.5">Visits</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r) => (
                    <tr
                      key={r.ownerName}
                      onClick={() => onGoLeads({ owner: r.ownerName })}
                      className="hover:bg-slate-50 cursor-pointer tabular-nums"
                    >
                      <td className="px-4 py-2.5"><OwnerChip owner={r.ownerName} /></td>
                      <td className="px-2.5 py-2.5 text-right font-semibold">{r.totalAssignedLeads}</td>
                      <td className="px-2.5 py-2.5 text-right text-blue-700">{r.newLeads}</td>
                      <td className="px-2.5 py-2.5 text-right">{r.contactedLeads}</td>
                      <td className="px-2.5 py-2.5 text-right text-teal-700">{r.interestedLeads}</td>
                      <td className="px-2.5 py-2.5 text-right font-semibold text-emerald-700">{r.wonLeads}</td>
                      <td className="px-2.5 py-2.5 text-right text-red-600">{r.lostLeads}</td>
                      <td className="px-2.5 py-2.5 text-right font-semibold">{r.conversionRate.toFixed(1)}%</td>
                      <td className="px-2.5 py-2.5 text-right">
                        <span className="text-emerald-700">{r.completedFollowUps}</span>/
                        <span className="text-amber-700">{r.pendingFollowUps}</span>/
                        <span className={r.overdueFollowUps ? 'text-red-600 font-semibold' : 'text-slate-400'}>{r.overdueFollowUps}</span>
                      </td>
                      <td className="px-2.5 py-2.5 text-right">{r.meetingsCompleted}/{r.meetingsScheduled}</td>
                      <td className="px-4 py-2.5 text-right">{r.visitsCompleted}/{r.visitsScheduled}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Lead Outcomes</CardTitle>
            <CardDescription className="text-xs">Distinct leads across pipeline stages.</CardDescription>
          </CardHeader>
          <CardContent className="h-[240px]">
            {rows.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">No data</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={rows} margin={{ top: 8, right: 12, left: -16, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="ownerName" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="newLeads" name="New" fill="#2563eb" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="interestedLeads" name="Interested" fill="#0d9488" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="wonLeads" name="Won" fill="#0f7a3a" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="lostLeads" name="Lost" fill="#dc2626" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Follow-ups, Meetings &amp; Visits</CardTitle>
            <CardDescription className="text-xs">Activity execution within selected period (overdue counts all open overdue).</CardDescription>
          </CardHeader>
          <CardContent className="h-[240px]">
            {rows.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">No data</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={rows} margin={{ top: 8, right: 12, left: -16, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="ownerName" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="completedFollowUps" name="FU Done" fill="#0f7a3a" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="overdueFollowUps" name="FU Overdue" fill="#dc2626" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="meetingsCompleted" name="Meetings Done" fill="#1240e0" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="visitsCompleted" name="Visits Done" fill="#0d9488" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Marketing & Channel Performance Analytics */}
      {!isSelfOnly && marketing && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {[
            { title: 'By Product', rows: marketing.byProduct },
            { title: 'By Campaign', rows: marketing.byCampaign },
            { title: 'By Source', rows: marketing.bySource },
          ].map((panel) => (
            <Card key={panel.title}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{panel.title}</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-y border-slate-100 bg-slate-50/70 text-[10px] font-semibold uppercase text-slate-500">
                      <th className="text-left px-3 py-2">Name</th>
                      <th className="text-right px-2 py-2">Leads</th>
                      <th className="text-right px-2 py-2">Won</th>
                      <th className="text-right px-3 py-2">Conv.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {panel.rows.length === 0 ? (
                      <tr><td colSpan={4} className="text-center py-6 text-slate-400">No records</td></tr>
                    ) : (
                      panel.rows.slice(0, 8).map((r) => (
                        <tr key={r.name} className="tabular-nums">
                          <td className="px-3 py-2 font-medium text-slate-800 truncate max-w-[140px]">{r.name}</td>
                          <td className="px-2 py-2 text-right">{r.total}</td>
                          <td className="px-2 py-2 text-right text-emerald-700">{r.won}</td>
                          <td className="px-3 py-2 text-right">{r.conversionRate.toFixed(1)}%</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Transparent Metric Definitions */}
      <Card>
        <CardContent className="p-4">
          <button
            type="button"
            onClick={() => setDefsOpen((v) => !v)}
            className="w-full flex items-center justify-between text-left cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800">
              <Info className="w-4 h-4 text-[var(--color-brand)]" />
              Metric Calculation Definitions &amp; Date Basis
            </span>
            {defsOpen ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
          </button>
          {defsOpen && data?.definitions && (
            <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
              {data.definitions.map((d) => (
                <div key={d.key} className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5">
                  <div className="font-semibold text-slate-800">{d.label}</div>
                  <div className="text-slate-600 mt-0.5">{d.formula}</div>
                  <div className="text-[10px] text-slate-400 mt-1">Date basis: {d.dateBasis}</div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Employee Detail Drawer */}
      {selectedEmp && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex justify-end"
          onClick={(e) => { if (e.target === e.currentTarget) setSelectedEmp(null); }}
        >
          <div className="w-full max-w-[460px] bg-white h-full overflow-y-auto shadow-2xl p-6 space-y-4">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <div className="text-xs font-medium text-slate-500">{ROLE_LABEL[selectedEmp.role] || selectedEmp.role}</div>
                <h2 className="font-display text-lg font-bold text-slate-900">{selectedEmp.name}</h2>
                <div className="text-xs text-slate-400">{selectedEmp.email}</div>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setSelectedEmp(null)}><X className="w-4 h-4" /></Button>
            </div>

            {selectedEmp.role === 'marketing_manager' && (
              <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-3 text-xs text-blue-900">
                Marketing Manager metrics reflect campaign, sheet, and allocation operations. Personal lead contacting is not attributed unless directly assigned.
              </div>
            )}
            {selectedEmp.role === 'seo_manager' && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900">
                External Analytics: <b>{selectedEmp.externalAnalyticsStatus}</b>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-lg border border-slate-200 p-3"><div className="text-slate-500">Assigned / Uploaded Leads</div><div className="font-display text-xl font-bold mt-0.5">{selectedEmp.totalAssignedLeads ?? '—'}</div></div>
              <div className="rounded-lg border border-slate-200 p-3"><div className="text-slate-500">Contacted Leads</div><div className="font-display text-xl font-bold mt-0.5">{selectedEmp.contactedLeads ?? 'N/A'}</div></div>
              <div className="rounded-lg border border-slate-200 p-3"><div className="text-slate-500">Interested / Won</div><div className="font-display text-xl font-bold mt-0.5">{selectedEmp.interestedLeads ?? '—'} / {selectedEmp.wonLeads ?? '—'}</div></div>
              <div className="rounded-lg border border-slate-200 p-3"><div className="text-slate-500">Conversion Rate</div><div className="font-display text-xl font-bold mt-0.5">{selectedEmp.conversionRate !== null ? `${selectedEmp.conversionRate.toFixed(1)}%` : 'N/A'}</div></div>
              <div className="rounded-lg border border-slate-200 p-3"><div className="text-slate-500">FU Done / Pend / Overdue</div><div className="font-display text-lg font-bold mt-0.5">{selectedEmp.completedFollowUps} / {selectedEmp.pendingFollowUps} / <span className={selectedEmp.overdueFollowUps ? 'text-red-600' : ''}>{selectedEmp.overdueFollowUps}</span></div></div>
              <div className="rounded-lg border border-slate-200 p-3"><div className="text-slate-500">Meetings / Visits Done</div><div className="font-display text-lg font-bold mt-0.5">{selectedEmp.meetingsCompleted} / {selectedEmp.visitsCompleted}</div></div>
              <div className="rounded-lg border border-slate-200 p-3"><div className="text-slate-500">Sheets Uploaded</div><div className="font-display text-xl font-bold mt-0.5">{selectedEmp.sheetsUploaded}</div></div>
              <div className="rounded-lg border border-slate-200 p-3"><div className="text-slate-500">Leads Allocated</div><div className="font-display text-xl font-bold mt-0.5">{selectedEmp.leadsAllocated}</div></div>
              <div className="rounded-lg border border-slate-200 p-3"><div className="text-slate-500">Campaigns Managed</div><div className="font-display text-xl font-bold mt-0.5">{selectedEmp.campaignsManaged}</div></div>
              <div className="rounded-lg border border-slate-200 p-3"><div className="text-slate-500">Audit Actions (period)</div><div className="font-display text-xl font-bold mt-0.5">{selectedEmp.auditActionsInPeriod}</div></div>
            </div>

            {selectedEmp.role === 'executive' && (
              <Button className="w-full" onClick={() => { onGoLeads({ owner: selectedEmp.name }); setSelectedEmp(null); }}>
                Open Assigned Leads
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
