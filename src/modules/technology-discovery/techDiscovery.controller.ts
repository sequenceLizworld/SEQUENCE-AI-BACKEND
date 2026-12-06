import { Request, Response, NextFunction } from 'express';
import { TechDiscoveryService } from './techDiscovery.service';

export class TechDiscoveryController {
  static async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const entries = await TechDiscoveryService.listEntries(req.query as never);
      res.status(200).json({ success: true, data: entries });
    } catch (error) {
      next(error);
    }
  }

  static async getOne(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const entry = await TechDiscoveryService.getEntryById(req.params.id);
      res.status(200).json({ success: true, data: entry });
    } catch (error) {
      next(error);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const entry = await TechDiscoveryService.createEntry(req.user!.id, req.user!.role, req.body);
      res.status(201).json({ success: true, data: entry });
    } catch (error) {
      next(error);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const updated = await TechDiscoveryService.updateEntry(
        req.user!.id,
        req.user!.role,
        req.params.id,
        req.body
      );
      res.status(200).json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }

  static async verify(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await TechDiscoveryService.verifyOfficialSourceReachability(
        req.user!.id,
        req.user!.role,
        req.params.id
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async compare(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const comparison = await TechDiscoveryService.compareEntries(req.body.ids);
      res.status(200).json({ success: true, data: comparison });
    } catch (error) {
      next(error);
    }
  }
        }
