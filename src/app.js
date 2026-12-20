// Express application: middleware, API routes and pages.
// Request-response cycle:
//   helmet -> cors -> express.json -> cookieParser -> requestLogger -> loadUser
//   -> requireJson (API) -> route -> controller -> service -> database
//   -> JSON response, or errorHandler on any thrown error.
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import { ROOT, config } from './config.js';
import apiRoutes from './routes/index.js';
import { requestLogger } from './middleware/requestLogger.js';
import { loadUser, requirePageLogin } from './middleware/auth.js';
import { requireJson } from './middleware/validate.js';
import { errorHandler, pageNotFound } from './middleware/errorHandler.js';

const PUBLIC_DIR = path.join(ROOT, 'public');
const page = (file) => (_req, res) => res.sendFile(path.join(PUBLIC_DIR, file));

export function createApp() {
  const app = express();
  app.set('trust proxy', 1); // Render and similar hosts sit behind one proxy
  app.disable('x-powered-by');

  // ---- Third-party middleware ----
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'https://tile.openstreetmap.org', 'https://*.tile.openstreetmap.org'],
          connectSrc: ["'self'"],
          fontSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: config.isProduction ? [] : null,
        },
      },
      hsts: config.isProduction,
      // OpenStreetMap's tile servers reject requests with no Referer (403 "Access blocked"),
      // and helmet's default is no-referrer. Send only our origin to other sites.
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }),
  );
  // The pages are served by this same server, so CORS is only opened for origins listed in CORS_ORIGINS.
  app.use('/api', cors({ origin: config.corsOrigins.length ? config.corsOrigins : false, credentials: true }));

  // ---- Built-in middleware ----
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  // ---- Custom middleware ----
  app.use(requestLogger);
  app.use(loadUser);

  // ---- REST API ----
  app.use('/api', requireJson, apiRoutes);

  // ---- Pages (HTML). Data is always loaded from the API after the page opens. ----
  app.get('/', (req, res) => res.redirect(req.user ? '/dashboard' : '/login'));
  app.get('/login', (req, res, next) => (req.user ? res.redirect('/dashboard') : next()), page('login.html'));
  app.get('/register', page('register.html'));
  app.get('/architecture', page('architecture.html'));
  app.get('/compare', page('compare.html'));
  app.get('/dashboard', requirePageLogin(), page('dashboard.html'));
  app.get('/incidents', requirePageLogin(), page('incidents.html'));
  app.get('/incidents/new', requirePageLogin(), page('incident-form.html'));
  app.get('/incidents/:id/edit', requirePageLogin(), page('incident-form.html'));
  app.get('/incidents/:id', requirePageLogin(), page('incident.html'));
  app.get('/patrols', requirePageLogin(), page('patrols.html'));
  app.get('/patrols/:id', requirePageLogin(), page('patrol.html'));
  app.get('/reports', requirePageLogin(), page('reports.html'));
  app.get('/map', requirePageLogin(), page('map.html'));
  app.get('/users', requirePageLogin('captain'), page('users.html'));
  app.get('/audit', requirePageLogin('captain'), page('audit.html'));
  app.get('/account', requirePageLogin(), page('account.html'));
  app.get('/people', requirePageLogin('secretary', 'captain'), page('people.html'));
  app.get('/residents', requirePageLogin(), page('residents.html'));
  app.get('/residents/:id', requirePageLogin('secretary', 'captain'), page('resident.html'));
  app.get('/emails', requirePageLogin('secretary', 'captain'), page('emails.html'));
  app.get('/privacy', page('privacy.html'));

  // ---- Static files ----
  app.use('/vendor/leaflet', express.static(path.join(ROOT, 'node_modules', 'leaflet', 'dist'), { maxAge: '7d' }));
  app.use('/vendor/chart.js', express.static(path.join(ROOT, 'node_modules', 'chart.js', 'dist'), { maxAge: '7d' }));
  app.use('/vendor/fonts', express.static(path.join(ROOT, 'node_modules', '@fontsource-variable', 'public-sans'), { maxAge: '30d' }));
  // maxAge 0: the browser asks again on every load (a quick 304 when unchanged), so a new
  // deploy shows at once instead of after an hour of cached scripts.
  app.use(express.static(PUBLIC_DIR, { index: false, maxAge: 0 }));

  // ---- Not found + error handling (must be last) ----
  app.use(pageNotFound);
  app.use(errorHandler);
  return app;
}
