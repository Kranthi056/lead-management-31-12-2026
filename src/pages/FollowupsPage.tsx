import * as React from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Clock,
  History,
  ListChecks,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { ACTIVITY_CHANNELS, STATUS_NAMES } from '@/src/lib/config';
import type { Lead } from '@/src/lib/types';
import type { UserRole } from '@/src/lib/roles';
import {
  followUpsApi,
  type FollowUpListResponse,
  type FollowUpRecord,
} from '@/src/services/followUpsApi';
import { cn, fmtD, today } from '@/src/lib/utils';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent } from '@/src/components/ui/card';
import { FieldLabel, Input, SelectNative, Textarea } from '@/src/components/ui/input';
import { StatusBadge } from '@/src/components/ui/crm-badges';

export type FollowUpTab = 'all' | 'overdue' | 'due_today' | 'upcoming' | 'completed' | 'no_followup';

interface FollowupsPageProps {
  leads: Lead[];
  role: UserRole;
  owners: string[];
  products: string[];
  campaigns?: string[];
  sheetOptions?: Array<{ id: string; name: string }>;
  initialTab?: FollowUpTab;
  currentUser: string;
  onOpenLead: (id: string) => void;
  onDataChanged?: () => void;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}

export function FollowupsPage({
  leads,
  role,
  owners,
  products,
  campaigns = [],
  sheetOptions = [],
  initialTab = 'overdue',
  onOpenLead,
  onDataChanged,
  onNotify,
}: FollowupsPageProps) {
  const [tab, setTab] = React.useState<FollowUpTab>(initialTab);
  const [ownerFilter, setOwnerFilter] = React.useState('all');
  const [roleFilter, setRoleFilter] = React.useState('all');
  const [productFilter, setProductFilter] = React.useState('all');
  const [campaignFilter, setCampaignFilter] = React.useState('all');
  const [sheetFilter, setSheetFilter] = React.useState('all');
  const [statusFilter, setStatusFilter] = React.useState('all');
  const [dateFilter, setDateFilter] = React.useState('');
  const [q, setQ] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [data, setData] = React.useState<FollowUpListResponse | null>(null);

  const [selectedFu, setSelectedFu] = React.useState<FollowUpRecord | null>(null);
  const [leadHistory, setLeadHistory] = React.useState<FollowUpRecord[]>([]);
  const [historyLoading, setHistoryLoading] = React.useState(false);
  const [editDate, setEditDate] = React.useState('');
  const [editTime, setEditTime] = React.useState('');
  const [editMethod, setEditMethod] = React.useState('Call');
  const [editRemarks, setEditRemarks] = React.useState('');
  const [editOutcome, setEditOutcome] = React.useState('');
  const [editLeadStatus, setEditLeadStatus] = React.useState('');
  const [nextDate, setNextDate] = React.useState('');
  const [nextTime, setNextTime] = React.useState('');
  const [nextMethod, setNextMethod] = React.useState('Call');
  const [nextRemarks, setNextRemarks] = React.useState('');
  const [saving, setSaving] = React.useState(false);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [newLeadId, setNewLeadId] = React.useState('');
  const [newDate, setNewDate] = React.useState(today());
  const [newTime, setNewTime] = React.useState('10:00');
  const [newMethod, setNewMethod] = React.useState('Call');
  const [newRemarks, setNewRemarks] = React.useState('');

  React.useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const notify = (msg: string, type: 'success' | 'error' = 'success') => {
    if (onNotify) onNotify(msg, type);
  };

  const derivedCampaigns = React.useMemo(() => {
    const set = new Set(campaigns.filter(Boolean));
    for (const l of leads) {
      if (l.campaign?.trim()) set.add(l.campaign.trim());
    }
    return [...set].sort();
  }, [campaigns, leads]);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await followUpsApi.list({
        bucket: tab === 'no_followup' ? 'all' : tab,
        status: statusFilter !== 'all' ? statusFilter : undefined,
        owner: ownerFilter !== 'all' ? ownerFilter : undefined,
        role: roleFilter !== 'all' ? roleFilter : undefined,
        product: productFilter !== 'all' ? productFilter : undefined,
        campaign: campaignFilter !== 'all' ? campaignFilter : undefined,
        sheetId: sheetFilter !== 'all' ? sheetFilter : undefined,
        from: dateFilter || undefined,
        to: dateFilter || undefined,
        q: q.trim() || undefined,
      });
      setData(res);
    } catch (e) {
      setError((e as Error).message || 'Could not load follow-ups.');
    } finally {
      setLoading(false);
    }
  }, [tab, statusFilter, ownerFilter, roleFilter, productFilter, campaignFilter, sheetFilter, dateFilter, q]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const openDetail = (fu: FollowUpRecord) => {
    setSelectedFu(fu);
    setEditDate(fu.followUpDate);
    setEditTime(fu.followUpTime);
    setEditMethod(fu.method || 'Call');
    setEditRemarks(fu.remarks);
    setEditOutcome(fu.outcome);
    setEditLeadStatus(fu.leadStatus);
    setNextDate('');
    setNextTime('');
    setNextMethod(fu.method || 'Call');
    setNextRemarks('');
    setHistoryLoading(true);
    setLeadHistory([]);
    followUpsApi
      .list({ leadId: fu.leadId, bucket: 'all' })
      .then((res) => setLeadHistory(res.followUps.filter((h) => h.id !== fu.id)))
      .catch(() => setLeadHistory([]))
      .finally(() => setHistoryLoading(false));
  };

  const handleUpdateFu = async (markStatus?: 'completed' | 'cancelled') => {
    if (!selectedFu) return;
    if (markStatus === 'completed' && !editOutcome.trim() && !editRemarks.trim()) {
      notify('Add an outcome or remarks before marking completed.', 'error');
      return;
    }
    if (selectedFu.status === 'scheduled' && !editDate) {
      notify('Follow-up date is required.', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await followUpsApi.update(selectedFu.id, {
        ...(selectedFu.status === 'scheduled'
          ? {
              followUpDate: editDate,
              followUpTime: editTime,
              method: editMethod,
            }
          : {}),
        remarks: editRemarks,
        outcome: editOutcome,
        status: markStatus || (selectedFu.status as 'scheduled' | 'completed' | 'cancelled'),
        ...(markStatus === 'completed' ? { updateLeadStatus: editLeadStatus } : {}),
        ...(nextDate
          ? {
              scheduleNextDate: nextDate,
              scheduleNextTime: nextTime,
              scheduleNextMethod: nextMethod,
              scheduleNextRemarks: nextRemarks,
            }
          : {}),
      });
      notify(
        res.nextFollowUp
          ? `Follow-up saved and next follow-up ${res.nextFollowUp.followUpCode} scheduled.`
          : markStatus === 'completed'
            ? 'Follow-up marked completed.'
            : 'Follow-up updated.',
      );
      setSelectedFu(null);
      await load();
      onDataChanged?.();
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCreate = async () => {
    if (!newLeadId || !newDate) {
      notify('Select a lead and follow-up date.', 'error');
      return;
    }
    setSaving(true);
    try {
      await followUpsApi.create({
        leadId: newLeadId,
        followUpDate: newDate,
        followUpTime: newTime,
        method: newMethod,
        remarks: newRemarks,
      });
      notify('Follow-up scheduled.');
      setCreateOpen(false);
      setNewLeadId('');
      setNewRemarks('');
      await load();
      onDataChanged?.();
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const counts = data?.counts || {
    all: 0,
    overdue: 0,
    dueToday: 0,
    upcoming: 0,
    noFollowUp: 0,
    completed: 0,
    cancelled: 0,
    totalOpen: 0,
  };

  const isManagerView = role === 'super_admin' || role === 'director' || role === 'marketing_manager';
  const canFilterRole = role === 'super_admin' || role === 'director';
  const isReadOnly = role === 'director';
  const selectableLeads = leads.filter((l) => (role === 'executive' ? l.status !== 'Won' : true));

  const tabs: Array<{ id: FollowUpTab; label: string; count: number; cls: string; icon: React.ReactNode }> = [
    { id: 'all', label: 'All Follow-ups', count: counts.all, cls: 'text-slate-800', icon: <ListChecks className="w-3.5 h-3.5" /> },
    { id: 'overdue', label: 'Overdue', count: counts.overdue, cls: 'text-red-700', icon: <AlertCircle className="w-3.5 h-3.5" /> },
    { id: 'due_today', label: 'Due Today', count: counts.dueToday, cls: 'text-amber-700', icon: <Clock className="w-3.5 h-3.5" /> },
    { id: 'upcoming', label: 'Upcoming', count: counts.upcoming, cls: 'text-blue-700', icon: <CalendarClock className="w-3.5 h-3.5" /> },
    { id: 'completed', label: 'Completed', count: counts.completed, cls: 'text-emerald-700', icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
    { id: 'no_followup', label: 'No Follow-up Scheduled', count: counts.noFollowUp, cls: 'text-slate-600', icon: <CalendarClock className="w-3.5 h-3.5" /> },
  ];

  const resetFilters = () => {
    setOwnerFilter('all');
    setRoleFilter('all');
    setProductFilter('all');
    setCampaignFilter('all');
    setSheetFilter('all');
    setStatusFilter('all');
    setDateFilter('');
    setQ('');
  };

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">Follow-ups</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Due Today ({data?.today || today()}) is tracked separately from Overdue. Editing a lead follow-up date updates its central record without creating duplicates.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
            Refresh
          </Button>
          {!isReadOnly && (
            <Button size="sm" onClick={() => { setCreateOpen(true); setNewLeadId(''); }}>
              <Plus className="w-3.5 h-3.5" />
              Schedule Follow-up
            </Button>
          )}
        </div>
      </div>

      {/* Classification Tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5">
        {tabs.map((tItem) => {
          const active = tab === tItem.id;
          return (
            <button
              key={tItem.id}
              type="button"
              onClick={() => setTab(tItem.id)}
              className={cn(
                'rounded-xl border px-3.5 py-3 text-left transition-all cursor-pointer',
                active
                  ? 'border-[var(--color-brand)] bg-blue-50/70 shadow-xs'
                  : 'border-slate-200 bg-white hover:bg-slate-50',
              )}
            >
              <div className={cn('flex items-center gap-1.5 text-xs font-semibold', tItem.cls)}>
                {tItem.icon}
                <span className="truncate">{tItem.label}</span>
              </div>
              <div className="font-display text-2xl font-bold text-slate-900 tabular-nums mt-1">
                {tItem.count}
              </div>
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-3.5 flex flex-wrap items-end gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search lead, code, institute, phone, remarks…"
              className="pl-8 h-9 text-xs"
            />
          </div>
          {isManagerView && (
            <FieldLabel className="w-[148px]">
              <span>Executive</span>
              <SelectNative value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)} className="h-9 text-xs">
                <option value="all">All executives</option>
                {owners.map((o) => (
                  <option key={o} value={o}>{o}</option>
                ))}
              </SelectNative>
            </FieldLabel>
          )}
          {canFilterRole && (
            <FieldLabel className="w-[145px]">
              <span>Role</span>
              <SelectNative value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="h-9 text-xs">
                <option value="all">All roles</option>
                <option value="executive">Executive</option>
                <option value="marketing_manager">Marketing Manager</option>
                <option value="seo_manager">SEO Manager</option>
                <option value="director">Director</option>
                <option value="super_admin">Super Admin</option>
              </SelectNative>
            </FieldLabel>
          )}
          <FieldLabel className="w-[145px]">
            <span>Product</span>
            <SelectNative value={productFilter} onChange={(e) => setProductFilter(e.target.value)} className="h-9 text-xs">
              <option value="all">All products</option>
              {products.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </SelectNative>
          </FieldLabel>
          <FieldLabel className="w-[150px]">
            <span>Campaign</span>
            <SelectNative value={campaignFilter} onChange={(e) => setCampaignFilter(e.target.value)} className="h-9 text-xs">
              <option value="all">All campaigns</option>
              {derivedCampaigns.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </SelectNative>
          </FieldLabel>
          {sheetOptions.length > 0 && (
            <FieldLabel className="w-[150px]">
              <span>Sheet</span>
              <SelectNative value={sheetFilter} onChange={(e) => setSheetFilter(e.target.value)} className="h-9 text-xs">
                <option value="all">All sheets</option>
                {sheetOptions.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </SelectNative>
            </FieldLabel>
          )}
          <FieldLabel className="w-[130px]">
            <span>Status</span>
            <SelectNative value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-9 text-xs">
              <option value="all">All statuses</option>
              <option value="scheduled">Scheduled</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </SelectNative>
          </FieldLabel>
          <FieldLabel className="w-[140px]">
            <span>Date</span>
            <Input type="date" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} className="h-9 text-xs" />
          </FieldLabel>
          {(ownerFilter !== 'all' || roleFilter !== 'all' || productFilter !== 'all' || campaignFilter !== 'all' || sheetFilter !== 'all' || statusFilter !== 'all' || dateFilter || q) && (
            <Button variant="ghost" size="sm" onClick={resetFilters} className="h-9 text-xs">
              Clear
            </Button>
          )}
        </CardContent>
      </Card>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {/* List */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          {tab === 'no_followup' ? (
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="text-left px-4 py-2.5">Lead ID</th>
                  <th className="text-left px-3 py-2.5">Name / Institute</th>
                  <th className="text-left px-3 py-2.5">Phone</th>
                  <th className="text-left px-3 py-2.5">Product / Campaign</th>
                  <th className="text-left px-3 py-2.5">Status</th>
                  <th className="text-left px-3 py-2.5">Owner</th>
                  <th className="text-right px-4 py-2.5">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={7} className="text-center py-10 text-slate-400">Loading…</td></tr>
                ) : !data?.noFollowUpLeads.length ? (
                  <tr><td colSpan={7} className="text-center py-10 text-slate-400">All open leads have a follow-up scheduled.</td></tr>
                ) : (
                  data.noFollowUpLeads.map((l) => (
                    <tr key={l.leadId} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-700">{l.leadToken}</td>
                      <td className="px-3 py-2.5">
                        <button type="button" onClick={() => onOpenLead(l.leadId)} className="font-semibold text-slate-900 hover:text-[var(--color-brand)] cursor-pointer text-left">
                          {l.leadName}
                        </button>
                        {l.leadInstitute && <div className="text-[11px] text-slate-500">{l.leadInstitute}</div>}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums">{l.leadPhone || '—'}</td>
                      <td className="px-3 py-2.5">
                        <div>{l.leadProduct || '—'}</div>
                        {l.leadCampaign && <div className="text-[11px] text-slate-500">{l.leadCampaign}</div>}
                      </td>
                      <td className="px-3 py-2.5"><StatusBadge status={l.leadStatus} /></td>
                      <td className="px-3 py-2.5">{l.leadOwner || '—'}</td>
                      <td className="px-4 py-2.5 text-right">
                        {!isReadOnly && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setNewLeadId(l.leadId);
                              setNewDate(data?.today || today());
                              setCreateOpen(true);
                            }}
                          >
                            Schedule
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="text-left px-4 py-2.5">Code</th>
                  <th className="text-left px-3 py-2.5">Lead</th>
                  <th className="text-left px-3 py-2.5">Product / Campaign</th>
                  <th className="text-left px-3 py-2.5">Date / Time</th>
                  <th className="text-left px-3 py-2.5">Method</th>
                  <th className="text-left px-3 py-2.5">Remarks / Outcome</th>
                  <th className="text-left px-3 py-2.5">Status</th>
                  <th className="text-left px-3 py-2.5">Owner / Created By</th>
                  <th className="text-right px-4 py-2.5">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={9} className="text-center py-10 text-slate-400">Loading…</td></tr>
                ) : !data?.followUps.length ? (
                  <tr><td colSpan={9} className="text-center py-10 text-slate-400">No follow-ups match the selected filters.</td></tr>
                ) : (
                  data.followUps.map((f) => (
                    <tr key={f.id} onClick={() => openDetail(f)} className="hover:bg-slate-50 cursor-pointer">
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-700 whitespace-nowrap">{f.followUpCode}</td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-900">{f.leadName}</div>
                        <div className="text-[11px] text-slate-500">{[f.leadToken, f.leadInstitute].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="text-slate-800">{f.leadProduct || '—'}</div>
                        {f.leadCampaign && <div className="text-[11px] text-slate-500">{f.leadCampaign}</div>}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">
                        <div className={cn('font-semibold', f.bucket === 'overdue' ? 'text-red-600' : f.bucket === 'due_today' ? 'text-amber-700' : 'text-slate-800')}>
                          {fmtD(f.followUpDate)}
                        </div>
                        {f.followUpTime && <div className="text-[11px] text-slate-500">{f.followUpTime}</div>}
                      </td>
                      <td className="px-3 py-2.5">{f.method}</td>
                      <td className="px-3 py-2.5 max-w-[240px]">
                        {f.outcome && <div className="font-semibold text-emerald-700">{f.outcome}</div>}
                        <div className="text-slate-600 truncate">{f.remarks || '—'}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="space-y-0.5">
                          <StatusBadge status={f.leadStatus} />
                          <div className={cn('text-[10px] font-semibold uppercase tracking-wide', f.bucket === 'overdue' ? 'text-red-600' : f.bucket === 'due_today' ? 'text-amber-700' : f.bucket === 'completed' ? 'text-emerald-700' : 'text-slate-500')}>
                            {f.bucket.replace('_', ' ')}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="text-slate-800">{f.executiveName || f.leadOwner || '—'}</div>
                        <div className="text-[10px] text-slate-400">By {f.createdByName || '—'}</div>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); openDetail(f); }}>
                          {f.status === 'completed' ? 'View' : 'Manage'}
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      {/* Follow-up Detail Drawer */}
      {selectedFu && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex justify-end"
          onClick={(e) => { if (e.target === e.currentTarget) setSelectedFu(null); }}
        >
          <div className="w-full max-w-[560px] bg-white h-full overflow-y-auto shadow-2xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <div className="font-mono text-xs text-slate-500">{selectedFu.followUpCode} · {selectedFu.leadToken}</div>
                <h2 className="font-display text-lg font-bold text-slate-900">{selectedFu.leadName}</h2>
                <div className="text-xs text-slate-500 mt-0.5">
                  {fmtD(selectedFu.followUpDate)}{selectedFu.followUpTime ? ` at ${selectedFu.followUpTime}` : ''} · {selectedFu.method} · Status: <b>{selectedFu.status}</b>
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Created by {selectedFu.createdByName || '—'} · Updated {fmtD(selectedFu.updatedAt)} by {selectedFu.updatedByName || '—'}
                </div>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setSelectedFu(null)}><X className="w-4 h-4" /></Button>
            </div>

            <div className="flex items-center justify-between rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs">
              <div>
                <div className="font-semibold text-slate-800">{selectedFu.leadInstitute || 'No institute'}</div>
                <div className="text-slate-500">
                  {[selectedFu.leadPhone, selectedFu.leadProduct || 'No product', selectedFu.leadCampaign].filter(Boolean).join(' · ')}
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={() => onOpenLead(selectedFu.leadId)}>Open Lead</Button>
            </div>

            <div className="space-y-3">
              {selectedFu.status === 'scheduled' && !isReadOnly && (
                <div className="grid grid-cols-3 gap-2.5">
                  <FieldLabel>
                    <span>Date</span>
                    <Input type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} />
                  </FieldLabel>
                  <FieldLabel>
                    <span>Time</span>
                    <Input type="time" value={editTime} onChange={(e) => setEditTime(e.target.value)} />
                  </FieldLabel>
                  <FieldLabel>
                    <span>Method</span>
                    <SelectNative value={editMethod} onChange={(e) => setEditMethod(e.target.value)}>
                      {ACTIVITY_CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
                    </SelectNative>
                  </FieldLabel>
                </div>
              )}

              <FieldLabel>
                <span>Remarks</span>
                <Textarea value={editRemarks} onChange={(e) => setEditRemarks(e.target.value)} disabled={isReadOnly} className="min-h-[70px]" />
              </FieldLabel>
              <FieldLabel>
                <span>Outcome</span>
                <Input value={editOutcome} onChange={(e) => setEditOutcome(e.target.value)} disabled={isReadOnly} placeholder="e.g. Requested quotation, Callback promised…" />
              </FieldLabel>
              {selectedFu.status === 'scheduled' && !isReadOnly && (
                <>
                  <FieldLabel>
                    <span>Update Lead Status (when completing)</span>
                    <SelectNative value={editLeadStatus} onChange={(e) => setEditLeadStatus(e.target.value)}>
                      {STATUS_NAMES.map((st) => <option key={st} value={st}>{st}</option>)}
                    </SelectNative>
                  </FieldLabel>

                  <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3.5 space-y-2.5">
                    <div className="text-xs font-semibold text-slate-900">Schedule Next Follow-up (creates a new linked record)</div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <FieldLabel>
                        <span>Next Date</span>
                        <Input type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} className="bg-white" />
                      </FieldLabel>
                      <FieldLabel>
                        <span>Time</span>
                        <Input type="time" value={nextTime} onChange={(e) => setNextTime(e.target.value)} className="bg-white" />
                      </FieldLabel>
                    </div>
                    <FieldLabel>
                      <span>Method</span>
                      <SelectNative value={nextMethod} onChange={(e) => setNextMethod(e.target.value)} className="bg-white">
                        {ACTIVITY_CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
                      </SelectNative>
                    </FieldLabel>
                    <FieldLabel>
                      <span>Next Remarks</span>
                      <Input value={nextRemarks} onChange={(e) => setNextRemarks(e.target.value)} placeholder="Agenda for next call" className="bg-white" />
                    </FieldLabel>
                  </div>
                </>
              )}
            </div>

            {selectedFu.completedAt && (
              <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-3">
                Completed by <b>{selectedFu.completedByName || '—'}</b> on {fmtD(selectedFu.completedAt)}.
              </div>
            )}

            {/* Previous follow-up history for this lead */}
            <div className="border-t border-slate-200 pt-4 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <History className="w-3.5 h-3.5 text-slate-400" />
                Previous Follow-up History ({leadHistory.length})
              </div>
              {historyLoading ? (
                <div className="text-xs text-slate-400">Loading history…</div>
              ) : leadHistory.length === 0 ? (
                <div className="text-xs text-slate-400">No other follow-up records for this lead yet.</div>
              ) : (
                <div className="space-y-2 max-h-[200px] overflow-y-auto pr-1">
                  {leadHistory.map((h) => (
                    <div key={h.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-slate-700">{h.followUpCode}</span>
                        <span className={cn('text-[10px] font-semibold uppercase', h.status === 'completed' ? 'text-emerald-700' : h.bucket === 'overdue' ? 'text-red-600' : 'text-slate-500')}>
                          {h.status}
                        </span>
                      </div>
                      <div className="text-slate-600 mt-0.5">
                        {fmtD(h.followUpDate)}{h.followUpTime ? ` ${h.followUpTime}` : ''} · {h.method}
                      </div>
                      {h.outcome && <div className="text-emerald-700 font-medium mt-0.5">Outcome: {h.outcome}</div>}
                      {h.remarks && <div className="text-slate-500 mt-0.5">{h.remarks}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {!isReadOnly && (
              <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-200">
                <Button variant="outline" onClick={() => void handleUpdateFu()} disabled={saving}>
                  Save Changes
                </Button>
                {selectedFu.status === 'scheduled' && (
                  <Button onClick={() => void handleUpdateFu('completed')} disabled={saving}>
                    <CheckCircle2 className="w-4 h-4" />
                    {nextDate ? 'Complete & Schedule Next' : 'Mark Completed'}
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Schedule New Follow-up Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          onClick={(e) => { if (e.target === e.currentTarget) setCreateOpen(false); }}
        >
          <div className="w-full max-w-md rounded-xl bg-white shadow-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900">Schedule Follow-up</h3>
              <Button variant="ghost" size="icon" onClick={() => setCreateOpen(false)}><X className="w-4 h-4" /></Button>
            </div>
            <div className="space-y-3">
              <FieldLabel>
                <span>Lead *</span>
                <SelectNative value={newLeadId} onChange={(e) => setNewLeadId(e.target.value)}>
                  <option value="">Select lead…</option>
                  {selectableLeads.map((l) => (
                    <option key={l.id} value={l.id}>{l.token ? `${l.token} — ` : ''}{l.name}{l.institute ? ` (${l.institute})` : ''}</option>
                  ))}
                </SelectNative>
              </FieldLabel>
              <div className="grid grid-cols-2 gap-3">
                <FieldLabel>
                  <span>Date *</span>
                  <Input type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} />
                </FieldLabel>
                <FieldLabel>
                  <span>Time</span>
                  <Input type="time" value={newTime} onChange={(e) => setNewTime(e.target.value)} />
                </FieldLabel>
              </div>
              <FieldLabel>
                <span>Method</span>
                <SelectNative value={newMethod} onChange={(e) => setNewMethod(e.target.value)}>
                  {ACTIVITY_CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
                </SelectNative>
              </FieldLabel>
              <FieldLabel>
                <span>Remarks</span>
                <Textarea value={newRemarks} onChange={(e) => setNewRemarks(e.target.value)} placeholder="Purpose of follow-up…" />
              </FieldLabel>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button onClick={() => void handleCreate()} disabled={saving}>Schedule</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
