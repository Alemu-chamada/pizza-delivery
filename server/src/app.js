const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const mongoose = require('mongoose');
const authRoutes = require('./routes/auth.routes');
const pizzaOptionsRoutes = require('./routes/pizzaOptions.routes');
const orderRoutes = require('./routes/order.routes');
const adminRoutes = require('./routes/admin.routes');
const errorHandler = require('./middleware/errorHandler');
const { getClientOrigins } = require('./config/env');

const app = express();

// Trust first reverse proxy (Nginx, Render, Railway, AWS ALB, etc.) for accurate IP rate limiting
app.set('trust proxy', 1);

// Attach correlation Request ID for tracing across logs and responses
app.use((req, res, next) => {
  const reqId = req.headers['x-request-id'] || crypto.randomUUID();
  req.id = reqId;
  res.setHeader('X-Request-Id', reqId);
  next();
});

// Apply security headers with CSP allowing external Unsplash imagery and Google OAuth
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://accounts.google.com'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://images.unsplash.com'],
        connectSrc: ["'self'", 'https://api.chapa.co', 'https://api.chapa.global', 'https://accounts.google.com'],
        frameSrc: ["'self'", 'https://accounts.google.com', 'https://checkout.chapa.co', 'https://checkout.chapa.global'],
      },
    },
  }),
);

// Support single or comma-separated CLIENT_ORIGIN values
const allowedOrigins = getClientOrigins();
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} is not allowed by CORS`));
    },
    credentials: true,
  }),
);

// Parse JSON with payload cap and preserve rawBody for HMAC webhook verification
app.use(
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);
app.use(cookieParser());

// Structured JSON logging in production; concise dev logs locally
if (process.env.NODE_ENV === 'production') {
  morgan.token('req-id', (req) => req.id);
  app.use(
    morgan((tokens, req, res) => JSON.stringify({
      timestamp: new Date().toISOString(),
      requestId: tokens['req-id'](req, res),
      method: tokens.method(req, res),
      url: tokens.url(req, res),
      status: Number(tokens.status(req, res)),
      responseTimeMs: Number(tokens['response-time'](req, res)),
      ip: tokens['remote-addr'](req, res),
    })),
  );
} else if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}

// Baseline API rate limiter to prevent abuse on non-auth endpoints
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 300 : 2000,
  skip: () => process.env.NODE_ENV === 'test',
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many requests. Please slow down and try again shortly.',
    errors: [],
  },
});
app.use('/api', apiLimiter);

// Readiness / health-check endpoint verifying DB state
app.get('/health', (req, res) => {
  const { readyState } = mongoose.connection;
  const isDbConnected = readyState === 1;
  const statusCode = (process.env.NODE_ENV !== 'test' && !isDbConnected) ? 503 : 200;

  res.status(statusCode).json({
    status: isDbConnected ? 'ok' : 'degraded',
    message: isDbConnected ? 'Backend is healthy' : 'Database connection unavailable',
    database: isDbConnected ? 'connected' : 'disconnected',
    uptimeSeconds: Math.round(process.uptime()),
  });
});

// Prevent caching of authenticated API responses
app.use(['/api/auth', '/api/orders', '/api/admin'], (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  next();
});

// Mount API routes
app.use('/api/auth', authRoutes);
app.use('/api/pizza-options', pizzaOptionsRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/admin', adminRoutes);

// In production, serve frontend client build if present
const clientDistPath = path.resolve(__dirname, '../../client/dist');
if (process.env.NODE_ENV === 'production' && fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path === '/health') {
      return next();
    }
    return res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

// Centralized error handler (registered last)
app.use(errorHandler);

module.exports = app;
