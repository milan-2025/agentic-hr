import mongoose, { type ClientSession } from "mongoose";

/** Runs `fn` in a MongoDB transaction (retries transient errors). Requires a replica set. */
export function withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  return mongoose.connection.transaction(fn);
}
