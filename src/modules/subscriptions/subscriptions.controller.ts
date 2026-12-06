import { Request, Response, NextFunction } from 'express';
import { SubscriptionsService } from './subscriptions.service';
import { ApiError } from '../../utils/ApiError';

export class SubscriptionsController {
  static async listPlans(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await SubscriptionsService.listPlans();
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async createPlan(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const plan = await SubscriptionsService.createPlan(req.user!.id, req.user!.role, req.body);
      res.status(201).json({ success: true, data: plan });
    } catch (error) {
      next(error);
    }
  }

  static async getMe(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await SubscriptionsService.getMySubscriptionAndBilling(req.user!.id);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async checkout(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await SubscriptionsService.initiateCheckout(req.user!.id, req.body);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async cancel(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const updated = await SubscriptionsService.cancelSubscription(req.user!.id, req.body?.reason);
      res.status(200).json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }

  static async webhook(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!Buffer.isBuffer(req.body)) {
        throw ApiError.badRequest('Webhook route requires raw Buffer payload.', 'RAW_BODY_REQUIRED');
      }
      const result = await SubscriptionsService.handleStripeWebhook(
        req.body,
        req.headers['stripe-signature'] as string | undefined
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  static async adminOverview(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const overview = await SubscriptionsService.getAdminBillingOverview();
      res.status(200).json({ success: true, data: overview });
    } catch (error) {
      next(error);
    }
  }
}
