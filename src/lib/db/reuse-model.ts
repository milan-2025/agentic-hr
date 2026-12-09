import mongoose, { type Schema, type SchemaType } from "mongoose";

/**
 * Returns the already-registered model for `name`, or compiles it with `make`.
 *
 * Mongoose refuses to compile the same model name twice, so models are cached on the
 * mongoose singleton. In production that cache is always right. In development, hot reload
 * re-runs the model file with a NEW schema object while the OLD compiled model is still
 * cached, so schema edits (a new enum value, a new field) were silently ignored until the
 * dev server restarted. Outside production we therefore recompile when the schema's
 * DEFINITION changed.
 *
 * Not on mere object identity: Next loads each model file once for route handlers and once
 * for server components, against one shared mongoose. Each load has its own (identical)
 * schema object, and recompiling on identity made the two loads delete each other's model.
 * A model compiled before the connection opened, then dropped from the connection, never
 * hears that it opened, so every query on it hung ("buffering timed out after 10000ms").
 */
export function reuseModel<M>(name: string, schema: Schema, make: () => M): M {
  const existing = mongoose.models[name];
  if (existing && (process.env.NODE_ENV === "production" || existing.schema === schema)) {
    return existing as M;
  }
  // Fingerprint before compiling: compiling adds paths (`__v`, plugins) to the schema.
  const print = schemaFingerprint(schema);
  if (existing) {
    if (compiledPrints.get(name) === print) return existing as M;
    mongoose.deleteModel(name);
  }
  compiledPrints.set(name, print);
  return make();
}

// Shared by every load of this file, like the mongoose model cache itself.
const g = globalThis as unknown as { __agentichrModelPrints?: Map<string, string> };
const compiledPrints = (g.__agentichrModelPrints ??= new Map());

type PathInfo = SchemaType & {
  enumValues?: unknown[];
  schema?: Schema;
  embeddedSchemaType?: { instance?: string; enumValues?: unknown[] };
};

/**
 * What a hot-reload edit changes: paths, their types, enum values, sub-document shapes and
 * indexes. (Validator or default changes alone still need a dev-server restart.)
 */
export function schemaFingerprint(schema: Schema): string {
  const parts: string[] = [];
  schema.eachPath((path, type) => {
    const t = type as PathInfo;
    parts.push(
      [
        path,
        t.instance,
        JSON.stringify(t.enumValues ?? t.embeddedSchemaType?.enumValues ?? null),
        t.embeddedSchemaType?.instance ?? "",
        t.options?.required ? "req" : "",
        t.schema ? `{${schemaFingerprint(t.schema)}}` : "",
      ].join(":"),
    );
  });
  return `${parts.join("|")}#${JSON.stringify(schema.indexes())}`;
}
