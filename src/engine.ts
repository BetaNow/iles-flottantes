import type { ExportFormat, ExportOptions } from './core/export';
import type { Params } from './core/params';
import type { BuildSettings, GeneratedIsland, LoadedBuild, Request, Response } from './worker';

interface Handlers {
  onBusy(busy: boolean): void;
  onIsland(island: GeneratedIsland): void;
  onError(message: string): void;
}

/** Talks to the worker one request at a time; while it works, only the newest settings are kept. */
export class Engine {
  private readonly worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  private tail: Promise<unknown> = Promise.resolve();
  private next: { params: Params; build: BuildSettings | null } | null = null;

  constructor(private readonly handlers: Handlers) {}

  /** Without build settings, the loaded build is left out. */
  generate(params: Params, build: BuildSettings | null): void {
    const waiting = this.next !== null;
    this.next = { params, build };
    if (waiting) return;
    this.handlers.onBusy(true);
    this.enqueue(async () => {
      const latest = this.next!;
      this.next = null;
      try {
        const reply = await this.request({ type: 'generate', ...latest });
        if (reply.type === 'island') this.handlers.onIsland(reply.island);
      } catch (error) {
        this.handlers.onError((error as Error).message);
      } finally {
        if (!this.next) this.handlers.onBusy(false);
      }
    });
  }

  /** Reads a .litematic and prepares its mesh. The previous build stays if this one fails. */
  load(bytes: Uint8Array<ArrayBuffer>): Promise<LoadedBuild> {
    return this.enqueue(async () => {
      const reply = await this.request({ type: 'load', bytes });
      if (reply.type !== 'build') throw new Error('Unexpected reply from the generator.');
      return reply.build;
    });
  }

  /** Runs after any pending generation, so the file holds what the settings describe. */
  export(format: ExportFormat, options: ExportOptions): Promise<Uint8Array<ArrayBuffer>> {
    return this.enqueue(async () => {
      const reply = await this.request({ type: 'export', format, options });
      if (reply.type !== 'file') throw new Error('Unexpected reply from the generator.');
      return reply.bytes;
    });
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.tail.then(job);
    this.tail = run.catch(() => undefined);
    return run;
  }

  private request(message: Request): Promise<Response> {
    return new Promise((resolve, reject) => {
      this.worker.onmessage = ({ data }: MessageEvent<Response>) => (data.type === 'error' ? reject(new Error(data.message)) : resolve(data));
      this.worker.onerror = (e) => reject(new Error(e.message || 'The generator stopped.'));
      this.worker.postMessage(message);
    });
  }
}
