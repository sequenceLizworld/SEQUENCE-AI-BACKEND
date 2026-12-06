import express, { Router } from 'express';
import { SubscriptionsController } from './subscriptions.controller';
import { authenticate, requireModuleEnabled, requireOwner } from '../../middleware/auth.middleware';
import { validateRequest } from '../../middleware/validate.middleware';
import {
  createCheckoutSchema,
  cancelSubscriptionSchema,
  createPlanAdminSchema,
} from './subscriptions.schema';

const router = Router();

// Publicly viewable subscription tiers
router.get('/plans', SubscriptionsController.listPlans);

// Stripe webhook receives raw payload for HMAC signature verification
router.post(
  '/webhook',
  express.raw({ type: 'application/json' }),
  SubscriptionsController.webhook
);

// Authenticated user subscription & billing routes
router.get('/me', authenticate, requireModuleEnabled('subscriptions'), SubscriptionsController.getMe);
router.post(
  '/checkout',
  authenticate,
  requireModuleEnabled('subscriptions'),
  validateRequest(createCheckoutSchema),
  SubscriptionsController.checkout
);
router.post(
  '/cancel',
  authenticate,
  requireModuleEnabled('subscriptions'),
  validateRequest(cancelSubscriptionSchema),
  SubscriptionsController.cancel
);

// Owner-only subscription governance & reporting
router.post(
  '/plans',
  authenticate,
  requireOwner,
  validateRequest(createPlanAdminSchema),
  SubscriptionsController.createPlan
);
router.get('/admin/overview', authenticate, requireOwner, SubscriptionsController.adminOverview);

export default router;
