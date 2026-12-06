import fs from 'fs/promises';
import path from 'path';
import { spawn } from 'child_process';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../config/env';
import { ApiError } from '../utils/ApiError';
import { logger } from '../utils/logger';

export interface SandboxFile {
  filePath: string;
  content: string;
}

export interface SandboxExecutionResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number;
}

const MAX_WORKSPACE_FILES = 100;
const MAX_SINGLE_FILE_BYTES = 512 * 1024; // 512 KB
const MAX_OUTPUT_BYTES = 64 * 1024; // 64 KB
const EXECUTION_TIMEOUT_MS = 10_000; // 10 seconds hard limit

const ALLOWED_COMMANDS = new Set(['node', 'npm', 'npx', 'tsc', 'python3', 'pytest']);

/**
 * Isolated Workspace & Execution Manager.
 * Guarantees:
 * 1. Strict path traversal prevention inside ephemeral UUID directories.
 * 2. Environment variable scrubbing (never passes DATABASE_URL, JWT secrets, or API keys).
 * 3. Command allow-listing (blocks arbitrary shell invocations).
 * 4. Hard timeout & output truncation limits.
 * 5. Guaranteed ephemeral directory cleanup after execution.
 */
export class SandboxService {
  private static resolveSafePath(workspaceDir: string, relativeFilePath: string): string {
    const normalized = path.normalize(relativeFilePath).replace(/^(\.\.(\/|\\|$))+/, '');
    if (path.isAbsolute(normalized) || normalized.includes('..')) {
      throw ApiError.badRequest(`Unsafe file path detected: ${relativeFilePath}`, 'PATH_TRAVERSAL_BLOCKED');
    }
    const resolved = path.resolve(workspaceDir, normalized);
    if (!resolved.startsWith(path.resolve(workspaceDir) + path.sep)) {
      throw ApiError.badRequest(`Path escapes sandbox boundary: ${relativeFilePath}`, 'PATH_TRAVERSAL_BLOCKED');
    }
    return resolved;
  }

  /**
   * Provisions an ephemeral isolated directory populated with project files,
   * runs an allow-listed verification command, and destroys the workspace afterward.
   */
  static async runInIsolatedWorkspace(
    files: SandboxFile[],
    command: string,
    args: string[]
  ): Promise<SandboxExecutionResult> {
    if (!ALLOWED_COMMANDS.has(command)) {
      throw ApiError.forbidden(
        `Command '${command}' is not permitted in the isolated sandbox.`,
        'SANDBOX_COMMAND_BLOCKED'
      );
    }

    if (files.length > MAX_WORKSPACE_FILES) {
      throw ApiError.badRequest(`Workspace exceeds maximum limit of ${MAX_WORKSPACE_FILES} files.`);
    }

    // Block shell metacharacters in arguments
    for (const arg of args) {
      if (/[;&|`$<>]/.test(arg)) {
        throw ApiError.badRequest(`Disallowed characters in command argument: ${arg}`, 'UNSAFE_ARGUMENT');
      }
    }

    const workspaceId = uuidv4();
    const workspaceDir = path.join(env.SANDBOX_ROOT_DIR, workspaceId);
    const startTime = Date.now();

    try {
      await fs.mkdir(workspaceDir, { recursive: true, mode: 0o700 });

      for (const file of files) {
        if (Buffer.byteLength(file.content, 'utf8') > MAX_SINGLE_FILE_BYTES) {
          throw ApiError.badRequest(`File '${file.filePath}' exceeds 512KB sandbox limit.`);
        }
        const targetPath = this.resolveSafePath(workspaceDir, file.filePath);
        await fs.mkdir(path.dirname(targetPath), { recursive: true, mode: 0o700 });
        await fs.writeFile(targetPath, file.content, { encoding: 'utf8', mode: 0o600 });
      }

      return await this.spawnRestrictedProcess(workspaceDir, command, args, startTime);
    } finally {
      await fs.rm(workspaceDir, { recursive: true, force: true }).catch((err) => {
        logger.warn({ err, workspaceDir }, 'Failed to clean up ephemeral sandbox workspace');
      });
    }
  }

  private static spawnRestrictedProcess(
    cwd: string,
    command: string,
    args: string[],
    startTime: number
  ): Promise<SandboxExecutionResult> {
    return new Promise((resolve) => {
      // Strictly scrubbed environment: zero secrets leaked to child process
      const scrubbedEnv: NodeJS.ProcessEnv = {
        PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
        NODE_ENV: 'test',
        HOME: cwd,
        TMPDIR: cwd,
      };

      let stdout = '';
      let stderr = '';
      let timedOut = false;

      const child = spawn(command, args, {
        cwd,
        env: scrubbedEnv,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, EXECUTION_TIMEOUT_MS);

      child.stdout.on('data', (chunk: Buffer) => {
        if (stdout.length < MAX_OUTPUT_BYTES) {
          stdout += chunk.toString('utf8').slice(0, MAX_OUTPUT_BYTES - stdout.length);
        }
      });

      child.stderr.on('data', (chunk: Buffer) => {
        if (stderr.length < MAX_OUTPUT_BYTES) {
          stderr += chunk.toString('utf8').slice(0, MAX_OUTPUT_BYTES - stderr.length);
        }
      });

      child.on('error', (err) => {
        clearTimeout(timer);
        resolve({
          exitCode: 127,
          stdout,
          stderr: stderr || err.message,
          timedOut,
          durationMs: Date.now() - startTime,
        });
      });

      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({
          exitCode: code ?? (timedOut ? 137 : 1),
          stdout,
          stderr,
          timedOut,
          durationMs: Date.now() - startTime,
        });
      });
    });
  }
        }
