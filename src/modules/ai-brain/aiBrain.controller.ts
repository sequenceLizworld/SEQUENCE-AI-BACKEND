import { Request, Response, NextFunction } from 'express';
import { AIBrainService } from './aiBrain.service';

export class AIBrainController {
  static async createPlan(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const plan = await AIBrainService.createPlan(req.user!.id, req.user!.role, req.body);
      res.status(201).json({ success: true, data: plan });
    } catch (error) {
      next(error);
    }
  }

  static async listPlans(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const plans = await AIBrainService.listPlans(req.user!.id);
      res.status(200).json({ success: true, data: plans });
    } catch (error) {
      next(error);
    }
  }

  static async getPlan(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const plan = await AIBrainService.getPlanById(req.user!.id, req.user!.role, req.params.id);
      res.status(200).json({ success: true, data: plan });
    } catch (error) {
      next(error);
    }
  }

  static async executePlan(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const plan = await AIBrainService.executePlan(req.user!.id, req.user!.role, req.params.id);
      res.status(200).json({ success: true, data: plan });
    } catch (error) {
      next(error);
    }
  }

  static async reviewTask(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const task = await AIBrainService.reviewTaskApproval(
        req.user!.id,
        req.user!.role,
        req.params.taskId,
        req.body.approved,
        req.body.notes
      );
      res.status(200).json({ success: true, data: task });
    } catch (error) {
      next(error);
    }
  }
  }
