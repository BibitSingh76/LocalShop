import { Router } from 'express';
import { authRouter } from './authRoutes.js';
import { healthRouter } from './healthRoutes.js';

const apiRouter = Router();

apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);

export { apiRouter };
