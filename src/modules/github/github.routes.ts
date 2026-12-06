import { Router } from 'express';
import { UserRole } from '@prisma/client';
import { GitHubController } from './github.controller';
import { authenticate, requireMinRole, requireModuleEnabled } from '../../middleware/auth.middleware';
import { validateRequest } from '../../middleware/validate.middleware';
import {
  connectGitHubTokenSchema,
  oauthCallbackQuerySchema,
  connectionIdParamSchema,
  syncRepositoriesSchema,
  repoIdParamSchema,
  repoContentsQuerySchema,
  createBranchSchema,
  commitFileChangeSchema,
  createPullRequestSchema,
} from './github.schema';

const router = Router();

router.use(authenticate, requireModuleEnabled('github'), requireMinRole(UserRole.APPROVED_USER));

router.get('/oauth/url', GitHubController.getOAuthUrl);
router.get('/oauth/callback', validateRequest(oauthCallbackQuerySchema), GitHubController.oauthCallback);
router.post('/connect/token', validateRequest(connectGitHubTokenSchema), GitHubController.connectToken);
router.get('/connections', GitHubController.listConnections);
router.delete('/connections/:id', validateRequest(connectionIdParamSchema), GitHubController.disconnect);

router.post('/repos/sync', validateRequest(syncRepositoriesSchema), GitHubController.syncRepos);
router.get('/connections/:id/repos', validateRequest(connectionIdParamSchema), GitHubController.listRepos);
router.get('/repos/:repoId/branches', validateRequest(repoIdParamSchema), GitHubController.listBranches);
router.get('/repos/:repoId/commits', validateRequest(repoIdParamSchema), GitHubController.listCommits);
router.get('/repos/:repoId/contents', validateRequest(repoContentsQuerySchema), GitHubController.getContents);

router.post('/repos/:repoId/branches', validateRequest(createBranchSchema), GitHubController.createBranch);
router.post('/repos/:repoId/commits', validateRequest(commitFileChangeSchema), GitHubController.commitFile);
router.post('/repos/:repoId/pulls', validateRequest(createPullRequestSchema), GitHubController.createPullRequest);

export default router;
