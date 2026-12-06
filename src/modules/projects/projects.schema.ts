import { z } from 'zod';
import { ProjectStatus, TaskStatus } from '@prisma/client';

const safeFilePathRegex = /^(?!\/)(?!.*\.\.)[a-zA-Z0-9._\-/]+$/;

export const createProjectSchema = z.object({
  body: z
    .object({
      name: z.string().min(2, 'Project name must be at least 2 characters').max(120).trim(),
      description: z.string().max(4000).optional(),
      techStack: z.array(z.string().min(1).max(50)).max(25).optional().default([]),
      repositoryUrl: z.string().url().max(500).optional(),
      defaultBranch: z.string().min(1).max(100).optional().default('main'),
      metadata: z.record(z.unknown()).optional(),
    })
    .strict(),
});

export const updateProjectSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid project ID'),
  }),
  body: z
    .object({
      name: z.string().min(2).max(120).trim().optional(),
      description: z.string().max(4000).nullable().optional(),
      techStack: z.array(z.string().min(1).max(50)).max(25).optional(),
      status: z.nativeEnum(ProjectStatus).optional(),
      repositoryUrl: z.string().url().max(500).nullable().optional(),
      defaultBranch: z.string().min(1).max(100).optional(),
      metadata: z.record(z.unknown()).optional(),
    })
    .strict(),
});

export const projectIdParamSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid project ID'),
  }),
});

export const upsertProjectFileSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid project ID'),
  }),
  body: z
    .object({
      filePath: z
        .string()
        .min(1)
        .max(300)
        .regex(safeFilePathRegex, 'Invalid or unsafe relative file path'),
      language: z.string().max(50).optional(),
      content: z.string().max(524288, 'File content exceeds 512KB limit'),
    })
    .strict(),
});

export const createDevelopmentTaskSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid project ID'),
  }),
  body: z
    .object({
      title: z.string().min(2).max(200).trim(),
      description: z.string().max(4000).optional(),
      assigneeId: z.string().uuid().optional(),
      priority: z.number().int().min(1).max(5).optional().default(3),
      dependsOnIds: z.array(z.string().uuid()).max(20).optional().default([]),
      dueDate: z.string().datetime().optional(),
    })
    .strict(),
});

export const updateDevelopmentTaskSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid project ID'),
    taskId: z.string().uuid('Invalid task ID'),
  }),
  body: z
    .object({
      title: z.string().min(2).max(200).trim().optional(),
      description: z.string().max(4000).nullable().optional(),
      assigneeId: z.string().uuid().nullable().optional(),
      status: z.nativeEnum(TaskStatus).optional(),
      priority: z.number().int().min(1).max(5).optional(),
      dependsOnIds: z.array(z.string().uuid()).max(20).optional(),
      progressPercent: z.number().int().min(0).max(100).optional(),
      dueDate: z.string().datetime().nullable().optional(),
    })
    .strict(),
});
