import vm from 'vm';
import { ProposalStatus, UserRole } from '@prisma/client';
import { prisma } from '../../database/prisma';
import { ApiError } from '../../utils/ApiError';
import { ProjectsService } from '../projects/projects.service';
import { SandboxService } from '../../services/sandbox.service';
import { AIEngineService } from '../ai-engine/aiEngine.service';
import { AuditService } from '../../services/audit.service';
import { sha256Hex } from '../../utils/crypto';
import { env } from '../../config/env';

interface StaticFinding {
  filePath: string;
  severity: 'INFO' | 'WARNING' | 'HIGH' | 'CRITICAL';
  category: 'SYNTAX' | 'SECURITY' | 'DEPENDENCY' | 'ARCHITECTURE';
  message: string;
  line?: number;
}

const SECURITY_PATTERNS: Array<{ regex: RegExp; severity: 'HIGH' | 'CRITICAL'; message: string }> = [
  { regex: /\beval\s*\(/, severity: 'CRITICAL', message: 'Dynamic eval() usage detected (code injection risk).' },
  { regex: /new\s+Function\s*\(/, severity: 'HIGH', message: 'Dynamic Function() constructor detected.' },
  {
    regex: /child_process.*exec\s*\(/,
    severity: 'HIGH',
    message: 'Unparameterized shell execution via child_process.exec detected.',
  },
  {
    regex: /(?:api[_-]?key|secret|password|token)\s*[:=]\s*['"`][A-Za-z0-9_\-]{16,}['"`]/i,
    severity: 'CRITICAL',
    message: 'Potential hardcoded credential or API secret detected in source code.',
  },
  {
    regex: /dangerouslySetInnerHTML/,
    severity: 'HIGH',
    message: 'React dangerouslySetInnerHTML usage requires strict HTML sanitization.',
  },
  {
    regex: /SELECT\s+.*\$\{.*\}\s+FROM/i,
    severity: 'CRITICAL',
    message: 'Potential SQL injection via string interpolation in SQL query.',
  },
];

export class SoftwareEngineeringService {
  /**
   * Performs multi-language static analysis across authorized project files:
   * - Syntax verification (JS/JSON structural checks)
   * - Dependency & import resolution inspection
   * - Security anti-pattern scanning
   * - Comprehensive engineering report generation
   */
  static async analyzeProject(projectId: string, userId: string, userRole: UserRole) {
    const project = await ProjectsService.assertProjectAccess(projectId, userId, userRole);
    const files = await prisma.projectFile.findMany({
      where: { projectId },
      orderBy: { filePath: 'asc' },
    });

    if (files.length === 0) {
      throw ApiError.badRequest('Project has no registered source files to analyze.', 'NO_PROJECT_FILES');
    }

    const findings: StaticFinding[] = [];
    const languageBreakdown: Record<string, number> = {};
    let totalLines = 0;

    // Inspect package.json dependencies if present
    const packageJsonFile = files.find((f) => f.filePath === 'package.json');
    let declaredDependencies: Set<string> | null = null;

    if (packageJsonFile) {
      try {
        const pkg = JSON.parse(packageJsonFile.content) as {
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        };
        declaredDependencies = new Set([
          ...Object.keys(pkg.dependencies ?? {}),
          ...Object.keys(pkg.devDependencies ?? {}),
        ]);

        for (const [dep, ver] of Object.entries(pkg.dependencies ?? {})) {
          if (ver === '*' || ver === 'latest') {
            findings.push({
              filePath: 'package.json',
              severity: 'WARNING',
              category: 'DEPENDENCY',
              message: `Unpinned dependency version '${dep}: ${ver}' can cause non-deterministic builds.`,
            });
          }
        }
      } catch (err) {
        findings.push({
          filePath: 'package.json',
          severity: 'CRITICAL',
          category: 'SYNTAX',
          message: `Invalid JSON syntax in package.json: ${err instanceof Error ? err.message : 'Parse error'}`,
        });
      }
    }

    for (const file of files) {
      const lang = file.language || 'plaintext';
      languageBreakdown[lang] = (languageBreakdown[lang] ?? 0) + 1;
      const lines = file.content.split('\n');
      totalLines += lines.length;

      // 1. Syntax check for JSON & pure JavaScript files using vm.Script (compilation only, zero execution)
      if (file.filePath.endsWith('.json')) {
        try {
          JSON.parse(file.content);
        } catch (e) {
          findings.push({
            filePath: file.filePath,
            severity: 'CRITICAL',
            category: 'SYNTAX',
            message: `JSON syntax error: ${e instanceof Error ? e.message : 'Invalid JSON'}`,
          });
        }
      } else if (file.filePath.endsWith('.js') || file.filePath.endsWith('.cjs')) {
        try {
          new vm.Script(file.content, { filename: file.filePath });
        } catch (e) {
          findings.push({
            filePath: file.filePath,
            severity: 'CRITICAL',
            category: 'SYNTAX',
            message: `JavaScript syntax error: ${e instanceof Error ? e.message : 'SyntaxError'}`,
          });
        }
      }

      // 2. Security pattern audit line-by-line
      lines.forEach((lineText, idx) => {
        for (const rule of SECURITY_PATTERNS) {
          if (rule.regex.test(lineText)) {
            findings.push({
              filePath: file.filePath,
              severity: rule.severity,
              category: 'SECURITY',
              line: idx + 1,
              message: rule.message,
            });
          }
        }

        // 3. Missing npm module check when package.json is present
        if (declaredDependencies && (lang === 'typescript' || lang === 'javascript')) {
          const importMatch = /(?:import\s+.*?\s+from\s+|require\s*\(\s*)['"]([^./][^'"]*)['"]/.exec(lineText);
          if (importMatch) {
            const rawPkg = importMatch[1];
            const pkgName = rawPkg.startsWith('@')
              ? rawPkg.split('/').slice(0, 2).join('/')
              : rawPkg.split('/')[0];
            const nodeBuiltins = new Set([
              'fs',
              'path',
              'crypto',
              'http',
              'https',
              'url',
              'util',
              'stream',
              'events',
              'os',
              'net',
              'vm',
              'child_process',
              'assert',
              'buffer',
            ]);
            if (!nodeBuiltins.has(pkgName) && !declaredDependencies.has(pkgName)) {
              findings.push({
                filePath: file.filePath,
                severity: 'WARNING',
                category: 'DEPENDENCY',
                line: idx + 1,
                message: `Imported package '${pkgName}' is not declared in package.json.`,
              });
            }
          }
        }
      });
    }

    const report = {
      projectId: project.id,
      projectName: project.name,
      analyzedAt: new Date().toISOString(),
      metrics: {
        fileCount: files.length,
        totalLines,
        languageBreakdown,
        criticalCount: findings.filter((f) => f.severity === 'CRITICAL').length,
        highCount: findings.filter((f) => f.severity === 'HIGH').length,
        warningCount: findings.filter((f) => f.severity === 'WARNING').length,
      },
      findings,
    };

    await AuditService.logAction({
      actorId: userId,
      action: 'SWE_PROJECT_ANALYZED',
      resourceType: 'Project',
      resourceId: projectId,
      details: report.metrics,
    });

    return report;
  }

  /**
   * Generates a proposed code change record awaiting review/approval before modifying project files.
   */
  static async proposeCodeChange(
    projectId: string,
    userId: string,
    userRole: UserRole,
    input: { filePath: string; instruction: string; proposedContent?: string }
  ) {
    await ProjectsService.assertProjectAccess(projectId, userId, userRole);

    const existingFile = await prisma.projectFile.findUnique({
      where: { projectId_filePath: { projectId, filePath: input.filePath } },
    });

    let generatedPatch = input.proposedContent ?? '';

    if (!generatedPatch && env.isGeminiConfigured) {
      const aiResponse = await AIEngineService.runDirectCompletion({
        userId,
        operationType: 'SWE_CODE_PROPOSAL',
        prompt: [
          `Target File: ${input.filePath}`,
          `Instruction: ${input.instruction}`,
          existingFile ? `Current File Content:\n${existingFile.content}` : 'File does not exist yet (new file).',
          'Provide a clear unified diff or complete updated file content with concise engineering rationale.',
        ].join('\n\n'),
        systemInstruction: 'You are a senior software engineer producing secure, clean code modifications.',
        temperature: 0.2,
      });
      generatedPatch = aiResponse.content;
    } else if (!generatedPatch) {
      generatedPatch = `--- a/${input.filePath}\n+++ b/${input.filePath}\n@@ Proposal @@\n// Instruction: ${input.instruction}\n// Configure GEMINI_API_KEY or supply proposedContent for automated patch synthesis.`;
    }

    const changeRecord = await prisma.codeChangeRecord.create({
      data: {
        projectId,
        filePath: input.filePath,
        changeType: existingFile ? 'MODIFY' : 'CREATE',
        diffPatch: generatedPatch,
        rationale: input.instruction,
        status: ProposalStatus.AWAITING_OWNER_APPROVAL,
      },
    });

    await AuditService.logAction({
      actorId: userId,
      action: 'SWE_CODE_CHANGE_PROPOSED',
      resourceType: 'CodeChangeRecord',
      resourceId: changeRecord.id,
      details: { projectId, filePath: input.filePath },
    });

    return changeRecord;
  }

  /**
   * Owner-only approval of a proposed code change.
   */
  static async reviewCodeChange(
    projectId: string,
    changeId: string,
    reviewerId: string,
    reviewerRole: UserRole,
    approved: boolean
  ) {
    if (reviewerRole !== UserRole.OWNER) {
      throw ApiError.forbidden('Only the platform OWNER can approve or reject proposed code changes.');
    }

    const change = await prisma.codeChangeRecord.findFirst({
      where: { id: changeId, projectId },
    });

    if (!change) {
      throw ApiError.notFound('Code change record not found');
    }

    const updated = await prisma.codeChangeRecord.update({
      where: { id: changeId },
      data: {
        status: approved ? ProposalStatus.APPROVED : ProposalStatus.REJECTED,
        approvedById: reviewerId,
        ...(approved ? { appliedAt: new Date() } : {}),
      },
    });

    await AuditService.logAction({
      actorId: reviewerId,
      action: approved ? 'OWNER_APPROVED_CODE_CHANGE' : 'OWNER_REJECTED_CODE_CHANGE',
      resourceType: 'CodeChangeRecord',
      resourceId: changeId,
      details: { projectId, filePath: change.filePath },
    });

    return updated;
  }

  /**
   * Executes project syntax/test verification inside an ephemeral, environment-scrubbed
   * isolated workspace via SandboxService (never executes on production source tree).
   */
  static async runIsolatedTests(
    projectId: string,
    userId: string,
    userRole: UserRole,
    input: { suiteName: string; runner: 'node-check' | 'python-syntax'; entryFile: string }
  ) {
    await ProjectsService.assertProjectAccess(projectId, userId, userRole);

    const files = await prisma.projectFile.findMany({
      where: { projectId },
      select: { filePath: true, content: true },
    });

    if (files.length === 0) {
      throw ApiError.badRequest('Project has no files to test in sandbox.');
    }

    const entryExists = files.some((f) => f.filePath === input.entryFile);
    if (!entryExists) {
      throw ApiError.badRequest(`Entry file '${input.entryFile}' does not exist in this project.`);
    }

    const command = input.runner === 'python-syntax' ? 'python3' : 'node';
    const args = input.runner === 'python-syntax' ? ['-m', 'py_compile', input.entryFile] : ['--check', input.entryFile];

    const execResult = await SandboxService.runInIsolatedWorkspace(files, command, args);
    const passed = execResult.exitCode === 0 && !execResult.timedOut;

    const outputLog = [
      `Command: ${command} ${args.join(' ')}`,
      `Exit Code: ${execResult.exitCode} | Timed Out: ${execResult.timedOut} | Duration: ${execResult.durationMs}ms`,
      execResult.stdout ? `STDOUT:\n${execResult.stdout}` : '',
      execResult.stderr ? `STDERR:\n${execResult.stderr}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const testRecord = await prisma.testResult.create({
      data: {
        projectId,
        suiteName: input.suiteName,
        passed,
        totalTests: 1,
        passedTests: passed ? 1 : 0,
        failedTests: passed ? 0 : 1,
        durationMs: execResult.durationMs,
        outputLog,
      },
    });

    await AuditService.logAction({
      actorId: userId,
      action: 'SWE_ISOLATED_TEST_EXECUTED',
      resourceType: 'TestResult',
      resourceId: testRecord.id,
      details: { projectId, runner: input.runner, passed, durationMs: execResult.durationMs },
    });

    return testRecord;
  }

  static async listCodeChanges(projectId: string, userId: string, userRole: UserRole) {
    await ProjectsService.assertProjectAccess(projectId, userId, userRole);
    return prisma.codeChangeRecord.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
    });
  }

  static async listTestResults(projectId: string, userId: string, userRole: UserRole) {
    await ProjectsService.assertProjectAccess(projectId, userId, userRole);
    return prisma.testResult.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
    });
  }
}
