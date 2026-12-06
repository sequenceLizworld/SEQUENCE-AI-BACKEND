import { Router } from 'express';
import { SoftwareEngineeringController } from './swe.controller';
import { authenticate, requireModuleEnabled, requireOwner } from '../../middleware/auth.middleware';
import { validateRequest } from '../../middleware/validate.middleware';
import {
  projectParamSchema,
  proposeCodeChangeSchema,
  approveCodeChangeSchema,
  runIsolatedTestsSchema,
} from './swe.schema';

const router = Router();

router.use(authenticate, requireModuleEnabled('software_engineering'));

router.post('/projects/:projectId/analyze', validateRequest(projectParamSchema), SoftwareEngineeringController.analyze);
router.post(
  '/projects/:projectId/propose-changes',
  validateRequest(proposeCodeChangeSchema),
  SoftwareEngineeringController.proposeChanges
);
router.post(
  '/projects/:projectId/changes/:changeId/review',
  requireOwner,
  validateRequest(approveCodeChangeSchema),
  SoftwareEngineeringController.reviewChange
);
router.post(
  '/projects/:projectId/run-tests',
  validateRequest(runIsolatedTestsSchema),
  SoftwareEngineeringController.runTests
);
router.get(
  '/projects/:projectId/changes',
  validateRequest(projectParamSchema),
  SoftwareEngineeringController.listChanges
);
router.get(
  '/projects/:projectId/test-results',
  validateRequest(projectParamSchema),
  SoftwareEngineeringController.listTestResults
);

export default router;
