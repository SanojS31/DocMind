const MAX_CONCURRENT = 2;

let running = 0;
const waiting: (() => void)[] = [];

/** Runs `task` once fewer than two renders are in progress. */
export async function enqueueRender<T>(task: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT) {
    await new Promise<void>((resolve) => waiting.push(resolve));
  }
  running++;
  try {
    return await task();
  } finally {
    running--;
    waiting.shift()?.();
  }
}
