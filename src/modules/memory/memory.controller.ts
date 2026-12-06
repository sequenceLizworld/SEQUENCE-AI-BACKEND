import { Request, Response, NextFunction } from 'express';
import { MemoryService } from './memory.service';

export class MemoryController {
  static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const memory = await MemoryService.createMemory(req.user!.id, req.user!.role, req.body);
      res.status(201).json({ success: true, data: memory });
    } catch (error) {
      next(error);
    }
  }

  static async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await MemoryService.listMemories(req.user!.id, req.query as never);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async search(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const results = await MemoryService.searchMemories(req.user!.id, req.query as never);
      res.status(200).json({ success: true, data: results });
    } catch (error) {
      next(error);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const updated = await MemoryService.updateMemory(req.user!.id, req.user!.role, req.params.id, req.body);
      res.status(200).json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }

  static async remove(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await MemoryService.deleteMemory(req.user!.id, req.user!.role, req.params.id);
      res.status(200).json({ success: true, message: 'Memory record deleted' });
    } catch (error) {
      next(error);
    }
  }
}
