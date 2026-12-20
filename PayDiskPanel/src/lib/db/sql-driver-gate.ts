/**
 * mssql keeps one process-wide Request class. App DB (msnodesqlv8) and HQ
 * (Tedious) cannot create or run requests while the other driver is bound.
 * Request creation is deferred until the statement runs, so an await between
 * pool.request() and query() cannot leave the wrong Request class on the pool.
 * Same-driver work stays concurrent. The other driver waits.
 */

export type SqlDriverKind = "windows" | "tedious";

let active: SqlDriverKind | null = null;
let activeCount = 0;
const waiting: Array<{ kind: SqlDriverKind; resume: () => void }> = [];

function wake() {
  if (activeCount > 0) return;
  const next = waiting[0];
  if (!next) {
    active = null;
    return;
  }
  active = next.kind;
  while (waiting.length && waiting[0].kind === active) {
    const item = waiting.shift();
    item?.resume();
  }
}

async function acquire(kind: SqlDriverKind) {
  if (active === null || (active === kind && waiting.length === 0)) {
    active = kind;
    activeCount += 1;
    return;
  }
  await new Promise<void>((resolve) => {
    waiting.push({
      kind,
      resume: () => {
        activeCount += 1;
        resolve();
      },
    });
  });
}

function release(kind: SqlDriverKind) {
  if (active !== kind || activeCount <= 0) return;
  activeCount -= 1;
  if (activeCount === 0) wake();
}

export async function withSqlDriver<T>(
  kind: SqlDriverKind,
  bind: () => void,
  run: () => Promise<T> | T,
): Promise<T> {
  await acquire(kind);
  try {
    bind();
    return await run();
  } finally {
    release(kind);
  }
}

type SqlResult = {
  recordset: Record<string, unknown>[];
  recordsets?: unknown[];
  rowsAffected?: number | number[];
};

type RealRequest = {
  timeout?: number;
  input: (...args: unknown[]) => unknown;
  query: (sqlText: string) => Promise<SqlResult>;
  execute: (proc: string) => Promise<SqlResult>;
  cancel?: () => void;
};

export type DeferredSqlRequest = {
  timeout?: number;
  input: (...args: unknown[]) => DeferredSqlRequest;
  query: (sqlText: string) => Promise<SqlResult>;
  execute: (proc: string) => Promise<SqlResult>;
  cancel: () => void;
};

function withQueryTimeout<T>(
  pending: Promise<T>,
  timeoutMs: number | undefined,
  cancel: () => void,
): Promise<T> {
  if (!timeoutMs || timeoutMs <= 0) return pending;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      try {
        cancel();
      } catch {
        /* request may already have finished */
      }
      reject(new Error(`SQL request timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    pending.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/** Bind the driver, create the real request, then run it before the other driver can bind. */
export function deferredSqlRequest(
  create: () => RealRequest,
  kind: SqlDriverKind,
  bind: () => void,
  timeoutMs?: number,
): DeferredSqlRequest {
  const inputs: unknown[][] = [];
  let active: RealRequest | null = null;
  const req: DeferredSqlRequest = {
    input: (...args: unknown[]) => {
      inputs.push(args);
      return req;
    },
    cancel: () => {
      try {
        active?.cancel?.();
      } catch {
        /* request may already have finished */
      }
    },
    query: (sqlText: string) =>
      withSqlDriver(kind, bind, () => {
        const real = create();
        active = real;
        if (req.timeout != null) real.timeout = req.timeout;
        for (const args of inputs) real.input(...args);
        const pending = real.query(sqlText);
        return withQueryTimeout(pending, req.timeout ?? timeoutMs, () =>
          real.cancel?.(),
        );
      }),
    execute: (proc: string) =>
      withSqlDriver(kind, bind, () => {
        const real = create();
        active = real;
        if (req.timeout != null) real.timeout = req.timeout;
        for (const args of inputs) real.input(...args);
        const pending = real.execute(proc);
        return withQueryTimeout(pending, req.timeout ?? timeoutMs, () =>
          real.cancel?.(),
        );
      }),
  };
  return req;
}
