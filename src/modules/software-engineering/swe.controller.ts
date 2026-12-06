import { Request, Response, NextFunction } from 'express';
import { SoftwareEngineeringService } from './swe.service';

export class SoftwareEngineeringController {
  static async analyze(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const report = await SoftwareEngineeringService.analyzeProject(
        req.params.projectId,
        req.user!.id,
        req.user!.role
      );
      res.status(200).json({ success: true, data: report });
    } catch (error) {
      next(error);
    }
  }

  static async proposeChanges(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const proposal = await SoftwareEngineeringService.proposeCodeChange(
        req.params.projectId,
        req.user!.id,
        req.user!.role,
        req.body
      );
      res.status(201).json({ success: true, data: proposal });
    } catch (error) {
      next(error);
    }
  }

  static async reviewChange(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const updated = await SoftwareEngineeringService.reviewCodeChange(
        req.params.projectId,
        req.params.changeId,
        req.user!.id,
        req.user!.role,
        req.body.approved
      );
      res.status(200).json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }

  static async runTests(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await SoftwareEngineeringService.runIsolatedTests(
        req.params.projectId,
        req.user!.id,
        req.user!.role,
        req.body
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async listChanges(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const changes = await SoftwareEngineeringService.listCodeChanges(
        req.params.projectId,
        req.user!.id,
        req.user!.role
      );
      res.status(200).json({ success: true, data: changes });
    } catch (error) {
      next(error);
    }
  }

  static async listTestResults(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const results = await SoftwareEngineeringService.listTestResults(
        req.params.projectId,
        req.user!.id,
        req.user!.role
      );
      res.status(200).json({ success: true, data: results });
    } catch (error) {
      next(error);
    }
  }
        }
