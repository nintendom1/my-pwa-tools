/** What an agent can do in one tool of the app. See boards.ts for an example. */
import { ConvexError } from 'convex/values';
import type { Author } from '../../src/boards/model/types';
import type { MutationCtx } from '../_generated/server';

/** The part of JSON Schema that our tools use. Agents see it, and `check` enforces it. */
export type Schema = { readonly description?: string } & (
  | { readonly type: 'string'; readonly maxLength?: number }
  | { readonly type: 'string'; readonly enum: readonly string[] }
  | { readonly type: 'boolean' }
  | { readonly type: 'integer'; readonly minimum?: number; readonly maximum?: number }
  | { readonly type: 'array'; readonly items: Schema; readonly maxItems?: number }
  | ObjectSchema
);
export interface ObjectSchema {
  readonly type: 'object';
  readonly description?: string;
  readonly properties: Readonly<Record<string, Schema>>;
  readonly required?: readonly string[];
}

type Value<S> = S extends { enum: readonly (infer E)[] }
  ? E
  : S extends { type: 'string' }
    ? string
    : S extends { type: 'boolean' }
      ? boolean
      : S extends { type: 'integer' }
        ? number
        : S extends { items: infer I }
          ? Value<I>[]
          : S extends { properties: infer P; required?: infer R }
            ? { [K in keyof P as K extends Item<R> ? K : never]: Value<P[K]> } & {
                [K in keyof P as K extends Item<R> ? never : K]?: Value<P[K]>;
              }
            : never;
type Item<R> = R extends readonly (infer K)[] ? K : never;

export interface AgentTool {
  name: string;
  title: string;
  description: string;
  input: ObjectSchema;
  /** Changes something: hidden from read-only connections. `overwrites` if it replaces content. */
  writes?: 'adds' | 'overwrites';
  run(ctx: MutationCtx, input: unknown, agent: Author): Promise<object>;
}

/** Checks the input against the schema, so `run` gets exactly what it describes. */
export function tool<const S extends ObjectSchema>(
  definition: Omit<AgentTool, 'input' | 'run'> & {
    input: S;
    run(ctx: MutationCtx, input: Value<S>, agent: Author): Promise<object>;
  },
): AgentTool {
  return {
    ...definition,
    run: (ctx, input, agent) => {
      check(definition.input, input, 'input');
      return definition.run(ctx, input as Value<S>, agent);
    },
  };
}

function check(schema: Schema, value: unknown, path: string): void {
  const fail = (problem: string): never => {
    throw new ConvexError(`${path} ${problem}`);
  };
  switch (schema.type) {
    case 'string':
      if (typeof value !== 'string') return fail('must be text');
      if ('enum' in schema && !schema.enum.includes(value))
        fail(`must be one of: ${schema.enum.join(', ')}`);
      if ('maxLength' in schema && value.length > schema.maxLength!)
        fail(`is longer than ${schema.maxLength} characters`);
      return;
    case 'boolean':
      if (typeof value !== 'boolean') fail('must be true or false');
      return;
    case 'integer': {
      const { minimum = -Infinity, maximum = Infinity } = schema;
      if (!Number.isInteger(value) || (value as number) < minimum || (value as number) > maximum)
        fail(`must be a whole number${maximum < Infinity ? ` from ${minimum} to ${maximum}` : ''}`);
      return;
    }
    case 'array':
      if (!Array.isArray(value)) return fail('must be a list');
      if (value.length > (schema.maxItems ?? 100))
        fail(`has more than ${schema.maxItems ?? 100} items`);
      value.forEach((item, i) => check(schema.items, item, `${path}[${i}]`));
      return;
    case 'object': {
      if (typeof value !== 'object' || value === null || Array.isArray(value))
        return fail('must be an object');
      for (const key of schema.required ?? []) if (!(key in value)) fail(`needs "${key}"`);
      for (const [key, item] of Object.entries(value)) {
        if (!Object.hasOwn(schema.properties, key))
          fail(`has no "${key}". Known: ${Object.keys(schema.properties).join(', ')}`);
        check(schema.properties[key]!, item, path === 'input' ? key : `${path}.${key}`);
      }
    }
  }
}
