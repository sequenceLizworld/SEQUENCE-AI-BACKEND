import { Request, Response, NextFunction } from 'express';
import { ProjectsService } from './projects.service';

export class ProjectsController {
  static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const project = await ProjectsService.createProject(req.user!.id, req.body);
      res.status(201).json({ success: true, data: project });
    } catch (error) {
      next(error);
    }
  }

  static async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const projects = await ProjectsService.listProjects(req.user!.id, req.user!.role);
      res.status(200).json({ success: true, data: projects });
    } catch (error) {
      next(error);
    }
  }

  static async getOne(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const project = await ProjectsService.getProjectDetails(req.params.id, req.user!.id, req.user!.role);
      res.status(200).json({ success: true, data: project });
    } catch (error) {
      next(error);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const updated = await ProjectsService.updateProject(
        req.params.id,
        req.user!.id,
        req.user!.role,
        req.body
      );
      res.status(200).json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }

  static async remove(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const force = req.query.force === 'true';
      await ProjectsService.deleteProject(req.params.id, req.user!.id, req.user!.role, force);
      res.status(200).json({ success: true, message: 'Project deleted successfully' });
    } catch (error) {
      next(error);
    }
  }

  static async upsertFile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const file = await ProjectsService.upsertProjectFile(
        req.params.id,
        req.user!.id,
        req.user!.role,
        req.body
      );
      res.status(200).json({ success: true, data: file });
    } catch (error) {
      next(error);
    }
  }

  static async listFiles(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const files = await ProjectsService.listProjectFiles(req.params.id, req.user!.id, req.user!.role);
      res.status(200).json({ success: true, data: files });
    } catch (error) {
      next(error);
    }
  }

  static async createTask(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const task = await ProjectsService.createDevelopmentTask(
        req.params.id,
        req.user!.id,
        req.user!.role,
        req.body
      );
      res.status(201).json({ success: true, data: task });
    } catch (error) {
      next(error);
    }
  }

  static async updateTask(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const updated = await ProjectsService.updateDevelopmentTask(
        req.params.id,
        req.params.taskId,
        req.user!.id,
        req.user!.role,
        req.body
      );
      res.status(200).json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }
  }
