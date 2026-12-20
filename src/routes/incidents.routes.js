// /api/incidents
import express, { Router } from 'express';
import * as incidents from '../controllers/incidentController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import {
  certifiedCopyQuerySchema,
  hearingSchema,
  hearingUpdateSchema,
  incidentQuerySchema,
  incidentStatusSchema,
  kpNoteSchema,
  manualNoticeSchema,
  partyEmailSchema,
  peopleQuerySchema,
  voidSchema,
} from '../validators/schemas.js';
import { MAX_BYTES } from '../services/attachmentService.js';

const router = Router();
router.use(requireAuth);
const office = requireRole('secretary', 'captain');
// Attachments are sent as the raw file body (image or PDF), not JSON.
const rawFile = express.raw({ type: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'application/octet-stream'], limit: MAX_BYTES });

router.get('/', validateQuery(incidentQuerySchema), incidents.list);
router.get('/map', validateQuery(incidentQuerySchema), incidents.mapPoints);
router.get('/people', office, validateQuery(peopleQuerySchema), incidents.people);
router.get('/:id', incidents.show);
router.post('/', incidents.create);
router.put('/:id', incidents.update);
router.patch('/:id/status', validateBody(incidentStatusSchema), incidents.changeStatus);
router.delete('/:id', incidents.remove);
router.post('/:id/void', requireRole('captain'), validateBody(voidSchema), incidents.voidEntry);

// Lupon (Katarungang Pambarangay) proceedings
router.post('/:id/kp/conciliation', office, validateBody(kpNoteSchema), incidents.referPangkat);
router.post('/:id/kp/extend', requireRole('captain'), validateBody(kpNoteSchema), incidents.extend);
router.post('/:id/hearings', office, validateBody(hearingSchema), incidents.addHearing);
router.patch('/:id/hearings/:hid', office, validateBody(hearingUpdateSchema), incidents.editHearing);

// Email updates to complainants and respondents
router.post('/:id/notifications', office, validateBody(manualNoticeSchema), incidents.manualNotice);
router.post('/:id/parties/:pid/resident', office, incidents.partyResident);
router.put('/:id/parties/:pid/email', office, validateBody(partyEmailSchema), incidents.partyEmail);

// Printable documents
router.get('/:id/certified-copy.pdf', office, validateQuery(certifiedCopyQuerySchema), incidents.certifiedCopy);
router.get('/:id/hearings/:hid/summons.pdf', office, incidents.summons);
router.get('/:id/settlements/:sid/kasunduan.pdf', office, incidents.settlementPdf);
router.get('/:id/cfa.pdf', office, incidents.cfaPdf);

// Attachments (evidence photos and documents)
router.post('/:id/attachments', rawFile, incidents.upload);
router.get('/:id/attachments/:aid', incidents.attachment);
router.delete('/:id/attachments/:aid', requireRole('captain'), incidents.deleteAttachment);

export default router;
