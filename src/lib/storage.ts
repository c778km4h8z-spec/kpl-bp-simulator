// localStorage 在隐私模式、微信内置浏览器里可能抛错；这里统一吞掉，让功能降级而不是崩溃。
export function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function save(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
export function loadJson<T>(key: string, fallback: T): T {
  const raw = load(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
