import crypto from 'crypto';
import { SubscriptionStatus, UserRole } from '@prisma/client';
import { prisma } from '../../database/prisma';
import { ApiError } from '../../utils/ApiError';
import { AuditService } from '../../services/audit.service';
import { assertSafeExternalUrl } from '../../utils/ssrf';
import { env } from '../../config/env';

export class SubscriptionsService {
  static async listPlans() {
    const plans = await prisma.subscriptionPlan.findMany({
      where: { isActive: true },
      orderBy: { monthlyPriceUsd: 'asc' },
    });

    return {
      paymentIntegrationOperational: env.isStripeConfigured,
      provider: 'STRIPE',
      plans,
    };
  }

  static async createPlan(
    actorId: string,
    actorRole: UserRole,
    input: {
      code: string;
      name: string;
      description: string;
      monthlyPriceUsd: number;
      monthlyAiCredits: number;
      maxProjects: number;
      allowSelfDev: boolean;
      stripePriceId?: string;
    }
  ) {
    if (actorRole !== UserRole.OWNER) {
      throw ApiError.forbidden('Only the platform OWNER can create subscription plans.');
    }

    const plan = await prisma.subscriptionPlan.create({
      data: {
        code: input.code,
        name: input.name,
        description: input.description,
        monthlyPriceUsd: input.monthlyPriceUsd,
        monthlyAiCredits: input.monthlyAiCredits,
        maxProjects: input.maxProjects,
        allowSelfDev: input.allowSelfDev,
        stripePriceId: input.stripePriceId ?? null,
      },
    });

    await AuditService.logAction({
      actorId,
      action: 'OWNER_CREATED_SUBSCRIPTION_PLAN',
      resourceType: 'SubscriptionPlan',
      resourceId: plan.id,
      details: { code: plan.code, monthlyPriceUsd: plan.monthlyPriceUsd },
    });

    return plan;
  }

  static async getMySubscriptionAndBilling(userId: string) {
    const [subscription, payments, recentUsage] = await Promise.all([
      prisma.userSubscription.findUnique({
        where: { userId },
        include: { plan: true },
      }),
      prisma.paymentRecord.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
      prisma.aIUsageRecord.aggregate({
        where: { userId },
        _sum: { totalTokens: true, estimatedCostUsd: true },
        _count: { id: true },
      }),
    ]);

    return {
      billingOperational: env.isStripeConfigured,
      subscription: subscription ?? {
        status: SubscriptionStatus.UNCONFIGURED,
        note: 'No active subscription record assigned to user.',
      },
      usageSummary: {
        totalAiRequests: recentUsage._count.id,
        totalTokensConsumed: recentUsage._sum.totalTokens ?? 0,
        estimatedProviderCostUsd: Number((recentUsage._sum.estimatedCostUsd ?? 0).toFixed(6)),
      },
      paymentHistory: payments,
    };
  }

  /**
   * Initiates a checkout session for paid plans.
   * Refuses to fake payment success if STRIPE_SECRET_KEY is not configured.
   */
  static async initiateCheckout(
    userId: string,
    input: { planCode: string; successUrl: string; cancelUrl: string }
  ) {
    assertSafeExternalUrl(input.successUrl);
    assertSafeExternalUrl(input.cancelUrl);

    const plan = await prisma.subscriptionPlan.findUnique({ where: { code: input.planCode } });
    if (!plan || !plan.isActive) {
      throw ApiError.notFound(`Subscription plan '${input.planCode}' not found.`);
    }

    // Free plan can be activated directly without external payment gateway
    if (plan.monthlyPriceUsd === 0) {
      const nextMonth = new Date();
      nextMonth.setMonth(nextMonth.getMonth() + 1);

      const sub = await prisma.userSubscription.upsert({
        where: { userId },
        update: {
          planId: plan.id,
          status: SubscriptionStatus.ACTIVE,
          remainingAiCredits: plan.monthlyAiCredits,
          currentPeriodStart: new Date(),
          currentPeriodEnd: nextMonth,
        },
        create: {
          userId,
          planId: plan.id,
          status: SubscriptionStatus.ACTIVE,
          remainingAiCredits: plan.monthlyAiCredits,
          currentPeriodEnd: nextMonth,
        },
        include: { plan: true },
      });

      return {
        mode: 'FREE_PLAN_ACTIVATED',
        subscription: sub,
      };
    }

    // Paid plan strictly requires configured Stripe credentials
    if (!env.isStripeConfigured) {
      throw ApiError.serviceUnavailable(
        'Paid subscription checkout is not operational yet: STRIPE_SECRET_KEY is not configured on the backend.',
        'PAYMENT_PROVIDER_UNCONFIGURED'
      );
    }

    if (!plan.stripePriceId) {
      throw ApiError.badRequest(
        `Plan '${plan.code}' does not have a stripePriceId configured yet.`,
        'STRIPE_PRICE_ID_MISSING'
      );
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw ApiError.notFound('User not found');
    }

    const formBody = new URLSearchParams({
      mode: 'subscription',
      'line_items[0][price]': plan.stripePriceId,
      'line_items[0][quantity]': '1',
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      customer_email: user.email,
      client_reference_id: user.id,
      'metadata[userId]': user.id,
      'metadata[planCode]': plan.code,
    });

    const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formBody.toString(),
    });

    const stripeData = (await stripeRes.json()) as {
      id?: string;
      url?: string;
      error?: { message?: string };
    };

    if (!stripeRes.ok || !stripeData.url) {
      throw ApiError.serviceUnavailable(
        stripeData.error?.message || 'Stripe checkout session creation failed.',
        'STRIPE_CHECKOUT_ERROR'
      );
    }

    await AuditService.logAction({
      actorId: userId,
      action: 'SUBSCRIPTION_CHECKOUT_INITIATED',
      resourceType: 'SubscriptionPlan',
      resourceId: plan.id,
      details: { planCode: plan.code, stripeSessionId: stripeData.id },
    });

    return {
      mode: 'STRIPE_CHECKOUT',
      checkoutSessionId: stripeData.id,
      checkoutUrl: stripeData.url,
    };
  }

  static async cancelSubscription(userId: string, reason?: string) {
    const existing = await prisma.userSubscription.findUnique({
      where: { userId },
      include: { plan: true },
    });

    if (!existing) {
      throw ApiError.notFound('No active subscription found for this account.');
    }

    const updated = await prisma.userSubscription.update({
      where: { userId },
      data: { status: SubscriptionStatus.CANCELLED },
      include: { plan: true },
    });

    await AuditService.logAction({
      actorId: userId,
      action: 'USER_CANCELLED_SUBSCRIPTION',
      resourceType: 'UserSubscription',
      resourceId: existing.id,
      details: { planCode: existing.plan.code, reason },
    });

    return updated;
  }

  /**
   * Verifies Stripe HMAC-SHA256 webhook signatures and processes payment events idempotently.
   */
  static async handleStripeWebhook(rawBody: Buffer, signatureHeader: string | undefined) {
    if (!env.isStripeConfigured || !env.STRIPE_WEBHOOK_SECRET) {
      throw ApiError.serviceUnavailable(
        'Stripe webhook endpoint is unconfigured (missing STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET).',
        'WEBHOOK_UNCONFIGURED'
      );
    }

    if (!signatureHeader) {
      throw ApiError.badRequest('Missing Stripe-Signature header', 'MISSING_WEBHOOK_SIGNATURE');
    }

    // Parse t=timestamp,v1=signature
    const parts = signatureHeader.split(',').reduce<Record<string, string>>((acc, item) => {
      const [k, v] = item.split('=');
      if (k && v) acc[k.trim()] = v.trim();
      return acc;
    }, {});

    const timestamp = parts['t'];
    const v1Signature = parts['v1'];
    if (!timestamp || !v1Signature) {
      throw ApiError.badRequest('Malformed Stripe-Signature header', 'INVALID_WEBHOOK_SIGNATURE');
    }

    // Prevent replay attacks older than 5 minutes
    const toleranceSeconds = 300;
    const ageSeconds = Math.floor(Date.now() / 1000) - Number(timestamp);
    if (Number.isNaN(ageSeconds) || Math.abs(ageSeconds) > toleranceSeconds) {
      throw ApiError.unauthorized('Webhook timestamp outside tolerance window', 'WEBHOOK_TIMESTAMP_EXPIRED');
    }

    const signedPayload = `${timestamp}.${rawBody.toString('utf8')}`;
    const expectedSig = crypto
      .createHmac('sha256', env.STRIPE_WEBHOOK_SECRET)
      .update(signedPayload, 'utf8')
      .digest('hex');

    const sigBuf = Buffer.from(v1Signature, 'hex');
    const expBuf = Buffer.from(expectedSig, 'hex');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      throw ApiError.unauthorized('Invalid Stripe webhook signature', 'INVALID_WEBHOOK_SIGNATURE');
    }

    const event = JSON.parse(rawBody.toString('utf8')) as {
      id: string;
      type: string;
      data: {
        object: {
          id: string;
          amount_total?: number;
          currency?: string;
          client_reference_id?: string;
          subscription?: string;
          metadata?: { userId?: string; planCode?: string };
        };
      };
    };

    if (event.type === 'checkout.session.completed') {
      const sessionObj = event.data.object;
      const userId = sessionObj.metadata?.userId || sessionObj.client_reference_id;
      const planCode = sessionObj.metadata?.planCode;

      if (userId && planCode) {
        // Idempotency check using providerPaymentId
        const existingPayment = await prisma.paymentRecord.findUnique({
          where: { providerPaymentId: sessionObj.id },
        });

        if (existingPayment) {
          return { received: true, duplicateIgnored: true };
        }

        const plan = await prisma.subscriptionPlan.findUnique({ where: { code: planCode } });
        if (plan) {
          const nextMonth = new Date();
          nextMonth.setMonth(nextMonth.getMonth() + 1);

          await prisma.$transaction([
            prisma.paymentRecord.create({
              data: {
                userId,
                amountUsd: (sessionObj.amount_total ?? 0) / 100,
                currency: (sessionObj.currency || 'usd').toUpperCase(),
                provider: 'STRIPE',
                providerPaymentId: sessionObj.id,
                status: 'SUCCEEDED',
                metadata: { stripeEventId: event.id, planCode },
              },
            }),
            prisma.userSubscription.upsert({
              where: { userId },
              update: {
                planId: plan.id,
                status: SubscriptionStatus.ACTIVE,
                remainingAiCredits: plan.monthlyAiCredits,
                currentPeriodStart: new Date(),
                currentPeriodEnd: nextMonth,
                externalSubId: sessionObj.subscription ?? null,
              },
              create: {
                userId,
                planId: plan.id,
                status: SubscriptionStatus.ACTIVE,
                remainingAiCredits: plan.monthlyAiCredits,
                currentPeriodEnd: nextMonth,
                externalSubId: sessionObj.subscription ?? null,
              },
            }),
          ]);
        }
      }
    }

    return { received: true };
  }

  static async getAdminBillingOverview() {
    const [subscriptions, recentPayments, revenueAgg] = await Promise.all([
      prisma.userSubscription.groupBy({
        by: ['status'],
        _count: { id: true },
      }),
      prisma.paymentRecord.findMany({
        include: { user: { select: { id: true, email: true, fullName: true } } },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      prisma.paymentRecord.aggregate({
        where: { status: 'SUCCEEDED' },
        _sum: { amountUsd: true },
        _count: { id: true },
      }),
    ]);

    return {
      stripeConfigured: env.isStripeConfigured,
      subscriptionsByStatus: subscriptions,
      totalConfirmedRevenueUsd: Number((revenueAgg._sum.amountUsd ?? 0).toFixed(2)),
      confirmedTransactionCount: revenueAgg._count.id,
      recentPayments,
    };
  }
        }
