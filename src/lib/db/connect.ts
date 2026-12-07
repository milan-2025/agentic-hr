import "server-only";
import mongoose from "mongoose";
import { env } from "@/lib/env";

mongoose.set("strictQuery", true);

type Cache = { conn: typeof mongoose | null; promise: Promise<typeof mongoose> | null };

// Cache on globalThis so hot reloads (dev) and warm serverless invocations reuse one pool.
const g = globalThis as unknown as { __agentichrMongoose?: Cache };
const cache: Cache = (g.__agentichrMongoose ??= { conn: null, promise: null });

export async function connectDb(): Promise<typeof mongoose> {
  if (cache.conn) return cache.conn;
  if (mongoose.connection.readyState === 1) return mongoose; // already connected (scripts/tests)
  cache.promise ??= mongoose.connect(env().MONGODB_URI, {
    dbName: env().MONGODB_DB,
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 10_000,
  });
  try {
    cache.conn = await cache.promise;
  } catch (err) {
    cache.promise = null;
    throw err;
  }
  return cache.conn;
}
