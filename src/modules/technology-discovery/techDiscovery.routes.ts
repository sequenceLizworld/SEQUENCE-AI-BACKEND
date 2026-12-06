import { Router } from 'express';
import { UserRole } from '@prisma/client';
import { TechDiscoveryController } from './techDiscovery.controller';
import { authenticate, requireModuleEnabled, requireRoles } from '../../middleware/auth.middleware';
import { validateRequest } from '../../middleware/validate.middleware';
import {
  listTechCatalogQuerySchema,
  techEntryIdParamSchema,
  createTechEntrySchema,
  updateTechEntrySchema,
  compareTechEntriesSchema,
} from './techDiscovery.schema';

const router = Router();

router.use(authenticate, requireModuleEnabled('tech_discovery'));

router.get('/', validateRequest(listTechCatalogQuerySchema), TechDiscoveryController.list);
router.post('/compare', validateRequest(compareTechEntriesSchema), TechDiscoveryController.compare);
router.get('/:id', validateRequest(techEntryIdParamSchema), TechDiscoveryController.getOne);

// Catalog mutations and external source verification require OWNER or ADMIN
router.post(
  '/',
  requireRoles(UserRole.OWNER, UserRole.ADMIN),
  validateRequest(createTechEntrySchema),
  TechDiscoveryController.create
);
router.patch(
  '/:id',
  requireRoles(UserRole.OWNER, UserRole.ADMIN),
  validateRequest(updateTechEntrySchema),
  TechDiscoveryController.update
);
router.post(
  '/:id/verify',
  requireRoles(UserRole.OWNER, UserRole.ADMIN),
  validateRequest(techEntryIdParamSchema),
  TechDiscoveryController.verify
);

export default router;
