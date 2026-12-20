/** In-flight Calculate* requests, so the wizard stop button can cancel SQL. */

type CancelFn = () => void;

const running = new Map<number, CancelFn>();
const stopped = new Set<number>();

export function beginCalc(trId: number) {
  stopped.delete(trId);
}

export function registerCalcCancel(trId: number, cancel: CancelFn) {
  if (!trId) return;
  running.set(trId, cancel);
  if (stopped.has(trId)) {
    try {
      cancel();
    } catch {
      /* already finished */
    }
  }
}

export function clearCalcCancel(trId: number) {
  running.delete(trId);
}

export function calcWasStopped(trId: number) {
  return stopped.has(trId);
}

export function assertCalcNotStopped(trId: number) {
  if (stopped.has(trId)) {
    throw new Error("محاسبه متوقف شد");
  }
}

export function requestCalcCancel(trId: number) {
  if (!trId) return false;
  stopped.add(trId);
  const cancel = running.get(trId);
  if (!cancel) return true;
  try {
    cancel();
  } catch {
    /* request may already have finished */
  }
  return true;
}
