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

export interface CountItem {
  label: string;
  count: number;
}

export interface MarketingDashboardResponse {
  today: string;
  kpis: {
    totalLeads: number;
    totalUploadedSheets: number;
    allocatedLeads: number;
    pendingAllocationSheets: number;
    unassignedLeads: number;
    contactedLeads: number;
    interestedLeads: number;
    wonLeads: number;
    pendingFollowUps: number;
    overdueFollowUps: number;
  };
  breakdowns: {
    leadsByProduct: CountItem[];
    leadsByCampaign: CountItem[];
    leadsBySource: CountItem[];
    leadsByStatus: CountItem[];
  };
  sheetUploadOverview: {
    totalSheets: number;
    totalSheetRows: number;
    uniqueCentralLeads: number;
    newRowsCount: number;
    existingMatchedCount: number;
    duplicateRowsCount: number;
    byLifecycleStatus: Array<{ status: string; count: number }>;
    recentSheets: Array<{
      id: string;
      sheetCode: string;
      name: string;
      productName: string;
      createdByName: string;
      creatorRole: string;
      totalRows: number;
      uniqueLeads: number;
      effectiveStatus: string;
      uploadedAt: string;
    }>;
  };
  allocationOverview: {
    allocatedLeads: number;
    unassignedLeads: number;
    sheetsFullyAllocated: number;
    sheetsPartiallyAllocated: number;
    sheetsUnassigned: number;
    sheetsFailed: number;
  };
  executiveSummary: Array<{
    id: string;
    userCode: string;
    name: string;
    email: string;
    allocated: number;
    newUncontacted: number;
    contacted: number;
    interested: number;
    won: number;
    pendingFollowUps: number;
    dueToday: number;
    overdue: number;
    lastActivityAt: string;
  }>;
  followUpOverview: {
    overdue: number;
    dueToday: number;
    upcoming: number;
    noFollowUpScheduled: number;
    totalPending: number;
  };
  recentActivity: Array<{
    id: string;
    activityCode: string;
    leadId: string;
    leadToken: string;
    leadName: string;
    institute: string;
    at: string;
    by: string;
    actorRole: string;
    ch: string;
    activityType: string;
    st: string;
    outcome: string;
    text: string;
    sourceSheetName: string;
  }>;
  upcomingMeetings: Array<{
    id: string;
    meetingCode: string;
    title: string;
    leadId: string | null;
    leadToken: string;
    leadName: string;
    institutionName: string;
    meetingDate: string;
    startTime: string;
    mode: string;
    status: string;
    ownerName: string;
    campaign: string;
  }>;
  upcomingVisits: Array<{
    id: string;
    visitCode: string;
    title: string;
    leadId: string | null;
    leadToken: string;
    leadName: string;
    institutionName: string;
    visitDate: string;
    startTime: string;
    city: string;
    status: string;
    ownerName: string;
    campaign: string;
  }>;
  filterOptions: {
    products: Array<{ id: string; name: string }>;
    sheets: Array<{ id: string; sheetCode: string; name: string; productId: string | null }>;
    campaigns: string[];
    sources: string[];
    statuses: string[];
    enquiries: string[];
    executives: Array<{ id: string; name: string }>;
  };
}

export interface ExecutiveManagementRow {
  id: string;
  userCode: string;
  name: string;
  email: string;
  phone: string;
  lastLoginAt: string | null;
  assignedLeads: number;
  newLeads: number;
  contactedLeads: number;
  interestedLeads: number;
  wonLeads: number;
  pendingFollowUps: number;
  dueToday: number;
  overdue: number;
  upcomingMeetings: number;
  upcomingVisits: number;
  lastActivityAt: string;
  lastActivityText: string;
}

export interface QueueLeadItem {
  id: string;
  token: string;
  name: string;
  institute: string;
  product: string;
  campaign: string;
  owner: string;
  status: string;
  lastContact: string;
  dueDate: string;
}

export interface ExecutiveManagementResponse {
  today: string;
  executives: ExecutiveManagementRow[];
  queues: {
    newlyAllocatedNoContact: QueueLeadItem[];
    staleLeads: QueueLeadItem[];
    overdueFollowUps: QueueLeadItem[];
    dueTodayFollowUps: QueueLeadItem[];
    noFollowUpScheduled: QueueLeadItem[];
  };
}

export interface CampaignAnalyticsRow {
  id: string;
  campaignCode: string;
  name: string;
  type: string;
  source: string;
  description: string;
  startDate: string;
  endDate: string;
  status: string;
  active: boolean;
  createdByName: string;
  productNames: string[];
  associatedSheets: Array<{
    id: string;
    sheetCode: string;
    name: string;
    productName: string;
    rowCount: number;
  }>;
  totalSheetRows: number;
  uniqueCentralLeads: number;
  newLeads: number;
  existingLeads: number;
  assignedLeads: number;
  unassignedLeads: number;
  contactedLeads: number;
  interestedLeads: number;
  wonLeads: number;
  convRate: number;
  createdAt: string;
  updatedAt: string;
}

export interface CampaignAnalyticsResponse {
  campaigns: CampaignAnalyticsRow[];
  availableSheets: Array<{
    id: string;
    sheetCode: string;
    name: string;
    productName: string;
    totalRows: number;
  }>;
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      ...(init?.headers || {}),
    },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const marketingApi = {
  getDashboard(filters: MarketingDashboardFilters): Promise<MarketingDashboardResponse> {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) {
      if (v && String(v).trim()) qs.set(k, String(v).trim());
    }
    return req<MarketingDashboardResponse>(`/api/marketing/dashboard${qs.toString() ? `?${qs.toString()}` : ''}`);
  },

  getExecutives(): Promise<ExecutiveManagementResponse> {
    return req<ExecutiveManagementResponse>('/api/marketing/executives');
  },

  getCampaigns(): Promise<CampaignAnalyticsResponse> {
    return req<CampaignAnalyticsResponse>('/api/marketing/campaigns');
  },

  associateSheet(campaignId: string, sheetId: string, overwriteExisting = false) {
    return req<{
      campaignId: string;
      campaignName: string;
      sheetId: string;
      sheetName: string;
      updatedLeadsCount: number;
    }>(`/api/marketing/campaigns/${encodeURIComponent(campaignId)}/associate-sheet`, {
      method: 'POST',
      body: JSON.stringify({ sheetId, overwriteExisting }),
    });
  },
};
