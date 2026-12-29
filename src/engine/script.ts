import { transform } from 'sucrase';
import { UI } from '../ui/strings';
import type { StudioContext } from './studio';

export interface PreparedScript {
  run(context: StudioContext): Promise<unknown>;
}

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as new (
  ...args: string[]
) => (...values: unknown[]) => Promise<unknown>;

function safeSourceName(name: string): string {
  const clean = name.replace(/[^\w./-]+/g, '_').slice(0, 120);
  if (clean.endsWith('.ts') || clean.endsWith('.js') || clean.endsWith('.mjs')) return clean;
  return `${clean || 'builder'}.ts`;
}

/**
 * Transpiles a builder module and returns a runner. Compilation happens before
 * the active scene is touched, so syntax errors never clear existing work.
 */
export function prepareScript(code: string, sourceName = 'builder.ts'): PreparedScript {
  const name = safeSourceName(sourceName);
  let js: string;
  try {
    js = transform(code, {
      transforms: ['typescript', 'imports'],
      filePath: name,
    }).code;
  } catch (error) {
    throw new Error(UI.errors.compilePrefix(name) + (error instanceof Error ? error.message : String(error)));
  }

  return {
    async run(context: StudioContext): Promise<unknown> {
      const module = { exports: {} as { default?: unknown } };
      let fn: (...values: unknown[]) => Promise<unknown>;
      try {
        fn = new AsyncFunction('__ctx', 'module', 'exports', `${js}\n//# sourceURL=${name}`);
      } catch (error) {
        throw new Error(UI.errors.compilePrefix(name) + (error instanceof Error ? error.message : String(error)));
      }
      try {
        await fn(context, module, module.exports);
        const builder = module.exports.default;
        if (typeof builder !== 'function') {
          throw new Error(UI.errors.builderMustExport);
        }
        return await builder(context);
      } catch (error) {
        let message = error instanceof Error ? error.message : String(error);
        if (message.includes('require is not defined')) {
          message += UI.errors.requireHint;
        }
        const wrapped = new Error(message);
        if (error instanceof Error && error.stack) wrapped.stack = error.stack;
        throw wrapped;
      }
    },
  };
}
