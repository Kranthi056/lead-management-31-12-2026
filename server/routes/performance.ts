import { Router } from 'express';
import { getClientIp } from '../lib/security.ts';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../middleware/auth.ts';
import { auditService } from '../services/auditService.ts';
import { performanceService } from '../services/performanceService.ts';

export const performanceRouter = Router();

performanceRouter.use(requireAuth);
performanceRouter.use(requireRole('super_admin', 'executive', 'director', 'marketing_manager', 'seo_manager'));

function parseFilters(query: Record<string, any>) {
  return {
    period: typeof query.period === 'string' ? query.period : 'month',
    from: typeof query.from === 'string' ? query.from : undefined,
    to: typeof query.to === 'string' ? query.to : undefined,
    executive: typeof query.executive === 'string' ? query.executive : undefined,
    role: typeof query.role === 'string' ? query.role : undefined,
    product: typeof query.product === 'string' ? query.product : undefined,
    campaign: typeof query.campaign === 'string' ? query.campaign : undefined,
    sheetId: typeof query.sheetId === 'string' ? query.sheetId : undefined,
    status: typeof query.status === 'string' ? query.status : undefined,
  };
}

performanceRouter.get('/me', async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.authUser!;
    const data = await performanceService.computeRoleSelf(parseFilters(req.query), user);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

performanceRouter.get(
  '/overview',
  requireRole('super_admin', 'director', 'marketing_manager'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const data = await performanceService.computeOrgOverview(parseFilters(req.query), req.authUser!);
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  },
);

performanceRouter.get('/export', async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.authUser!;
    const filters = parseFilters(req.query);
    const csv = await performanceService.buildPerformanceCsv(user, filters);
    await auditService.log({
      event: 'export_generated',
      module: 'exports',
      recordId: user.role,
      actorUserId: user.id,
      actorEmail: user.email,
      newValue: { filters, scope: user.role === 'executive' || user.role === 'seo_manager' ? 'self' : 'organisation' },
      ipAddress: getClientIp(req),
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="iae-performance-${filters.period || 'month'}.csv"`);
    res.send(csv);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});
