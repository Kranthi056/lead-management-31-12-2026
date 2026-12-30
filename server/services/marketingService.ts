import { prisma } from '../lib/prisma.ts';
import { todayInTimezone } from '../lib/businessRules.ts';
import { resolveEffectiveSheetStatus } from '../lib/sheetRules.ts';
import { auditService } from './auditService.ts';
import { settingsService } from './settingsService.ts';
import type { PublicUserDTO } from './authService.ts';

export interface MarketingDashboardFilters {
  from?: string;
  to?: string;
  productId?: string;
  sheetId?: string;
  campaign?: string;
  source?: string;
  status?: string;
  enquiry?: string;
  executive?: string;
}

const CLOSED_STATUSES = new Set(['Won', 'Not interested', 'Invalid']);
const INTERESTED_STATUSES = new Set([
  'Interested',
  'Demo scheduled',
  'Demo done',
  'Proposal sent',
  'Negotiation',
  'Qualified',
  'Hot',
  'Warm',
]);
const CONTACTED_STATUSES = new Set([
  'Contacted',
  'Connected',
  'Interested',
  'Follow-up',
  'Demo scheduled',
  'Demo done',
  'Proposal sent',
  'Negotiation',
  'Qualified',
  'Hot',
  'Warm',
  'Won',
]);

function isIsoDate(val: string | undefined): val is string {
  return Boolean(val && /^\d{4}-\d{2}-\d{2}$/.test(val));
}

function sheetScopeWhere(actor: PublicUserDTO) {
  if (actor.role === 'marketing_manager') {
    return {
      OR: [
        { createdById: actor.id },
        { assignedToId: actor.id },
        { creatorRole: { in: ['marketing_manager', 'super_admin', 'executive'] } },
      ],
    };
  }
  return undefined;
}

function isLeadExcludedForMarketingManager(
  lead: {
    approvalStatus: string;
    sheetReferences: Array<{ sheetRef: { creatorRole: string } | null }>;
  },
  actor: PublicUserDTO,
): boolean {
  if (actor.role !== 'marketing_manager') return false;
  if (lead.approvalStatus === 'pending_review') return true;
  const refsWithSheet = lead.sheetReferences.filter((sr): sr is { sheetRef: { creatorRole: string } } => Boolean(sr.sheetRef));
  if (
    refsWithSheet.length > 0 &&
    refsWithSheet.every((sr) => sr.sheetRef.creatorRole === 'seo_manager')
  ) {
    return true;
  }
  return false;
}

function toCountList(map: Map<string, number>, limit = 12) {
  return [...map.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

export const marketingService = {
  async getDashboardData(filters: MarketingDashboardFilters, actor: PublicUserDTO) {
    const tz = await settingsService.getTimezone();
    const today = todayInTimezone(tz);
    const scope = sheetScopeWhere(actor);

    const [
      allProducts,
      allSheets,
      allLeads,
      activeExecutives,
      followUps,
      activities,
      meetings,
      visits,
      campaignsMaster,
    ] = await Promise.all([
      prisma.product.findMany({
        where: { active: true },
        orderBy: { name: 'asc' },
        select: { id: true, name: true },
      }),
      prisma.sheet.findMany({
        where: {
          sheetType: 'upload',
          ...(scope ? scope : {}),
        },
        orderBy: [{ uploadedAt: 'desc' }, { updatedAt: 'desc' }],
        include: {
          productRef: { select: { id: true, name: true } },
          importBatches: {
            select: {
              newCount: true,
              existingCount: true,
              possibleDupCount: true,
              inFileDupCount: true,
            },
          },
          sheetReferences: {
            select: { leadId: true },
          },
        },
      }),
      prisma.lead.findMany({
        where: { isArchived: false },
        select: {
          id: true,
          token: true,
          name: true,
          institute: true,
          product: true,
          productId: true,
          campaign: true,
          campaignId: true,
          source: true,
          status: true,
          enquiry: true,
          enquiryDate: true,
          owner: true,
          nextFollowUp: true,
          lastContact: true,
          approvalStatus: true,
          createdAt: true,
          updatedAt: true,
          sheetReferences: {
            select: {
              sheetId: true,
              sheetRef: { select: { id: true, name: true, creatorRole: true, sheetType: true, productId: true } },
            },
          },
          allocations: {
            where: {
              status: 'active',
              OR: [{ assignedToRole: 'executive' }, { assignedToRole: '' }],
            },
            select: { id: true, assignedToId: true, assignedToName: true, assignedAt: true },
          },
        },
      }),
      prisma.user.findMany({
        where: {
          role: 'executive',
          status: 'active',
          emailVerified: true,
        },
        orderBy: { name: 'asc' },
        select: { id: true, userCode: true, name: true, email: true, phone: true },
      }),
      prisma.followUp.findMany({
        where: { status: 'scheduled' },
        select: {
          id: true,
          leadId: true,
          executiveUserId: true,
          executiveName: true,
          followUpDate: true,
          followUpTime: true,
          method: true,
          status: true,
          lead: {
            select: {
              id: true,
              token: true,
              name: true,
              owner: true,
              status: true,
              isArchived: true,
              approvalStatus: true,
              productId: true,
              product: true,
              campaign: true,
              source: true,
              enquiry: true,
            },
          },
        },
      }),
      prisma.activity.findMany({
        orderBy: { createdAt: 'desc' },
        take: 150,
        select: {
          id: true,
          activityCode: true,
          leadId: true,
          at: true,
          by: true,
          actorRole: true,
          ch: true,
          activityType: true,
          st: true,
          outcome: true,
          text: true,
          sourceSheetName: true,
          productName: true,
          campaignName: true,
          createdAt: true,
          lead: { select: { id: true, token: true, name: true, institute: true, approvalStatus: true } },
        },
      }),
      prisma.meeting.findMany({
        where: {
          meetingDate: { gte: today },
          status: { in: ['Planned', 'Confirmed', 'Rescheduled'] },
        },
        orderBy: [{ meetingDate: 'asc' }, { startTime: 'asc' }],
        take: 40,
        include: {
          lead: { select: { id: true, token: true, name: true, campaign: true, product: true, productId: true, source: true } },
        },
      }),
      prisma.visit.findMany({
        where: {
          visitDate: { gte: today },
          status: { in: ['Planned', 'Confirmed', 'Rescheduled'] },
        },
        orderBy: [{ visitDate: 'asc' }, { startTime: 'asc' }],
        take: 40,
        include: {
          lead: { select: { id: true, token: true, name: true, campaign: true, product: true, productId: true, source: true } },
        },
      }),
      prisma.campaign.findMany({
        select: { id: true, name: true, status: true },
        orderBy: { name: 'asc' },
      }),
    ]);

    const visibleLeads = allLeads.filter((l) => !isLeadExcludedForMarketingManager(l, actor));
    const productNameById = new Map(allProducts.map((p) => [p.id, p.name]));

    const fFrom = isIsoDate(filters.from) ? filters.from : '';
    const fTo = isIsoDate(filters.to) ? filters.to : '';
    const fProductId = filters.productId?.trim() || '';
    const fProductName = fProductId ? (productNameById.get(fProductId) || '').toLowerCase() : '';
    const fSheetId = filters.sheetId?.trim() || '';
    const fCampaign = filters.campaign?.trim().toLowerCase() || '';
    const fSource = filters.source?.trim().toLowerCase() || '';
    const fStatus = filters.status?.trim().toLowerCase() || '';
    const fEnquiry = filters.enquiry?.trim().toLowerCase() || '';
    const fExecutive = filters.executive?.trim().toLowerCase() || '';

    const matchesDate = (dateStr: string) => {
      const d = (dateStr || '').slice(0, 10);
      if (fFrom && (!d || d < fFrom)) return false;
      if (fTo && (!d || d > fTo)) return false;
      return true;
    };

    const matchesProduct = (l: (typeof visibleLeads)[number]) => {
      if (!fProductId) return true;
      if (l.productId === fProductId) return true;
      if (fProductName && (l.product || '').trim().toLowerCase() === fProductName) return true;
      return l.sheetReferences.some((sr) => sr.sheetRef?.productId === fProductId);
    };

    const matchesSheet = (l: (typeof visibleLeads)[number]) => {
      if (!fSheetId) return true;
      return l.sheetReferences.some((sr) => sr.sheetId === fSheetId);
    };

    const matchesExecutive = (l: (typeof visibleLeads)[number]) => {
      if (!fExecutive) return true;
      if (fExecutive === '__unassigned__') {
        return l.allocations.length === 0 && !l.owner.trim();
      }
      if (l.owner.trim().toLowerCase() === fExecutive) return true;
      return l.allocations.some((a) => (a.assignedToName || '').trim().toLowerCase() === fExecutive);
    };

    // Build strictly cascading filter options
    const leadsAfterDateExec = visibleLeads.filter(
      (l) => matchesDate(l.enquiryDate || l.createdAt.toISOString()) && matchesExecutive(l),
    );
    const leadsAfterProduct = leadsAfterDateExec.filter(matchesProduct);
    const sheetsForProduct = allSheets.filter((s) => !fProductId || s.productId === fProductId);
    const leadsAfterSheet = leadsAfterProduct.filter(matchesSheet);
    const campaignOptions = [
      ...new Set(leadsAfterSheet.map((l) => l.campaign.trim()).filter(Boolean)),
    ].sort();
    const leadsAfterCampaign = fCampaign
      ? leadsAfterSheet.filter((l) => l.campaign.trim().toLowerCase() === fCampaign)
      : leadsAfterSheet;
    const sourceOptions = [
      ...new Set(leadsAfterCampaign.map((l) => l.source.trim()).filter(Boolean)),
    ].sort();
    const leadsAfterSource = fSource
      ? leadsAfterCampaign.filter((l) => l.source.trim().toLowerCase() === fSource)
      : leadsAfterCampaign;
    const statusOptions = [
      ...new Set(leadsAfterSource.map((l) => l.status.trim()).filter(Boolean)),
    ].sort();
    const leadsAfterStatus = fStatus
      ? leadsAfterSource.filter((l) => l.status.trim().toLowerCase() === fStatus)
      : leadsAfterSource;
    const enquiryOptions = [
      ...new Set(leadsAfterStatus.map((l) => l.enquiry.trim()).filter(Boolean)),
    ]
      .sort()
      .slice(0, 100);
    const filteredLeads = fEnquiry
      ? leadsAfterStatus.filter((l) => l.enquiry.trim().toLowerCase() === fEnquiry)
      : leadsAfterStatus;

    const filteredLeadIds = new Set(filteredLeads.map((l) => l.id));

    // Unique central-lead metrics
    let allocatedLeads = 0;
    let unassignedLeads = 0;
    let contactedLeads = 0;
    let interestedLeads = 0;
    let wonLeads = 0;

    const byProduct = new Map<string, number>();
    const byCampaign = new Map<string, number>();
    const bySource = new Map<string, number>();
    const byStatus = new Map<string, number>();

    for (const l of filteredLeads) {
      const isAllocated = l.allocations.length > 0 || Boolean(l.owner.trim());
      if (isAllocated) allocatedLeads++;
      else unassignedLeads++;

      if (CONTACTED_STATUSES.has(l.status) || Boolean(l.lastContact.trim())) contactedLeads++;
      if (INTERESTED_STATUSES.has(l.status)) interestedLeads++;
      if (l.status === 'Won') wonLeads++;

      const prod = l.product.trim() || (l.productId ? productNameById.get(l.productId) || 'Unspecified' : 'Unspecified');
      byProduct.set(prod, (byProduct.get(prod) || 0) + 1);
      byCampaign.set(l.campaign.trim() || 'Unspecified', (byCampaign.get(l.campaign.trim() || 'Unspecified') || 0) + 1);
      bySource.set(l.source.trim() || 'Unspecified', (bySource.get(l.source.trim() || 'Unspecified') || 0) + 1);
      byStatus.set(l.status.trim() || 'Unspecified', (byStatus.get(l.status.trim() || 'Unspecified') || 0) + 1);
    }

    // Filtered sheets
    const filteredSheets = allSheets.filter((s) => {
      if (fProductId && s.productId !== fProductId) return false;
      if (fSheetId && s.id !== fSheetId) return false;
      if (fFrom || fTo) {
        const d = (s.uploadedAt || s.createdAt).toISOString().slice(0, 10);
        if (fFrom && d < fFrom) return false;
        if (fTo && d > fTo) return false;
      }
      if (fCampaign || fSource || fStatus || fEnquiry || fExecutive) {
        if (!s.sheetReferences.some((sr) => filteredLeadIds.has(sr.leadId))) return false;
      }
      return true;
    });

    const leadById = new Map(visibleLeads.map((l) => [l.id, l]));
    let totalSheetRows = 0;
    let newRowsCount = 0;
    let existingMatchedCount = 0;
    let duplicateRowsCount = 0;
    let sheetsPendingAllocation = 0;
    let sheetsFullyAllocated = 0;
    let sheetsPartiallyAllocated = 0;
    let sheetsUnassigned = 0;
    let sheetsFailed = 0;
    const sheetLifecycleCounts = new Map<string, number>();

    for (const s of filteredSheets) {
      totalSheetRows += s.totalRows || 0;
      for (const b of s.importBatches) {
        newRowsCount += b.newCount || 0;
        existingMatchedCount += b.existingCount || 0;
        duplicateRowsCount += (b.inFileDupCount || 0) + (b.possibleDupCount || 0);
      }
      const eff = resolveEffectiveSheetStatus(s.status, s.importStatus);
      sheetLifecycleCounts.set(eff, (sheetLifecycleCounts.get(eff) || 0) + 1);

      const refIds = [...new Set(s.sheetReferences.map((r) => r.leadId).filter((id) => leadById.has(id)))];
      const assignedInSheet = refIds.filter((id) => {
        const l = leadById.get(id)!;
        return l.allocations.length > 0 || Boolean(l.owner.trim());
      }).length;
      if (eff === 'failed') {
        sheetsFailed++;
      } else if (refIds.length > 0 && assignedInSheet === refIds.length) {
        sheetsFullyAllocated++;
      } else if (assignedInSheet > 0 && assignedInSheet < refIds.length) {
        sheetsPartiallyAllocated++;
        sheetsPendingAllocation++;
      } else if (refIds.length > 0 && assignedInSheet === 0) {
        sheetsUnassigned++;
        sheetsPendingAllocation++;
      } else if (eff === 'allocation_pending' || eff === 'confirmed') {
        sheetsPendingAllocation++;
      }
    }

    // Follow-up overview (scheduled FollowUp records + legacy Lead.nextFollowUp fallback)
    const activeLeadIdSet = filteredLeadIds;
    const coveredLeadIds = new Set<string>();
    let fuOverdue = 0;
    let fuDueToday = 0;
    let fuUpcoming = 0;
    const execFollowUpStats = new Map<string, { pending: number; dueToday: number; overdue: number }>();
    const bumpExecFu = (name: string, bucket: 'overdue' | 'dueToday' | 'upcoming') => {
      const key = name.trim().toLowerCase();
      if (!key) return;
      const cur = execFollowUpStats.get(key) || { pending: 0, dueToday: 0, overdue: 0 };
      cur.pending++;
      if (bucket === 'overdue') cur.overdue++;
      if (bucket === 'dueToday') cur.dueToday++;
      execFollowUpStats.set(key, cur);
    };

    for (const fu of followUps) {
      if (fu.lead.isArchived) continue;
      if (!activeLeadIdSet.has(fu.leadId)) continue;
      if (CLOSED_STATUSES.has(fu.lead.status)) continue;
      coveredLeadIds.add(fu.leadId);
      const d = (fu.followUpDate || '').slice(0, 10);
      const bucket: 'overdue' | 'dueToday' | 'upcoming' = !d || d > today ? 'upcoming' : d < today ? 'overdue' : 'dueToday';
      if (bucket === 'overdue') fuOverdue++;
      else if (bucket === 'dueToday') fuDueToday++;
      else fuUpcoming++;
      bumpExecFu(fu.executiveName || fu.lead.owner, bucket);
    }

    let noFollowUpScheduled = 0;
    for (const l of filteredLeads) {
      if (CLOSED_STATUSES.has(l.status)) continue;
      if (coveredLeadIds.has(l.id)) continue;
      const d = (l.nextFollowUp || '').slice(0, 10);
      if (isIsoDate(d)) {
        const bucket: 'overdue' | 'dueToday' | 'upcoming' = d < today ? 'overdue' : d === today ? 'dueToday' : 'upcoming';
        if (bucket === 'overdue') fuOverdue++;
        else if (bucket === 'dueToday') fuDueToday++;
        else fuUpcoming++;
        bumpExecFu(l.owner, bucket);
      } else {
        noFollowUpScheduled++;
      }
    }

    const totalPendingFollowUps = fuOverdue + fuDueToday + fuUpcoming;

    // Executive-wise summary strictly from active, verified User accounts in Account Control
    const lastActivityByExec = new Map<string, string>();
    for (const a of activities) {
      if (actor.role === 'marketing_manager' && a.actorRole === 'seo_manager') continue;
      const k = (a.by || '').trim().toLowerCase();
      if (k && !lastActivityByExec.has(k)) {
        lastActivityByExec.set(k, a.at || a.createdAt.toISOString());
      }
    }

    const executiveSummary = activeExecutives.map((exec) => {
      const key = exec.name.trim().toLowerCase();
      const execLeads = filteredLeads.filter(
        (l) =>
          l.owner.trim().toLowerCase() === key ||
          l.allocations.some((a) => a.assignedToId === exec.id || (a.assignedToName || '').trim().toLowerCase() === key),
      );
      const fu = execFollowUpStats.get(key) || { pending: 0, dueToday: 0, overdue: 0 };
      const contacted = execLeads.filter((l) => CONTACTED_STATUSES.has(l.status) || Boolean(l.lastContact.trim())).length;
      const interested = execLeads.filter((l) => INTERESTED_STATUSES.has(l.status)).length;
      const won = execLeads.filter((l) => l.status === 'Won').length;
      const fresh = execLeads.filter((l) => l.status === 'New' && !l.lastContact.trim()).length;
      return {
        id: exec.id,
        userCode: exec.userCode,
        name: exec.name,
        email: exec.email,
        allocated: execLeads.length,
        newUncontacted: fresh,
        contacted,
        interested,
        won,
        pendingFollowUps: fu.pending,
        dueToday: fu.dueToday,
        overdue: fu.overdue,
        lastActivityAt: lastActivityByExec.get(key) || '',
      };
    });

    // Recent Lead Activity (exclude SEO manager actions for Marketing Manager)
    const recentActivity = activities
      .filter((a) => {
        if (actor.role === 'marketing_manager' && a.actorRole === 'seo_manager') return false;
        if (actor.role === 'marketing_manager' && a.lead?.approvalStatus === 'pending_review') return false;
        if (fProductId && fProductName && (a.productName || '').trim().toLowerCase() !== fProductName && !activeLeadIdSet.has(a.leadId)) return false;
        if (fCampaign && (a.campaignName || '').trim().toLowerCase() !== fCampaign && !activeLeadIdSet.has(a.leadId)) return false;
        if (fExecutive && (a.by || '').trim().toLowerCase() !== fExecutive && !activeLeadIdSet.has(a.leadId)) return false;
        if (fSheetId && !activeLeadIdSet.has(a.leadId)) return false;
        return true;
      })
      .slice(0, 12)
      .map((a) => ({
        id: a.id,
        activityCode: a.activityCode || '',
        leadId: a.leadId,
        leadToken: a.lead?.token || '',
        leadName: a.lead?.name || '',
        institute: a.lead?.institute || '',
        at: a.at || a.createdAt.toISOString(),
        by: a.by || 'System',
        actorRole: a.actorRole || '',
        ch: a.ch || '',
        activityType: a.activityType || '',
        st: a.st || '',
        outcome: a.outcome || '',
        text: a.text,
        sourceSheetName: a.sourceSheetName || '',
      }));

    // Upcoming meetings & visits
    const upcomingMeetings = meetings
      .filter((m) => {
        if (fProductId && m.productId !== fProductId && (!fProductName || m.productName.toLowerCase() !== fProductName)) return false;
        if (fCampaign && (m.lead?.campaign || '').toLowerCase() !== fCampaign) return false;
        if (fExecutive && fExecutive !== '__unassigned__' && m.ownerName.toLowerCase() !== fExecutive) return false;
        if (fSheetId && m.leadId && !activeLeadIdSet.has(m.leadId)) return false;
        return true;
      })
      .slice(0, 8)
      .map((m) => ({
        id: m.id,
        meetingCode: m.meetingCode,
        title: m.title,
        leadId: m.leadId,
        leadToken: m.lead?.token || '',
        leadName: m.lead?.name || '',
        institutionName: m.institutionName || '',
        meetingDate: m.meetingDate,
        startTime: m.startTime,
        mode: m.mode,
        status: m.status,
        ownerName: m.ownerName,
        campaign: m.lead?.campaign || '',
      }));

    const upcomingVisits = visits
      .filter((v) => {
        if (fProductId && v.productId !== fProductId && (!fProductName || v.productName.toLowerCase() !== fProductName)) return false;
        if (fCampaign && (v.lead?.campaign || '').toLowerCase() !== fCampaign) return false;
        if (fExecutive && fExecutive !== '__unassigned__' && v.ownerName.toLowerCase() !== fExecutive) return false;
        if (fSheetId && v.leadId && !activeLeadIdSet.has(v.leadId)) return false;
        return true;
      })
      .slice(0, 8)
      .map((v) => ({
        id: v.id,
        visitCode: v.visitCode,
        title: v.title,
        leadId: v.leadId,
        leadToken: v.lead?.token || '',
        leadName: v.lead?.name || '',
        institutionName: v.institutionName || '',
        visitDate: v.visitDate,
        startTime: v.startTime,
        city: v.city || '',
        status: v.status,
        ownerName: v.ownerName,
        campaign: v.lead?.campaign || '',
      }));

    return {
      today,
      kpis: {
        totalLeads: filteredLeads.length,
        totalUploadedSheets: filteredSheets.length,
        allocatedLeads,
        pendingAllocationSheets: sheetsPendingAllocation,
        unassignedLeads,
        contactedLeads,
        interestedLeads,
        wonLeads,
        pendingFollowUps: totalPendingFollowUps,
        overdueFollowUps: fuOverdue,
      },
      breakdowns: {
        leadsByProduct: toCountList(byProduct),
        leadsByCampaign: toCountList(byCampaign),
        leadsBySource: toCountList(bySource),
        leadsByStatus: toCountList(byStatus),
      },
      sheetUploadOverview: {
        totalSheets: filteredSheets.length,
        totalSheetRows,
        uniqueCentralLeads: new Set(
          filteredSheets.flatMap((s) => s.sheetReferences.map((r) => r.leadId).filter((id) => leadById.has(id))),
        ).size,
        newRowsCount,
        existingMatchedCount,
        duplicateRowsCount,
        byLifecycleStatus: [...sheetLifecycleCounts.entries()].map(([status, count]) => ({ status, count })),
        recentSheets: filteredSheets.slice(0, 6).map((s) => ({
          id: s.id,
          sheetCode: s.sheetCode,
          name: s.name,
          productName: s.productRef?.name || '',
          createdByName: s.createdByName,
          creatorRole: s.creatorRole,
          totalRows: s.totalRows,
          uniqueLeads: new Set(s.sheetReferences.map((r) => r.leadId).filter((id) => leadById.has(id))).size,
          effectiveStatus: resolveEffectiveSheetStatus(s.status, s.importStatus),
          uploadedAt: (s.uploadedAt || s.createdAt).toISOString(),
        })),
      },
      allocationOverview: {
        allocatedLeads,
        unassignedLeads,
        sheetsFullyAllocated,
        sheetsPartiallyAllocated,
        sheetsUnassigned,
        sheetsFailed,
      },
      executiveSummary,
      followUpOverview: {
        overdue: fuOverdue,
        dueToday: fuDueToday,
        upcoming: fuUpcoming,
        noFollowUpScheduled,
        totalPending: totalPendingFollowUps,
      },
      recentActivity,
      upcomingMeetings,
      upcomingVisits,
      filterOptions: {
        products: allProducts,
        sheets: sheetsForProduct.map((s) => ({
          id: s.id,
          sheetCode: s.sheetCode,
          name: s.name,
          productId: s.productId,
        })),
        campaigns: campaignOptions.length > 0 ? campaignOptions : campaignsMaster.map((c) => c.name),
        sources: sourceOptions,
        statuses: statusOptions,
        enquiries: enquiryOptions,
        executives: activeExecutives.map((e) => ({ id: e.id, name: e.name })),
      },
    };
  },

  async getExecutiveManagement(actor: PublicUserDTO) {
    const tz = await settingsService.getTimezone();
    const today = todayInTimezone(tz);
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const [executives, allLeads, followUps, meetings, visits, activities] = await Promise.all([
      prisma.user.findMany({
        where: { role: 'executive', status: 'active', emailVerified: true },
        orderBy: { name: 'asc' },
        select: { id: true, userCode: true, name: true, email: true, phone: true, lastLoginAt: true },
      }),
      prisma.lead.findMany({
        where: { isArchived: false },
        select: {
          id: true,
          token: true,
          name: true,
          institute: true,
          product: true,
          campaign: true,
          owner: true,
          status: true,
          nextFollowUp: true,
          lastContact: true,
          approvalStatus: true,
          updatedAt: true,
          sheetReferences: {
            select: { sheetRef: { select: { creatorRole: true } } },
          },
          allocations: {
            where: { status: 'active', OR: [{ assignedToRole: 'executive' }, { assignedToRole: '' }] },
            select: { assignedToId: true, assignedToName: true, assignedAt: true },
          },
        },
      }),
      prisma.followUp.findMany({
        where: { status: 'scheduled' },
        select: {
          id: true,
          leadId: true,
          executiveName: true,
          followUpDate: true,
          method: true,
          lead: { select: { id: true, token: true, name: true, owner: true, status: true, isArchived: true } },
        },
      }),
      prisma.meeting.findMany({
        where: { meetingDate: { gte: today }, status: { in: ['Planned', 'Confirmed', 'Rescheduled'] } },
        select: { id: true, ownerName: true, ownerUserId: true },
      }),
      prisma.visit.findMany({
        where: { visitDate: { gte: today }, status: { in: ['Planned', 'Confirmed', 'Rescheduled'] } },
        select: { id: true, ownerName: true, ownerUserId: true },
      }),
      prisma.activity.findMany({
        orderBy: { createdAt: 'desc' },
        take: 300,
        select: { id: true, leadId: true, by: true, actorRole: true, at: true, text: true, createdAt: true },
      }),
    ]);

    const visibleLeads = allLeads.filter((l) => !isLeadExcludedForMarketingManager(l, actor));
    const latestActivityByExec = new Map<string, { at: string; text: string }>();
    for (const a of activities) {
      if (actor.role === 'marketing_manager' && a.actorRole === 'seo_manager') continue;
      const k = (a.by || '').trim().toLowerCase();
      if (k && !latestActivityByExec.has(k)) {
        latestActivityByExec.set(k, { at: a.at || a.createdAt.toISOString(), text: a.text });
      }
    }

    const scheduledFollowUpLeadIds = new Set<string>();
    const fuByLead = new Map<string, string>();
    for (const fu of followUps) {
      if (fu.lead.isArchived || CLOSED_STATUSES.has(fu.lead.status)) continue;
      scheduledFollowUpLeadIds.add(fu.leadId);
      const prev = fuByLead.get(fu.leadId);
      if (!prev || fu.followUpDate < prev) fuByLead.set(fu.leadId, fu.followUpDate);
    }

    const executiveRows = executives.map((exec) => {
      const key = exec.name.trim().toLowerCase();
      const execLeads = visibleLeads.filter(
        (l) =>
          l.owner.trim().toLowerCase() === key ||
          l.allocations.some((a) => a.assignedToId === exec.id || (a.assignedToName || '').trim().toLowerCase() === key),
      );
      let pendingFollowUps = 0;
      let dueToday = 0;
      let overdue = 0;
      for (const l of execLeads) {
        if (CLOSED_STATUSES.has(l.status)) continue;
        const nextDate = fuByLead.get(l.id) || (isIsoDate(l.nextFollowUp) ? l.nextFollowUp : '');
        if (!nextDate) continue;
        pendingFollowUps++;
        if (nextDate < today) overdue++;
        else if (nextDate === today) dueToday++;
      }
      const lastAct = latestActivityByExec.get(key);
      return {
        id: exec.id,
        userCode: exec.userCode,
        name: exec.name,
        email: exec.email,
        phone: exec.phone,
        lastLoginAt: exec.lastLoginAt ? exec.lastLoginAt.toISOString() : null,
        assignedLeads: execLeads.length,
        newLeads: execLeads.filter((l) => l.status === 'New').length,
        contactedLeads: execLeads.filter((l) => CONTACTED_STATUSES.has(l.status) || Boolean(l.lastContact.trim())).length,
        interestedLeads: execLeads.filter((l) => INTERESTED_STATUSES.has(l.status)).length,
        wonLeads: execLeads.filter((l) => l.status === 'Won').length,
        pendingFollowUps,
        dueToday,
        overdue,
        upcomingMeetings: meetings.filter((m) => m.ownerUserId === exec.id || m.ownerName.trim().toLowerCase() === key).length,
        upcomingVisits: visits.filter((v) => v.ownerUserId === exec.id || v.ownerName.trim().toLowerCase() === key).length,
        lastActivityAt: lastAct?.at || '',
        lastActivityText: lastAct?.text || '',
      };
    });

    const serializeQueueLead = (l: (typeof visibleLeads)[number], dueDate = '') => ({
      id: l.id,
      token: l.token || '',
      name: l.name,
      institute: l.institute,
      product: l.product,
      campaign: l.campaign,
      owner: l.owner || l.allocations[0]?.assignedToName || '',
      status: l.status,
      lastContact: l.lastContact,
      dueDate: dueDate || l.nextFollowUp || '',
    });

    const newlyAllocatedNoContact = visibleLeads
      .filter((l) => !CLOSED_STATUSES.has(l.status) && (l.owner.trim() || l.allocations.length > 0) && !l.lastContact.trim() && l.status === 'New')
      .slice(0, 25)
      .map((l) => serializeQueueLead(l));

    const staleLeads = visibleLeads
      .filter((l) => {
        if (CLOSED_STATUSES.has(l.status)) return false;
        if (!l.owner.trim() && l.allocations.length === 0) return false;
        const ref = (l.lastContact || l.updatedAt.toISOString()).slice(0, 10);
        return ref < sevenDaysAgo;
      })
      .slice(0, 25)
      .map((l) => serializeQueueLead(l));

    const overdueFollowUps = visibleLeads
      .filter((l) => {
        if (CLOSED_STATUSES.has(l.status)) return false;
        const d = fuByLead.get(l.id) || (isIsoDate(l.nextFollowUp) ? l.nextFollowUp : '');
        return Boolean(d && d < today);
      })
      .slice(0, 25)
      .map((l) => serializeQueueLead(l, fuByLead.get(l.id) || l.nextFollowUp));

    const dueTodayFollowUps = visibleLeads
      .filter((l) => {
        if (CLOSED_STATUSES.has(l.status)) return false;
        const d = fuByLead.get(l.id) || (isIsoDate(l.nextFollowUp) ? l.nextFollowUp : '');
        return d === today;
      })
      .slice(0, 25)
      .map((l) => serializeQueueLead(l, fuByLead.get(l.id) || l.nextFollowUp));

    const noFollowUpScheduled = visibleLeads
      .filter((l) => {
        if (CLOSED_STATUSES.has(l.status)) return false;
        if (!l.owner.trim() && l.allocations.length === 0) return false;
        const d = fuByLead.get(l.id) || (isIsoDate(l.nextFollowUp) ? l.nextFollowUp : '');
        return !d;
      })
      .slice(0, 25)
      .map((l) => serializeQueueLead(l));

    return {
      today,
      executives: executiveRows,
      queues: {
        newlyAllocatedNoContact,
        staleLeads,
        overdueFollowUps,
        dueTodayFollowUps,
        noFollowUpScheduled,
      },
    };
  },

  async getCampaignAnalytics(actor: PublicUserDTO) {
    const scope = sheetScopeWhere(actor);
    const [campaigns, users, leads, sheets] = await Promise.all([
      prisma.campaign.findMany({ orderBy: { createdAt: 'desc' } }),
      prisma.user.findMany({ select: { id: true, name: true } }),
      prisma.lead.findMany({
        where: { isArchived: false },
        select: {
          id: true,
          campaign: true,
          campaignId: true,
          product: true,
          source: true,
          status: true,
          owner: true,
          lastContact: true,
          approvalStatus: true,
          allocations: {
            where: { status: 'active', OR: [{ assignedToRole: 'executive' }, { assignedToRole: '' }] },
            select: { id: true },
          },
          sheetReferences: {
            select: {
              id: true,
              sheetId: true,
              sheetRef: {
                select: {
                  id: true,
                  sheetCode: true,
                  name: true,
                  creatorRole: true,
                  productRef: { select: { name: true } },
                },
              },
            },
          },
        },
      }),
      prisma.sheet.findMany({
        where: { sheetType: 'upload', ...(scope ? scope : {}) },
        orderBy: { uploadedAt: 'desc' },
        select: {
          id: true,
          sheetCode: true,
          name: true,
          productId: true,
          totalRows: true,
          productRef: { select: { name: true } },
        },
      }),
    ]);

    const userNameById = new Map(users.map((u) => [u.id, u.name]));
    const visibleLeads = leads.filter((l) => !isLeadExcludedForMarketingManager(l, actor));

    const campaignRows = campaigns.map((c) => {
      const nameKey = c.name.trim().toLowerCase();
      const matchedLeads = visibleLeads.filter(
        (l) => l.campaignId === c.id || (l.campaign || '').trim().toLowerCase() === nameKey,
      );

      let totalSheetRows = 0;
      let newLeads = 0;
      let existingLeads = 0;
      let assignedLeads = 0;
      let unassignedLeads = 0;
      let contactedLeads = 0;
      let interestedLeads = 0;
      let wonLeads = 0;

      const productNames = new Set<string>();
      const sheetMap = new Map<string, { id: string; sheetCode: string; name: string; productName: string; rowCount: number }>();

      for (const l of matchedLeads) {
        if (l.product.trim()) productNames.add(l.product.trim());
        const isAssigned = l.allocations.length > 0 || Boolean(l.owner.trim());
        if (isAssigned) assignedLeads++;
        else unassignedLeads++;
        if (CONTACTED_STATUSES.has(l.status) || Boolean(l.lastContact.trim())) contactedLeads++;
        if (INTERESTED_STATUSES.has(l.status)) interestedLeads++;
        if (l.status === 'Won') wonLeads++;

        const refs = l.sheetReferences.filter(
          (r) =>
            r.sheetRef &&
            (actor.role !== 'marketing_manager' || r.sheetRef.creatorRole !== 'seo_manager'),
        );
        totalSheetRows += refs.length;
        if (refs.length > 1) {
          existingLeads++;
        } else {
          newLeads++;
        }
        for (const r of refs) {
          const sr = r.sheetRef!;
          if (sr.productRef?.name) productNames.add(sr.productRef.name);
          const existing = sheetMap.get(sr.id);
          if (!existing) {
            sheetMap.set(sr.id, {
              id: sr.id,
              sheetCode: sr.sheetCode,
              name: sr.name,
              productName: sr.productRef?.name || '',
              rowCount: 1,
            });
          } else {
            existing.rowCount += 1;
          }
        }
      }

      const uniqueCentralLeads = matchedLeads.length;
      return {
        id: c.id,
        campaignCode: c.campaignCode || '',
        name: c.name,
        type: c.type,
        source: c.source,
        description: c.description,
        startDate: c.startDate,
        endDate: c.endDate,
        status: c.status,
        active: c.active,
        createdByName: c.createdById ? userNameById.get(c.createdById) || '' : '',
        productNames: [...productNames].sort(),
        associatedSheets: [...sheetMap.values()],
        totalSheetRows,
        uniqueCentralLeads,
        newLeads,
        existingLeads,
        assignedLeads,
        unassignedLeads,
        contactedLeads,
        interestedLeads,
        wonLeads,
        convRate: uniqueCentralLeads > 0 ? Math.round((wonLeads / uniqueCentralLeads) * 1000) / 10 : 0,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      };
    });

    return {
      campaigns: campaignRows,
      availableSheets: sheets.map((s) => ({
        id: s.id,
        sheetCode: s.sheetCode,
        name: s.name,
        productName: s.productRef?.name || '',
        totalRows: s.totalRows,
      })),
    };
  },

  async associateSheetWithCampaign(
    campaignId: string,
    sheetId: string,
    overwriteExisting: boolean,
    actor: PublicUserDTO,
    ipAddress = '',
  ) {
    if (actor.role !== 'super_admin' && actor.role !== 'marketing_manager') {
      throw Object.assign(new Error('You do not have permission to associate sheets with campaigns.'), { status: 403 });
    }

    const [campaign, sheet] = await Promise.all([
      prisma.campaign.findUnique({ where: { id: campaignId } }),
      prisma.sheet.findUnique({
        where: { id: sheetId },
        include: {
          sheetReferences: {
            include: {
              lead: { select: { id: true, status: true, campaignId: true, campaign: true, isArchived: true } },
            },
          },
        },
      }),
    ]);

    if (!campaign) throw Object.assign(new Error('Campaign not found.'), { status: 404 });
    if (!sheet) throw Object.assign(new Error('Sheet not found.'), { status: 404 });
    if (actor.role === 'marketing_manager' && sheet.creatorRole === 'seo_manager') {
      throw Object.assign(new Error('You do not have permission to access this SEO Manager sheet.'), { status: 403 });
    }

    const seen = new Set<string>();
    const targetLeadIds: string[] = [];
    for (const sr of sheet.sheetReferences) {
      if (sr.lead.isArchived || sr.lead.status === 'Won') continue;
      if (seen.has(sr.lead.id)) continue;
      seen.add(sr.lead.id);
      if (!overwriteExisting && sr.lead.campaignId && sr.lead.campaignId !== campaign.id) continue;
      if (!overwriteExisting && sr.lead.campaign.trim() && sr.lead.campaign.trim().toLowerCase() !== campaign.name.trim().toLowerCase()) continue;
      targetLeadIds.push(sr.lead.id);
    }

    if (targetLeadIds.length > 0) {
      await prisma.$transaction([
        prisma.lead.updateMany({
          where: { id: { in: targetLeadIds } },
          data: {
            campaignId: campaign.id,
            campaign: campaign.name,
          },
        }),
        prisma.sheetHistoryEvent.create({
          data: {
            sheetId: sheet.id,
            event: 'campaign_associated',
            fromStatus: sheet.status,
            toStatus: sheet.status,
            actorUserId: actor.id,
            actorName: actor.name,
            actorEmail: actor.email,
            actorRole: actor.role,
            note: `Associated ${targetLeadIds.length} lead(s) with campaign "${campaign.name}" (${campaign.campaignCode || campaign.id}).`,
          },
        }),
      ]);
    }

    await auditService.log({
      event: 'campaign_updated',
      module: 'campaigns',
      recordId: campaign.id,
      actorUserId: actor.id,
      actorEmail: actor.email,
      newValue: {
        action: 'sheet_associated',
        campaignId: campaign.id,
        campaignName: campaign.name,
        sheetId: sheet.id,
        sheetCode: sheet.sheetCode,
        sheetName: sheet.name,
        leadsUpdated: targetLeadIds.length,
        overwriteExisting,
      },
      ipAddress,
    });

    return {
      campaignId: campaign.id,
      campaignName: campaign.name,
      sheetId: sheet.id,
      sheetName: sheet.name,
      updatedLeadsCount: targetLeadIds.length,
    };
  },
};
