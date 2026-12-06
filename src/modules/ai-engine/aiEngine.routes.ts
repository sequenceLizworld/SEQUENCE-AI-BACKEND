import { Router } from 'express';
import { AIEngineController } from './aiEngine.controller';
import { authenticate, requireModuleEnabled } from '../../middleware/auth.middleware';
import { validateRequest } from '../../middleware/validate.middleware';
import { aiExecutionLimiter } from '../../middleware/rateLimit.middleware';
import {
  createConversationSchema,
  conversationIdParamSchema,
  sendMessageSchema,
} from './aiEngine.schema';

const router = Router();

router.use(authenticate, requireModuleEnabled('ai_engine'));

router.get('/models', AIEngineController.listModels);
router.post('/conversations', validateRequest(createConversationSchema), AIEngineController.createConversation);
router.get('/conversations', AIEngineController.listConversations);
router.get('/conversations/:id', validateRequest(conversationIdParamSchema), AIEngineController.getConversation);
router.delete(
  '/conversations/:id',
  validateRequest(conversationIdParamSchema),
  AIEngineController.deleteConversation
);
router.post(
  '/conversations/:id/messages',
  aiExecutionLimiter,
  validateRequest(sendMessageSchema),
  AIEngineController.sendMessage
);
router.post(
  '/conversations/:id/stream',
  aiExecutionLimiter,
  validateRequest(sendMessageSchema),
  AIEngineController.streamMessage
);

export default router;
