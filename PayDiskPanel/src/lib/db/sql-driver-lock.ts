/**
 * mssql keeps one process-wide `shared.driver`. Mixing Tedious (prod/replica)
 * with msnodesqlv8 (lab / App DB) races into:
 *   - connection.on is not a function
 *   - connection.queryRaw is not a function
 *
 * Serialize every request that depends on the active driver binding so connect
 * + query/execute run under a single bind without interleaving.
 *
 * CRITICAL: every job must have a timeout. A hung ODBC/Tedious call otherwise
 * stalls the whole queue and every page stays on «loading».
 */

type Job<T> = () => Promise<T>;

let tail: Promise<unknown> = Promise.resolve();

const DEFAULT_LOCK_TIMEOUT_MS = 45_000;

function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/** Run `job` after previous SQL jobs, calling `bind` immediately before `job`. */
export function withSqlDriverBind<T>(
  bind: () => void,
  job: Job<T>,
  timeoutMs = DEFAULT_LOCK_TIMEOUT_MS,
): Promise<T> {
  const run = tail.then(
    () => {
      bind();
      return withTimeout(
        job(),
        timeoutMs,
        `SQL driver lock timeout after ${Math.round(timeoutMs / 1000)}s`,
      );
    },
    () => {
      bind();
      return withTimeout(
        job(),
        timeoutMs,
        `SQL driver lock timeout after ${Math.round(timeoutMs / 1000)}s`,
      );
    },
  );
  // Always advance the queue — even on timeout/reject — so one hang cannot
  // freeze every subsequent page load.
  tail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** Emergency: drop a wedged queue head so new SQL can proceed. */
export function resetSqlDriverLock() {
  tail = Promise.resolve();
}

type DeferredRequest = {
  timeout?: number;
  input: (...args: unknown[]) => DeferredRequest;
  query: (q: string) => Promise<{
    recordset: Record<string, unknown>[];
    recordsets?: unknown[];
    rowsAffected?: number | number[];
  }>;
  execute: (proc: string) => Promise<{
    recordset: Record<string, unknown>[];
    recordsets?: unknown[];
    rowsAffected?: number | number[];
  }>;
};

type RawPool = {
  request: () => DeferredRequest;
  close: () => Promise<void>;
};

/**
 * Proxy pool.request() so input()/timeout are buffered and the real
 * Request is created only inside the driver lock at query/execute time.
 */
export function wrapPoolWithDriverLock(
  raw: RawPool,
  bind: () => void,
): RawPool {
  return {
    request: () => {
      const inputs: unknown[][] = [];
      let timeout: number | undefined;
      const self: DeferredRequest = {
        get timeout() {
          return timeout;
        },
        set timeout(v: number | undefined) {
          timeout = v;
        },
        input(...args: unknown[]) {
          inputs.push(args);
          return self;
        },
        query(q: string) {
          const lockMs =
            timeout != null && timeout > 0
              ? Math.max(timeout + 5_000, DEFAULT_LOCK_TIMEOUT_MS)
              : DEFAULT_LOCK_TIMEOUT_MS;
          return withSqlDriverBind(
            bind,
            async () => {
              const req = raw.request();
              if (timeout != null) req.timeout = timeout;
              for (const args of inputs) req.input(...args);
              return req.query(q);
            },
            lockMs,
          );
        },
        execute(proc: string) {
          const lockMs =
            timeout != null && timeout > 0
              ? Math.max(timeout + 5_000, DEFAULT_LOCK_TIMEOUT_MS)
              : DEFAULT_LOCK_TIMEOUT_MS;
          return withSqlDriverBind(
            bind,
            async () => {
              const req = raw.request();
              if (timeout != null) req.timeout = timeout;
              for (const args of inputs) req.input(...args);
              return req.execute(proc);
            },
            lockMs,
          );
        },
      };
      return self;
    },
    close: () => raw.close(),
  };
}
