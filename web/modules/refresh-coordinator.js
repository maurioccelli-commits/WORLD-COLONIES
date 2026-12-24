(function (root) {
  "use strict";
  function createRefreshCoordinator(options) {
    const config = Object.assign({ timeoutMs: 12000, retries: 1, retryDelayMs: 300, onState: null }, options || {});
    const inFlight = new Map(), states = new Map(), controllers = new Map();
    let generation = 0;
    function publish(key, state, details) {
      const record = Object.assign({ key, state, updatedAt: Date.now() }, details || {});
      states.set(key, record);
      if (typeof config.onState === "function") { try { config.onState(record); } catch (_) {} }
      return record;
    }
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    async function withTimeout(key, task, timeoutMs) {
      const controller = new AbortController();
      controllers.set(key, controller);
      let timer;
      try {
        return await Promise.race([
          Promise.resolve().then(() => task(controller.signal)),
          new Promise((_, reject) => {
            timer = setTimeout(() => {
              controller.abort();
              const error = new Error("La consulta excedió el tiempo permitido.");
              error.code = "REFRESH_TIMEOUT";
              reject(error);
            }, timeoutMs);
          })
        ]);
      } finally {
        if (timer) clearTimeout(timer);
        if (controllers.get(key) === controller) controllers.delete(key);
      }
    }
    function run(key, task, overrides) {
      if (typeof key !== "string" || !key) return Promise.reject(new TypeError("Refresh key is required."));
      if (typeof task !== "function") return Promise.reject(new TypeError("Refresh task must be a function."));
      if (inFlight.has(key)) return inFlight.get(key);
      const opts = Object.assign({}, config, overrides || {}), startedGeneration = generation;
      publish(key, "loading");
      const promise = (async function () {
        let lastError;
        const attempts = Math.max(0, Number(opts.retries) || 0) + 1;
        for (let attempt = 0; attempt < attempts; attempt += 1) {
          try {
            const value = await withTimeout(key, task, Math.max(1, Number(opts.timeoutMs) || 12000));
            if (startedGeneration !== generation) {
              const stale = new Error("Se descartó una respuesta de una sesión anterior.");
              stale.code = "STALE_REFRESH";
              throw stale;
            }
            publish(key, "fresh", { attempt: attempt + 1 });
            return value;
          } catch (error) {
            lastError = error;
            if (startedGeneration !== generation || error && error.code === "STALE_REFRESH") throw error;
            if (attempt + 1 < attempts) {
              publish(key, "retrying", { attempt: attempt + 1, message: error && error.message });
              await wait(Math.max(0, Number(opts.retryDelayMs) || 0) * (attempt + 1));
            }
          }
        }
        publish(key, "error", { attempts, message: lastError && lastError.message });
        throw lastError;
      })().finally(() => { if (inFlight.get(key) === promise) inFlight.delete(key); });
      inFlight.set(key, promise);
      return promise;
    }
    async function runMany(tasks) {
      const entries = Object.entries(tasks || {});
      const results = await Promise.all(entries.map(async ([key, task]) => {
        try { return { key, status: "fulfilled", value: await run(key, task) }; }
        catch (reason) { return { key, status: "rejected", reason }; }
      }));
      return { complete: results.every(result => result.status === "fulfilled"), results };
    }
    function invalidate(key) {
      generation += 1;
      if (key) {
        const controller = controllers.get(key);
        if (controller) controller.abort();
        states.delete(key); inFlight.delete(key);
      } else {
        for (const controller of controllers.values()) controller.abort();
        states.clear(); inFlight.clear();
      }
    }
    function getState(key) { return states.get(key) || { key, state: "pending", updatedAt: null }; }
    return { run, runMany, invalidate, getState };
  }
  root.WCRefreshCoordinator = Object.freeze({ create: createRefreshCoordinator });
})(typeof window !== "undefined" ? window : globalThis);
