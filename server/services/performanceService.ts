import { prisma } from '../lib/prisma.ts';
import { dateRangeForPeriod, todayInTimezone } from '../lib/businessRules.ts';
import { csvCell } from '../lib/sheetRules.ts';
import { settingsService } from './settingsService.ts';
import type { PublicUserDTO } from './authService.ts';

const QUALIFYING_CONTACT_CHANNELS = new Set(['Call', 'WhatsApp', 'Email', 'Meeting', 'Demo', 'Visit', 'Other']);
const LOST_STATUSES = new Set(['Not interested', 'Invalid']);
const EMPLOYEE_ROLES = ['executive', 'marketing_manager', 'seo_manager', 'director'] as const;

export interface PerformanceFilters {
  period?: string;
  from?: string;
  to?: string;
  executive?: string;
  role?: string;
  product?: string;
  campaign?: string;
  sheetId?: string;
  status?: string;
}

export interface ExecutivePerformanceMetrics {
  ownerName: string;
  totalAssignedLeads: number;
  newLeads: number;
  contactedLeads: number;
  interestedLeads: number;
  notInterestedLeads: number;
  wonLeads: number;
  lostLeads: number;
  totalFollowUps: number;
  completedFollowUps: number;
  pendingFollowUps: number;
  overdueFollowUps: number;
  meetingsScheduled: number;
  meetingsCompleted: number;
  visitsScheduled: number;
  visitsCompleted: number;
  leadsConverted: number;
  conversionRate: number;
}

export interface EmployeePerformanceRow {
  userId: string;
  name: string;
  email: string;
  role: string;
  status: string;
  // Executive / shared lead metrics (null when role does not personally own outreach)
  totalAssignedLeads: number | null;
  contactedLeads: number | null;
  interestedLeads: number | null;
  wonLeads: number | null;
  lostLeads: number | null;
  conversionRate: number | null;
  // Activity / schedule metrics
  pendingFollowUps: number;
  overdueFollowUps: number;
  completedFollowUps: number;
  meetingsScheduled: number;
  meetingsCompleted: number;
  visitsScheduled: number;
  visitsCompleted: number;
  // Marketing Manager & SEO Manager CRM metrics
  sheetsUploaded: number;
  leadsUploaded: number;
  leadsApproved: number;
  leadsPendingReview: number;
  leadsAllocated: number;
  campaignsManaged: number;
  // Director oversight metrics
  auditActionsInPeriod: number;
  // Honest external analytics availability (never fabricated)
  externalAnalyticsStatus: string;
}

export const METRIC_DEFINITIONS: Array<{ key: string; label: string; formula: string; dateBasis: string }> = [
  { key: 'totalAssignedLeads', label: 'Total Assigned Leads', formula: 'Count of distinct non-archived central Leads assigned via active LeadAllocation (or case-insensitive owner fallback when no active allocation exists).', dateBasis: 'All currently assigned leads in filter scope' },
  { key: 'newLeads', label: 'New Leads', formula: 'Distinct assigned leads currently in status "New".', dateBasis: 'Current lead status' },
  { key: 'contactedLeads', label: 'Contacted Leads', formula: 'Distinct assigned leads with at least one logged outreach activity (Call/WhatsApp/Email/Meeting/Demo/Visit/Other) during the selected date range.', dateBasis: 'Activity date (at) within range' },
  { key: 'interestedLeads', label: 'Interested Leads', formula: 'Distinct assigned leads currently in status "Interested".', dateBasis: 'Current lead status' },
  { key: 'wonLeads', label: 'Won Leads / Leads Converted', formula: 'Distinct assigned leads currently in status "Won" whose won date (fallback: enquiryDate) falls within the selected range.', dateBasis: 'wonAt (fallback: enquiryDate) within range' },
  { key: 'lostLeads', label: 'Lost Leads', formula: 'Distinct assigned leads currently in closed lost statuses ("Not interested" or "Invalid").', dateBasis: 'Current lead status' },
  { key: 'totalFollowUps', label: 'Follow-ups (Completed / Pending / Overdue)', formula: 'From central FollowUp records. Overdue = ALL open scheduled follow-ups with followUpDate < today (today is never overdue), consistent with the Follow-ups module.', dateBasis: 'Completed/Total in range; Overdue evaluated against today' },
  { key: 'meetings', label: 'Meetings Conducted / Scheduled', formula: 'Central Meeting records owned by the user (non-cancelled = Scheduled; status "Completed" = Conducted).', dateBasis: 'meetingDate within selected range' },
  { key: 'visits', label: 'Visits Completed / Scheduled', formula: 'Central Visit records owned by the user (non-cancelled = Scheduled; status "Completed" = Completed).', dateBasis: 'visitDate within selected range' },
  { key: 'conversionRate', label: 'Conversion Rate (%)', formula: '(Won Leads / Total Assigned Leads) × 100, using distinct Lead IDs (0.0% when denominator is 0).', dateBasis: 'Matches Won Leads & Total Assigned Leads' },
  { key: 'seoExternal', label: 'SEO Traffic / Search Console', formula: 'Reported strictly as "Not Available" until external GA4 / Search Console integrations are connected. Zero fabricated figures are shown.', dateBasis: 'N/A' },
];

type LeadPerfRow = {
  id: string;
  owner: string;
  status: string;
  product: string;
  campaign: string;
  source: string;
  approvalStatus: string;
  enquiryDate: string;
  wonAt: Date | null;
  updatedAt: Date;
  allocations: Array<{ assignedToId: string; assignedToName: string; assignedToRole: string; assignedById: string; status: string }>;
  activities: Array<{ at: string; ch: string; ownerUserId: string | null }>;
  followUps: Array<{ id: string; status: string; followUpDate: string; executiveUserId: string | null; createdByUserId: string | null }>;
  sheetReferences: Array<{ sheetId: string | null; sheetName: string; sheetRef: { id: string; name: string; createdById: string | null; creatorRole: string } | null }>;
};

function leadBelongsToExecutive(lead: LeadPerfRow, user: { id: string; name: string }): boolean {
  const activeExecAllocs = lead.allocations.filter(
    (a) => a.status === 'active' && (a.assignedToRole === 'executive' || !a.assignedToRole),
  );
  if (activeExecAllocs.length > 0) {
    return activeExecAllocs.some((a) => a.assignedToId === user.id);
  }
  const ownerNorm = (lead.owner || '').trim().toLowerCase();
  const userNorm = user.name.trim().toLowerCase();
  return Boolean(ownerNorm && userNorm && ownerNorm === userNorm);
}

function leadMatchesOwnerName(lead: LeadPerfRow, ownerName: string): boolean {
  const target = ownerName.trim().toLowerCase();
  if (!target) return false;
  const activeExecAllocs = lead.allocations.filter(
    (a) => a.status === 'active' && (a.assignedToRole === 'executive' || !a.assignedToRole),
  );
  if (activeExecAllocs.length > 0) {
    return activeExecAllocs.some((a) => (a.assignedToName || '').trim().toLowerCase() === target);
  }
  return (lead.owner || '').trim().toLowerCase() === target;
}

function computeMetricsForLeads(
  ownerName: string,
  leads: LeadPerfRow[],
  meetings: Array<{ ownerUserId: string | null; ownerName: string; meetingDate: string; status: string }>,
  visits: Array<{ ownerUserId: string | null; ownerName: string; visitDate: string; status: string }>,
  from: string,
  to: string,
  today: string,
  matchMeetingVisit: (row: { ownerUserId: string | null; ownerName: string }) => boolean,
): ExecutivePerformanceMetrics {
  const seenLeadIds = new Set<string>();
  const uniqueLeads = leads.filter((l) => {
    if (seenLeadIds.has(l.id)) return false;
    seenLeadIds.add(l.id);
    return true;
  });

  const totalAssignedLeads = uniqueLeads.length;
  const newLeads = uniqueLeads.filter((l) => l.status === 'New').length;
  const contactedLeads = uniqueLeads.filter((l) =>
    l.activities.some((a) => QUALIFYING_CONTACT_CHANNELS.has(a.ch || '') && a.at >= from && a.at <= to),
  ).length;
  const interestedLeads = uniqueLeads.filter((l) => l.status === 'Interested').length;
  const notInterestedLeads = uniqueLeads.filter((l) => l.status === 'Not interested').length;
  const lostLeads = uniqueLeads.filter((l) => LOST_STATUSES.has(l.status)).length;

  const wonLeads = uniqueLeads.filter((l) => {
    if (l.status !== 'Won') return false;
    const refDate = l.wonAt ? l.wonAt.toISOString().slice(0, 10) : (l.enquiryDate || l.updatedAt.toISOString().slice(0, 10));
    return refDate >= from && refDate <= to;
  }).length;

  let totalFollowUps = 0;
  let completedFollowUps = 0;
  let pendingFollowUps = 0;
  let overdueFollowUps = 0;
  const seenFuIds = new Set<string>();
  for (const l of uniqueLeads) {
    for (const f of l.followUps) {
      if (seenFuIds.has(f.id)) continue;
      seenFuIds.add(f.id);
      const inRange = f.followUpDate >= from && f.followUpDate <= to;
      if (f.status === 'scheduled') {
        if (f.followUpDate && f.followUpDate < today) {
          // Consistent with Follow-ups module: count ALL open overdue follow-ups regardless of selected period
          overdueFollowUps++;
          pendingFollowUps++;
        } else if (inRange) {
          pendingFollowUps++;
        }
        if (inRange) totalFollowUps++;
      } else if (inRange) {
        totalFollowUps++;
        if (f.status === 'completed') completedFollowUps++;
      }
    }
  }

  const ownerMeetings = meetings.filter(
    (m) => matchMeetingVisit(m) && m.meetingDate >= from && m.meetingDate <= to,
  );
  const meetingsScheduled = ownerMeetings.filter((m) => m.status !== 'Cancelled').length;
  const meetingsCompleted = ownerMeetings.filter((m) => m.status === 'Completed').length;

  const ownerVisits = visits.filter(
    (v) => matchMeetingVisit(v) && v.visitDate >= from && v.visitDate <= to,
  );
  const visitsScheduled = ownerVisits.filter((v) => v.status !== 'Cancelled').length;
  const visitsCompleted = ownerVisits.filter((v) => v.status === 'Completed').length;

  const conversionRate =
    totalAssignedLeads > 0 ? Math.round((wonLeads / totalAssignedLeads) * 1000) / 10 : 0;

  return {
    ownerName,
    totalAssignedLeads,
    newLeads,
    contactedLeads,
    interestedLeads,
    notInterestedLeads,
    wonLeads,
    lostLeads,
    totalFollowUps,
    completedFollowUps,
    pendingFollowUps,
    overdueFollowUps,
    meetingsScheduled,
    meetingsCompleted,
    visitsScheduled,
    visitsCompleted,
    leadsConverted: wonLeads,
    conversionRate,
  };
}

async function fetchBaseData(filters: PerformanceFilters, scopeUser?: PublicUserDTO) {
  const tz = await settingsService.getTimezone();
  const today = todayInTimezone(tz);
  const range = dateRangeForPeriod(filters.period || 'month', tz, filters.from, filters.to);

  const leadWhere: Record<string, unknown> = { isArchived: false };
  if (filters.product && filters.product !== 'all') leadWhere.product = filters.product;
  if (filters.campaign && filters.campaign !== 'all') leadWhere.campaign = filters.campaign;
  if (filters.status && filters.status !== 'all') leadWhere.status = filters.status;
  if (filters.sheetId && filters.sheetId !== 'all') {
    leadWhere.sheetReferences = {
      some: {
        OR: [{ sheetId: filters.sheetId }, { sheetName: filters.sheetId }],
      },
    };
  }
  if (scopeUser?.role === 'marketing_manager') {
    leadWhere.approvalStatus = { not: 'pending_review' };
  }

  const meetingWhere: Record<string, unknown> = {};
  const visitWhere: Record<string, unknown> = {};
  if (filters.product && filters.product !== 'all') {
    meetingWhere.productName = filters.product;
    visitWhere.productName = filters.product;
  }

  const [leads, meetings, visits, activeEmployees, sheets, campaigns, allocations, auditLogs] = await Promise.all([
    prisma.lead.findMany({
      where: leadWhere,
      select: {
        id: true,
        owner: true,
        status: true,
        product: true,
        campaign: true,
        source: true,
        approvalStatus: true,
        enquiryDate: true,
        wonAt: true,
        updatedAt: true,
        allocations: {
          select: { assignedToId: true, assignedToName: true, assignedToRole: true, assignedById: true, status: true },
        },
        activities: { select: { at: true, ch: true, ownerUserId: true } },
        followUps: { select: { id: true, status: true, followUpDate: true, executiveUserId: true, createdByUserId: true } },
        sheetReferences: {
          select: {
            sheetId: true,
            sheetName: true,
            sheetRef: { select: { id: true, name: true, createdById: true, creatorRole: true } },
          },
        },
      },
    }),
    prisma.meeting.findMany({
      where: meetingWhere,
      select: { ownerUserId: true, ownerName: true, meetingDate: true, status: true, productName: true },
    }),
    prisma.visit.findMany({
      where: visitWhere,
      select: { ownerUserId: true, ownerName: true, visitDate: true, status: true, productName: true },
    }),
    prisma.user.findMany({
      where: { role: { in: [...EMPLOYEE_ROLES] }, status: 'active' },
      select: { id: true, name: true, email: true, role: true, status: true },
      orderBy: [{ role: 'asc' }, { name: 'asc' }],
    }),
    prisma.sheet.findMany({
      select: {
        id: true,
        name: true,
        createdById: true,
        createdByName: true,
        creatorRole: true,
        status: true,
        totalRows: true,
        validRows: true,
        _count: { select: { sheetReferences: true, allocations: true } },
      },
    }),
    prisma.campaign.findMany({
      select: { id: true, name: true, createdById: true, status: true },
    }),
    prisma.leadAllocation.findMany({
      where: { status: 'active' },
      select: { id: true, leadId: true, assignedById: true, assignedToId: true, assignedToRole: true, sheetId: true },
    }),
    prisma.authAuditLog.findMany({
      where: {
        createdAt: {
          gte: new Date(`${range.from}T00:00:00.000Z`),
          lte: new Date(`${range.to}T23:59:59.999Z`),
        },
      },
      select: { actorUserId: true, event: true },
    }),
  ]);

  return { tz, today, range, leads: leads as LeadPerfRow[], meetings, visits, activeEmployees, sheets, campaigns, allocations, auditLogs };
}

function buildEmployeeRow(
  emp: { id: string; name: string; email: string; role: string; status: string },
  ctx: Awaited<ReturnType<typeof fetchBaseData>>,
): EmployeePerformanceRow {
  const { leads, meetings, visits, sheets, campaigns, allocations, auditLogs, range, today } = ctx;
  const matchMV = (r: { ownerUserId: string | null; ownerName: string }) =>
    (Boolean(r.ownerUserId) && r.ownerUserId === emp.id) ||
    r.ownerName.trim().toLowerCase() === emp.name.trim().toLowerCase();

  const ownedMeetings = meetings.filter((m) => matchMV(m) && m.meetingDate >= range.from && m.meetingDate <= range.to);
  const ownedVisits = visits.filter((v) => matchMV(v) && v.visitDate >= range.from && v.visitDate <= range.to);
  const meetingsScheduled = ownedMeetings.filter((m) => m.status !== 'Cancelled').length;
  const meetingsCompleted = ownedMeetings.filter((m) => m.status === 'Completed').length;
  const visitsScheduled = ownedVisits.filter((v) => v.status !== 'Cancelled').length;
  const visitsCompleted = ownedVisits.filter((v) => v.status === 'Completed').length;

  const mySheets = sheets.filter((s) => s.createdById === emp.id);
  const mySheetIds = new Set(mySheets.map((s) => s.id));
  const uploadedLeads = leads.filter((l) =>
    l.sheetReferences.some((sr) => (sr.sheetId && mySheetIds.has(sr.sheetId)) || sr.sheetRef?.createdById === emp.id),
  );
  const leadsApproved = uploadedLeads.filter((l) => l.approvalStatus === 'approved').length;
  const leadsPendingReview = uploadedLeads.filter((l) => l.approvalStatus === 'pending_review').length;
  const leadsAllocatedByMe = new Set(
    allocations.filter((a) => a.assignedById === emp.id).map((a) => a.leadId),
  ).size;
  const campaignsManaged = campaigns.filter((c) => c.createdById === emp.id).length;
  const auditActionsInPeriod = auditLogs.filter((a) => a.actorUserId === emp.id).length;

  if (emp.role === 'executive') {
    const execLeads = leads.filter((l) => leadBelongsToExecutive(l, emp));
    const m = computeMetricsForLeads(emp.name, execLeads, meetings, visits, range.from, range.to, today, matchMV);
    return {
      userId: emp.id,
      name: emp.name,
      email: emp.email,
      role: emp.role,
      status: emp.status,
      totalAssignedLeads: m.totalAssignedLeads,
      contactedLeads: m.contactedLeads,
      interestedLeads: m.interestedLeads,
      wonLeads: m.wonLeads,
      lostLeads: m.lostLeads,
      conversionRate: m.conversionRate,
      pendingFollowUps: m.pendingFollowUps,
      overdueFollowUps: m.overdueFollowUps,
      completedFollowUps: m.completedFollowUps,
      meetingsScheduled: m.meetingsScheduled,
      meetingsCompleted: m.meetingsCompleted,
      visitsScheduled: m.visitsScheduled,
      visitsCompleted: m.visitsCompleted,
      sheetsUploaded: mySheets.length,
      leadsUploaded: uploadedLeads.length,
      leadsApproved,
      leadsPendingReview,
      leadsAllocated: 0,
      campaignsManaged: 0,
      auditActionsInPeriod,
      externalAnalyticsStatus: 'N/A',
    };
  }

  // Follow-ups scoped to this non-executive user (created by or assigned to them)
  let pendingFollowUps = 0;
  let overdueFollowUps = 0;
  let completedFollowUps = 0;
  const seenFu = new Set<string>();
  for (const l of leads) {
    for (const f of l.followUps) {
      if (seenFu.has(f.id)) continue;
      if (f.executiveUserId !== emp.id && f.createdByUserId !== emp.id) continue;
      seenFu.add(f.id);
      if (f.status === 'scheduled') {
        if (f.followUpDate && f.followUpDate < today) {
          overdueFollowUps++;
          pendingFollowUps++;
        } else if (f.followUpDate >= range.from && f.followUpDate <= range.to) {
          pendingFollowUps++;
        }
      } else if (f.status === 'completed' && f.followUpDate >= range.from && f.followUpDate <= range.to) {
        completedFollowUps++;
      }
    }
  }

  if (emp.role === 'marketing_manager') {
    const wonFromUploaded = uploadedLeads.filter((l) => l.status === 'Won').length;
    const conv = uploadedLeads.length > 0 ? Math.round((wonFromUploaded / uploadedLeads.length) * 1000) / 10 : 0;
    return {
      userId: emp.id,
      name: emp.name,
      email: emp.email,
      role: emp.role,
      status: emp.status,
      // Marketing Managers do NOT claim to personally contact leads
      totalAssignedLeads: uploadedLeads.length,
      contactedLeads: null,
      interestedLeads: uploadedLeads.filter((l) => l.status === 'Interested').length,
      wonLeads: wonFromUploaded,
      lostLeads: uploadedLeads.filter((l) => LOST_STATUSES.has(l.status)).length,
      conversionRate: conv,
      pendingFollowUps,
      overdueFollowUps,
      completedFollowUps,
      meetingsScheduled,
      meetingsCompleted,
      visitsScheduled,
      visitsCompleted,
      sheetsUploaded: mySheets.length,
      leadsUploaded: uploadedLeads.length,
      leadsApproved,
      leadsPendingReview,
      leadsAllocated: leadsAllocatedByMe,
      campaignsManaged,
      auditActionsInPeriod,
      externalAnalyticsStatus: 'N/A',
    };
  }

  if (emp.role === 'seo_manager') {
    const assignedToSelf = leads.filter((l) => l.allocations.some((a) => a.status === 'active' && a.assignedToId === emp.id));
    return {
      userId: emp.id,
      name: emp.name,
      email: emp.email,
      role: emp.role,
      status: emp.status,
      totalAssignedLeads: assignedToSelf.length,
      contactedLeads: null,
      interestedLeads: null,
      wonLeads: null,
      lostLeads: null,
      conversionRate: null,
      pendingFollowUps,
      overdueFollowUps,
      completedFollowUps,
      meetingsScheduled,
      meetingsCompleted,
      visitsScheduled,
      visitsCompleted,
      sheetsUploaded: mySheets.length,
      leadsUploaded: uploadedLeads.length,
      leadsApproved,
      leadsPendingReview,
      leadsAllocated: 0,
      campaignsManaged: 0,
      auditActionsInPeriod,
      externalAnalyticsStatus: 'Not Available (GA4 / Search Console not connected)',
    };
  }

  // Director: oversight metrics only — no fabricated activity metrics
  return {
    userId: emp.id,
    name: emp.name,
    email: emp.email,
    role: emp.role,
    status: emp.status,
    totalAssignedLeads: null,
    contactedLeads: null,
    interestedLeads: null,
    wonLeads: null,
    lostLeads: null,
    conversionRate: null,
    pendingFollowUps,
    overdueFollowUps,
    completedFollowUps,
    meetingsScheduled,
    meetingsCompleted,
    visitsScheduled,
    visitsCompleted,
    sheetsUploaded: mySheets.length,
    leadsUploaded: uploadedLeads.length,
    leadsApproved,
    leadsPendingReview,
    leadsAllocated: leadsAllocatedByMe,
    campaignsManaged: 0,
    auditActionsInPeriod,
    externalAnalyticsStatus: 'N/A',
  };
}

function buildMarketingAnalytics(ctx: Awaited<ReturnType<typeof fetchBaseData>>) {
  const { leads, sheets, allocations } = ctx;

  const groupByKey = (getter: (l: LeadPerfRow) => string) => {
    const map = new Map<string, { name: string; total: number; interested: number; won: number; lost: number }>();
    for (const l of leads) {
      const k = (getter(l) || '').trim() || 'Unspecified';
      const row = map.get(k) || { name: k, total: 0, interested: 0, won: 0, lost: 0 };
      row.total++;
      if (l.status === 'Interested') row.interested++;
      if (l.status === 'Won') row.won++;
      if (LOST_STATUSES.has(l.status)) row.lost++;
      map.set(k, row);
    }
    return [...map.values()]
      .map((r) => ({ ...r, conversionRate: r.total > 0 ? Math.round((r.won / r.total) * 1000) / 10 : 0 }))
      .sort((a, b) => b.total - a.total);
  };

  const sheetPerformance = sheets
    .map((s) => ({
      id: s.id,
      name: s.name,
      createdByName: s.createdByName || '—',
      creatorRole: s.creatorRole || '—',
      status: s.status,
      linkedLeads: s._count.sheetReferences,
      allocatedLeads: s._count.allocations,
    }))
    .sort((a, b) => b.linkedLeads - a.linkedLeads)
    .slice(0, 20);

  const allocatedLeadIds = new Set(allocations.map((a) => a.leadId));
  const allocationSummary = {
    totalActiveLeads: leads.length,
    allocatedLeads: leads.filter((l) => allocatedLeadIds.has(l.id) || Boolean((l.owner || '').trim())).length,
    unallocatedLeads: leads.filter((l) => !allocatedLeadIds.has(l.id) && !(l.owner || '').trim()).length,
  };

  return {
    byProduct: groupByKey((l) => l.product),
    byCampaign: groupByKey((l) => l.campaign),
    bySource: groupByKey((l) => l.source),
    sheetPerformance,
    allocationSummary,
  };
}

export const performanceService = {
  async computeOrgOverview(filters: PerformanceFilters, actor?: PublicUserDTO) {
    const ctx = await fetchBaseData(filters, actor);
    const { today, tz, range, leads, meetings, visits, activeEmployees } = ctx;

    const employeeCounts = {
      totalActive: activeEmployees.length,
      executives: activeEmployees.filter((e) => e.role === 'executive').length,
      marketingManagers: activeEmployees.filter((e) => e.role === 'marketing_manager').length,
      seoManagers: activeEmployees.filter((e) => e.role === 'seo_manager').length,
      directors: activeEmployees.filter((e) => e.role === 'director').length,
    };

    const allEmployeeRows = activeEmployees.map((emp) => buildEmployeeRow(emp, ctx));
    const roleFilteredEmployees =
      filters.role && filters.role !== 'all'
        ? allEmployeeRows.filter((e) => e.role === filters.role)
        : allEmployeeRows;

    const scopedLeads =
      filters.executive && filters.executive !== 'all'
        ? leads.filter((l) => leadMatchesOwnerName(l, filters.executive!))
        : leads;

    const totals = computeMetricsForLeads(
      filters.executive && filters.executive !== 'all' ? filters.executive : 'All Employees',
      scopedLeads,
      meetings,
      visits,
      range.from,
      range.to,
      today,
      (r) =>
        !filters.executive ||
        filters.executive === 'all' ||
        r.ownerName.trim().toLowerCase() === filters.executive.trim().toLowerCase(),
    );

    const execUsers = activeEmployees.filter((e) => e.role === 'executive');
    const byExecutiveNames = new Set<string>(execUsers.map((e) => e.name));
    if (!filters.executive || filters.executive === 'all') {
      for (const l of leads) if (l.owner?.trim()) byExecutiveNames.add(l.owner.trim());
    } else {
      byExecutiveNames.clear();
      byExecutiveNames.add(filters.executive);
    }

    const byExecutive = Array.from(byExecutiveNames)
      .sort((a, b) => a.localeCompare(b))
      .map((ownerName) => {
        const matchedUser = execUsers.find((e) => e.name.trim().toLowerCase() === ownerName.trim().toLowerCase());
        const ownerLeads = matchedUser
          ? leads.filter((l) => leadBelongsToExecutive(l, matchedUser))
          : leads.filter((l) => leadMatchesOwnerName(l, ownerName));
        return computeMetricsForLeads(
          ownerName,
          ownerLeads,
          meetings,
          visits,
          range.from,
          range.to,
          today,
          (r) =>
            (matchedUser ? r.ownerUserId === matchedUser.id : false) ||
            r.ownerName.trim().toLowerCase() === ownerName.trim().toLowerCase(),
        );
      });

    const orgTotals = {
      totalAssignedLeads: totals.totalAssignedLeads,
      totalLeadsContacted: totals.contactedLeads,
      totalInterestedLeads: totals.interestedLeads,
      totalWonLeads: totals.wonLeads,
      pendingFollowUps: totals.pendingFollowUps,
      overdueFollowUps: totals.overdueFollowUps,
      completedFollowUps: totals.completedFollowUps,
      meetingsConducted: totals.meetingsCompleted,
      visitsCompleted: totals.visitsCompleted,
    };

    return {
      today,
      timezone: tz,
      range,
      totals,
      orgTotals,
      employeeCounts,
      employees: roleFilteredEmployees,
      byExecutive,
      marketingAnalytics: buildMarketingAnalytics(ctx),
      definitions: METRIC_DEFINITIONS,
    };
  },

  async computeRoleSelf(filters: PerformanceFilters, user: PublicUserDTO) {
    const ctx = await fetchBaseData(filters, user);
    const { today, tz, range, leads, meetings, visits } = ctx;

    const myLeads =
      user.role === 'executive'
        ? leads.filter((l) => leadBelongsToExecutive(l, user))
        : user.role === 'super_admin' || user.role === 'director' || user.role === 'marketing_manager'
          ? leads
          : leads.filter(
              (l) =>
                l.allocations.some((a) => a.status === 'active' && a.assignedToId === user.id) ||
                l.sheetReferences.some((sr) => sr.sheetRef?.createdById === user.id),
            );

    const matchMV = (r: { ownerUserId: string | null; ownerName: string }) =>
      user.role === 'super_admin' || user.role === 'director'
        ? true
        : (Boolean(r.ownerUserId) && r.ownerUserId === user.id) ||
          r.ownerName.trim().toLowerCase() === user.name.trim().toLowerCase();

    const totals = computeMetricsForLeads(user.name, myLeads, meetings, visits, range.from, range.to, today, matchMV);
    const roleMetrics = buildEmployeeRow(
      { id: user.id, name: user.name, email: user.email, role: user.role, status: 'active' },
      ctx,
    );

    return {
      today,
      timezone: tz,
      range,
      selfRole: user.role,
      roleMetrics,
      externalAnalyticsConnected: false,
      totals,
      byExecutive: [totals],
      marketingAnalytics:
        user.role === 'marketing_manager' || user.role === 'super_admin' || user.role === 'director'
          ? buildMarketingAnalytics(ctx)
          : undefined,
      definitions: METRIC_DEFINITIONS,
    };
  },

  async buildPerformanceCsv(user: PublicUserDTO, filters: PerformanceFilters): Promise<string> {
    if (user.role === 'executive' || user.role === 'seo_manager') {
      const self = await this.computeRoleSelf(filters, user);
      const rm = self.roleMetrics;
      const headers = [
        'Name', 'Role', 'Period From', 'Period To',
        'Assigned Leads', 'Contacted Leads', 'Interested Leads', 'Won Leads',
        'Pending Follow-ups', 'Overdue Follow-ups', 'Completed Follow-ups',
        'Meetings Conducted', 'Visits Completed', 'Sheets Uploaded', 'Leads Uploaded', 'External Analytics',
      ];
      const row = [
        rm.name,
        rm.role,
        self.range.from,
        self.range.to,
        rm.totalAssignedLeads ?? 'N/A',
        rm.contactedLeads ?? 'N/A',
        rm.interestedLeads ?? 'N/A',
        rm.wonLeads ?? 'N/A',
        rm.pendingFollowUps,
        rm.overdueFollowUps,
        rm.completedFollowUps,
        rm.meetingsCompleted,
        rm.visitsCompleted,
        rm.sheetsUploaded,
        rm.leadsUploaded,
        rm.externalAnalyticsStatus,
      ];
      return [headers.map(csvCell).join(','), row.map(csvCell).join(',')].join('\n');
    }

    const overview = await this.computeOrgOverview(filters, user);
    const headers = [
      'Name', 'Email', 'Role', 'Period From', 'Period To',
      'Assigned Leads', 'Contacted Leads', 'Interested Leads', 'Won Leads', 'Conversion Rate (%)',
      'Pending Follow-ups', 'Overdue Follow-ups', 'Completed Follow-ups',
      'Meetings Conducted', 'Visits Completed',
      'Sheets Uploaded', 'Leads Uploaded', 'Leads Approved', 'Leads Pending Review', 'Leads Allocated',
      'Campaigns Managed', 'Audit Actions', 'External Analytics',
    ];
    const lines = [headers.map(csvCell).join(',')];
    for (const e of overview.employees) {
      lines.push(
        [
          e.name, e.email, e.role, overview.range.from, overview.range.to,
          e.totalAssignedLeads ?? 'N/A', e.contactedLeads ?? 'N/A', e.interestedLeads ?? 'N/A', e.wonLeads ?? 'N/A',
          e.conversionRate ?? 'N/A', e.pendingFollowUps, e.overdueFollowUps, e.completedFollowUps,
          e.meetingsCompleted, e.visitsCompleted, e.sheetsUploaded, e.leadsUploaded,
          e.leadsApproved, e.leadsPendingReview, e.leadsAllocated, e.campaignsManaged, e.auditActionsInPeriod,
          e.externalAnalyticsStatus,
        ].map(csvCell).join(','),
      );
    }
    return lines.join('\n');
  },
};
