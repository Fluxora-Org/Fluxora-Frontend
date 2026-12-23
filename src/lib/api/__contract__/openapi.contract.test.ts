import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseEnvelope } from "../../../hooks/useStreamLiveUpdates";
import { parseErrorEnvelope } from "../apiError";
import {
  getAdminPause,
  getAdminStatus,
  normalizePauseFlags,
  parseAdminStatusPayload,
} from "../adminService";
import {
  adaptBackendStreamDetail,
  adaptBackendStreamsPage,
  parseBackendEnvelope,
} from "../backendStream";
import snapshot from "./openapi.json";

type Schema = {
  $ref?: string;
  type?: string;
  enum?: unknown[];
  example?: unknown;
  nullable?: boolean;
  required?: string[];
  properties?: Record<string, Schema>;
  items?: Schema;
  additionalProperties?: Schema | boolean;
};

type OpenApiDocument = {
  openapi: string;
  paths: Record<string, Record<string, unknown>>;
  components: { schemas: Record<string, Schema> };
};

const spec = snapshot as OpenApiDocument;

function resolveSchema(schema: Schema): Schema {
  if (!schema.$ref) return schema;
  const prefix = "#/components/schemas/";
  if (!schema.$ref.startsWith(prefix)) {
    throw new Error(`Unsupported OpenAPI reference: ${schema.$ref}`);
  }
  const component = spec.components.schemas[schema.$ref.slice(prefix.length)];
  if (!component) throw new Error(`Missing OpenAPI component: ${schema.$ref}`);
  return component;
}

function getOperationResponse(path: string, method: string, status = "200") {
  const operation = spec.paths[path]?.[method] as
    | {
        responses?: Record<
          string,
          {
            content?: Record<
              string,
              {
                schema?: Schema;
                example?: unknown;
                "x-data-example"?: unknown;
              }
            >;
          }
        >;
      }
    | undefined;
  const response = operation?.responses?.[status];
  const content = response?.content;
  if (!content) {
    throw new Error(
      `Missing response ${method.toUpperCase()} ${path} ${status}`,
    );
  }
  return Object.values(content)[0]!;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function sampleFromSchema(schema: Schema): unknown {
  const resolved = resolveSchema(schema);
  if (
    resolved.example !== undefined &&
    resolved.type !== "object" &&
    resolved.type !== "array"
  ) {
    return clone(resolved.example);
  }
  if (resolved.enum?.length) return resolved.enum[0];
  if (resolved.type === "object") {
    const sample: Record<string, unknown> = {};
    for (const key of resolved.required ?? []) {
      const property = resolved.properties?.[key];
      if (property) sample[key] = sampleFromSchema(property);
      else if (
        resolved.additionalProperties &&
        typeof resolved.additionalProperties === "object"
      ) {
        sample[key] = sampleFromSchema(resolved.additionalProperties);
      }
    }
    return sample;
  }
  if (resolved.type === "array") {
    return resolved.items ? [sampleFromSchema(resolved.items)] : [];
  }
  if (resolved.type === "string") return resolved.nullable ? null : "sample";
  if (resolved.type === "integer") return 0;
  if (resolved.type === "boolean") return false;
  if (resolved.type === "number") return 0;
  return {};
}

function requiredFieldVariants(
  value: unknown,
  schema: Schema,
): Array<{ path: string; value: unknown }> {
  const resolved = resolveSchema(schema);
  if (resolved.type === "array" && resolved.items && Array.isArray(value)) {
    return value.flatMap((item, index) =>
      requiredFieldVariants(item, resolved.items!).map((variant) => {
        const copy = clone(value);
        copy[index] = variant.value;
        return { path: `[${index}]${variant.path}`, value: copy };
      }),
    );
  }
  if (
    resolved.type !== "object" ||
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return [];
  }

  const record = value as Record<string, unknown>;
  const variants: Array<{ path: string; value: unknown }> = [];
  for (const required of resolved.required ?? []) {
    const copy = clone(record);
    delete copy[required];
    variants.push({ path: `.${required}`, value: copy });
  }
  for (const [key, propertySchema] of Object.entries(
    resolved.properties ?? {},
  )) {
    if (!Object.prototype.hasOwnProperty.call(record, key)) continue;
    for (const nested of requiredFieldVariants(record[key], propertySchema)) {
      variants.push({
        path: `.${key}${nested.path}`,
        value: { ...clone(record), [key]: nested.value },
      });
    }
  }
  return variants;
}

function parseList(value: unknown) {
  const envelope = parseBackendEnvelope(value);
  if (!envelope.ok) return null;
  const page = adaptBackendStreamsPage(
    envelope.value.data,
    envelope.value.meta,
  );
  return page.ok ? page.page : null;
}

function parseDetail(value: unknown) {
  const envelope = parseBackendEnvelope(value);
  if (!envelope.ok) return null;
  const detail = adaptBackendStreamDetail(envelope.value.data);
  return detail.ok ? detail.record : null;
}

async function parseError(value: unknown) {
  const parsed = await parseErrorEnvelope(
    new Response(JSON.stringify(value), {
      headers: { "Content-Type": "application/json" },
    }),
  );
  return parsed.code && parsed.message ? parsed : null;
}

function responseExample(
  path: string,
  method: string,
  status = "200",
): { schema: Schema; example: unknown } {
  const response = getOperationResponse(path, method, status);
  if (!response.schema) throw new Error(`Missing schema for ${path}`);
  const component = resolveSchema(response.schema);
  const example = response.example ?? component.example;
  if (example === undefined) throw new Error(`Missing example for ${path}`);
  return { schema: response.schema, example };
}

const cases = [
  {
    name: "stream list",
    path: "/api/streams",
    method: "get",
    parse: parseList,
    required: [
      "success",
      "data",
      "meta",
      "streams",
      "has_more",
      "next_cursor",
      "id",
      "sender",
      "recipient",
      "depositAmount",
      "streamedAmount",
      "remainingAmount",
      "ratePerSecond",
      "startTime",
      "endTime",
      "status",
    ],
  },
  {
    name: "stream detail",
    path: "/api/streams/{id}",
    method: "get",
    parse: parseDetail,
    required: [
      "success",
      "data",
      "meta",
      "stream",
      "id",
      "sender",
      "recipient",
      "depositAmount",
      "streamedAmount",
      "remainingAmount",
      "ratePerSecond",
      "startTime",
      "endTime",
      "status",
    ],
  },
  {
    name: "error envelope",
    path: "/api/streams",
    method: "get",
    status: "400",
    parse: parseError,
    required: ["success", "error", "code", "message"],
  },
] as const;

describe("backend OpenAPI contract", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses a committed OpenAPI 3 document", () => {
    expect(spec.openapi).toMatch(/^3\./);
  });

  it.each(cases)(
    "$name accepts the documented example and a schema-generated sample",
    async ({ path, method, status, parse, required }) => {
      const { schema, example } = responseExample(path, method, status);
      expect(requiredFields(schema)).toEqual(expect.arrayContaining(required));
      expect(await parse(example)).not.toBeNull();

      const minimal = sampleFromSchema(schema);
      expect(await parse(minimal)).not.toBeNull();
    },
  );

  it.each(cases)(
    "$name rejects missing required fields",
    async ({ path, method, status, parse, required }) => {
      const { schema, example } = responseExample(path, method, status);
      expect(requiredFields(schema)).toEqual(expect.arrayContaining(required));
      const variants = requiredFieldVariants(example, schema);
      expect(variants.length).toBeGreaterThan(0);

      for (const variant of variants) {
        expect(
          await parse(variant.value),
          `missing ${variant.path}`,
        ).toBeNull();
      }
    },
  );

  it("accepts and validates the documented admin status and pause examples", async () => {
    const status = responseExample("/api/admin/status", "get");
    const pause = responseExample("/api/admin/pause", "get");
    const statusData = (status.example as { data: unknown }).data;
    const pauseData = (pause.example as { data: unknown }).data;

    expect(requiredFields(status.schema)).toEqual(
      expect.arrayContaining([
        "success",
        "data",
        "meta",
        "pauseFlags",
        "reindex",
      ]),
    );
    expect(requiredFields(pause.schema)).toEqual(
      expect.arrayContaining([
        "success",
        "data",
        "meta",
        "streamCreation",
        "ingestion",
      ]),
    );
    expect(parseAdminStatusPayload(statusData)).toMatchObject({
      pauseFlags: { streamCreation: false, ingestion: false },
      reindex: { status: "idle" },
    });
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify(status.example), {
        headers: { "Content-Type": "application/json" },
      }),
    );
    await expect(
      getAdminStatus("test", { baseUrl: "https://api.example.test" }),
    ).resolves.toMatchObject({
      pauseFlags: { streamCreation: false, ingestion: false },
      reindex: { status: "idle" },
    });

    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify(pause.example), {
        headers: { "Content-Type": "application/json" },
      }),
    );
    await expect(
      getAdminPause("test", { baseUrl: "https://api.example.test" }),
    ).resolves.toEqual(pauseData);

    const minimalStatus = sampleFromSchema(status.schema) as {
      data: unknown;
    };
    expect(parseAdminStatusPayload(minimalStatus.data)).toBeDefined();
  });

  it("rejects admin status and pause data missing required fields", async () => {
    const status = responseExample("/api/admin/status", "get");
    const pause = responseExample("/api/admin/pause", "get");
    const statusData = (status.example as { data: Record<string, unknown> })
      .data;
    const pauseData = (pause.example as { data: Record<string, unknown> }).data;

    for (const field of ["pauseFlags", "reindex"]) {
      const invalid = { ...statusData };
      delete invalid[field];
      expect(() => parseAdminStatusPayload(invalid)).toThrow();
    }

    for (const field of ["streamCreation", "ingestion"]) {
      const invalid = { ...pauseData };
      delete invalid[field];
      expect(() => normalizePauseFlags(invalid)).toThrow();
    }
  });

  it("accepts and rejects SSE update envelopes according to the spec", () => {
    const response = getOperationResponse("/api/streams/{id}/events", "get");
    const example = response["x-data-example"];
    const schema = spec.components.schemas.StreamUpdateEnvelope;

    expect(requiredFields(schema)).toEqual(
      expect.arrayContaining(["type", "streamId", "eventId", "payload"]),
    );
    expect(parseEnvelope(example)).toMatchObject({
      eventId: "evt-001",
    });
    expect(parseEnvelope(sampleFromSchema(schema))).not.toBeNull();

    for (const variant of requiredFieldVariants(example, schema)) {
      expect(
        parseEnvelope(variant.value),
        `missing ${variant.path}`,
      ).toBeNull();
    }
  });
});

function requiredFields(schema: Schema): string[] {
  const resolved = resolveSchema(schema);
  const fields = [...(resolved.required ?? [])];
  for (const key of resolved.required ?? []) {
    const property = resolved.properties?.[key];
    if (property) fields.push(...requiredFields(property));
  }
  if (resolved.items) fields.push(...requiredFields(resolved.items));
  return fields;
}
