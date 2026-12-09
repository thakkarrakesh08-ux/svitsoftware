import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { authentication } from './middleware/auth.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { api } from './routes/api.js';

export function createApp(config) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  if (config.corsOrigins.length) {
    app.use(cors({
      origin: config.corsOrigins,
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
      allowedHeaders: ['Authorization', 'Content-Type', 'X-EduTrack-Role-Id'],
    }));
  }
  app.use(express.json({ limit: '1mb' }));
  app.get('/', (_req, res) => res.json({ message: 'EduTrack API is running.' }));
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.use('/api', authentication({ url: config.supabaseUrl, anonKey: config.supabaseAnonKey }), api);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
