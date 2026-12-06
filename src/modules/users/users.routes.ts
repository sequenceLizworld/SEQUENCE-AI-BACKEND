import { Router } from 'express';
import { UsersController } from './users.controller';
import { authenticate } from '../../middleware/auth.middleware';
import { validateRequest } from '../../middleware/validate.middleware';
import { updateProfileSchema, changePasswordSchema } from './users.schema';

const router = Router();

router.use(authenticate);

router.get('/me', UsersController.getMe);
router.patch('/me', validateRequest(updateProfileSchema), UsersController.updateMe);
router.post('/me/change-password', validateRequest(changePasswordSchema), UsersController.changePassword);

export default router;
