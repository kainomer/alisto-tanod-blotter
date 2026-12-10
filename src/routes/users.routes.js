// /api/users (barangay captain only, except the tanod list used by patrol forms)
import { Router } from 'express';
import * as users from '../controllers/userController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import { createUserSchema, updateUserSchema, userQuerySchema, userStatusSchema } from '../validators/schemas.js';

const router = Router();

router.get('/tanods', requireAuth, users.tanods);
router.use(requireRole('captain'));
router.get('/', validateQuery(userQuerySchema), users.list);
router.get('/:id', users.show);
router.post('/', validateBody(createUserSchema), users.create);
router.put('/:id', validateBody(updateUserSchema), users.update);
router.patch('/:id/status', validateBody(userStatusSchema), users.changeStatus);
router.delete('/:id', users.remove);

export default router;
