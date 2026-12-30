import { prisma } from '../lib/prisma.ts';
import { isIsoDate, todayInTimezone } from '../lib/businessRules.ts';
import { canExecutiveAccessLead, executiveLeadWhere } from '../lib/leadScope.ts';
import { recordLeadActivity } from './activityService.ts';
import { settingsService } from './settingsService.ts';
import { auditService } from './auditService.ts';
import type { PublicUserDTO } from './authService.ts';

const CLOSED_STATUSES = new Set(['Won', 'Not interested', 'Invalid']);

export type FollowUpBucket = 'overdue' | 'due_today' | 'upcoming' | 'no_followup' | 'completed' | 'cancelled';

export interface FollowUpDTO {
  id: string;
  followUpCode: string;
  leadId: string;
  leadToken: string;
  leadName: string;
  leadInstitute: string;
  leadPhone: string;
  leadEmail: string;
  leadProduct: string;
  leadCampaign: string;
  leadSource: string;
  leadStatus: string;
  leadOwner: string;
  executiveUserId: string | null;
  executiveName: string;
  followUpDate: string;
  followUpTime: string;
  method: string;
  remarks: string;
  outcome: string;
  status: string;
  bucket: FollowUpBucket;
  nextFollowUpDate: string;
  nextFollowUpTime: string;
  completedAt: string | null;
  completedByUserId: string | null;
  completedByName: string;
  createdByUserId: string | null;
  createdByName: string;
  updatedByUserId: string | null;
  updatedByName: string;
  createdAt: string;
  updatedAt: string;
}

async function generateFollowUpCode(): Promise<string> {
  const count = await prisma.followUp.count();
  let seq = count + 1;
  while (seq < count + 500) {
    const candidate = `FU-${String(seq).padStart(5, '0')}`;
    const existing = await prisma.followUp.findUnique({ where: { followUpCode: candidate }, select: { id: true } });
    if (!existing) return candidate;
    seq++;
  }
  return `FU-${Date.now().toString(36).toUpperCase()}`;
}

export function classifyFollowUpRecord(
  status: string,
  followUpDate: string,
  today: string,
): FollowUpBucket {
  if (status === 'completed') return 'completed';
  if (status === 'cancelled') return 'cancelled';
  const d = String(followUpDate || '').slice(0, 10);
  if (!d) return 'no_followup';
  // Exact date rule: today is NEVER overdue
  if (d < today) return 'overdue';
  if (d === today) return 'due_today';
  return 'upcoming';
}

function toDTO(
  row: {
    id: string;
    followUpCode: string;
    leadId: string;
    executiveUserId: string | null;
    executiveName: string;
    followUpDate: string;
    followUpTime: string;
    method: string;
    remarks: string;
    outcome: string;
    status: string;
    nextFollowUpDate: string;
    nextFollowUpTime: string;
    completedAt: Date | null;
    completedByUserId: string | null;
    completedByName: string;
    createdByUserId: string | null;
    createdByName: string;
    updatedByUserId: string | null;
    updatedByName: string;
    createdAt: Date;
    updatedAt: Date;
    lead: {
      id: string;
      token: string | null;
      name: string;
      institute: string;
      phone: string;
      email: string;
      product: string;
      campaign: string;
      source: string;
      status: string;
      owner: string;
    };
  },
  today: string,
): FollowUpDTO {
  return {
    id: row.id,
    followUpCode: row.followUpCode,
    leadId: row.leadId,
    leadToken: row.lead.token || row.lead.id,
    leadName: row.lead.name,
    leadInstitute: row.lead.institute,
    leadPhone: row.lead.phone,
    leadEmail: row.lead.email,
    leadProduct: row.lead.product,
    leadCampaign: row.lead.campaign,
    leadSource: row.lead.source,
    leadStatus: row.lead.status,
    leadOwner: row.lead.owner,
    executiveUserId: row.executiveUserId,
    executiveName: row.executiveName || row.lead.owner,
    followUpDate: row.followUpDate,
    followUpTime: row.followUpTime,
    method: row.method,
    remarks: row.remarks,
    outcome: row.outcome,
    status: row.status,
    bucket: classifyFollowUpRecord(row.status, row.followUpDate, today),
    nextFollowUpDate: row.nextFollowUpDate,
    nextFollowUpTime: row.nextFollowUpTime,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    completedByUserId: row.completedByUserId,
    completedByName: row.completedByName,
    createdByUserId: row.createdByUserId,
    createdByName: row.createdByName,
    updatedByUserId: row.updatedByUserId,
    updatedByName: row.updatedByName,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// Keep Lead.nextFollowUp synchronized to the earliest open scheduled follow-up date (never erasing history).
export async function syncLeadNextFollowUp(leadId: string): Promise<string> {
  const lead = await prisma.lead.findUnique({ where: { id: leadId }, select: { status: true } });
  if (!lead) return '';
  if (CLOSED_STATUSES.has(lead.status)) {
    await prisma.lead.update({ where: { id: leadId }, data: { nextFollowUp: '' } });
    return '';
  }
  const earliest = await prisma.followUp.findFirst({
    where: { leadId, status: 'scheduled', followUpDate: { not: '' } },
    orderBy: [{ followUpDate: 'asc' }, { followUpTime: 'asc' }],
    select: { followUpDate: true },
  });
  const nextDate = earliest?.followUpDate || '';
  await prisma.lead.update({ where: { id: leadId }, data: { nextFollowUp: nextDate } });
  return nextDate;
}

const LEAD_SELECT = {
  id: true,
  token: true,
  name: true,
  institute: true,
  phone: true,
  email: true,
  product: true,
  campaign: true,
  source: true,
  status: true,
  owner: true,
  sheetReferences: {
    select: {
      sheetId: true,
      sheetName: true,
      sheetRef: { select: { id: true, name: true } },
    },
  },
};

export async function resolveLeadExecutiveUser(
  tx: {
    leadAllocation: typeof prisma.leadAllocation;
    user: typeof prisma.user;
    lead: typeof prisma.lead;
  },
  leadId: string,
  fallbackUser: PublicUserDTO,
): Promise<{ userId: string | null; name: string }> {
  const activeAlloc = await tx.leadAllocation.findFirst({
    where: {
      leadId,
      status: 'active',
      OR: [{ assignedToRole: 'executive' }, { assignedToRole: '' }],
    },
    orderBy: { assignedAt: 'desc' },
    select: { assignedToId: true, assignedToName: true },
  });
  if (activeAlloc?.assignedToId) {
    return { userId: activeAlloc.assignedToId, name: activeAlloc.assignedToName || fallbackUser.name };
  }
  const lead = await tx.lead.findUnique({ where: { id: leadId }, select: { owner: true } });
  const ownerName = (lead?.owner || '').trim();
  if (ownerName) {
    const candidates = await tx.user.findMany({
      where: { status: 'active' },
      select: { id: true, name: true },
    });
    const matched = candidates.filter((u) => u.name.trim().toLowerCase() === ownerName.toLowerCase());
    if (matched.length === 1) {
      return { userId: matched[0].id, name: matched[0].name };
    }
    return { userId: null, name: ownerName };
  }
  return { userId: fallbackUser.role === 'executive' ? fallbackUser.id : null, name: fallbackUser.name };
}

/**
 * Ensures saving a follow-up date on a Lead (via All Leads, Lead Drawer, Log Activity, or Manual Entry)
 * always creates or updates a real central FollowUp record without duplicating records on repeated edits.
 * Completed follow-up records are never overwritten.
 */
export async function upsertLeadFollowUpFromDate(
  tx: typeof prisma,
  params: {
    leadId: string;
    followUpDate: string;
    actor: PublicUserDTO;
    method?: string;
    remarks?: string;
    followUpTime?: string;
    today?: string;
  },
): Promise<{ action: 'created' | 'updated' | 'skipped'; followUpId?: string; followUpCode?: string }> {
  const dateStr = String(params.followUpDate || '').trim().slice(0, 10);
  if (!isIsoDate(dateStr)) return { action: 'skipped' };

  const lead = await tx.lead.findUnique({
    where: { id: params.leadId },
    select: { id: true, token: true, name: true, status: true, owner: true, product: true, campaign: true },
  });
  if (!lead || CLOSED_STATUSES.has(lead.status)) return { action: 'skipped' };

  const tz = await settingsService.getTimezone();
  const today = params.today || todayInTimezone(tz);
  const exec = await resolveLeadExecutiveUser(tx, lead.id, params.actor);

  const existingOpen = await tx.followUp.findFirst({
    where: { leadId: lead.id, status: 'scheduled' },
    orderBy: [{ followUpDate: 'asc' }, { createdAt: 'desc' }],
  });

  if (existingOpen) {
    if (
      existingOpen.followUpDate === dateStr &&
      (!params.followUpTime || existingOpen.followUpTime === params.followUpTime) &&
      (!params.remarks || existingOpen.remarks === params.remarks)
    ) {
      return { action: 'skipped', followUpId: existingOpen.id, followUpCode: existingOpen.followUpCode };
    }
    const prevDate = existingOpen.followUpDate;
    const updated = await tx.followUp.update({
      where: { id: existingOpen.id },
      data: {
        followUpDate: dateStr,
        ...(params.followUpTime !== undefined ? { followUpTime: params.followUpTime } : {}),
        ...(params.method ? { method: params.method } : {}),
        ...(params.remarks && !existingOpen.remarks ? { remarks: params.remarks } : {}),
        executiveUserId: existingOpen.executiveUserId || exec.userId,
        executiveName: existingOpen.executiveName || exec.name,
        updatedByUserId: params.actor.id,
        updatedByName: params.actor.name,
      },
    });
    if (prevDate !== dateStr) {
      await recordLeadActivity(tx, {
        leadId: lead.id,
        at: today,
        by: params.actor.name,
        ownerUserId: params.actor.id,
        actorRole: params.actor.role,
        ch: updated.method || 'Call',
        activityType: 'followup_updated',
        oldValue: prevDate,
        newValue: dateStr,
        productName: lead.product || '',
        campaignName: lead.campaign || '',
        nextActionDate: dateStr,
        followUpId: updated.id,
        sourceEventKey: `followup:sync:${updated.id}:${dateStr}`,
        text: `Rescheduled follow-up ${updated.followUpCode} from ${prevDate} to ${dateStr}`,
      });
    }
    return { action: 'updated', followUpId: updated.id, followUpCode: updated.followUpCode };
  }

  const followUpCode = await generateFollowUpCode();
  const created = await tx.followUp.create({
    data: {
      followUpCode,
      leadId: lead.id,
      executiveUserId: exec.userId,
      executiveName: exec.name,
      followUpDate: dateStr,
      followUpTime: String(params.followUpTime || '').trim(),
      method: String(params.method || 'Call').trim() || 'Call',
      remarks: String(params.remarks || 'Scheduled from lead follow-up date').trim(),
      outcome: '',
      status: 'scheduled',
      createdByUserId: params.actor.id,
      createdByName: params.actor.name,
      updatedByUserId: params.actor.id,
      updatedByName: params.actor.name,
    },
  });

  await recordLeadActivity(tx, {
    leadId: lead.id,
    at: today,
    by: params.actor.name,
    ownerUserId: params.actor.id,
    actorRole: params.actor.role,
    ch: created.method,
    activityType: 'followup_created',
    oldValue: '',
    newValue: `${created.followUpDate} (${created.method})`,
    productName: lead.product || '',
    campaignName: lead.campaign || '',
    nextActionDate: created.followUpDate,
    followUpId: created.id,
    sourceEventKey: `followup:create:${created.id}`,
    text: `Scheduled follow-up ${followUpCode} for ${created.followUpDate} (${created.method})`,
  });

  return { action: 'created', followUpId: created.id, followUpCode: created.followUpCode };
}

export const followUpService = {
  async list(
    user: PublicUserDTO,
    filters?: {
      leadId?: string;
      bucket?: string;
      status?: string;
      owner?: string;
      product?: string;
      campaign?: string;
      sheetId?: string;
      role?: string;
      from?: string;
      to?: string;
      q?: string;
    },
  ): Promise<{
    today: string;
    followUps: FollowUpDTO[];
    noFollowUpLeads: Array<{
      leadId: string;
      leadToken: string;
      leadName: string;
      leadInstitute: string;
      leadPhone: string;
      leadProduct: string;
      leadCampaign: string;
      leadStatus: string;
      leadOwner: string;
      lastContact: string;
    }>;
    counts: {
      all: number;
      overdue: number;
      dueToday: number;
      upcoming: number;
      noFollowUp: number;
      completed: number;
      cancelled: number;
      totalOpen: number;
    };
  }> {
    const tz = await settingsService.getTimezone();
    const today = todayInTimezone(tz);

    const leadWhere: Record<string, unknown> = { isArchived: false };
    if (user.role === 'executive') {
      leadWhere.AND = [executiveLeadWhere(user)];
    } else if (user.role === 'seo_manager') {
      leadWhere.OR = [
        { allocations: { some: { assignedToId: user.id, status: 'active' } } },
        { sheetReferences: { some: { sheetRef: { createdById: user.id } } } },
        { followUps: { some: { createdByUserId: user.id } } },
      ];
    } else if (filters?.owner && filters.owner !== 'all') {
      leadWhere.owner = filters.owner;
    }
    if (user.role === 'marketing_manager') {
      // Exclude SEO-only pending review leads created strictly by SEO manager
      leadWhere.approvalStatus = { not: 'pending_review' };
    }
    if (filters?.product && filters.product !== 'all') {
      leadWhere.product = filters.product;
    }
    if (filters?.campaign && filters.campaign !== 'all') {
      leadWhere.campaign = filters.campaign;
    }
    if (filters?.sheetId && filters.sheetId !== 'all') {
      leadWhere.sheetReferences = {
        some: {
          OR: [{ sheetId: filters.sheetId }, { sheetName: filters.sheetId }],
        },
      };
    }

    const where: Record<string, unknown> = { lead: leadWhere };
    if (filters?.leadId) where.leadId = filters.leadId;
    if (filters?.status && filters.status !== 'all') where.status = filters.status;
    if (filters?.from && isIsoDate(filters.from) && filters?.to && isIsoDate(filters.to)) {
      where.followUpDate = { gte: filters.from, lte: filters.to };
    } else if (filters?.from && isIsoDate(filters.from)) {
      where.followUpDate = { gte: filters.from };
    } else if (filters?.to && isIsoDate(filters.to)) {
      where.followUpDate = { lte: filters.to };
    }

    const rows = await prisma.followUp.findMany({
      where,
      include: { lead: { select: LEAD_SELECT } },
      orderBy: [{ followUpDate: 'asc' }, { followUpTime: 'asc' }, { createdAt: 'desc' }],
    });

    // Optional role filter (Super Admin) — match creator or assigned executive role via User table
    let roleFilteredRows = rows;
    if (filters?.role && filters.role !== 'all' && (user.role === 'super_admin' || user.role === 'director')) {
      const roleUsers = await prisma.user.findMany({
        where: { role: filters.role },
        select: { id: true, name: true },
      });
      const roleUserIds = new Set(roleUsers.map((u) => u.id));
      const roleUserNames = new Set(roleUsers.map((u) => u.name.trim().toLowerCase()));
      roleFilteredRows = rows.filter(
        (r) =>
          (r.executiveUserId && roleUserIds.has(r.executiveUserId)) ||
          (r.createdByUserId && roleUserIds.has(r.createdByUserId)) ||
          (r.executiveName && roleUserNames.has(r.executiveName.trim().toLowerCase())),
      );
    }

    const allDtos = roleFilteredRows.map((r) => toDTO(r, today));

    // Identify open leads with NO scheduled follow-up and NO legacy nextFollowUp date
    const openLeads = await prisma.lead.findMany({
      where: {
        ...leadWhere,
        status: { notIn: Array.from(CLOSED_STATUSES) },
      },
      select: {
        id: true,
        token: true,
        name: true,
        institute: true,
        phone: true,
        product: true,
        campaign: true,
        status: true,
        owner: true,
        nextFollowUp: true,
        lastContact: true,
        followUps: {
          where: { status: 'scheduled' },
          select: { id: true, followUpDate: true },
        },
      },
      orderBy: [{ updatedAt: 'desc' }],
    });

    const noFollowUpLeads = openLeads
      .filter((l) => l.followUps.length === 0 && !String(l.nextFollowUp || '').trim())
      .map((l) => ({
        leadId: l.id,
        leadToken: l.token || l.id,
        leadName: l.name,
        leadInstitute: l.institute,
        leadPhone: l.phone,
        leadProduct: l.product,
        leadCampaign: l.campaign,
        leadStatus: l.status,
        leadOwner: l.owner,
        lastContact: l.lastContact,
      }));

    // Calculate counts across the scoped set (before bucket filter)
    const counts = {
      all: allDtos.length,
      overdue: allDtos.filter((f) => f.bucket === 'overdue').length,
      dueToday: allDtos.filter((f) => f.bucket === 'due_today').length,
      upcoming: allDtos.filter((f) => f.bucket === 'upcoming').length,
      noFollowUp: noFollowUpLeads.length,
      completed: allDtos.filter((f) => f.bucket === 'completed').length,
      cancelled: allDtos.filter((f) => f.bucket === 'cancelled').length,
      totalOpen: 0,
    };
    counts.totalOpen = counts.overdue + counts.dueToday + counts.upcoming;

    let filtered = allDtos;
    if (filters?.bucket && filters.bucket !== 'all') {
      filtered = filtered.filter((f) => f.bucket === filters.bucket);
    }

    const q = String(filters?.q || '').trim().toLowerCase();
    if (q) {
      filtered = filtered.filter((f) =>
        [f.followUpCode, f.leadToken, f.leadName, f.leadInstitute, f.leadPhone, f.remarks, f.outcome, f.executiveName]
          .some((v) => String(v || '').toLowerCase().includes(q)),
      );
    }

    return {
      today,
      followUps: filtered,
      noFollowUpLeads: q
        ? noFollowUpLeads.filter((l) =>
            [l.leadToken, l.leadName, l.leadInstitute, l.leadPhone, l.leadOwner].some((v) =>
              String(v || '').toLowerCase().includes(q),
            ),
          )
        : noFollowUpLeads,
      counts,
    };
  },

  async create(
    user: PublicUserDTO,
    input: {
      leadId: string;
      followUpDate: string;
      followUpTime?: string;
      method?: string;
      remarks?: string;
      outcome?: string;
      status?: 'scheduled' | 'completed';
    },
    ipAddress = '',
  ): Promise<FollowUpDTO> {
    const lead = await prisma.lead.findUnique({
      where: { id: input.leadId },
      include: {
        allocations: { where: { status: 'active' }, select: { assignedToId: true, assignedToRole: true, status: true } },
        sheetReferences: { select: { sheetRef: { select: { createdById: true } } } },
      },
    });
    if (!lead) throw Object.assign(new Error('Lead not found'), { status: 404 });

    if (user.role === 'executive' && !canExecutiveAccessLead(user, lead)) {
      throw Object.assign(new Error('You can only schedule follow-ups for leads assigned to you.'), { status: 403 });
    }
    if (user.role === 'seo_manager') {
      const seoLinked =
        lead.allocations.some((a) => a.assignedToId === user.id) ||
        lead.sheetReferences.some((sr) => sr.sheetRef?.createdById === user.id);
      if (!seoLinked) {
        throw Object.assign(new Error('You can only schedule follow-ups for leads linked to your SEO work.'), { status: 403 });
      }
    }
    if (lead.status === 'Won' && user.role === 'executive') {
      throw Object.assign(new Error('Won leads are locked against Executive editing.'), { status: 403, code: 'WON_LOCKED' });
    }
    if (!isIsoDate(input.followUpDate)) {
      throw Object.assign(new Error('Follow-up date must be in YYYY-MM-DD format.'), { status: 400 });
    }

    const tz = await settingsService.getTimezone();
    const today = todayInTimezone(tz);
    const followUpCode = await generateFollowUpCode();
    const status = input.status === 'completed' ? 'completed' : 'scheduled';
    const exec = await resolveLeadExecutiveUser(prisma, lead.id, user);

    const created = await prisma.followUp.create({
      data: {
        followUpCode,
        leadId: lead.id,
        executiveUserId: exec.userId,
        executiveName: exec.name || lead.owner || user.name,
        followUpDate: input.followUpDate,
        followUpTime: String(input.followUpTime || '').trim(),
        method: String(input.method || 'Call').trim() || 'Call',
        remarks: String(input.remarks || '').trim(),
        outcome: String(input.outcome || '').trim(),
        status,
        completedAt: status === 'completed' ? new Date() : null,
        completedByUserId: status === 'completed' ? user.id : null,
        completedByName: status === 'completed' ? user.name : '',
        createdByUserId: user.id,
        createdByName: user.name,
        updatedByUserId: user.id,
        updatedByName: user.name,
      },
      include: { lead: { select: LEAD_SELECT } },
    });

    await syncLeadNextFollowUp(lead.id);

    // Log a corresponding non-duplicate activity record so Lead History stays unified
    const eventKey = `followup:create:${created.id}`;
    await recordLeadActivity(prisma, {
      leadId: lead.id,
      at: today,
      by: user.name,
      ownerUserId: user.id,
      actorRole: user.role,
      ch: created.method,
      activityType: status === 'completed' ? 'followup_completed' : 'followup_created',
      oldValue: status === 'completed' ? 'Scheduled' : '',
      newValue: `${created.followUpDate}${created.followUpTime ? ` ${created.followUpTime}` : ''} (${created.method})${status === 'completed' && created.outcome ? ` · ${created.outcome}` : ''}`,
      productName: lead.product || '',
      campaignName: lead.campaign || '',
      outcome: created.outcome,
      nextActionDate: status === 'scheduled' ? created.followUpDate : '',
      followUpId: created.id,
      sourceEventKey: eventKey,
      text:
        status === 'completed'
          ? `Completed follow-up ${followUpCode} (${created.method})${created.outcome ? ` — Outcome: ${created.outcome}` : ''}${created.remarks ? `. ${created.remarks}` : ''}`
          : `Scheduled follow-up ${followUpCode} for ${created.followUpDate}${created.followUpTime ? ` ${created.followUpTime}` : ''} (${created.method})${created.remarks ? `: ${created.remarks}` : ''}`,
    });

    await auditService.log({
      event: status === 'completed' ? 'followup_completed' : 'followup_created',
      module: 'followups',
      recordId: created.id,
      actorUserId: user.id,
      actorEmail: user.email,
      newValue: {
        followUpCode,
        leadId: lead.id,
        leadToken: lead.token || lead.id,
        followUpDate: created.followUpDate,
        method: created.method,
        status: created.status,
      },
      ipAddress,
    });

    return toDTO(created, today);
  },

  async update(
    user: PublicUserDTO,
    id: string,
    input: {
      followUpDate?: string;
      followUpTime?: string;
      method?: string;
      remarks?: string;
      outcome?: string;
      status?: 'scheduled' | 'completed' | 'cancelled';
      scheduleNextDate?: string;
      scheduleNextTime?: string;
      scheduleNextMethod?: string;
      scheduleNextRemarks?: string;
      updateLeadStatus?: string;
    },
    ipAddress = '',
  ): Promise<{ followUp: FollowUpDTO; nextFollowUp: FollowUpDTO | null }> {
    const existing = await prisma.followUp.findUnique({
      where: { id },
      include: {
        lead: {
          select: {
            ...LEAD_SELECT,
            allocations: {
              where: { status: 'active' },
              select: { assignedToId: true, assignedToRole: true, status: true },
            },
          },
        },
      },
    });
    if (!existing) throw Object.assign(new Error('Follow-up not found'), { status: 404 });

    if (user.role === 'executive' && !canExecutiveAccessLead(user, existing.lead)) {
      throw Object.assign(new Error('You can only update follow-ups for leads assigned to you.'), { status: 403 });
    }
    if (user.role === 'seo_manager') {
      const seoAllowed =
        existing.createdByUserId === user.id ||
        existing.executiveUserId === user.id ||
        existing.lead.allocations.some((a) => a.assignedToId === user.id);
      if (!seoAllowed) {
        throw Object.assign(new Error('You can only update follow-ups linked to your own SEO work.'), { status: 403 });
      }
    }
    if (existing.lead.status === 'Won' && user.role === 'executive') {
      throw Object.assign(new Error('Won leads are locked against Executive editing.'), { status: 403, code: 'WON_LOCKED' });
    }

    const tz = await settingsService.getTimezone();
    const today = todayInTimezone(tz);
    const nextStatus = input.status || existing.status;

    if (input.followUpDate !== undefined && !isIsoDate(input.followUpDate)) {
      throw Object.assign(new Error('Follow-up date must be in YYYY-MM-DD format.'), { status: 400 });
    }
    if (input.scheduleNextDate && !isIsoDate(input.scheduleNextDate)) {
      throw Object.assign(new Error('Next follow-up date must be in YYYY-MM-DD format.'), { status: 400 });
    }

    const becomingCompleted = nextStatus === 'completed' && existing.status !== 'completed';
    const becomingCancelled = nextStatus === 'cancelled' && existing.status !== 'cancelled';

    const updated = await prisma.followUp.update({
      where: { id },
      data: {
        ...(input.followUpDate !== undefined ? { followUpDate: input.followUpDate } : {}),
        ...(input.followUpTime !== undefined ? { followUpTime: String(input.followUpTime).trim() } : {}),
        ...(input.method !== undefined ? { method: String(input.method).trim() || existing.method } : {}),
        ...(input.remarks !== undefined ? { remarks: String(input.remarks).trim() } : {}),
        ...(input.outcome !== undefined ? { outcome: String(input.outcome).trim() } : {}),
        status: nextStatus,
        ...(input.scheduleNextDate ? { nextFollowUpDate: input.scheduleNextDate, nextFollowUpTime: String(input.scheduleNextTime || '').trim() } : {}),
        ...(becomingCompleted
          ? { completedAt: new Date(), completedByUserId: user.id, completedByName: user.name }
          : {}),
        updatedByUserId: user.id,
        updatedByName: user.name,
      },
      include: { lead: { select: LEAD_SELECT } },
    });

    // Update lead status & lastContact when completing a follow-up (recording Won metadata if transitioned)
    if (becomingCompleted) {
      const leadPatch: Record<string, unknown> = { lastContact: today };
      if (input.updateLeadStatus && input.updateLeadStatus !== existing.lead.status) {
        leadPatch.status = input.updateLeadStatus;
        if (input.updateLeadStatus === 'Won') {
          leadPatch.wonAt = new Date();
          leadPatch.wonByUserId = user.id;
          leadPatch.wonByName = user.name;
        }
      }
      await prisma.lead.update({ where: { id: existing.leadId }, data: leadPatch });

      const actKey = `followup:complete:${existing.id}`;
      await recordLeadActivity(prisma, {
        leadId: existing.leadId,
        at: today,
        by: user.name,
        ownerUserId: user.id,
        actorRole: user.role,
        ch: updated.method,
        activityType: 'followup_completed',
        oldValue: existing.status,
        newValue: updated.outcome ? `completed · ${updated.outcome}` : 'completed',
        productName: existing.lead.product || '',
        campaignName: existing.lead.campaign || '',
        ...(input.updateLeadStatus && input.updateLeadStatus !== existing.lead.status
          ? { st: input.updateLeadStatus }
          : {}),
        outcome: updated.outcome,
        nextActionDate: input.scheduleNextDate || '',
        followUpId: updated.id,
        sourceEventKey: actKey,
        text: `Completed follow-up ${updated.followUpCode} (${updated.method})${updated.outcome ? ` — Outcome: ${updated.outcome}` : ''}${updated.remarks ? `. ${updated.remarks}` : ''}`,
      });
      if (input.updateLeadStatus && input.updateLeadStatus !== existing.lead.status) {
        await recordLeadActivity(prisma, {
          leadId: existing.leadId,
          at: today,
          by: user.name,
          ownerUserId: user.id,
          actorRole: user.role,
          ch: 'System',
          activityType: input.updateLeadStatus === 'Won' ? 'lead_won' : 'lead_status_changed',
          oldValue: existing.lead.status,
          newValue: input.updateLeadStatus,
          productName: existing.lead.product || '',
          campaignName: existing.lead.campaign || '',
          st: input.updateLeadStatus,
          followUpId: updated.id,
          sourceEventKey: `followup:status:${existing.id}:${input.updateLeadStatus}`,
          text:
            input.updateLeadStatus === 'Won'
              ? `Lead marked Won from follow-up ${updated.followUpCode}`
              : `Status changed from "${existing.lead.status}" to "${input.updateLeadStatus}" via follow-up ${updated.followUpCode}`,
        });
      }
    } else {
      // Automatically record non-completion follow-up updates (reschedule, cancel, remarks, outcome)
      const changedParts: string[] = [];
      const oldParts: string[] = [];
      const newParts: string[] = [];
      if (updated.followUpDate !== existing.followUpDate || updated.followUpTime !== existing.followUpTime) {
        changedParts.push('date/time');
        oldParts.push(`${existing.followUpDate}${existing.followUpTime ? ` ${existing.followUpTime}` : ''}`);
        newParts.push(`${updated.followUpDate}${updated.followUpTime ? ` ${updated.followUpTime}` : ''}`);
      }
      if (updated.method !== existing.method) {
        changedParts.push('method');
        oldParts.push(existing.method);
        newParts.push(updated.method);
      }
      if (updated.status !== existing.status) {
        changedParts.push('status');
        oldParts.push(existing.status);
        newParts.push(updated.status);
      }
      if (updated.remarks !== existing.remarks) {
        changedParts.push('remarks');
        oldParts.push(existing.remarks || '—');
        newParts.push(updated.remarks || '—');
      }
      if (updated.outcome !== existing.outcome) {
        changedParts.push('outcome');
        oldParts.push(existing.outcome || '—');
        newParts.push(updated.outcome || '—');
      }
      if (changedParts.length > 0) {
        await recordLeadActivity(prisma, {
          leadId: existing.leadId,
          at: today,
          by: user.name,
          ownerUserId: user.id,
          actorRole: user.role,
          ch: updated.method,
          activityType: 'followup_updated',
          oldValue: oldParts.join(' · '),
          newValue: newParts.join(' · '),
          productName: existing.lead.product || '',
          campaignName: existing.lead.campaign || '',
          outcome: updated.outcome,
          nextActionDate: updated.followUpDate,
          followUpId: updated.id,
          text: becomingCancelled
            ? `Cancelled follow-up ${updated.followUpCode} (${updated.method})${updated.remarks ? `: ${updated.remarks}` : ''}`
            : `Updated follow-up ${updated.followUpCode} (${changedParts.join(', ')})`,
        });
      }
    }

    // Create a brand new follow-up record (never overwrite previous history!) if requested
    let createdNext: FollowUpDTO | null = null;
    if (input.scheduleNextDate && !CLOSED_STATUSES.has(input.updateLeadStatus || existing.lead.status)) {
      createdNext = await this.create(
        user,
        {
          leadId: existing.leadId,
          followUpDate: input.scheduleNextDate,
          followUpTime: input.scheduleNextTime || '',
          method: input.scheduleNextMethod || updated.method,
          remarks: input.scheduleNextRemarks || `Next follow-up after ${updated.followUpCode}`,
          status: 'scheduled',
        },
        ipAddress,
      );
    } else {
      await syncLeadNextFollowUp(existing.leadId);
    }

    await auditService.log({
      event: becomingCompleted
        ? 'followup_completed'
        : becomingCancelled
          ? 'followup_cancelled'
          : 'followup_updated',
      module: 'followups',
      recordId: updated.id,
      actorUserId: user.id,
      actorEmail: user.email,
      previousValue: { status: existing.status, followUpDate: existing.followUpDate, outcome: existing.outcome },
      newValue: { status: updated.status, followUpDate: updated.followUpDate, outcome: updated.outcome },
      ipAddress,
    });

    return { followUp: toDTO(updated, today), nextFollowUp: createdNext };
  },
};
