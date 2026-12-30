import * as React from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Clock,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  UserCheck,
  UserX,
} from 'lucide-react';
import type { Lead, LeadFilters, TeamMember } from '@/src/lib/types';
import { ROLES, type UserRole } from '@/src/lib/roles';
import { cn, fmtD, isOpen, today, uniqueValues } from '@/src/lib/utils';
import {
  marketingApi,
  type ExecutiveManagementResponse,
  type QueueLeadItem,
} from '@/src/services/marketingApi';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/src/components/ui/card';
import { OwnerChip } from '@/src/components/ui/crm-badges';
import { AccountControlPanel } from '@/src/components/account/AccountControlPanel';

interface TeamPageProps {
  team: TeamMember[];
  leads: Lead[];
  role: UserRole;
  onAddMember: () => void;
  onEditMember: (member: TeamMember | null, ghostName?: string) => void;
  onGoLeads: (patch: Partial<LeadFilters>) => void;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}

type QueueKey =
  | 'newlyAllocatedNoContact'
  | 'staleLeads'
  | 'overdueFollowUps'
  | 'dueTodayFollowUps'
  | 'noFollowUpScheduled';

const QUEUE_TABS: Array<{ key: QueueKey; label: string; icon: React.ComponentType<{ className?: string }>; tone: string }> = [
  { key: 'newlyAllocatedNoContact', label: 'New / No Contact', icon: UserCheck, tone: 'text-sky-700' },
  { key: 'staleLeads', label: 'Stale (7+ Days)', icon: Clock, tone: 'text-amber-700' },
  { key: 'overdueFollowUps', label: 'Overdue F/U', icon: AlertTriangle, tone: 'text-red-700' },
  { key: 'dueTodayFollowUps', label: 'Due Today', icon: CalendarClock, tone: 'text-orange-700' },
  { key: 'noFollowUpScheduled', label: 'No F/U Scheduled', icon: UserX, tone: 'text-slate-600' },
];

export function TeamPage({
  team,
  leads,
  role,
  onEditMember,
  onGoLeads,
  onNotify,
}: TeamPageProps) {
  const isAdmin = ROLES[role].permissions.canManageTeam;
  const isMarketingView = role === 'marketing_manager';
  const showOversightSection = role === 'marketing_manager' || role === 'super_admin' || role === 'director';
  const [addFocusTick, setAddFocusTick] = React.useState(0);
  const [execData, setExecData] = React.useState<ExecutiveManagementResponse | null>(null);
  const [execLoading, setExecLoading] = React.useState(false);
  const [activeQueue, setActiveQueue] = React.useState<QueueKey>('overdueFollowUps');
  const [saTab, setSaTab] = React.useState<'accounts' | 'monitoring'>('accounts');
  const t = today();

  const loadExecData = React.useCallback(async () => {
    if (!showOversightSection) return;
    setExecLoading(true);
    try {
      const res = await marketingApi.getExecutives();
      setExecData(res);
    } catch (err) {
      onNotify?.((err as Error).message || 'Could not load executive monitoring metrics.', 'error');
    } finally {
      setExecLoading(false);
    }
  }, [showOversightSection, onNotify]);

  React.useEffect(() => {
    if (showOversightSection) {
      void loadExecData();
    }
  }, [showOversightSection, leads.length, loadExecData]);

  const members = React.useMemo(() => {
    const list: TeamMember[] = [...team];
    const known = new Set(list.map((m) => m.name));
    for (const o of uniqueValues(leads, 'owner', [])) {
      if (!known.has(o)) {
        list.push({
          id: '',
          name: o,
          role: '(not on team list)',
          products: '',
          active: true,
          phone: '',
          email: '',
          joined: '',
          ghost: true,
        });
      }
    }
    return list.sort((a, b) => Number(b.active !== false) - Number(a.active !== false) || a.name.localeCompare(b.name));
  }, [team, leads]);

  const activeCount = team.filter((m) => m.active !== false).length;

  const statsFor = (name: string) => {
    const ls = leads.filter((l) => l.owner === name);
    const won = ls.filter((l) => l.status === 'Won').length;
    return {
      n: ls.length,
      open: ls.filter(isOpen).length,
      won,
      conv: ls.length ? `${Math.round((won / ls.length) * 100)}%` : '–',
      over: ls.filter((l) => isOpen(l) && l.nextFollowUp && l.nextFollowUp < t).length,
      fresh: ls.filter((l) => l.status === 'New').length,
    };
  };

  const teamTableCard = (
    <Card className="overflow-hidden min-w-0">
      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <th className="text-left px-4 py-3">Executive</th>
              <th className="text-left px-3 py-3">Role</th>
              <th className="text-left px-3 py-3">Contact</th>
              <th className="text-left px-3 py-3">Status</th>
              <th className="text-left px-3 py-3">Login</th>
              <th className="text-right px-3 py-3">Leads</th>
              <th className="text-right px-3 py-3">Open</th>
              <th className="text-right px-3 py-3">Won</th>
              <th className="text-right px-3 py-3">Conversion</th>
              <th className="text-right px-3 py-3">Overdue</th>
              <th className="text-right px-4 py-3">Not yet called</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {members.length === 0 ? (
              <tr>
                <td colSpan={11} className="py-10 text-center text-slate-400">
                  No team members yet.
                </td>
              </tr>
            ) : (
              members.map((m) => {
                const st = statsFor(m.name);
                return (
                  <tr
                    key={m.id || m.name}
                    onClick={() => {
                      if (m.id) onEditMember(m);
                      else if (isAdmin) onEditMember(null, m.name);
                      else onGoLeads({ owner: m.name });
                    }}
                    className="hover:bg-slate-50/90 cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-3">
                      <OwnerChip owner={m.name} />
                      {m.products && (
                        <div className="text-xs text-slate-500 mt-0.5 pl-6">{m.products}</div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-slate-700 whitespace-nowrap">{m.role || 'Executive'}</td>
                    <td className="px-3 py-3">
                      <div className="text-xs text-slate-800 tabular-nums">{m.phone}</div>
                      <div className="text-xs text-slate-500">{m.email}</div>
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={cn(
                          'inline-flex rounded-md border px-2 py-0.5 text-xs font-medium',
                          m.active === false
                            ? 'bg-slate-100 text-slate-500 border-slate-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200',
                        )}
                      >
                        {m.active === false ? 'Inactive' : 'Active'}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-slate-400 text-xs">
                      {!m.ghost ? '–' : ''}
                    </td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums text-slate-900">
                      {st.n}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-700">{st.open}</td>
                    <td className="px-3 py-3 text-right tabular-nums font-medium text-emerald-700">
                      {st.won}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-700">{st.conv}</td>
                    <td
                      className={cn(
                        'px-3 py-3 text-right tabular-nums font-semibold',
                        st.over ? 'text-red-600' : 'text-slate-400',
                      )}
                    >
                      {st.over}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">{st.fresh}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );

  const queueItems: QueueLeadItem[] = execData?.queues[activeQueue] || [];

  const monitoringView = (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        <CardHeader className="pb-2 flex flex-row items-start justify-between">
          <div>
            <CardTitle className="text-sm font-semibold text-slate-900">
              Active Executive Performance
            </CardTitle>
            <CardDescription className="text-xs">
              Live metrics for active, email-verified Executive accounts from Account Control
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={() => void loadExecData()} disabled={execLoading}>
            <RefreshCw className={cn('w-3.5 h-3.5 mr-1.5', execLoading && 'animate-spin')} />
            Refresh
          </Button>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs border-collapse min-w-[960px]">
            <thead>
              <tr className="border-y border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="text-left px-4 py-2.5">Executive</th>
                <th className="text-right px-2 py-2.5">Assigned</th>
                <th className="text-right px-2 py-2.5">New</th>
                <th className="text-right px-2 py-2.5">Contacted</th>
                <th className="text-right px-2 py-2.5">Interested</th>
                <th className="text-right px-2 py-2.5">Won</th>
                <th className="text-right px-2 py-2.5">Pending F/U</th>
                <th className="text-right px-2 py-2.5">Due Today</th>
                <th className="text-right px-2 py-2.5">Overdue</th>
                <th className="text-right px-2 py-2.5">Meetings</th>
                <th className="text-right px-2 py-2.5">Visits</th>
                <th className="text-left px-4 py-2.5">Last Activity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {execLoading && !execData ? (
                <tr>
                  <td colSpan={12} className="py-10 text-center text-slate-500">
                    <Loader2 className="w-4 h-4 animate-spin inline mr-2" />
                    Loading executive metrics…
                  </td>
                </tr>
              ) : (execData?.executives || []).length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-10 text-center text-slate-500">
                    No active, verified Executive accounts found in Account Control yet.
                  </td>
                </tr>
              ) : (
                (execData?.executives || []).map((ex) => (
                  <tr
                    key={ex.id}
                    onClick={() => onGoLeads({ owner: ex.name })}
                    className="hover:bg-slate-50 cursor-pointer"
                  >
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-slate-900">{ex.name}</div>
                      <div className="text-[11px] text-slate-400">
                        {ex.userCode} · {ex.email}
                      </div>
                    </td>
                    <td className="px-2 py-2.5 text-right font-semibold tabular-nums">{ex.assignedLeads}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums text-slate-600">{ex.newLeads}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums text-sky-700">{ex.contactedLeads}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums text-teal-700">{ex.interestedLeads}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums font-semibold text-emerald-700">{ex.wonLeads}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{ex.pendingFollowUps}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums text-amber-700">{ex.dueToday}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums font-semibold text-red-700">{ex.overdue}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums text-emerald-700">{ex.upcomingMeetings}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums text-orange-700">{ex.upcomingVisits}</td>
                    <td className="px-4 py-2.5 text-slate-500 max-w-[200px]">
                      {ex.lastActivityAt ? (
                        <div>
                          <div className="text-[11px] font-medium text-slate-700">{fmtD(ex.lastActivityAt)}</div>
                          <div className="text-[10px] text-slate-400 truncate">{ex.lastActivityText}</div>
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Lead Progress Monitoring Queues */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold text-slate-900">Lead Progress Monitoring Queues</CardTitle>
          <CardDescription className="text-xs">
            Actionable follow-up and stagnation queues across assigned leads (click any row to filter in All Leads)
          </CardDescription>
          <div className="flex flex-wrap gap-1.5 pt-2">
            {QUEUE_TABS.map((qt) => {
              const Icon = qt.icon;
              const count = execData?.queues[qt.key]?.length ?? 0;
              return (
                <button
                  key={qt.key}
                  type="button"
                  onClick={() => setActiveQueue(qt.key)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
                    activeQueue === qt.key
                      ? 'bg-[var(--color-brand)] text-white border-[var(--color-brand)]'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50',
                  )}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {qt.label}
                  <span
                    className={cn(
                      'rounded px-1.5 py-0.2 text-[10px] font-bold tabular-nums',
                      activeQueue === qt.key ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700',
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs border-collapse min-w-[780px]">
            <thead>
              <tr className="border-y border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="text-left px-4 py-2">Lead ID</th>
                <th className="text-left px-3 py-2">Name / Institute</th>
                <th className="text-left px-3 py-2">Product / Campaign</th>
                <th className="text-left px-3 py-2">Owner</th>
                <th className="text-left px-3 py-2">Status</th>
                <th className="text-left px-3 py-2">Last Contact</th>
                <th className="text-left px-4 py-2">Follow-up Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {queueItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    No leads currently in this monitoring queue.
                  </td>
                </tr>
              ) : (
                queueItems.map((item) => (
                  <tr
                    key={item.id}
                    onClick={() => onGoLeads({ q: item.token || item.name })}
                    className="hover:bg-slate-50 cursor-pointer"
                  >
                    <td className="px-4 py-2 font-mono font-semibold text-[var(--color-brand)]">{item.token || '—'}</td>
                    <td className="px-3 py-2">
                      <div className="font-semibold text-slate-900">{item.name}</div>
                      <div className="text-[11px] text-slate-400">{item.institute || '—'}</div>
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      <div>{item.product || '—'}</div>
                      <div className="text-[11px] text-slate-400">{item.campaign || ''}</div>
                    </td>
                    <td className="px-3 py-2 text-slate-700">{item.owner || 'Unassigned'}</td>
                    <td className="px-3 py-2 font-medium text-slate-700">{item.status}</td>
                    <td className="px-3 py-2 text-slate-500">{item.lastContact ? fmtD(item.lastContact) : 'Never'}</td>
                    <td className="px-4 py-2 text-slate-600 tabular-nums">{item.dueDate || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 tracking-tight">
            {isAdmin ? 'Account Control' : isMarketingView ? 'Executive Management' : 'Team Overview'}
          </h2>
          <p className="text-sm text-slate-600">
            <b className="text-slate-900 tabular-nums">{isMarketingView ? (execData?.executives.length ?? 0) : activeCount}</b>{' '}
            {isMarketingView ? 'active verified executives' : 'active team members'}
          </p>
          {!isAdmin && (
            <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
              <Lock className="w-3.5 h-3.5" />
              Only the super admin can add or change employee accounts.
            </p>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isAdmin && (
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setSaTab('accounts')}
                className={cn(
                  'px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer',
                  saTab === 'accounts' ? 'bg-[var(--color-brand)] text-white' : 'text-slate-600 hover:text-slate-900',
                )}
              >
                Account Control
              </button>
              <button
                type="button"
                onClick={() => setSaTab('monitoring')}
                className={cn(
                  'px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer',
                  saTab === 'monitoring' ? 'bg-[var(--color-brand)] text-white' : 'text-slate-600 hover:text-slate-900',
                )}
              >
                Executive Monitoring
              </button>
            </div>
          )}
          {isAdmin && saTab === 'accounts' && (
            <Button onClick={() => setAddFocusTick((n) => n + 1)}>
              <Plus className="w-4 h-4" />
              Add Roles
            </Button>
          )}
        </div>
      </div>

      {isAdmin ? (
        saTab === 'accounts' ? (
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_390px] gap-5 items-start">
            <div className="min-w-0">{teamTableCard}</div>
            <div className="min-w-0">
              <AccountControlPanel
                focusTrigger={addFocusTick}
                onNotify={onNotify ?? (() => {})}
              />
            </div>
          </div>
        ) : (
          monitoringView
        )
      ) : isMarketingView || role === 'director' ? (
        monitoringView
      ) : (
        teamTableCard
      )}
    </div>
  );
}
