import { Router } from 'express';
import { AIBrainController } from './aiBrain.controller';
import { authenticate, requireModuleEnabled, requireOwner } from '../../middleware/auth.middleware';
import { validateRequest } from '../../middleware/validate.middleware';
import {
  createBrainPlanSchema,
  planIdParamSchema,
  approveBrainTaskSchema,
} from './aiBrain.schema';

const router = Router();

router.use(authenticate, requireModuleEnabled('ai_brain'));

router.post('/plans', validateRequest(createBrainPlanSchema), AIBrainController.createPlan);
router.get('/plans', AIBrainController.listPlans);
router.get('/plans/:id', validateRequest(planIdParamSchema), AIBrainController.getPlan);
router.post('/plans/:id/execute', validateRequest(planIdParamSchema), AIBrainController.executePlan);

// Owner-only approval endpoint for sensitive AI Brain tasks
router.post(
  '/tasks/:taskId/approve',
  requireOwner,
  validateRequest(approveBrainTaskSchema),
  AIBrainController.reviewTask
);

export default router;
