import { Prisma, UserRole } from '@prisma/client';
import { prisma } from '../../database/prisma';
import { ApiError } from '../../utils/ApiError';
import { assertSafeExternalUrl } from '../../utils/ssrf';
import { AuditService } from '../../services/audit.service';

const SEQUENCE_AI_CORE_STACK = ['Node.js', 'TypeScript', 'PostgreSQL', 'Prisma', 'REST', 'Docker'];

export class TechDiscoveryService {
  static async listEntries(filters: {
    category?: string;
    search?: string;
    commercialOnly?: boolean;
    apiAvailable?: boolean;
  }) {
    const where: Prisma.TechCatalogEntryWhereInput = {
      ...(filters.category ? { category: { equals: filters.category, mode: 'insensitive' } } : {}),
      ...(filters.commercialOnly ? { commercialUseAllowed: true } : {}),
      ...(filters.apiAvailable !== undefined ? { apiAvailable: filters.apiAvailable } : {}),
      ...(filters.search
        ? {
            OR: [
              { name: { contains: filters.search, mode: 'insensitive' } },
              { description: { contains: filters.search, mode: 'insensitive' } },
              { license: { contains: filters.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const entries = await prisma.techCatalogEntry.findMany({
      where,
      orderBy: [{ lastVerifiedAt: 'desc' }, { name: 'asc' }],
    });

    return entries.map((entry) => ({
      ...entry,
      verificationStatus:
        entry.commercialUseAllowed === null ? 'UNVERIFIED_LICENSE_TERMS' : 'VERIFIED_METADATA',
      sequenceAiCompatible: entry.compatibility.some((c) =>
        SEQUENCE_AI_CORE_STACK.some((core) => core.toLowerCase() === c.toLowerCase())
      ),
    }));
  }

  static async getEntryById(id: string) {
    const entry = await prisma.techCatalogEntry.findUnique({ where: { id } });
    if (!entry) {
      throw ApiError.notFound('Technology catalog entry not found');
    }
    return {
      ...entry,
      verificationStatus:
        entry.commercialUseAllowed === null ? 'UNVERIFIED_LICENSE_TERMS' : 'VERIFIED_METADATA',
      sequenceAiCompatible: entry.compatibility.some((c) =>
        SEQUENCE_AI_CORE_STACK.some((core) => core.toLowerCase() === c.toLowerCase())
      ),
    };
  }

  static async createEntry(
    actorId: string,
    actorRole: UserRole,
    input: {
      name: string;
      category: string;
      description: string;
      officialWebsite: string;
      sourceRepository?: string;
      license: string;
      commercialUseAllowed: boolean | null;
      licenseNotes?: string;
      apiAvailable: boolean;
      pricingSummary: string;
      hardwareRequirements?: string;
      compatibility?: string[];
      securityConsiderations?: string;
      integrationNotes?: string;
    }
  ) {
    if (actorRole !== UserRole.OWNER && actorRole !== UserRole.ADMIN) {
      throw ApiError.forbidden('Only OWNER or ADMIN can add entries to the verified technology catalog.');
    }

    assertSafeExternalUrl(input.officialWebsite);
    if (input.sourceRepository) {
      assertSafeExternalUrl(input.sourceRepository);
    }

    const entry = await prisma.techCatalogEntry.create({
      data: {
        name: input.name,
        category: input.category.toUpperCase(),
        description: input.description,
        officialWebsite: input.officialWebsite,
        sourceRepository: input.sourceRepository ?? null,
        license: input.license,
        commercialUseAllowed: input.commercialUseAllowed,
        licenseNotes:
          input.licenseNotes ??
          (input.commercialUseAllowed === null
            ? 'Commercial-use terms require manual legal/license verification before adoption.'
            : null),
        apiAvailable: input.apiAvailable,
        pricingSummary: input.pricingSummary,
        hardwareRequirements: input.hardwareRequirements ?? null,
        compatibility: input.compatibility ?? [],
        securityConsiderations: input.securityConsiderations ?? null,
        integrationNotes: input.integrationNotes ?? null,
        lastVerifiedAt: new Date(),
      },
    });

    await AuditService.logAction({
      actorId,
      action: 'TECH_CATALOG_ENTRY_CREATED',
      resourceType: 'TechCatalogEntry',
      resourceId: entry.id,
      details: { name: entry.name, license: entry.license, commercialUseAllowed: entry.commercialUseAllowed },
    });

    return entry;
  }

  static async updateEntry(
    actorId: string,
    actorRole: UserRole,
    id: string,
    data: Record<string, unknown>
  ) {
    if (actorRole !== UserRole.OWNER && actorRole !== UserRole.ADMIN) {
      throw ApiError.forbidden('Only OWNER or ADMIN can update technology catalog entries.');
    }

    const existing = await prisma.techCatalogEntry.findUnique({ where: { id } });
    if (!existing) {
      throw ApiError.notFound('Technology catalog entry not found');
    }

    if (typeof data.officialWebsite === 'string') {
      assertSafeExternalUrl(data.officialWebsite);
    }
    if (typeof data.sourceRepository === 'string') {
      assertSafeExternalUrl(data.sourceRepository);
    }

    const updated = await prisma.techCatalogEntry.update({
      where: { id },
      data: {
        ...data,
        ...(typeof data.category === 'string' ? { category: data.category.toUpperCase() } : {}),
        lastVerifiedAt: new Date(),
      },
    });

    await AuditService.logAction({
      actorId,
      action: 'TECH_CATALOG_ENTRY_UPDATED',
      resourceType: 'TechCatalogEntry',
      resourceId: id,
      details: { name: updated.name },
    });

    return updated;
  }

  /**
   * Performs a live SSRF-safe HTTP HEAD/GET reachability check on the official website
   * and updates lastVerifiedAt without installing or executing any external code.
   */
  static async verifyOfficialSourceReachability(actorId: string, actorRole: UserRole, id: string) {
    if (actorRole !== UserRole.OWNER && actorRole !== UserRole.ADMIN) {
      throw ApiError.forbidden('Only OWNER or ADMIN can trigger source verification.');
    }

    const entry = await prisma.techCatalogEntry.findUnique({ where: { id } });
    if (!entry) {
      throw ApiError.notFound('Technology catalog entry not found');
    }

    const safeUrl = assertSafeExternalUrl(entry.officialWebsite);

    let reachable = false;
    let httpStatus = 0;
    let checkMessage = '';

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(safeUrl.toString(), {
        method: 'HEAD',
        signal: controller.signal,
        headers: { 'User-Agent': 'SEQUENCE-AI-TechVerifier/1.0' },
      });
      clearTimeout(timer);
      httpStatus = res.status;
      reachable = res.ok || res.status === 405;
      checkMessage = reachable
        ? `Official source responded with HTTP ${res.status}.`
        : `Official source returned HTTP ${res.status}.`;
    } catch (err) {
      checkMessage = err instanceof Error ? err.message : 'Network verification failed';
    }

    if (reachable) {
      await prisma.techCatalogEntry.update({
        where: { id },
        data: { lastVerifiedAt: new Date() },
      });
    }

    await AuditService.logAction({
      actorId,
      action: 'TECH_CATALOG_SOURCE_VERIFIED',
      resourceType: 'TechCatalogEntry',
      resourceId: id,
      details: { officialWebsite: entry.officialWebsite, reachable, httpStatus },
    });

    return {
      id: entry.id,
      name: entry.name,
      officialWebsite: entry.officialWebsite,
      reachable,
      httpStatus,
      message: checkMessage,
      verifiedAt: new Date().toISOString(),
    };
  }

  static async compareEntries(ids: string[]) {
    const entries = await prisma.techCatalogEntry.findMany({
      where: { id: { in: ids } },
    });

    if (entries.length < 2) {
      throw ApiError.badRequest('At least two valid technology catalog entries are required for comparison.');
    }

    return {
      comparedCount: entries.length,
      items: entries.map((e) => ({
        id: e.id,
        name: e.name,
        category: e.category,
        license: e.license,
        commercialUseAllowed: e.commercialUseAllowed,
        apiAvailable: e.apiAvailable,
        pricingSummary: e.pricingSummary,
        hardwareRequirements: e.hardwareRequirements,
        compatibility: e.compatibility,
        securityConsiderations: e.securityConsiderations,
        lastVerifiedAt: e.lastVerifiedAt,
      })),
    };
  }
    }
