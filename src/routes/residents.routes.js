// /api/residents
import express, { Router } from 'express';
import * as residents from '../controllers/residentController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import { idDecisionSchema, residentQuerySchema } from '../validators/schemas.js';
import { MAX_BYTES } from '../services/attachmentService.js';

const router = Router();
router.use(requireAuth);
const office = requireRole('secretary', 'captain');
const rawFile = express.raw({ type: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'application/octet-stream'], limit: MAX_BYTES });

router.get('/', validateQuery(residentQuerySchema), residents.list);
router.get('/options', residents.options);
router.post('/', residents.create);
router.get('/:id', office, residents.show);
router.put('/:id', office, residents.update);
router.put('/:id/id-photo', rawFile, residents.uploadId);
router.get('/:id/id-photo', office, residents.idPhoto);
router.post('/:id/verification', office, validateBody(idDecisionSchema), residents.decide);

export default router;
