import { Request, Response, NextFunction } from 'express';
import { AIEngineService } from './aiEngine.service';

export class AIEngineController {
  static async listModels(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const models = await AIEngineService.listAvailableModels();
      res.status(200).json({ success: true, data: models });
    } catch (error) {
      next(error);
    }
  }

  static async createConversation(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const conversation = await AIEngineService.createConversation(req.user!.id, req.body);
      res.status(201).json({ success: true, data: conversation });
    } catch (error) {
      next(error);
    }
  }

  static async listConversations(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const conversations = await AIEngineService.listConversations(req.user!.id);
      res.status(200).json({ success: true, data: conversations });
    } catch (error) {
      next(error);
    }
  }

  static async getConversation(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const conversation = await AIEngineService.getConversationWithMessages(req.user!.id, req.params.id);
      res.status(200).json({ success: true, data: conversation });
    } catch (error) {
      next(error);
    }
  }

  static async deleteConversation(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await AIEngineService.deleteConversation(req.user!.id, req.params.id);
      res.status(200).json({ success: true, message: 'Conversation deleted' });
    } catch (error) {
      next(error);
    }
  }

  static async sendMessage(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await AIEngineService.sendMessage(req.user!.id, req.params.id, req.body);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async streamMessage(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();

      for await (const event of AIEngineService.streamMessage(req.user!.id, req.params.id, req.body)) {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      }

      res.write('data: [DONE]\n\n');
      res.end();
    } catch (error) {
      if (!res.headersSent) {
        next(error);
      } else {
        const message = error instanceof Error ? error.message : 'Stream interrupted';
        res.write(`data: ${JSON.stringify({ type: 'error', message })}\n\n`);
        res.end();
      }
    }
  }
  }
