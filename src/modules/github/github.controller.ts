import { Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { GitHubService } from './github.service';

export class GitHubController {
  static async getOAuthUrl(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = GitHubService.getOAuthAuthorizationUrl(uuidv4());
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async oauthCallback(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const connection = await GitHubService.exchangeOAuthCode(req.user!.id, String(req.query.code));
      res.status(201).json({ success: true, data: connection });
    } catch (error) {
      next(error);
    }
  }

  static async connectToken(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const connection = await GitHubService.connectWithToken(req.user!.id, req.body.accessToken);
      res.status(201).json({ success: true, data: connection });
    } catch (error) {
      next(error);
    }
  }

  static async listConnections(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const connections = await GitHubService.listConnections(req.user!.id, req.user!.role);
      res.status(200).json({ success: true, data: connections });
    } catch (error) {
      next(error);
    }
  }

  static async disconnect(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await GitHubService.disconnectGitHub(req.params.id, req.user!.id, req.user!.role);
      res.status(200).json({ success: true, message: 'GitHub connection removed' });
    } catch (error) {
      next(error);
    }
  }

  static async syncRepos(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const repos = await GitHubService.syncRepositories(
        req.body.connectionId,
        req.user!.id,
        req.user!.role,
        req.body.projectId
      );
      res.status(200).json({ success: true, data: repos });
    } catch (error) {
      next(error);
    }
  }

  static async listRepos(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const repos = await GitHubService.listSyncedRepositories(req.params.id, req.user!.id, req.user!.role);
      res.status(200).json({ success: true, data: repos });
    } catch (error) {
      next(error);
    }
  }

  static async listBranches(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const branches = await GitHubService.listBranches(req.params.repoId, req.user!.id, req.user!.role);
      res.status(200).json({ success: true, data: branches });
    } catch (error) {
      next(error);
    }
  }

  static async listCommits(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const commits = await GitHubService.listCommits(req.params.repoId, req.user!.id, req.user!.role);
      res.status(200).json({ success: true, data: commits });
    } catch (error) {
      next(error);
    }
  }

  static async getContents(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const contents = await GitHubService.getContents(
        req.params.repoId,
        req.user!.id,
        req.user!.role,
        String(req.query.path || ''),
        req.query.ref ? String(req.query.ref) : undefined
      );
      res.status(200).json({ success: true, data: contents });
    } catch (error) {
      next(error);
    }
  }

  static async createBranch(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const branch = await GitHubService.createBranch(
        req.params.repoId,
        req.user!.id,
        req.user!.role,
        req.body
      );
      res.status(201).json({ success: true, data: branch });
    } catch (error) {
      next(error);
    }
  }

  static async commitFile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await GitHubService.commitFileChange(
        req.params.repoId,
        req.user!.id,
        req.user!.role,
        req.body
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async createPullRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const pr = await GitHubService.createPullRequest(
        req.params.repoId,
        req.user!.id,
        req.user!.role,
        req.body
      );
      res.status(201).json({ success: true, data: pr });
    } catch (error) {
      next(error);
    }
  }
  }
