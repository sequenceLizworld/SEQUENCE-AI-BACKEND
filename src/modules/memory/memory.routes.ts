import { Router } from 'express';
import { MemoryController } from './memory.controller';
import { authenticate, requireModuleEnabled } from '../../middleware/auth.middleware';
import { validateRequest } from '../../middleware/validate.middleware';
import {
  createMemorySchema,
  listMemoriesQuerySchema,
  searchMemoriesQuerySchema,
  updateMemorySchema,
  memoryIdParamSchema,
} from './memory.schema';

const router = Router();

router.use(authenticate, requireModuleEnabled('memory'));

router.post('/', validateRequest(createMemorySchema), MemoryController.create);
router.get('/', validateRequest(listMemoriesQuerySchema), MemoryController.list);
router.get('/search', validateRequest(searchMemoriesQuerySchema), MemoryController.search);
router.patch('/:id', validateRequest(updateMemorySchema), MemoryController.update);
router.delete('/:id', validateRequest(memoryIdParamSchema), MemoryController.remove);

export default router;
