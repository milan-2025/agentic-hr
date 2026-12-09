import mongoose, { Schema } from "mongoose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { reuseModel } from "@/lib/db/reuse-model";

const NAME = "ReuseModelTest";
const make = (schema: Schema) => () => mongoose.model(NAME, schema);

afterEach(() => {
  vi.unstubAllEnvs();
  if (mongoose.models[NAME]) mongoose.deleteModel(NAME);
});

describe("reuseModel", () => {
  it("returns the cached model while the schema is the same object", () => {
    const schema = new Schema({ a: String });
    const first = reuseModel(NAME, schema, make(schema));
    expect(reuseModel(NAME, schema, make(schema))).toBe(first);
  });

  it("outside production, recompiles when hot reload brings a new schema (e.g. a new enum value)", () => {
    const v1 = new Schema({ source: { type: String, enum: ["hr"] } });
    reuseModel(NAME, v1, make(v1));
    const v2 = new Schema({ source: { type: String, enum: ["hr", "self"] } });
    const model = reuseModel(NAME, v2, make(v2));
    expect(model.schema).toBe(v2);
    expect(new model({ source: "self" }).validateSync()).toBeUndefined();
  });

  it("keeps the model when the same file is loaded twice with an identical schema", () => {
    // Next loads models once for route handlers and once for server components; swapping
    // the model between them left queries on the first one hanging forever.
    const def = () =>
      new Schema({
        email: { type: String, required: true },
        roles: [{ type: String, enum: ["a", "b"] }],
        geo: new Schema({ lat: Number }, { _id: false }),
      }).index({ email: 1 }, { unique: true });
    const first = reuseModel(NAME, def(), make(def()));
    expect(reuseModel(NAME, def(), make(def()))).toBe(first);
  });

  it("does recompile when a field, an array enum, a nested field or an index changes", async () => {
    const { schemaFingerprint } = await import("@/lib/db/reuse-model");
    const base = schemaFingerprint(
      new Schema({ a: String, tags: [{ type: String, enum: ["x"] }] }),
    );
    for (const changed of [
      new Schema({ a: String, b: Number, tags: [{ type: String, enum: ["x"] }] }),
      new Schema({ a: String, tags: [{ type: String, enum: ["x", "y"] }] }),
      new Schema({ a: Number, tags: [{ type: String, enum: ["x"] }] }),
      new Schema({ a: String, tags: [{ type: String, enum: ["x"] }] }).index({ a: 1 }),
    ]) {
      expect(schemaFingerprint(changed)).not.toBe(base);
    }
    expect(
      schemaFingerprint(new Schema({ g: new Schema({ lat: Number }, { _id: false }) })),
    ).not.toBe(schemaFingerprint(new Schema({ g: new Schema({ lng: Number }, { _id: false }) })));
  });

  it("in production, always keeps the first compiled model", () => {
    vi.stubEnv("NODE_ENV", "production");
    const v1 = new Schema({ a: String });
    const first = reuseModel(NAME, v1, make(v1));
    const v2 = new Schema({ a: String });
    expect(reuseModel(NAME, v2, make(v2))).toBe(first);
  });
});
