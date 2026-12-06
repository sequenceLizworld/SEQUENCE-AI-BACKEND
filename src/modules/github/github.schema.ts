import { z } from 'zod';

const safeRepoFilePathRegex = /^(?!\/)(?!.*\.\.)[a-zA-Z0-9._\-/]+$/;

export const connectGitHubTokenSchema = z.object({
  body: z
    .object({
      accessToken: z.string().min(10, 'GitHub personal access or installation token is required').max(500),
    })
    .strict(),
});

export const oauthCallbackQuerySchema = z.object({
  query: z.object({
    code: z.string().min(4, 'OAuth authorization code is required'),
    state: z.string().min(8).optional(),
  }),
});

export const connectionIdParamSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid GitHub connection ID'),
  }),
});

export const syncRepositoriesSchema = z.object({
  body: z
    .object({
      connectionId: z.string().uuid('Invalid GitHub connection ID'),
      projectId: z.string().uuid('Invalid project ID').optional(),
    })
    .strict(),
});

export const repoIdParamSchema = z.object({
  params: z.object({
    repoId: z.string().uuid('Invalid repository record ID'),
  }),
});

export const repoContentsQuerySchema = z.object({
  params: z.object({
    repoId: z.string().uuid('Invalid repository record ID'),
  }),
  query: z.object({
    path: z.string().max(300).optional().default(''),
    ref: z.string().max(120).optional(),
  }),
});

export const createBranchSchema = z.object({
  params: z.object({
    repoId: z.string().uuid('Invalid repository record ID'),
  }),
  body: z
    .object({
      newBranchName: z
        .string()
        .min(2)
        .max(120)
        .regex(/^[a-zA-Z0-9._\-/]+$/, 'Invalid Git branch name'),
      fromBranch: z.string().min(1).max(120).optional(),
    })
    .strict(),
});

export const commitFileChangeSchema = z.object({
  params: z.object({
    repoId: z.string().uuid('Invalid repository record ID'),
  }),
  body: z
    .object({
      branch: z.string().min(1).max(120),
      filePath: z
        .string()
        .min(1)
        .max(300)
        .regex(safeRepoFilePathRegex, 'Invalid or unsafe repository file path'),
      content: z.string().max(524288, 'File content exceeds 512KB limit'),
      commitMessage: z.string().min(3).max(500),
      sha: z.string().max(100).optional(),
    })
    .strict(),
});

export const createPullRequestSchema = z.object({
  params: z.object({
    repoId: z.string().uuid('Invalid repository record ID'),
  }),
  body: z
    .object({
      title: z.string().min(3).max(200),
      body: z.string().max(8000).optional().default(''),
      head: z.string().min(1).max(120),
      base: z.string().min(1).max(120).default('main'),
      draft: z.boolean().optional().default(true),
    })
    .strict(),
});
