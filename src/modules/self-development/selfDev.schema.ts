import { z } from 'zod';

const safeRelativeTargetPathRegex = /^(?!\/)(?!.*\.\.)[a-zA-Z0-9._\-/]+$/;

export const inspectSelfCodeSchema = z.object({
  body: z
    .object({
      title: z.string().min(4, 'Proposal title must be at least 4 characters').max(200).trim(),
      rationale: z.string().min(10, 'Engineering rationale is required').max(4000),
      targetFiles: z
        .array(
          z
            .string()
            .min(1)
            .max(250)
            .regex(safeRelativeTargetPathRegex, 'Invalid or unsafe relative target file path')
        )
        .min(1, 'At least one target file must be specified')
        .max(15),
      proposedModifications: z
        .array(
          z.object({
            filePath: z
              .string()
              .min(1)
              .max(250)
              .regex(safeRelativeTargetPathRegex, 'Invalid or unsafe file path'),
            proposedContent: z.string().min(1).max(524288),
          })
        )
        .optional(),
      runSandboxVerification: z.boolean().optional().default(true),
    })
    .strict(),
});

export const proposalIdParamSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid self-development proposal ID'),
  }),
});

export const reviewProposalSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid self-development proposal ID'),
  }),
  body: z
    .object({
      reviewNotes: z.string().max(2000).optional(),
    })
    .strict(),
});

export const applyProposalSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid self-development proposal ID'),
  }),
  body: z
    .object({
      confirmOwnerExecution: z.literal(true, {
        errorMap: () => ({
          message: 'confirmOwnerExecution must be explicitly true to apply approved self-development changes.',
        }),
      }),
    })
    .strict(),
});
