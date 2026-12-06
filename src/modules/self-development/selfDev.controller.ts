import { Request, Response, NextFunction } from 'express';
import { SelfDevelopmentService } from './selfDev.service';

export class SelfDevelopmentController {
  static async inspect(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const proposal = await SelfDevelopmentService.inspectAndPropose(
        req.user!.id,
        req.user!.role,
        req.body
      );
      res.status(201).json({ success: true, data: proposal });
    } catch (error) {
      next(error);
    }
  }

  static async listProposals(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const proposals = await SelfDevelopmentService.listProposals(req.user!.role, req.user!.id);
      res.status(200).json({ success: true, data: proposals });
    } catch (error) {
      next(error);
    }
  }

  static async getProposal(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const proposal = await SelfDevelopmentService.getProposalById(
        req.params.id,
        req.user!.role,
        req.user!.id
      );
      res.status(200).json({ success: true, data: proposal });
    } catch (error) {
      next(error);
    }
  }

  static async approve(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const updated = await SelfDevelopmentService.approveProposal(
        req.params.id,
        req.user!.id,
        req.body?.reviewNotes
      );
      res.status(200).json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }

  static async reject(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const updated = await SelfDevelopmentService.rejectProposal(
        req.params.id,
        req.user!.id,
        req.body?.reviewNotes
      );
      res.status(200).json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }

  static async apply(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const updated = await SelfDevelopmentService.applyApprovedProposal(req.params.id, req.user!.id);
      res.status(200).json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }

  static async rollback(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const updated = await SelfDevelopmentService.rollbackProposal(req.params.id, req.user!.id);
      res.status(200).json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }
}
