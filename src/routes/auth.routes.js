// /api/auth
import { Router } from 'express';
import * as auth from '../controllers/authController.js';
import { validateBody } from '../middleware/validate.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { loginSchema, changePasswordSchema, registerSchema } from '../validators/schemas.js';
import { config } from '../config.js';

const router = Router();
const limiter = config.isTest ? (_req, _res, next) => next() : rateLimit({ max: 10 });

router.post('/register', limiter, validateBody(registerSchema), auth.register);
// Login lockout is per username (services/loginGuard.js), so no IP limiter here.
router.post('/login', validateBody(loginSchema), auth.login);
router.post('/logout', auth.logout);
router.get('/me', auth.me);
router.post('/password', validateBody(changePasswordSchema), auth.changePassword);
router.get('/sessions', auth.sessions);
router.post('/sessions/logout-others', auth.logoutOthers);
router.get('/demo-accounts', auth.demoAccounts);

export default router;
