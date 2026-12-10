// /api/patrols
import { Router } from 'express';
import * as patrols from '../controllers/patrolController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import { entrySchema, shiftQuerySchema, shiftStatusSchema } from '../validators/schemas.js';

const router = Router();
router.use(requireAuth);

router.get('/', validateQuery(shiftQuerySchema), patrols.list);
router.get('/:id', patrols.show);
router.post('/', patrols.create);
router.put('/:id', patrols.update);
router.patch('/:id/status', validateBody(shiftStatusSchema), patrols.changeStatus);
router.delete('/:id', requireRole('secretary', 'captain'), patrols.remove);
router.post('/:id/entries', validateBody(entrySchema), patrols.createEntry);
router.delete('/:id/entries/:entryId', patrols.removeEntry);

export default router;
