import { Router } from 'express';
import { z } from 'zod';
import { getClientIp } from '../lib/security.ts';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../middleware/auth.ts';
import { marketingService } from '../services/marketingService.ts';

export const marketingRouter = Router();

// Strictly limited to Super Admin, Marketing Manager, and Director (read-only oversight)
marketingRouter.use(requireAuth, requireRole('super_admin', 'marketing_manager', 'director'));

const associateSheetSchema = z.object({
  sheetId: z.string().trim().min(1, 'Select a sheet to associate.'),
  overwriteExisting: z.boolean().optional().default(false),
});

marketingRouter.get('/dashboard', async (req: AuthenticatedRequest, res) => {
  try {
    const data = await marketingService.getDashboardData(
      {
        from: typeof req.query.from === 'string' ? req.query.from : undefined,
        to: typeof req.query.to === 'string' ? req.query.to : undefined,
        productId: typeof req.query.productId === 'string' ? req.query.productId : undefined,
        sheetId: typeof req.query.sheetId === 'string' ? req.query.sheetId : undefined,
        campaign: typeof req.query.campaign === 'string' ? req.query.campaign : undefined,
        source: typeof req.query.source === 'string' ? req.query.source : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        enquiry: typeof req.query.enquiry === 'string' ? req.query.enquiry : undefined,
        executive: typeof req.query.executive === 'string' ? req.query.executive : undefined,
      },
      req.authUser!,
    );
    res.json(data);
  } catch (err) {
    const e = err as Error & { status?: number };
    res.status(e.status || 500).json({ error: e.message });
  }
});

marketingRouter.get('/executives', async (req: AuthenticatedRequest, res) => {
  try {
    const data = await marketingService.getExecutiveManagement(req.authUser!);
    res.json(data);
  } catch (err) {
    const e = err as Error & { status?: number };
    res.status(e.status || 500).json({ error: e.message });
  }
});

marketingRouter.get('/campaigns', async (req: AuthenticatedRequest, res) => {
  try {
    const data = await marketingService.getCampaignAnalytics(req.authUser!);
    res.json(data);
  } catch (err) {
    const e = err as Error & { status?: number };
    res.status(e.status || 500).json({ error: e.message });
  }
});

marketingRouter.post(
  '/campaigns/:id/associate-sheet',
  requireRole('super_admin', 'marketing_manager'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const parsed = associateSheetSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payload.' });
      }
      const result = await marketingService.associateSheetWithCampaign(
        req.params.id,
        parsed.data.sheetId,
        parsed.data.overwriteExisting,
        req.authUser!,
        getClientIp(req),
      );
      res.json(result);
    } catch (err) {
      const e = err as Error & { status?: number };
      res.status(e.status || 500).json({ error: e.message });
    }
  },
);
