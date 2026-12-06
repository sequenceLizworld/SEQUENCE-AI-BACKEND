import { Router } from 'express';
import { ProjectsController } from './projects.controller';
import { authenticate } from '../../middleware/auth.middleware';
import { validateRequest } from '../../middleware/validate.middleware';
import {
  createProjectSchema,
  updateProjectSchema,
  projectIdParamSchema,
  upsertProjectFileSchema,
  createDevelopmentTaskSchema,
  updateDevelopmentTaskSchema,
} from './projects.schema';

const router = Router();

router.use(authenticate);

router.post('/', validateRequest(createProjectSchema), ProjectsController.create);
router.get('/', ProjectsController.list);
router.get('/:id', validateRequest(projectIdParamSchema), ProjectsController.getOne);
router.patch('/:id', validateRequest(updateProjectSchema), ProjectsController.update);
router.delete('/:id', validateRequest(projectIdParamSchema), ProjectsController.remove);

router.post('/:id/files', validateRequest(upsertProjectFileSchema), ProjectsController.upsertFile);
router.get('/:id/files', validateRequest(projectIdParamSchema), ProjectsController.listFiles);

router.post('/:id/tasks', validateRequest(createDevelopmentTaskSchema), ProjectsController.createTask);
router.patch(
  '/:id/tasks/:taskId',
  validateRequest(updateDevelopmentTaskSchema),
  ProjectsController.updateTask
);

export default router;
