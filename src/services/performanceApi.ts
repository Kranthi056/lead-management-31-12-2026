export interface PerformanceMetrics {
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
  totalAssignedLeads: number | null;
  contactedLeads: number | null;
  interestedLeads: number | null;
  wonLeads: number | null;
  lostLeads: number | null;
  conversionRate: number | null;
  pendingFollowUps: number;
  overdueFollowUps: number;
  completedFollowUps: number;
  meetingsScheduled: number;
  meetingsCompleted: number;
  visitsScheduled: number;
  visitsCompleted: number;
  sheetsUploaded: number;
  leadsUploaded: number;
  leadsApproved: number;
  leadsPendingReview: number;
  leadsAllocated: number;
  campaignsManaged: number;
  auditActionsInPeriod: number;
  externalAnalyticsStatus: string;
}

export interface MarketingAnalyticsBucket {
  name: string;
  total: number;
  interested: number;
  won: number;
  lost: number;
  conversionRate: number;
}

export interface MarketingAnalytics {
  byProduct: MarketingAnalyticsBucket[];
  byCampaign: MarketingAnalyticsBucket[];
  bySource: MarketingAnalyticsBucket[];
  sheetPerformance: Array<{
    id: string;
    name: string;
    createdByName: string;
    creatorRole: string;
    status: string;
    linkedLeads: number;
    allocatedLeads: number;
  }>;
  allocationSummary: {
    totalActiveLeads: number;
    allocatedLeads: number;
    unallocatedLeads: number;
  };
}

export interface PerformanceResponse {
  today: string;
  timezone: string;
  range: { from: string; to: string; label: string };
  totals: PerformanceMetrics;
  byExecutive: PerformanceMetrics[];
  definitions: Array<{ key: string; label: string; formula: string; dateBasis: string }>;
  selfRole?: string;
  roleMetrics?: EmployeePerformanceRow;
  externalAnalyticsConnected?: boolean;
  employeeCounts?: {
    totalActive: number;
    executives: number;
    marketingManagers: number;
    seoManagers: number;
    directors: number;
  };
  orgTotals?: {
    totalAssignedLeads: number;
    totalLeadsContacted: number;
    totalInterestedLeads: number;
    totalWonLeads: number;
    pendingFollowUps: number;
    overdueFollowUps: number;
    completedFollowUps: number;
    meetingsConducted: number;
    visitsCompleted: number;
  };
  employees?: EmployeePerformanceRow[];
  marketingAnalytics?: MarketingAnalytics;
}

async function req<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: { 'X-IAE-Requested-With': 'fetch' },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

function buildQuery(params?: Record<string, string | undefined>) {
  const qs = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v && v !== 'all') qs.set(k, v);
  });
  return qs.toString() ? `?${qs.toString()}` : '';
}

export const performanceApi = {
  me(params?: { period?: string; from?: string; to?: string; product?: string; campaign?: string; sheetId?: string; status?: string }) {
    return req<PerformanceResponse>(`/api/performance/me${buildQuery(params)}`);
  },
  overview(params?: { period?: string; from?: string; to?: string; executive?: string; role?: string; product?: string; campaign?: string; sheetId?: string; status?: string }) {
    return req<PerformanceResponse>(`/api/performance/overview${buildQuery(params)}`);
  },
  exportUrl(params?: { period?: string; from?: string; to?: string; executive?: string; role?: string; product?: string; campaign?: string; sheetId?: string; status?: string }) {
    return `/api/performance/export${buildQuery(params)}`;
  },
};
