import { Router } from 'express';
import {
  registerSchema,
  loginSchema,
  refreshSchema,
  changePasswordSchema,
} from './auth.schema';
import {
  registerUser,
  loginUser,
  refreshUserSession,
  logoutSession,
  logoutAllSessions,
  getCurrentUserProfile,
  changeUserPassword,
} from './auth.service';
import { requireAuth } from '../../middleware/requireAuth';
import { claimOwnerSchema } from './ownerBootstrap.schema';
import {
  claimFirstPlatformOwner,
  getOwnerBootstrapStatus,
} from './ownerBootstrap.service';

export const authRouter = Router();

authRouter.get('/bootstrap-status', async (_req, res, next) => {
  try {
    const status = await getOwnerBootstrapStatus();
    res.json({ success: true, data: status });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/claim-owner', async (req, res, next) => {
  try {
    const parsed = claimOwnerSchema.parse(req.body);
    const owner = await claimFirstPlatformOwner(parsed, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    res.status(201).json({ success: true, data: { user: owner } });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/register', async (req, res, next) => {
  try {
    const parsed = registerSchema.parse(req.body);
    const user = await registerUser(parsed, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    res.status(201).json({ success: true, data: user });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', async (req, res, next) => {
  try {
    const parsed = loginSchema.parse(req.body);
    const session = await loginUser(parsed, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    res.json({ success: true, data: session });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/refresh', async (req, res, next) => {
  try {
    const parsed = refreshSchema.parse(req.body);
    const session = await refreshUserSession(parsed.refreshToken, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    res.json({ success: true, data: session });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', requireAuth, async (req, res, next) => {
  try {
    await logoutSession(req.user!.id, req.body?.refreshToken);
    res.json({ success: true, data: { loggedOut: true } });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout-all', requireAuth, async (req, res, next) => {
  try {
    const result = await logoutAllSessions(req.user!.id);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const profile = await getCurrentUserProfile(req.user!.id);
    res.json({ success: true, data: profile });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/change-password', requireAuth, async (req, res, next) => {
  try {
    const parsed = changePasswordSchema.parse(req.body);
    const result = await changeUserPassword(req.user!.id, parsed);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});
