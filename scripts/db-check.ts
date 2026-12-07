/**
 * Connectivity check: `pnpm db:check`. Confirms the DB is reachable and supports
 * transactions (replica set), which payroll finalisation requires (CLAUDE.md §6 rule 9).
 */
import mongoose from "mongoose";

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set (.env.local)");
  await mongoose.connect(uri, {
    dbName: process.env.MONGODB_DB ?? "agentichr",
    serverSelectionTimeoutMS: 10_000,
  });
  const db = mongoose.connection.db;
  if (!db) throw new Error("No database handle");
  const hello = await db.admin().command({ hello: 1 });
  console.log(`connected: db="${db.databaseName}"`);
  console.log(`replica set: ${hello.setName ?? "NONE (transactions will fail)"}`);
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await db.collection("_healthcheck").insertOne({ at: new Date() }, { session });
      await db.collection("_healthcheck").deleteMany({}, { session });
    });
    console.log("transactions: OK");
  } finally {
    await session.endSession();
    await db
      .collection("_healthcheck")
      .drop()
      .catch(() => undefined);
    await mongoose.disconnect();
  }
}

main().catch((err: unknown) => {
  console.error("DB check failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
