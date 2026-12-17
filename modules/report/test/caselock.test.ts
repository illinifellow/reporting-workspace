/**
 * The one-editing-tab lock of a case (`openCaseLock`) against an in-memory lock manager that keeps
 * the Web Locks rules (exclusive holder, FIFO queue, `ifAvailable`, `steal`, abort by signal).
 * Breaks if a tab opened later takes the case from the tab that opened it first, if a read-only
 * tab does not get the case when the editing tab lets go, if "Edit here instead" does not swap the
 * editing and read-only tabs, if a reloaded editing tab does not take its case back, or if a lock
 * of one case touches another case.
 */
import {
  openCaseLock,
  type CaseLockStatus,
} from "@/modules/report/sagas/tasklock";

type Callback = (lock: Lock | null) => unknown;
interface Waiter {
  callback: Callback;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}
interface Holder {
  release: () => void;
  reject: (error: unknown) => void;
}

/** A minimal Web Locks manager with the rules `openCaseLock` relies on. */
class FakeLockManager {
  private held = new Map<string, Holder>();
  private queues = new Map<string, Waiter[]>();

  request(
    name: string,
    options: LockOptions,
    callback: Callback,
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const waiter: Waiter = { callback, resolve, reject };
      if (options.steal) {
        const current = this.held.get(name);
        this.held.delete(name);
        current?.reject(new DOMException("stolen", "AbortError"));
        this.grant(name, waiter);
        return;
      }
      if (this.held.has(name)) {
        if (options.ifAvailable) {
          Promise.resolve(callback(null)).then(resolve, reject);
          return;
        }
        const queue = this.queues.get(name) ?? [];
        queue.push(waiter);
        this.queues.set(name, queue);
        options.signal?.addEventListener("abort", () => {
          const list = this.queues.get(name) ?? [];
          const index = list.indexOf(waiter);
          if (index < 0) return;
          list.splice(index, 1);
          reject(new DOMException("aborted", "AbortError"));
        });
        return;
      }
      this.grant(name, waiter);
    });
  }

  private grant(name: string, waiter: Waiter) {
    let done = false;
    const holder: Holder = {
      release: () => {
        if (done) return;
        done = true;
        if (this.held.get(name) === holder) {
          this.held.delete(name);
          const next = this.queues.get(name)?.shift();
          if (next) this.grant(name, next);
        }
      },
      reject: (error) => {
        if (done) return;
        done = true;
        waiter.reject(error);
      },
    };
    this.held.set(name, holder);
    Promise.resolve(waiter.callback({ name, mode: "exclusive" } as Lock)).then(
      (value) => {
        holder.release();
        if (!done || this.held.get(name) !== holder) waiter.resolve(value);
      },
      (error) => {
        holder.release();
        waiter.reject(error);
      },
    );
  }
}

/** Lets pending promise callbacks run. */
const flush = async () => {
  for (let round = 0; round < 10; round += 1) await Promise.resolve();
};

/** Opens a tab's lock on a case and records its states. */
const openTab = (locks: FakeLockManager, caseId: string, reclaim = false) => {
  const states: CaseLockStatus[] = [];
  const errors: unknown[] = [];
  const lock = openCaseLock({
    locks: locks as unknown as LockManager,
    name: `case:${caseId}`,
    reclaim,
    onChange: (status) => states.push(status),
    onError: (error) => errors.push(error),
  });
  return { lock, states, errors, last: () => states[states.length - 1] };
};

describe("case lock", () => {
  it("keeps the first tab editing and makes a later tab read-only", async () => {
    const locks = new FakeLockManager();
    const first = openTab(locks, "a");
    await flush();
    const second = openTab(locks, "a");
    await flush();
    expect(first.states).toEqual(["owner"]);
    expect(second.states).toEqual(["shadowed"]);
  });

  it("gives the case to the waiting tab when the editing tab closes", async () => {
    const locks = new FakeLockManager();
    const first = openTab(locks, "a");
    await flush();
    const second = openTab(locks, "a");
    await flush();
    first.lock.close();
    await flush();
    expect(second.states).toEqual(["shadowed", "owner"]);
  });

  it("swaps the tabs on 'Edit here instead' and back", async () => {
    const locks = new FakeLockManager();
    const first = openTab(locks, "a");
    await flush();
    const second = openTab(locks, "a");
    await flush();
    second.lock.takeOver();
    await flush();
    expect(second.last()).toBe("owner");
    expect(first.last()).toBe("shadowed");
    first.lock.takeOver();
    await flush();
    expect(first.states).toEqual(["owner", "shadowed", "owner"]);
    expect(second.states).toEqual(["shadowed", "owner", "shadowed"]);
    // The tab that gave the case up still queues for it.
    first.lock.close();
    await flush();
    expect(second.last()).toBe("owner");
    expect([...first.errors, ...second.errors]).toEqual([]);
  });

  it("ignores 'Edit here instead' in the editing tab", async () => {
    const locks = new FakeLockManager();
    const first = openTab(locks, "a");
    await flush();
    first.lock.takeOver();
    await flush();
    expect(first.states).toEqual(["owner"]);
  });

  it("lets a reloaded editing tab take its case back", async () => {
    const locks = new FakeLockManager();
    const first = openTab(locks, "a");
    await flush();
    const second = openTab(locks, "a");
    await flush();
    // The reload lets the lock go; the waiting tab gets it, then the reloaded tab reclaims it.
    first.lock.close();
    await flush();
    const reloaded = openTab(locks, "a", true);
    await flush();
    expect(reloaded.states).toEqual(["owner"]);
    expect(second.states).toEqual(["shadowed", "owner", "shadowed"]);
  });

  it("keeps the locks of two cases apart", async () => {
    const locks = new FakeLockManager();
    const first = openTab(locks, "a");
    const other = openTab(locks, "b");
    await flush();
    expect(first.states).toEqual(["owner"]);
    expect(other.states).toEqual(["owner"]);
  });

  it("leaves the queue when a read-only tab closes", async () => {
    const locks = new FakeLockManager();
    const first = openTab(locks, "a");
    await flush();
    const second = openTab(locks, "a");
    await flush();
    second.lock.close();
    first.lock.close();
    await flush();
    const third = openTab(locks, "a");
    await flush();
    expect(third.states).toEqual(["owner"]);
    expect(second.states).toEqual(["shadowed"]);
  });
});
