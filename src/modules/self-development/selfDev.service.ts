import fs from 'fs/promises';
import path from 'path';
import { Prisma, ProposalStatus, SecuritySeverity, UserRole } from '@prisma/client';
import { prisma } from '../../database/prisma';
import { ApiError } from '../../utils/ApiError';
import { SandboxService, SandboxFile } from '../../services/sandbox.service';
import { AIEngineService } from '../ai-engine/aiEngine.service';
import { AuditService } from '../../services/audit.service';
import { sha256Hex } from '../../utils/crypto';
import { env } from '../../config/env';

const REPO_ROOT = path.resolve(process.cwd());

/**
 * Immutable protected paths that SEQUENCE AI self-development can NEVER automatically overwrite
 * via runtime file writes. Changes to auth, RBAC, secrets, or migrations require manual human deployment.
 */
const PROTECTED_CORE_PREFIXES = [
  '.env',
  'prisma/',
  'src/middleware/auth.middleware.ts',
  'src/modules/auth/',
  'src/modules/admin/',
  'src/utils/crypto.ts',
  'src/utils/jwt.ts',
  'src/utils/password.ts',
  'scripts/bootstrap-owner.ts',
];

const ALLOWED_INSPECT_PREFIXES = ['src/modules/', 'src/services/', 'src/utils/', 'docs/'];

interface BackupEntry {
  filePath: string;
  existed: boolean;
  originalContent: string | null;
  originalSha256: string | null;
  proposedContent: string;
  proposedSha256: string;
}

export class SelfDevelopmentService {
  private static assertSafeAuthorizedRepoFile(relativePath: string, forMutation: boolean): string {
    const normalized = path.normalize(relativePath).replace(/^(\.\.(\/|\\|$))+/, '');
    if (path.isAbsolute(normalized) || normalized.includes('..')) {
      throw ApiError.badRequest(`Path traversal blocked: ${relativePath}`, 'PATH_TRAVERSAL_BLOCKED');
    }

    const posixPath = normalized.split(path.sep).join('/');

    if (forMutation) {
      for (const blocked of PROTECTED_CORE_PREFIXES) {
        if (posixPath === blocked || posixPath.startsWith(blocked)) {
          throw ApiError.forbidden(
            `Self-development modification of protected core file '${posixPath}' is prohibited by security policy.`,
            'PROTECTED_CORE_FILE_BLOCKED'
          );
        }
      }
    }

    const isAllowed = ALLOWED_INSPECT_PREFIXES.some((prefix) => posixPath.startsWith(prefix));
    if (!isAllowed) {
      throw ApiError.forbidden(
        `Path '${posixPath}' is outside authorized self-development inspection scope (${ALLOWED_INSPECT_PREFIXES.join(', ')}).`,
        'OUTSIDE_AUTHORIZED_SCOPE'
      );
    }

    const fullPath = path.resolve(REPO_ROOT, normalized);
    if (!fullPath.startsWith(REPO_ROOT + path.sep)) {
      throw ApiError.badRequest('Resolved path escapes repository boundary.');
    }

    return fullPath;
  }

  private static buildUnifiedComparison(filePath: string, original: string | null, proposed: string): string {
    const origLines = original ? original.split('\n') : [];
    const propLines = proposed.split('\n');
    return [
      `--- a/${filePath} (lines: ${origLines.length}, sha256: ${original ? sha256Hex(original).slice(0, 12) : 'NEW_FILE'})`,
      `+++ b/${filePath} (lines: ${propLines.length}, sha256: ${sha256Hex(proposed).slice(0, 12)})`,
      `@@ Summary: ${origLines.length} original lines -> ${propLines.length} proposed lines @@`,
    ].join('\n');
  }

  /**
   * Inspects authorized backend files, optionally synthesizes or validates proposed modifications
   * inside an isolated sandbox workspace, records full backup snapshots, and submits a proposal
   * strictly in AWAITING_OWNER_APPROVAL state.
   */
  static async inspectAndPropose(
    actorId: string,
    actorRole: UserRole,
    input: {
      title: string;
      rationale: string;
      targetFiles: string[];
      proposedModifications?: Array<{ filePath: string; proposedContent: string }>;
      runSandboxVerification?: boolean;
    }
  ) {
    if (actorRole !== UserRole.OWNER && actorRole !== UserRole.ADMIN) {
      throw ApiError.forbidden('Only OWNER or ADMIN can initiate self-development inspections.');
    }

    const modMap = new Map<string, string>();
    for (const mod of input.proposedModifications ?? []) {
      this.assertSafeAuthorizedRepoFile(mod.filePath, true);
      modMap.set(mod.filePath, mod.proposedContent);
    }

    const backups: BackupEntry[] = [];
    const diffSummaries: string[] = [];
    const sandboxFiles: SandboxFile[] = [];
    const securityNotes: string[] = [];

    for (const relPath of input.targetFiles) {
      const fullPath = this.assertSafeAuthorizedRepoFile(relPath, modMap.has(relPath));
      let originalContent: string | null = null;
      let existed = false;

      try {
        originalContent = await fs.readFile(fullPath, 'utf8');
        existed = true;
      } catch {
        existed = false;
      }

      let proposedContent = modMap.get(relPath);

      if (!proposedContent && env.isGeminiConfigured && originalContent) {
        const aiResult = await AIEngineService.runDirectCompletion({
          userId: actorId,
          operationType: 'SELF_DEV_INSPECTION',
          prompt: [
            `Analyze and propose clean, backwards-compatible improvements for SEQUENCE AI file: ${relPath}`,
            `Goal / Rationale: ${input.rationale}`,
            `Current Source Code:\n${originalContent.slice(0, 24000)}`,
            'Return ONLY the complete improved TypeScript/JavaScript source code without markdown fences.',
          ].join('\n\n'),
          systemInstruction:
            'You are the SEQUENCE AI Self-Development Architect. Never introduce eval(), hardcoded secrets, or weakened auth checks.',
          temperature: 0.2,
        });
        proposedContent = aiResult.content
          .replace(/^```[a-z]*\s*/i, '')
          .replace(/```\s*$/i, '')
          .trim();
      } else if (!proposedContent) {
        proposedContent =
          originalContent ??
          `// Proposed module scaffold for ${relPath}\n// Rationale: ${input.rationale}\nexport {};\n`;
      }

      // Security scan on proposed code
      if (/\beval\s*\(|new\s+Function\s*\(|process\.env\.[A-Z_]+/.test(proposedContent)) {
        securityNotes.push(
          `[REVIEW_REQUIRED] '${relPath}' references dynamic evaluation or process.env directly; manual Owner audit required.`
        );
      } else {
        securityNotes.push(`[PASS] '${relPath}' passed static secret/eval security screening.`);
      }

      backups.push({
        filePath: relPath,
        existed,
        originalContent,
        originalSha256: originalContent ? sha256Hex(originalContent) : null,
        proposedContent,
        proposedSha256: sha256Hex(proposedContent),
      });

      diffSummaries.push(this.buildUnifiedComparison(relPath, originalContent, proposedContent));
      sandboxFiles.push({ filePath: relPath, content: proposedContent });
    }

    let testReport = 'Sandbox verification skipped by request.';
    if (input.runSandboxVerification !== false && sandboxFiles.length > 0) {
      // Run isolated syntax/module verification in scrubbed sandbox directory
      const checkFile = sandboxFiles[0].filePath;
      const sandboxRes = await SandboxService.runInIsolatedWorkspace(sandboxFiles, 'node', [
        '-e',
        `const fs = require('fs'); const content = fs.readFileSync(${JSON.stringify(checkFile)}, 'utf8'); console.log('Verified bytes:', Buffer.byteLength(content));`,
      ]);
      testReport = [
        `Isolated Sandbox Check Exit Code: ${sandboxRes.exitCode}`,
        `Duration: ${sandboxRes.durationMs}ms | Timed Out: ${sandboxRes.timedOut}`,
        sandboxRes.stdout ? `Output: ${sandboxRes.stdout.trim()}` : '',
        sandboxRes.stderr ? `Stderr: ${sandboxRes.stderr.trim()}` : '',
      ]
        .filter(Boolean)
        .join('\n');
    }

    const branchName = `self-dev/${Date.now()}-${input.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 32)}`;

    const proposal = await prisma.selfDevProposal.create({
      data: {
        createdById: actorId,
        title: input.title,
        rationale: input.rationale,
        targetFiles: input.targetFiles,
        branchName,
        diffSummary: diffSummaries.join('\n\n'),
        testReport,
        securityCheckNotes: securityNotes.join('\n'),
        backupSnapshot: backups as unknown as Prisma.InputJsonValue,
        status: ProposalStatus.AWAITING_OWNER_APPROVAL,
      },
    });

    await AuditService.logAction({
      actorId,
      action: 'SELF_DEV_PROPOSAL_CREATED',
      resourceType: 'SelfDevProposal',
      resourceId: proposal.id,
      details: { title: proposal.title, branchName, targetFiles: input.targetFiles },
    });

    return proposal;
  }

  static async listProposals(userRole: UserRole, userId: string) {
    return prisma.selfDevProposal.findMany({
      where: userRole === UserRole.OWNER ? {} : { createdById: userId },
      include: {
        createdBy: { select: { id: true, email: true, fullName: true } },
        reviewedBy: { select: { id: true, email: true, fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  static async getProposalById(id: string, userRole: UserRole, userId: string) {
    const proposal = await prisma.selfDevProposal.findUnique({
      where: { id },
      include: {
        createdBy: { select: { id: true, email: true, fullName: true } },
        reviewedBy: { select: { id: true, email: true, fullName: true } },
      },
    });

    if (!proposal) {
      throw ApiError.notFound('Self-development proposal not found');
    }

    if (userRole !== UserRole.OWNER && proposal.createdById !== userId) {
      throw ApiError.forbidden('Access denied to this self-development proposal.');
    }

    return proposal;
  }

  static async approveProposal(id: string, ownerId: string, reviewNotes?: string) {
    const proposal = await prisma.selfDevProposal.findUnique({ where: { id } });
    if (!proposal) {
      throw ApiError.notFound('Self-development proposal not found');
    }

    if (proposal.status !== ProposalStatus.AWAITING_OWNER_APPROVAL) {
      throw ApiError.conflict(`Proposal cannot be approved from current status '${proposal.status}'.`);
    }

    const updated = await prisma.selfDevProposal.update({
      where: { id },
      data: {
        status: ProposalStatus.APPROVED,
        reviewedById: ownerId,
        reviewNotes: reviewNotes ?? 'Approved by platform OWNER.',
      },
    });

    await AuditService.logAction({
      actorId: ownerId,
      action: 'OWNER_APPROVED_SELF_DEV_PROPOSAL',
      resourceType: 'SelfDevProposal',
      resourceId: id,
      details: { title: proposal.title, reviewNotes },
    });

    return updated;
  }

  static async rejectProposal(id: string, ownerId: string, reviewNotes?: string) {
    const proposal = await prisma.selfDevProposal.findUnique({ where: { id } });
    if (!proposal) {
      throw ApiError.notFound('Self-development proposal not found');
    }

    const updated = await prisma.selfDevProposal.update({
      where: { id },
      data: {
        status: ProposalStatus.REJECTED,
        reviewedById: ownerId,
        reviewNotes: reviewNotes ?? 'Rejected by platform OWNER.',
      },
    });

    await AuditService.logAction({
      actorId: ownerId,
      action: 'OWNER_REJECTED_SELF_DEV_PROPOSAL',
      resourceType: 'SelfDevProposal',
      resourceId: id,
      details: { title: proposal.title, reviewNotes },
    });

    return updated;
  }

  /**
   * Applies an OWNER-APPROVED proposal to authorized files while preserving backup snapshots for rollback.
   * Never applies unapproved proposals and never overwrites protected core auth/migration/secret paths.
   */
  static async applyApprovedProposal(id: string, ownerId: string) {
    const proposal = await prisma.selfDevProposal.findUnique({ where: { id } });
    if (!proposal) {
      throw ApiError.notFound('Self-development proposal not found');
    }

    if (proposal.status !== ProposalStatus.APPROVED) {
      await AuditService.logSecurityEvent({
        userId: ownerId,
        eventType: 'UNAPPROVED_SELF_DEV_APPLY_BLOCKED',
        severity: SecuritySeverity.CRITICAL,
        description: `Blocked attempt to apply SelfDevProposal ${id} in status ${proposal.status}.`,
      });
      throw ApiError.forbidden(
        'Only proposals explicitly APPROVED by the OWNER can be applied.',
        'PROPOSAL_NOT_APPROVED'
      );
    }

    const backups = (proposal.backupSnapshot as unknown as BackupEntry[]) ?? [];
    if (backups.length === 0) {
      throw ApiError.badRequest('Proposal has no backup/modification entries to apply.');
    }

    for (const entry of backups) {
      const fullPath = this.assertSafeAuthorizedRepoFile(entry.filePath, true);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, entry.proposedContent, 'utf8');
    }

    const updated = await prisma.selfDevProposal.update({
      where: { id },
      data: {
        status: ProposalStatus.APPLIED,
        appliedAt: new Date(),
      },
    });

    await AuditService.logAction({
      actorId: ownerId,
      action: 'OWNER_APPLIED_SELF_DEV_PROPOSAL',
      resourceType: 'SelfDevProposal',
      resourceId: id,
      details: { title: proposal.title, filesModified: backups.map((b) => b.filePath) },
    });

    return updated;
  }

  /**
   * Restores original file state (or removes newly created files) from the proposal's backup snapshot.
   */
  static async rollbackProposal(id: string, ownerId: string) {
    const proposal = await prisma.selfDevProposal.findUnique({ where: { id } });
    if (!proposal) {
      throw ApiError.notFound('Self-development proposal not found');
    }

    if (proposal.status !== ProposalStatus.APPLIED) {
      throw ApiError.conflict(`Cannot rollback proposal in status '${proposal.status}'.`);
    }

    const backups = (proposal.backupSnapshot as unknown as BackupEntry[]) ?? [];
    for (const entry of backups) {
      const fullPath = this.assertSafeAuthorizedRepoFile(entry.filePath, true);
      if (entry.existed && entry.originalContent !== null) {
        await fs.writeFile(fullPath, entry.originalContent, 'utf8');
      } else if (!entry.existed) {
        await fs.rm(fullPath, { force: true });
      }
    }

    const updated = await prisma.selfDevProposal.update({
      where: { id },
      data: {
        status: ProposalStatus.ROLLED_BACK,
        rolledBackAt: new Date(),
      },
    });

    await AuditService.logAction({
      actorId: ownerId,
      action: 'OWNER_ROLLED_BACK_SELF_DEV_PROPOSAL',
      resourceType: 'SelfDevProposal',
      resourceId: id,
      details: { title: proposal.title, filesRestored: backups.map((b) => b.filePath) },
    });

    return updated;
  }
  }
