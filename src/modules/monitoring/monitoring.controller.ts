import { Request, Response, NextFunction } from 'express';
import { MonitoringService } from './monitoring.service';
import { AuditService } from '../../services/audit.service';

export class MonitoringController {
  static health(_req: Request, res: Response): void {
    res.status(200).json(MonitoringService.getLivenessStatus());
  }

  static async ready(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const readiness = await MonitoringService.getReadinessStatus();
      res.status(readiness.ready ? 200 : 503).json(readiness);
    } catch (error) {
      next(error);
    }
  }

  static async metrics(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await MonitoringService.getCommandCentreMetrics();
      await AuditService.logAction({
        actorId: req.user!.id,
        action: 'VIEWED_COMMAND_CENTRE_METRICS',
        resourceType: 'SystemMonitoring',
        ipAddress: req.ip,
      });
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
}
