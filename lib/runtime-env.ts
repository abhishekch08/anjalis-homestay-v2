export type HomestayRuntimeEnv = {
  DB?: D1Database;
  HOMESTAY_PIN?: string;
  SESSION_SECRET?: string;
};

const ENV_KEY = "__ANJALI_HOMESTAY_ENV__";

export function setRuntimeEnv(value: HomestayRuntimeEnv) {
  (globalThis as unknown as Record<string, unknown>)[ENV_KEY] = value;
}

export function getRuntimeEnv(): HomestayRuntimeEnv {
  return ((globalThis as unknown as Record<string, unknown>)[ENV_KEY] ?? {}) as HomestayRuntimeEnv;
}
