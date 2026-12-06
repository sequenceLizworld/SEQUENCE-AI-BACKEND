import { Router } from 'express';
import { UserRole } from '@prisma/client';
import { AdminController } from './admin.controller';
import { authenticate, requireOwner, requireRoles } from '../../middleware/auth.middleware';
import { validateRequest } from '../../middleware/validate.middleware';
import {
  listUsersQuerySchema,
  updateUserRoleSchema,
  updateUserStatusSchema,
  createProviderSchema,
  updateProviderSchema,
  createModelSchema,
  toggleModuleSchema,
  resolveSecurityEventSchema,
  paginationQuerySchema,
} from './admin.schema';

const router = Router();

// All admin routes require authentication
router.use(authenticate);

// Read-only system status & usage available to OWNER and OWNER-authorized ADMIN
router.get('/status', requireRoles(UserRole.OWNER, UserRole.ADMIN), AdminController.getSystemStatus);
router.get(
  '/users',
  requireRoles(UserRole.OWNER, UserRole.ADMIN),
  validateRequest(listUsersQuerySchema),
  AdminController.listUsers
);
router.get(
  '/usage',
  requireRoles(UserRole.OWNER, UserRole.ADMIN),
  validateRequest(paginationQuerySchema),
  AdminController.getUsage
);
router.get(
  '/audit-logs',
  requireRoles(UserRole.OWNER, UserRole.ADMIN),
  validateRequest(paginationQuerySchema),
  AdminController.getAuditLogs
);
router.get(
  '/security-events',
  requireRoles(UserRole.OWNER, UserRole.ADMIN),
  validateRequest(paginationQuerySchema),
  AdminController.getSecurityEvents
);

// All mutating governance controls are strictly OWNER-ONLY
router.patch(
  '/users/:id/role',
  requireOwner,
  validateRequest(updateUserRoleSchema),
  AdminController.updateUserRole
);
router.patch(
  '/users/:id/status',
  requireOwner,
  validateRequest(updateUserStatusSchema),
  AdminController.updateUserStatus
);
router.get('/providers', requireOwner, AdminController.listProviders);
router.post('/providers', requireOwner, validateRequest(createProviderSchema), AdminController.createProvider);
router.patch('/providers/:id', requireOwner, validateRequest(updateProviderSchema), AdminController.updateProvider);
router.post('/models', requireOwner, validateRequest(createModelSchema), AdminController.createModel);
router.get('/modules', requireOwner, AdminController.listModules);
router.patch('/modules/:key', requireOwner, validateRequest(toggleModuleSchema), AdminController.toggleModule);
router.patch(
  '/security-events/:id/resolve',
  requireOwner,
  validateRequest(resolveSecurityEventSchema),
  AdminController.resolveSecurityEvent
);

export default router;
