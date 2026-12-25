import type { Env } from './env';
import { ApiError, clientIp, json } from './http';

export interface Ctx {
  request: Request;
  env: Env;
  params: Record<string, string>;
  url: URL;
  ip: string;
  executionCtx: ExecutionContext;
}

export type Handler = (ctx: Ctx) => Promise<Response | unknown>;

interface Route {
  method: string;
  regex: RegExp;
  keys: string[];
  handler: Handler;
}

function compile(pattern: string): { regex: RegExp; keys: string[] } {
  const keys: string[] = [];
  const source = pattern
    .split('/')
    .map((segment) => {
      if (segment.startsWith(':')) {
        keys.push(segment.slice(1));
        return '([^/]+)';
      }
      return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { regex: new RegExp(`^${source}/?$`), keys };
}

export class Router {
  private routes: Route[] = [];

  on(method: string, pattern: string, handler: Handler): this {
    const { regex, keys } = compile(pattern);
    this.routes.push({ method, regex, keys, handler });
    return this;
  }

  get(pattern: string, handler: Handler): this {
    return this.on('GET', pattern, handler);
  }
  post(pattern: string, handler: Handler): this {
    return this.on('POST', pattern, handler);
  }
  put(pattern: string, handler: Handler): this {
    return this.on('PUT', pattern, handler);
  }
  delete(pattern: string, handler: Handler): this {
    return this.on('DELETE', pattern, handler);
  }

  async handle(request: Request, env: Env, executionCtx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    let pathMatched = false;
    try {
      for (const route of this.routes) {
        const match = route.regex.exec(url.pathname);
        if (!match) continue;
        pathMatched = true;
        if (route.method !== request.method) continue;
        const params: Record<string, string> = {};
        route.keys.forEach((key, index) => {
          params[key] = decodeURIComponent(match[index + 1]);
        });
        const ctx: Ctx = { request, env, params, url, ip: clientIp(request), executionCtx };
        const result = await route.handler(ctx);
        if (result instanceof Response) return result;
        return json(result ?? { ok: true });
      }
      if (pathMatched) {
        return json({ error: { code: 'method_not_allowed', message: 'Method not allowed.' } }, 405);
      }
      return json({ error: { code: 'not_found', message: 'API route not found.' } }, 404);
    } catch (error) {
      if (error instanceof ApiError) {
        return json(
          { error: { code: error.code, message: error.message, details: error.details } },
          error.status,
        );
      }
      console.error('Unhandled error', error);
      return json({ error: { code: 'internal_error', message: 'An unexpected error occurred.' } }, 500);
    }
  }
}
