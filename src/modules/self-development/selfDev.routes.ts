import { Router } from 'express';
import { UserRole } from '@prisma/client';
import { SelfDevelopmentController } from './selfDev.controller';
import {
  authenticate,
  requireModuleEnabled,
  requireOwner,
  requireRoles,
} from '../../middleware/auth.middleware';
import { validateRequest } from '../../middleware/validate.middleware';
import {
  inspectSelfCodeSchema,
  proposalIdParamSchema,
  reviewProposalSchema,
  applyProposalSchema,
} from './selfDev.schema';

const router = Router();

router.use(authenticate, requireModuleEnabled('self_development'));

router.post(
  '/inspect',
  requireRoles(UserRole.OWNER, UserRole.ADMIN),
  validateRequest(inspectSelfCodeSchema),
  SelfDevelopmentController.inspect
);
router.get(
  '/proposals',
  requireRoles(UserRole.OWNER, UserRole.ADMIN),
  SelfDevelopmentController.listProposals
);
router.get(
  '/proposals/:id',
  requireRoles(UserRole.OWNER, UserRole.ADMIN),
  validateRequest(proposalIdParamSchema),
  SelfDevelopmentController.getProposal
);

// Approval, rejection, application, and rollback are strictly OWNER-ONLY
router.post(
  '/proposals/:id/approve',
  requireOwner,
  validateRequest(reviewProposalSchema),
  SelfDevelopmentController.approve
);
router.post(
  '/proposals/:id/reject',
  requireOwner,
  validateRequest(reviewProposalSchema),
  SelfDevelopmentController.reject
);
router.post(
  '/proposals/:id/apply',
  requireOwner,
  validateRequest(applyProposalSchema),
  SelfDevelopmentController.apply
);
router.post(
  '/proposals/:id/rollback',
  requireOwner,
  validateRequest(proposalIdParamSchema),
  SelfDevelopmentController.rollback
);

export default router;
