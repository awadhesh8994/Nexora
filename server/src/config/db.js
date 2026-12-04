import mongoose from 'mongoose';
import { env } from './env.js';

export async function connectDb() {
  mongoose.set('strictQuery', true);
  await mongoose.connect(env.mongoUri, { maxPoolSize: env.mongoPoolSize, serverSelectionTimeoutMS: 10000 });
  console.log('[db] connected');
}
