// Tool arguments as a model sends them, reduced to what it meant.
//
// Models that call tools the OpenAI way often send every property in the
// schema, filling the ones they don't need with null, "" or 0 rather than
// leaving them out. A desktop tool must read those as "not given", not as a
// value to validate, or the model gets an error it can't fix by retrying
// (ZAP-17: every guide read failed with "Guides have no versions" because the
// model always sent `version`). Every desktop tool handler runs its arguments
// through `toolArguments` before reading them.
//
// The rules, applied to each property against its schema:
// - null is never a value: the property is left out.
// - An optional string that is empty or only whitespace is left out, unless
//   its schema came from `clearable`, where "" means "clear it" and becomes null.
// - An optional number below a schema minimum of 1 or more (such as version 0
//   when versions start at 1) is left out.
// - An optional object is cleaned the same way, and left out when nothing is left.
// - A property the schema doesn't know is left out when it is null or "", so a
//   filled-in field from another action doesn't fail the call; with any other
//   value it stays, for the handler to refuse by name.
// Values that are given are passed on unchanged for the handler to validate.

type JsonSchema = Record<string, unknown>;
type ObjectValue = Record<string, unknown>;

/** Schemas whose "" means "clear this field" (it reaches the handler as null). */
const clearableSchemas = new WeakSet<object>();

/** `type` with "null" added, and null added to `enum`, so strict tool calling can send null for "not given". */
export function nullable(schema: JsonSchema, description?: string): JsonSchema {
  const types = Array.isArray(schema.type) ? (schema.type as string[]) : [schema.type as string];
  return {
    ...schema,
    type: types.includes("null") ? types : [...types, "null"],
    ...(Array.isArray(schema.enum) && !schema.enum.includes(null) ? { enum: [...schema.enum, null] } : {}),
    ...(description ? { description } : {}),
  };
}

/**
 * A nullable string field the caller can clear: null or omitted leaves it
 * unchanged, "" clears it (the handler receives null).
 */
export function clearable(description: string): JsonSchema {
  const schema = nullable({ type: "string" }, description);
  clearableSchemas.add(schema);
  return schema;
}

const isObject = (value: unknown): value is ObjectValue =>
  !!value && typeof value === "object" && !Array.isArray(value);

function types(schema: JsonSchema | undefined): string[] {
  if (!schema) return [];
  return Array.isArray(schema.type) ? (schema.type as string[]) : typeof schema.type === "string" ? [schema.type] : [];
}

/** One property's value with "not given" reduced to undefined. */
function property(schema: JsonSchema | undefined, value: unknown, required: boolean): unknown {
  if (value === null || value === undefined) return undefined;
  if (!schema) return typeof value === "string" && !value.trim() ? undefined : value;
  if (typeof value === "string" && !value.trim() && !required) {
    if (clearableSchemas.has(schema)) return null;
    return undefined;
  }
  if (
    typeof value === "number" &&
    !required &&
    typeof schema.minimum === "number" &&
    schema.minimum >= 1 &&
    value < 1 &&
    value >= 0
  )
    return undefined;
  if (isObject(value) && types(schema).includes("object") && isObject(schema.properties)) {
    const cleaned = toolArguments(schema, value);
    return !required && !Object.keys(cleaned).length ? undefined : cleaned;
  }
  return value;
}

/**
 * `value` against an object `schema`, with every "not given" property
 * removed (see the rules above). null or a missing argument object reads as {}.
 * Anything else that isn't an object is returned unchanged for the handler to refuse.
 */
export function toolArguments(schema: JsonSchema, value: unknown): ObjectValue {
  if (value === null || value === undefined) return {};
  if (!isObject(value)) return value as ObjectValue;
  const properties = isObject(schema.properties) ? (schema.properties as Record<string, JsonSchema>) : {};
  const required = Array.isArray(schema.required) ? (schema.required as string[]) : [];
  const result: ObjectValue = {};
  for (const [key, entry] of Object.entries(value)) {
    const cleaned = property(properties[key], entry, required.includes(key));
    if (cleaned !== undefined) result[key] = cleaned;
  }
  return result;
}
