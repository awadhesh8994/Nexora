import { env } from '../config/env.js';

export function notFoundHandler(_req, res) {
  res.status(404).json({ message: 'Route not found' });
}

export function errorHandler(err, _req, res, _next) {
  if (err.name === 'ZodError') {
    const issue = err.issues?.[0];
    const where = issue?.path?.length ? `${issue.path.join('.')}: ` : '';
    return res.status(400).json({ message: `${where}${issue?.message || 'Invalid input'}` });
  }
  if (err.name === 'CastError') return res.status(400).json({ message: 'Invalid id' });
  if (err.code === 11000) return res.status(409).json({ message: 'That already exists' });
  if (err.name === 'MulterError') return res.status(400).json({ message: err.message });
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ message: status >= 500 && env.isProd ? 'Something went wrong' : err.message });
}
