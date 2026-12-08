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

  it("in production, always keeps the first compiled model", () => {
    vi.stubEnv("NODE_ENV", "production");
    const v1 = new Schema({ a: String });
    const first = reuseModel(NAME, v1, make(v1));
    const v2 = new Schema({ a: String });
    expect(reuseModel(NAME, v2, make(v2))).toBe(first);
  });
});
