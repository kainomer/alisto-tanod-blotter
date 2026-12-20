// Mounts every API router under /api.
import { Router } from 'express';
import authRoutes from './auth.routes.js';
import userRoutes from './users.routes.js';
import incidentRoutes from './incidents.routes.js';
import patrolRoutes from './patrols.routes.js';
import reportRoutes from './reports.routes.js';
import residentRoutes from './residents.routes.js';
import { listEmails } from '../services/notificationService.js';
import { emailQuerySchema } from '../validators/schemas.js';
import { validateQuery } from '../middleware/validate.js';
import * as lookup from '../controllers/lookupController.js';
import * as backups from '../controllers/backupController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { apiNotFound } from '../middleware/errorHandler.js';

const api = Router();

api.get('/health', lookup.health);
api.use('/auth', authRoutes);
api.get('/meta', lookup.meta);
api.get('/puroks', lookup.puroks);
api.use('/users', userRoutes);
api.use('/incidents', incidentRoutes);
api.use('/patrols', patrolRoutes);
api.use('/reports', reportRoutes);
api.use('/residents', residentRoutes);
// Every email sent to complainants and respondents (office only: names and email addresses)
api.get('/emails', requireAuth, requireRole('secretary', 'captain'), validateQuery(emailQuerySchema), (req, res) => res.json(listEmails(req.validQuery)));
api.get('/psgc/municipalities', lookup.municipalities);
api.get('/psgc/barangays', lookup.barangays);
api.get('/geo/search', requireAuth, lookup.geoSearch);
api.get('/geo/reverse', requireAuth, lookup.geoReverse);
api.get('/audit', requireRole('captain'), lookup.audit);
api.get('/backups', requireRole('captain'), backups.list);
api.post('/backups', requireRole('captain'), backups.create);
api.get('/backups/:name', requireRole('captain'), backups.download);
api.use(apiNotFound);

export default api;
