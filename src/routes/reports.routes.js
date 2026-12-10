// /api/reports
import { Router } from 'express';
import * as reports from '../controllers/reportController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateQuery } from '../middleware/validate.js';
import { monthQuerySchema } from '../validators/schemas.js';

const router = Router();
router.use(requireAuth);

router.get('/dashboard', reports.dashboard);
router.get('/monthly', validateQuery(monthQuerySchema), reports.monthly);
router.get('/monthly.csv', requireRole('secretary', 'captain'), validateQuery(monthQuerySchema), reports.monthlyCsv);
router.get('/monthly.pdf', requireRole('secretary', 'captain'), validateQuery(monthQuerySchema), reports.monthlyPdf);
router.get('/monthly.xlsx', requireRole('secretary', 'captain'), validateQuery(monthQuerySchema), reports.monthlyXlsx);
router.get('/monthly.docx', requireRole('secretary', 'captain'), validateQuery(monthQuerySchema), reports.monthlyDocx);

export default router;
