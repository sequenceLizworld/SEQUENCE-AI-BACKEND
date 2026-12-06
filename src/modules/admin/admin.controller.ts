import { Request, Response, NextFunction } from 'express';
import { AdminService } from './admin.service';

function getCtx(req: Request) {
  return {
    actorId: req.user!.id,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  };
}

export class AdminController {
  static async getSystemStatus(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const status = await AdminService.getSystemStatus();
      res.status(200).json({ success: true, data: status });
    } catch (error) {
      next(error);
    }
  }

  static async listUsers(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await AdminService.listUsers(req.query as never);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async updateUserRole(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const updated = await AdminService.updateUserRole(req.params.id, req.body.role, getCtx(req));
      res.status(200).json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }

  static async updateUserStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const updated = await AdminService.updateUserStatus(
        req.params.id,
        req.body.status,
        req.body.reason,
        getCtx(req)
      );
      res.status(200).json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }

  static async listProviders(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const providers = await AdminService.listProviders();
      res.status(200).json({ success: true, data: providers });
    } catch (error) {
      next(error);
    }
  }

  static async createProvider(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const provider = await AdminService.createProvider(req.body, getCtx(req));
      res.status(201).json({ success: true, data: provider });
    } catch (error) {
      next(error);
    }
  }

  static async updateProvider(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const provider = await AdminService.updateProvider(req.params.id, req.body, getCtx(req));
      res.status(200).json({ success: true, data: provider });
    } catch (error) {
      next(error);
    }
  }

  static async createModel(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const model = await AdminService.createModelConfig(req.body, getCtx(req));
      res.status(201).json({ success: true, data: model });
    } catch (error) {
      next(error);
    }
  }

  static async listModules(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const modules = await AdminService.listModules();
      res.status(200).json({ success: true, data: modules });
    } catch (error) {
      next(error);
    }
  }

  static async toggleModule(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const updated = await AdminService.toggleModule(
        req.params.key,
        req.body.isEnabled,
        req.body.config,
        getCtx(req)
      );
      res.status(200).json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }

  static async getUsage(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const page = Number(req.query.page) || 1;
      const limit = Number(req.query.limit) || 30;
      const usage = await AdminService.getUsageAnalytics(page, limit);
      res.status(200).json({ success: true, data: usage });
    } catch (error) {
      next(error);
    }
  }

  static async getAuditLogs(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const page = Number(req.query.page) || 1;
      const limit = Number(req.query.limit) || 30;
      const logs = await AdminService.getAuditLogs(page, limit);
      res.status(200).json({ success: true, data: logs });
    } catch (error) {
      next(error);
    }
  }

  static async getSecurityEvents(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const page = Number(req.query.page) || 1;
      const limit = Number(req.query.limit) || 30;
      const events = await AdminService.getSecurityEvents(page, limit);
      res.status(200).json({ success: true, data: events });
    } catch (error) {
      next(error);
    }
  }

  static async resolveSecurityEvent(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const updated = await AdminService.resolveSecurityEvent(req.params.id, getCtx(req));
      res.status(200).json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }
  }
