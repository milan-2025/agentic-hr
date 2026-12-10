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

/**
 * Gives a demo employee a day with a check-in at 09:30 and no check-out, and clears that
 * week's timesheet and any correction requests, so the test starts the same every run.
 */
export async function forgotCheckOut(email: string, date: string, weekStart: string) {
  const conn = await mongoose
    .createConnection(process.env.MONGODB_URI!, { dbName: process.env.MONGODB_DB || "agentichr" })
    .asPromise();
  try {
    const user = await conn.collection("users").findOne({ email: email.toLowerCase() });
    const emp = user && (await conn.collection("employees").findOne({ userId: user._id }));
    if (!emp) throw new Error(`No employee for ${email}`);
    const key = { companyId: emp.companyId, employeeId: emp._id };
    await conn.collection("timesheetweeks").deleteMany({ ...key, weekStart });
    await conn.collection("attendancerequests").deleteMany({ ...key, date });
    await conn.collection("attendancedays").updateOne(
      { ...key, date },
      {
        $set: {
          mode: "office",
          punches: [
            {
              at: new Date(`${date}T09:30:00+05:30`),
              kind: "in",
              source: "web",
              location: null,
              ip: null,
              by: user._id,
            },
          ],
          override: null,
          review: { state: "none", reason: null, by: null, at: null },
          updatedAt: new Date(),
        },
        $setOnInsert: { createdAt: new Date(), createdBy: user._id },
      },
      { upsert: true },
    );
  } finally {
    await conn.close();
  }
}
