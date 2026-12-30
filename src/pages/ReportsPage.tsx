import * as React from 'react';
import { Download, FileDown, Maximize2 } from 'lucide-react';
import type { Lead, ReportDoc, TeamMember } from '@/src/lib/types';
import type { UserRole } from '@/src/lib/roles';
import { buildAnalyticsDoc, buildAnalyticsHTML, downloadReportDoc } from '@/src/lib/reports';
import { performanceApi } from '@/src/services/performanceApi';
import { today } from '@/src/lib/utils';
import { Button } from '@/src/components/ui/button';
import { FieldLabel, SelectNative } from '@/src/components/ui/input';

interface ReportsPageProps {
  leads: Lead[];
  team: TeamMember[];
  currentUser: string;
  role?: UserRole;
  followUpGapDays: number;
  onOpenModalDoc: (doc: ReportDoc) => void;
  onNotify: (msg: string) => void;
}

export function ReportsPage({
  leads,
  team,
  currentUser,
  role,
  followUpGapDays,
  onOpenModalDoc,
  onNotify,
}: ReportsPageProps) {
  const isExecutive = role === 'executive';
  const isSeo = role === 'seo_manager';
  const [who, setWho] = React.useState(isExecutive ? currentUser : '__all');
  const [range, setRange] = React.useState('30');

  React.useEffect(() => {
    if (isExecutive && who !== currentUser) {
      setWho(currentUser);
    }
  }, [isExecutive, currentUser, who]);

  const peopleList = React.useMemo(() => {
    if (isExecutive) return [currentUser].filter(Boolean);
    const s = new Set<string>(team.filter((m) => m.active !== false).map((m) => m.name));
    for (const l of leads) if (l.owner) s.add(l.owner);
    return [...s].filter(Boolean).sort();
  }, [team, leads, isExecutive, currentUser]);

  const hasUnassigned = React.useMemo(() => !isExecutive && leads.some((l) => !l.owner), [leads, isExecutive]);

  const effectiveWho = isExecutive ? currentUser : who;

  const html = React.useMemo(
    () => buildAnalyticsHTML(leads, effectiveWho, range, currentUser, followUpGapDays, peopleList),
    [leads, effectiveWho, range, currentUser, followUpGapDays, peopleList],
  );

  const openFull = () => {
    onOpenModalDoc(buildAnalyticsDoc(leads, effectiveWho, range, currentUser, followUpGapDays, peopleList));
  };

  const downloadOne = () => {
    downloadReportDoc(buildAnalyticsDoc(leads, effectiveWho, range, currentUser, followUpGapDays, peopleList));
    onNotify('Report downloaded.');
  };

  const downloadAll = () => {
    if (isExecutive) return;
    const targets = ['__all', ...peopleList];
    const combined = targets
      .map((w, i) => {
        const chunk = buildAnalyticsHTML(leads, w, range, currentUser, followUpGapDays, peopleList);
        return i
          ? `<div class="print-page-break" style="margin-top:48px;border-top:3px solid #0f172a;padding-top:24px">${chunk}</div>`
          : chunk;
      })
      .join('');
    downloadReportDoc({
      title: 'Enquiry analytics – all users',
      filename: `Analytics-all-users-${today()}.html`,
      html: combined,
    });
    onNotify('Combined report downloaded.');
  };

  const exportCsv = () => {
    const periodMap: Record<string, string> = {
      '1': 'today',
      '7': 'week',
      '15': 'month',
      '30': 'month',
      '90': 'quarter',
      '365': 'quarter',
      all: 'month',
    };
    const url = performanceApi.exportUrl({
      period: periodMap[range] || 'month',
      executive: isExecutive ? undefined : effectiveWho !== '__all' && effectiveWho !== '__none' ? effectiveWho : undefined,
    });
    const a = document.createElement('a');
    a.href = url;
    a.download = `iae-performance-report-${today()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    onNotify('CSV export requested.');
  };

  return (
    <div className="space-y-5 animate-fade-in">
      {isSeo && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
          SEO Manager reports reflect authorized CRM-backed records only. External GA4 / Search Console metrics are not connected and are never fabricated.
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-card flex flex-wrap items-end gap-3">
        <FieldLabel className="w-[200px]">
          <span>Report for</span>
          <SelectNative
            value={effectiveWho}
            disabled={isExecutive}
            onChange={(e) => setWho(e.target.value)}
          >
            {!isExecutive && <option value="__all">Whole team</option>}
            {peopleList.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
            {hasUnassigned && <option value="__none">Unassigned leads</option>}
          </SelectNative>
        </FieldLabel>

        <FieldLabel className="w-[220px]">
          <span>Period (by enquiry date)</span>
          <SelectNative value={range} onChange={(e) => setRange(e.target.value)}>
            <option value="1">Daily (today)</option>
            <option value="7">Weekly (last 7 days)</option>
            <option value="15">Fortnightly (last 15 days)</option>
            <option value="30">Monthly (last 30 days)</option>
            <option value="90">Quarterly (last 90 days)</option>
            <option value="365">Yearly (last 12 months)</option>
            <option value="all">All time</option>
          </SelectNative>
        </FieldLabel>

        <div className="flex flex-wrap items-center gap-2 ml-auto">
          <Button onClick={openFull}>
            <Maximize2 className="w-4 h-4" />
            Open full report
          </Button>
          <Button variant="outline" onClick={exportCsv}>
            <Download className="w-4 h-4" />
            Export CSV
          </Button>
          <Button variant="outline" onClick={downloadOne}>
            <Download className="w-4 h-4" />
            Download report
          </Button>
          {!isExecutive && (
            <Button variant="outline" onClick={downloadAll}>
              <FileDown className="w-4 h-4" />
              Download all users
            </Button>
          )}
        </div>
      </div>

      <div
        className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 shadow-card"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}
