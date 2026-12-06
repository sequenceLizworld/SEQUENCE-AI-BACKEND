import { Router } from 'express';
import { MonitoringController } from './monitoring.controller';
import { authenticate, requireOwner } from '../../middleware/auth.middleware';

const router = Router();

// Minimal public probes for load balancers & container healthchecks
router.get('/health', MonitoringController.health);
router.get('/ready', MonitoringController.ready);

// Detailed command centre telemetry restricted strictly to authenticated OWNER
router.get('/metrics', authenticate, requireOwner, MonitoringController.metrics);

export default router;
