import * as React from 'react';
import {
  ArrowUpRight,
  Edit3,
  FileSpreadsheet,
  Link2,
  Loader2,
  Megaphone,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type { UserRole } from '@/src/lib/roles';
import type { LeadFilters } from '@/src/lib/types';
import { cn, fmtD } from '@/src/lib/utils';
import {
  marketingApi,
  type CampaignAnalyticsResponse,
  type CampaignAnalyticsRow,
} from '@/src/services/marketingApi';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/src/components/ui/card';
import { FieldLabel, Input, SelectNative, Textarea } from '@/src/components/ui/input';

interface CampaignsPageProps {
  role: UserRole;
  onGoLeads: (patch: Partial<LeadFilters>) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const CAMPAIGN_STATUSES = ['draft', 'active', 'paused', 'completed', 'archived'] as const;

const STATUS_BADGE: Record<string, string> = {
  draft: 'bg-slate-100 text-slate-700 border-slate-200',
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  paused: 'bg-amber-50 text-amber-700 border-amber-200',
  completed: 'bg-blue-50 text-blue-700 border-blue-200',
  archived: 'bg-slate-100 text-slate-500 border-slate-200',
};

export function CampaignsPage({ role, onGoLeads, onNotify }: CampaignsPageProps) {
  const canManage = role === 'super_admin' || role === 'marketing_manager';
  const [data, setData] = React.useState<CampaignAnalyticsResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');

  // Create/Edit modal state
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<CampaignAnalyticsRow | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [form, setForm] = React.useState({
    name: '',
    type: '',
    source: '',
    description: '',
    startDate: '',
    endDate: '',
    status: 'active' as (typeof CAMPAIGN_STATUSES)[number],
  });

  // Associate Sheet modal state
  const [assocCampaign, setAssocCampaign] = React.useState<CampaignAnalyticsRow | null>(null);
  const [assocSheetId, setAssocSheetId] = React.useState('');
  const [assocOverwrite, setAssocOverwrite] = React.useState(false);
  const [assocBusy, setAssocBusy] = React.useState(false);

  const loadCampaigns = React.useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await marketingApi.getCampaigns();
      setData(res);
    } catch (err) {
      setError((err as Error).message || 'Could not load campaigns.');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadCampaigns();
  }, [loadCampaigns]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      name: '',
      type: '',
      source: '',
      description: '',
      startDate: '',
      endDate: '',
      status: 'active',
    });
    setModalOpen(true);
  };

  const openEdit = (c: CampaignAnalyticsRow) => {
    setEditing(c);
    setForm({
      name: c.name,
      type: c.type || '',
      source: c.source || '',
      description: c.description || '',
      startDate: c.startDate || '',
      endDate: c.endDate || '',
      status: (CAMPAIGN_STATUSES.includes(c.status as (typeof CAMPAIGN_STATUSES)[number])
        ? c.status
        : 'active') as (typeof CAMPAIGN_STATUSES)[number],
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      onNotify('Campaign name is required.', 'error');
      return;
    }
    setSaving(true);
    try {
      const url = editing ? `/api/campaigns/${encodeURIComponent(editing.id)}` : '/api/campaigns';
      const method = editing ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify(form),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Failed (${res.status})`);
      onNotify(editing ? 'Campaign updated.' : 'Campaign created.');
      setModalOpen(false);
      await loadCampaigns();
    } catch (err) {
      onNotify((err as Error).message || 'Could not save campaign.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAssociateSheet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assocCampaign || !assocSheetId) {
      onNotify('Select a sheet to associate.', 'error');
      return;
    }
    setAssocBusy(true);
    try {
      const result = await marketingApi.associateSheet(assocCampaign.id, assocSheetId, assocOverwrite);
      onNotify(
        `Associated "${result.sheetName}" with "${result.campaignName}" (${result.updatedLeadsCount} lead${result.updatedLeadsCount === 1 ? '' : 's'} updated).`,
      );
      setAssocCampaign(null);
      setAssocSheetId('');
      setAssocOverwrite(false);
      await loadCampaigns();
    } catch (err) {
      onNotify((err as Error).message || 'Could not associate sheet.', 'error');
    } finally {
      setAssocBusy(false);
    }
  };

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.campaigns || []).filter((c) => {
      if (statusFilter && c.status !== statusFilter) return false;
      if (q) {
        const hay = `${c.campaignCode} ${c.name} ${c.type} ${c.source} ${c.productNames.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, search, statusFilter]);

  const totals = React.useMemo(() => {
    const list = filtered;
    return {
      campaigns: list.length,
      active: list.filter((c) => c.status === 'active').length,
      uniqueLeads: list.reduce((s, c) => s + c.uniqueCentralLeads, 0),
      sheetRows: list.reduce((s, c) => s + c.totalSheetRows, 0),
      won: list.reduce((s, c) => s + c.wonLeads, 0),
    };
  }, [filtered]);

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            Campaign Management
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Shared campaign registry linked to central leads and uploaded sheets. Sheet row counts and unique Central Lead IDs are reported separately.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadCampaigns()} disabled={loading}>
            <RefreshCw className={cn('w-3.5 h-3.5 mr-1.5', loading && 'animate-spin')} />
            Refresh
          </Button>
          {canManage && (
            <Button size="sm" onClick={openCreate}>
              <Plus className="w-3.5 h-3.5 mr-1.5" />
              New Campaign
            </Button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {[
          { label: 'Total Campaigns', value: totals.campaigns, sub: 'In shared registry' },
          { label: 'Active Campaigns', value: totals.active, sub: 'Currently active' },
          { label: 'Unique Central Leads', value: totals.uniqueLeads, sub: 'Sum per campaign' },
          { label: 'Linked Sheet Rows', value: totals.sheetRows, sub: 'Row appearances' },
          { label: 'Won Leads', value: totals.won, sub: 'Converted leads' },
        ].map((k) => (
          <Card key={k.label} className="border-slate-200/90 shadow-xs">
            <CardContent className="p-4">
              <div className="text-xs font-medium text-slate-500">{k.label}</div>
              <div className="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">{k.value}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">{k.sub}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-3.5 flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search campaign code, name, source, or product…"
              className="pl-8.5 h-9 text-xs"
            />
          </div>
          <SelectNative
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 text-xs w-[160px]"
          >
            <option value="">All statuses</option>
            {CAMPAIGN_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st.charAt(0).toUpperCase() + st.slice(1)}
              </option>
            ))}
          </SelectNative>
        </CardContent>
      </Card>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse min-w-[1060px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="text-left px-3 py-2.5">Campaign</th>
                <th className="text-left px-3 py-2.5">Source / Type</th>
                <th className="text-left px-3 py-2.5">Products</th>
                <th className="text-left px-3 py-2.5">Linked Sheets</th>
                <th className="text-right px-2 py-2.5">Sheet Rows</th>
                <th className="text-right px-2 py-2.5">Unique Leads</th>
                <th className="text-right px-2 py-2.5">New / Exist</th>
                <th className="text-right px-2 py-2.5">Assigned / Unass.</th>
                <th className="text-right px-2 py-2.5">Contacted</th>
                <th className="text-right px-2 py-2.5">Interested</th>
                <th className="text-right px-2 py-2.5">Won (%)</th>
                <th className="text-left px-3 py-2.5">Status</th>
                <th className="text-right px-3 py-2.5">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && !data ? (
                <tr>
                  <td colSpan={13} className="py-12 text-center text-slate-500">
                    <Loader2 className="w-4 h-4 animate-spin inline mr-2" />
                    Loading campaigns…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={13} className="py-12 text-center">
                    <Megaphone className="w-7 h-7 text-slate-300 mx-auto mb-2" />
                    <div className="text-sm font-semibold text-slate-700">No campaigns found</div>
                    <p className="text-xs text-slate-500 mt-1">
                      Create a campaign to organize sheets and track unique Central Lead ID metrics.
                    </p>
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5">
                      <div className="font-mono text-[10px] text-slate-400">{c.campaignCode || '—'}</div>
                      <div className="font-semibold text-slate-900">{c.name}</div>
                      {(c.startDate || c.endDate) && (
                        <div className="text-[10px] text-slate-400">
                          {c.startDate || '—'} → {c.endDate || '—'}
                        </div>
                      )}
                      {c.createdByName && (
                        <div className="text-[10px] text-slate-400">By {c.createdByName}</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      <div>{c.source || '—'}</div>
                      <div className="text-[10px] text-slate-400">{c.type || ''}</div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-700 max-w-[140px] truncate" title={c.productNames.join(', ')}>
                      {c.productNames.length > 0 ? c.productNames.join(', ') : '—'}
                    </td>
                    <td className="px-3 py-2.5 max-w-[180px]">
                      {c.associatedSheets.length === 0 ? (
                        <span className="text-slate-400">None linked</span>
                      ) : (
                        <div className="space-y-0.5">
                          {c.associatedSheets.slice(0, 2).map((sh) => (
                            <div key={sh.id} className="text-[11px] text-slate-700 truncate flex items-center gap-1" title={sh.name}>
                              <FileSpreadsheet className="w-3 h-3 text-slate-400 shrink-0" />
                              <span className="truncate">{sh.name}</span>
                              <span className="text-[10px] text-slate-400 shrink-0">({sh.rowCount})</span>
                            </div>
                          ))}
                          {c.associatedSheets.length > 2 && (
                            <div className="text-[10px] text-slate-400">+{c.associatedSheets.length - 2} more</div>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums text-slate-600">{c.totalSheetRows}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums font-bold text-slate-900">{c.uniqueCentralLeads}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums text-slate-600">
                      {c.newLeads} / {c.existingLeads}
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums">
                      <span className="text-emerald-700 font-medium">{c.assignedLeads}</span>
                      {' / '}
                      <span className="text-amber-700 font-medium">{c.unassignedLeads}</span>
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums text-sky-700">{c.contactedLeads}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums text-teal-700">{c.interestedLeads}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">
                      <span className="font-semibold text-emerald-700">{c.wonLeads}</span>
                      <span className="text-[10px] text-slate-400 ml-1">({c.convRate}%)</span>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={cn('inline-flex px-2 py-0.5 rounded border text-[10px] font-semibold capitalize', STATUS_BADGE[c.status] || STATUS_BADGE.draft)}>
                        {c.status}
                      </span>
                      <div className="text-[10px] text-slate-400 mt-0.5">{fmtD(c.updatedAt)}</div>
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs"
                          title="View leads for this campaign"
                          onClick={() => onGoLeads({ campaign: c.name })}
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </Button>
                        {canManage && (
                          <>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-xs"
                              title="Associate uploaded sheet"
                              onClick={() => {
                                setAssocCampaign(c);
                                setAssocSheetId('');
                                setAssocOverwrite(false);
                              }}
                            >
                              <Link2 className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-xs"
                              title="Edit campaign"
                              onClick={() => openEdit(c)}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Create/Edit Campaign Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <Card className="w-full max-w-lg shadow-2xl">
            <CardHeader className="pb-3 flex flex-row items-start justify-between">
              <div>
                <CardTitle className="text-base">{editing ? 'Edit Campaign' : 'Create Campaign'}</CardTitle>
                <CardDescription className="text-xs">
                  Stored in the shared CRM campaign registry for all authorised roles.
                </CardDescription>
              </div>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSave} className="space-y-3">
                <div>
                  <FieldLabel htmlFor="cmp-name">Campaign Name *</FieldLabel>
                  <Input
                    id="cmp-name"
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="e.g. Admissions Drive 2027"
                    className="mt-1"
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <FieldLabel htmlFor="cmp-source">Source</FieldLabel>
                    <Input
                      id="cmp-source"
                      value={form.source}
                      onChange={(e) => setForm((f) => ({ ...f, source: e.target.value }))}
                      placeholder="e.g. Meta Ads, Referral"
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="cmp-type">Type</FieldLabel>
                    <Input
                      id="cmp-type"
                      value={form.type}
                      onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}
                      placeholder="e.g. Paid, Webinar, Event"
                      className="mt-1"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <FieldLabel htmlFor="cmp-start">Start Date</FieldLabel>
                    <Input
                      id="cmp-start"
                      type="date"
                      value={form.startDate}
                      onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))}
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="cmp-end">End Date</FieldLabel>
                    <Input
                      id="cmp-end"
                      type="date"
                      value={form.endDate}
                      onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))}
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="cmp-status">Status</FieldLabel>
                    <SelectNative
                      id="cmp-status"
                      value={form.status}
                      onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as (typeof CAMPAIGN_STATUSES)[number] }))}
                      className="mt-1"
                    >
                      {CAMPAIGN_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st.charAt(0).toUpperCase() + st.slice(1)}
                        </option>
                      ))}
                    </SelectNative>
                  </div>
                </div>
                <div>
                  <FieldLabel htmlFor="cmp-desc">Description</FieldLabel>
                  <Textarea
                    id="cmp-desc"
                    rows={3}
                    value={form.description}
                    onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                    placeholder="Notes about target institutions or channel goals…"
                    className="mt-1"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setModalOpen(false)} disabled={saving}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={saving}>
                    {saving ? 'Saving…' : editing ? 'Save Changes' : 'Create Campaign'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Associate Sheet Modal */}
      {assocCampaign && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <Card className="w-full max-w-md shadow-2xl">
            <CardHeader className="pb-3 flex flex-row items-start justify-between">
              <div>
                <CardTitle className="text-base">Associate Sheet with Campaign</CardTitle>
                <CardDescription className="text-xs">
                  Link leads from an uploaded sheet to <b>{assocCampaign.name}</b>. Won leads are never modified.
                </CardDescription>
              </div>
              <button type="button" onClick={() => setAssocCampaign(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAssociateSheet} className="space-y-3">
                <div>
                  <FieldLabel htmlFor="assoc-sheet">Uploaded Sheet *</FieldLabel>
                  <SelectNative
                    id="assoc-sheet"
                    value={assocSheetId}
                    onChange={(e) => setAssocSheetId(e.target.value)}
                    className="mt-1"
                    required
                  >
                    <option value="">Select uploaded sheet…</option>
                    {(data?.availableSheets || []).map((sh) => (
                      <option key={sh.id} value={sh.id}>
                        {sh.name} ({sh.sheetCode}) — {sh.productName || 'No product'} · {sh.totalRows} rows
                      </option>
                    ))}
                  </SelectNative>
                </div>
                <label className="flex items-start gap-2 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={assocOverwrite}
                    onChange={(e) => setAssocOverwrite(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300"
                  />
                  <span>Also reassign leads that already belong to another campaign (Won leads remain locked)</span>
                </label>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setAssocCampaign(null)} disabled={assocBusy}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={assocBusy || !assocSheetId}>
                    {assocBusy ? 'Associating…' : 'Associate Sheet'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
