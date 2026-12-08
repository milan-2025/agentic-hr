import mongoose, { type Schema } from "mongoose";

/**
 * Returns the already-registered model for `name`, or compiles it with `make`.
 *
 * Mongoose refuses to compile the same model name twice, so models are cached on the
 * mongoose singleton. In production that cache is always right. In development, hot reload
 * re-runs the model file with a NEW schema object while the OLD compiled model is still
 * cached, so schema edits (a new enum value, a new field) were silently ignored until the
 * dev server restarted. Outside production we therefore recompile when the schema changed.
 */
export function reuseModel<M>(name: string, schema: Schema, make: () => M): M {
  const existing = mongoose.models[name];
  if (existing) {
    if (process.env.NODE_ENV === "production" || existing.schema === schema) {
      return existing as M;
    }
    mongoose.deleteModel(name);
  }
  return make();
}
