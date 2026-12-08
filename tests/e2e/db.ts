import mongoose from "mongoose";

/**
 * Stands in for clicking the verification link in the signup email. Emails to the demo
 * `.test` domain are only printed in the dev server's console, which a test can't read.
 */
export async function markEmailVerified(email: string) {
  const conn = await mongoose
    .createConnection(process.env.MONGODB_URI!, { dbName: process.env.MONGODB_DB || "agentichr" })
    .asPromise();
  try {
    const res = await conn
      .collection("users")
      .updateOne({ email: email.toLowerCase() }, { $set: { emailVerifiedAt: new Date() } });
    if (res.matchedCount !== 1) throw new Error(`No user ${email} to verify`);
  } finally {
    await conn.close();
  }
}
