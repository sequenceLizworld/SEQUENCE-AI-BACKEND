import { UserRole } from '@prisma/client';
import { prisma } from '../../database/prisma';
import { ApiError } from '../../utils/ApiError';
import { encryptSecret, decryptSecret } from '../../utils/crypto';
import { AuditService } from '../../services/audit.service';
import { env } from '../../config/env';

const GITHUB_API_BASE = 'https://api.github.com';
const PROTECTED_DEFAULT_BRANCHES = new Set(['main', 'master', 'production', 'prod']);

interface GitHubUserProfile {
  id: number;
  login: string;
}

interface GitHubRepoItem {
  id: number;
  full_name: string;
  default_branch: string;
  private: boolean;
  html_url: string;
  description: string | null;
  language: string | null;
}

export class GitHubService {
  /**
   * Executes an authenticated request to GitHub REST API v3 with strict error & rate-limit handling.
   */
  private static async githubRequest<T>(
    accessToken: string,
    endpoint: string,
    options: RequestInit = {}
  ): Promise<{ data: T; headers: Headers }> {
    const url = endpoint.startsWith('https://api.github.com/')
      ? endpoint
      : `${GITHUB_API_BASE}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

    const response = await fetch(url, {
      ...options,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${accessToken}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'SEQUENCE-AI-Backend/1.0',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
    });

    if (response.status === 401) {
      throw ApiError.unauthorized(
        'GitHub rejected the stored credentials (expired or revoked token).',
        'GITHUB_TOKEN_INVALID'
      );
    }

    if (response.status === 403) {
      const remaining = response.headers.get('x-ratelimit-remaining');
      if (remaining === '0') {
        throw ApiError.tooManyRequests(
          'GitHub API rate limit exceeded. Try again after rate limit reset.',
          'GITHUB_RATE_LIMITED'
        );
      }
      throw ApiError.forbidden(
        'GitHub token lacks required repository scope or permission for this action.',
        'GITHUB_INSUFFICIENT_SCOPE'
      );
    }

    if (response.status === 404) {
      throw ApiError.notFound('Requested GitHub resource or repository was not found.');
    }

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      throw ApiError.serviceUnavailable(
        `GitHub API error (${response.status}): ${errBody.slice(0, 300) || response.statusText}`,
        'GITHUB_API_ERROR'
      );
    }

    const data = (await response.json()) as T;
    return { data, headers: response.headers };
  }

  /**
   * Builds the GitHub OAuth authorization URL when GITHUB_CLIENT_ID is configured.
   */
  static getOAuthAuthorizationUrl(state: string) {
    if (!env.isGitHubOAuthConfigured) {
      throw ApiError.serviceUnavailable(
        'GitHub OAuth is not configured on the server. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET, or connect via POST /api/v1/github/connect/token.',
        'GITHUB_OAUTH_UNCONFIGURED'
      );
    }

    const params = new URLSearchParams({
      client_id: env.GITHUB_CLIENT_ID,
      redirect_uri: env.GITHUB_CALLBACK_URL,
      scope: 'repo read:user',
      state,
    });

    return {
      configured: true,
      authorizationUrl: `https://github.com/login/oauth/authorize?${params.toString()}`,
    };
  }

  /**
   * Exchanges an OAuth code for an access token and stores the connection encrypted at rest.
   */
  static async exchangeOAuthCode(userId: string, code: string) {
    if (!env.isGitHubOAuthConfigured) {
      throw ApiError.serviceUnavailable(
        'GitHub OAuth is not configured on the server (missing GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET).',
        'GITHUB_OAUTH_UNCONFIGURED'
      );
    }

    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: env.GITHUB_CALLBACK_URL,
      }),
    });

    const tokenPayload = (await tokenRes.json()) as {
      access_token?: string;
      scope?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !tokenPayload.access_token) {
      throw ApiError.badRequest(
        tokenPayload.error_description || 'Failed to exchange GitHub OAuth code for access token.',
        'GITHUB_OAUTH_EXCHANGE_FAILED'
      );
    }

    return this.connectWithToken(userId, tokenPayload.access_token);
  }

  /**
   * Validates a GitHub token against /user, captures granted scopes, encrypts token via AES-256-GCM,
   * and persists the GitHubConnection record without ever returning the raw or encrypted token.
   */
  static async connectWithToken(userId: string, rawAccessToken: string) {
    const { data: ghUser, headers } = await this.githubRequest<GitHubUserProfile>(rawAccessToken, '/user');

    const rawScopes = headers.get('x-oauth-scopes') || '';
    const scopes = rawScopes
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const encryptedToken = encryptSecret(rawAccessToken);

    const connection = await prisma.gitHubConnection.upsert({
      where: {
        userId_githubUserId: {
          userId,
          githubUserId: String(ghUser.id),
        },
      },
      update: {
        githubUsername: ghUser.login,
        encryptedToken,
        scopes,
        isActive: true,
      },
      create: {
        userId,
        githubUserId: String(ghUser.id),
        githubUsername: ghUser.login,
        encryptedToken,
        scopes,
        isActive: true,
      },
      select: {
        id: true,
        userId: true,
        githubUserId: true,
        githubUsername: true,
        scopes: true,
        isActive: true,
        lastSyncedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    await AuditService.logAction({
      actorId: userId,
      action: 'GITHUB_ACCOUNT_CONNECTED',
      resourceType: 'GitHubConnection',
      resourceId: connection.id,
      details: { githubUsername: ghUser.login, scopes },
    });

    return connection;
  }

  static async listConnections(userId: string, userRole: UserRole) {
    return prisma.gitHubConnection.findMany({
      where: userRole === UserRole.OWNER ? {} : { userId },
      select: {
        id: true,
        userId: true,
        githubUserId: true,
        githubUsername: true,
        scopes: true,
        isActive: true,
        lastSyncedAt: true,
        createdAt: true,
        _count: { select: { repositories: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  static async disconnectGitHub(connectionId: string, userId: string, userRole: UserRole) {
    const conn = await prisma.gitHubConnection.findUnique({ where: { id: connectionId } });
    if (!conn) {
      throw ApiError.notFound('GitHub connection not found');
    }
    if (conn.userId !== userId && userRole !== UserRole.OWNER) {
      throw ApiError.forbidden('You do not have permission to disconnect this GitHub account.');
    }

    await prisma.gitHubConnection.delete({ where: { id: connectionId } });

    await AuditService.logAction({
      actorId: userId,
      action: 'GITHUB_ACCOUNT_DISCONNECTED',
      resourceType: 'GitHubConnection',
      resourceId: connectionId,
      details: { githubUsername: conn.githubUsername },
    });
  }

  private static async getAuthorizedConnectionAndToken(
    connectionId: string,
    userId: string,
    userRole: UserRole
  ) {
    const connection = await prisma.gitHubConnection.findUnique({
      where: { id: connectionId },
    });

    if (!connection || !connection.isActive) {
      throw ApiError.notFound('Active GitHub connection not found');
    }

    if (connection.userId !== userId && userRole !== UserRole.OWNER) {
      throw ApiError.forbidden('You are not authorized to use this GitHub connection.');
    }

    const token = decryptSecret(connection.encryptedToken);
    return { connection, token };
  }

  private static async getAuthorizedRepoAndToken(repoId: string, userId: string, userRole: UserRole) {
    const repo = await prisma.repositoryRecord.findUnique({
      where: { id: repoId },
      include: { connection: true },
    });

    if (!repo || !repo.connection.isActive) {
      throw ApiError.notFound('Authorized repository record not found');
    }

    if (repo.connection.userId !== userId && userRole !== UserRole.OWNER) {
      throw ApiError.forbidden('You are not authorized to access this repository.');
    }

    const token = decryptSecret(repo.connection.encryptedToken);
    return { repo, token };
  }

  static async syncRepositories(
    connectionId: string,
    userId: string,
    userRole: UserRole,
    projectId?: string
  ) {
    const { connection, token } = await this.getAuthorizedConnectionAndToken(connectionId, userId, userRole);

    if (projectId) {
      const project = await prisma.project.findFirst({
        where: userRole === UserRole.OWNER ? { id: projectId } : { id: projectId, ownerId: userId },
      });
      if (!project) {
        throw ApiError.notFound('Target project not found or access denied');
      }
    }

    const { data: repos } = await this.githubRequest<GitHubRepoItem[]>(
      token,
      '/user/repos?per_page=100&sort=updated'
    );

    const syncedRecords = [];
    for (const r of repos) {
      const record = await prisma.repositoryRecord.upsert({
        where: {
          connectionId_githubRepoId: {
            connectionId: connection.id,
            githubRepoId: String(r.id),
          },
        },
        update: {
          fullName: r.full_name,
          defaultBranch: r.default_branch,
          isPrivate: r.private,
          htmlUrl: r.html_url,
          description: r.description,
          language: r.language,
          lastSyncedAt: new Date(),
          ...(projectId ? { projectId } : {}),
        },
        create: {
          connectionId: connection.id,
          projectId: projectId ?? null,
          githubRepoId: String(r.id),
          fullName: r.full_name,
          defaultBranch: r.default_branch,
          isPrivate: r.private,
          htmlUrl: r.html_url,
          description: r.description,
          language: r.language,
          lastSyncedAt: new Date(),
        },
      });
      syncedRecords.push(record);
    }

    await prisma.gitHubConnection.update({
      where: { id: connection.id },
      data: { lastSyncedAt: new Date() },
    });

    await AuditService.logAction({
      actorId: userId,
      action: 'GITHUB_REPOSITORIES_SYNCED',
      resourceType: 'GitHubConnection',
      resourceId: connection.id,
      details: { syncedCount: syncedRecords.length, projectId: projectId ?? null },
    });

    return syncedRecords;
  }

  static async listSyncedRepositories(connectionId: string, userId: string, userRole: UserRole) {
    await this.getAuthorizedConnectionAndToken(connectionId, userId, userRole);
    return prisma.repositoryRecord.findMany({
      where: { connectionId },
      orderBy: { updatedAt: 'desc' },
    });
  }

  static async listBranches(repoId: string, userId: string, userRole: UserRole) {
    const { repo, token } = await this.getAuthorizedRepoAndToken(repoId, userId, userRole);
    const { data } = await this.githubRequest<Array<{ name: string; protected: boolean; commit: { sha: string } }>>(
      token,
      `/repos/${repo.fullName}/branches?per_page=100`
    );
    return data;
  }

  static async listCommits(repoId: string, userId: string, userRole: UserRole) {
    const { repo, token } = await this.getAuthorizedRepoAndToken(repoId, userId, userRole);
    const { data } = await this.githubRequest<
      Array<{
        sha: string;
        html_url: string;
        commit: { message: string; author: { name: string; date: string } };
      }>
    >(token, `/repos/${repo.fullName}/commits?per_page=30`);
    return data;
  }

  static async getContents(repoId: string, userId: string, userRole: UserRole, filePath = '', ref?: string) {
    const { repo, token } = await this.getAuthorizedRepoAndToken(repoId, userId, userRole);
    const cleanPath = filePath.replace(/^\/+/, '');
    const query = ref ? `?ref=${encodeURIComponent(ref)}` : '';
    const { data } = await this.githubRequest<unknown>(
      token,
      `/repos/${repo.fullName}/contents/${cleanPath}${query}`
    );
    return data;
  }

  static async createBranch(
    repoId: string,
    userId: string,
    userRole: UserRole,
    input: { newBranchName: string; fromBranch?: string }
  ) {
    const { repo, token } = await this.getAuthorizedRepoAndToken(repoId, userId, userRole);
    const baseBranch = input.fromBranch || repo.defaultBranch;

    const { data: refData } = await this.githubRequest<{ object: { sha: string } }>(
      token,
      `/repos/${repo.fullName}/git/ref/heads/${encodeURIComponent(baseBranch)}`
    );

    const { data: createdRef } = await this.githubRequest<{ ref: string; object: { sha: string } }>(
      token,
      `/repos/${repo.fullName}/git/refs`,
      {
        method: 'POST',
        body: JSON.stringify({
          ref: `refs/heads/${input.newBranchName}`,
          sha: refData.object.sha,
        }),
      }
    );

    await AuditService.logAction({
      actorId: userId,
      action: 'GITHUB_BRANCH_CREATED',
      resourceType: 'RepositoryRecord',
      resourceId: repo.id,
      details: { fullName: repo.fullName, newBranchName: input.newBranchName, baseBranch },
    });

    return createdRef;
  }

  /**
   * Commits a file change to a branch.
   * Direct commits to protected production/default branches require OWNER role.
   */
  static async commitFileChange(
    repoId: string,
    userId: string,
    userRole: UserRole,
    input: {
      branch: string;
      filePath: string;
      content: string;
      commitMessage: string;
      sha?: string;
    }
  ) {
    const { repo, token } = await this.getAuthorizedRepoAndToken(repoId, userId, userRole);

    if (
      (input.branch === repo.defaultBranch || PROTECTED_DEFAULT_BRANCHES.has(input.branch.toLowerCase())) &&
      userRole !== UserRole.OWNER
    ) {
      throw ApiError.forbidden(
        `Direct commits to protected branch '${input.branch}' require OWNER approval. Commit to a feature branch and open a Pull Request instead.`,
        'PROTECTED_BRANCH_WRITE_BLOCKED'
      );
    }

    const encodedContent = Buffer.from(input.content, 'utf8').toString('base64');

    const { data: commitResult } = await this.githubRequest<unknown>(
      token,
      `/repos/${repo.fullName}/contents/${input.filePath}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          message: input.commitMessage,
          content: encodedContent,
          branch: input.branch,
          ...(input.sha ? { sha: input.sha } : {}),
        }),
      }
    );

    await AuditService.logAction({
      actorId: userId,
      action: 'GITHUB_FILE_COMMITTED',
      resourceType: 'RepositoryRecord',
      resourceId: repo.id,
      details: {
        fullName: repo.fullName,
        branch: input.branch,
        filePath: input.filePath,
        commitMessage: input.commitMessage,
      },
    });

    return commitResult;
  }

  static async createPullRequest(
    repoId: string,
    userId: string,
    userRole: UserRole,
    input: { title: string; body: string; head: string; base: string; draft: boolean }
  ) {
    const { repo, token } = await this.getAuthorizedRepoAndToken(repoId, userId, userRole);

    const { data: prData } = await this.githubRequest<{
      number: number;
      html_url: string;
      state: string;
      title: string;
    }>(token, `/repos/${repo.fullName}/pulls`, {
      method: 'POST',
      body: JSON.stringify({
        title: input.title,
        body: input.body,
        head: input.head,
        base: input.base,
        draft: input.draft,
      }),
    });

    await AuditService.logAction({
      actorId: userId,
      action: 'GITHUB_PULL_REQUEST_CREATED',
      resourceType: 'RepositoryRecord',
      resourceId: repo.id,
      details: {
        fullName: repo.fullName,
        prNumber: prData.number,
        head: input.head,
        base: input.base,
      },
    });

    return prData;
  }
  }
