/**
 * Checks the Cloudflare R2 setup in .env.local:  pnpm r2:check
 *
 * 1. upload / read / delete a tiny test file with the API keys
 * 2. browser-style upload via a signed URL, including the CORS preflight from NEXTAUTH_URL
 * Never prints secret values.
 */
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const need = (k: string) => {
  const v = process.env[k]?.trim();
  if (!v) throw new Error(`${k} is not set in .env.local`);
  return v;
};

async function main() {
  const account = need("R2_ACCOUNT_ID");
  const bucket = need("R2_BUCKET");
  const origin = new URL(process.env.NEXTAUTH_URL ?? "http://localhost:3000").origin;
  const s3 = new S3Client({
    region: "auto",
    endpoint: `https://${account}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: need("R2_ACCESS_KEY_ID"),
      secretAccessKey: need("R2_SECRET_ACCESS_KEY"),
    },
  });
  const key = `_healthcheck/${Date.now()}.txt`;
  const body = "agentichr r2 check";

  await s3.send(
    new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: "text/plain" }),
  );
  console.log("✓ upload with API keys");
  const got = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if ((await got.Body?.transformToString()) !== body)
    throw new Error("Read back different content");
  console.log("✓ read back");

  // Browser path: preflight + signed PUT, as the upload screen will do it.
  const signed = await getSignedUrl(
    s3,
    new PutObjectCommand({ Bucket: bucket, Key: `${key}.browser`, ContentType: "text/plain" }),
    { expiresIn: 60 },
  );
  const pre = await fetch(signed, {
    method: "OPTIONS",
    headers: {
      Origin: origin,
      "Access-Control-Request-Method": "PUT",
      "Access-Control-Request-Headers": "content-type",
    },
  });
  const allowed = pre.headers.get("access-control-allow-origin");
  if (!pre.ok || (allowed !== origin && allowed !== "*")) {
    console.log(`✗ CORS preflight from ${origin} was refused (HTTP ${pre.status}).`);
    console.log("  Check the bucket's CORS policy allows this origin, PUT and content-type.");
  } else {
    console.log(`✓ CORS allows browser uploads from ${origin}`);
  }
  const put = await fetch(signed, {
    method: "PUT",
    headers: { "content-type": "text/plain", Origin: origin },
    body,
  });
  console.log(put.ok ? "✓ signed-URL upload" : `✗ signed-URL upload failed (HTTP ${put.status})`);

  await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: `${key}.browser` }));
  console.log("✓ cleaned up test files");
}

main().catch((err: unknown) => {
  const e = err as { name?: string; message?: string; $metadata?: { httpStatusCode?: number } };
  const status = e.$metadata?.httpStatusCode;
  console.error(`✗ ${e.name ?? "Error"}${status ? ` (HTTP ${status})` : ""}: ${e.message ?? err}`);
  if (e.name === "InvalidAccessKeyId" || e.name === "SignatureDoesNotMatch") {
    console.error("  The Access Key ID / Secret Access Key pair is not accepted.");
  } else if (e.name === "NoSuchBucket") {
    console.error("  R2_BUCKET doesn't match a bucket in this account.");
  } else if (status === 403) {
    console.error(
      "  Keys work but lack access: give the token Object Read & Write on this bucket.",
    );
  }
  process.exit(1);
});
