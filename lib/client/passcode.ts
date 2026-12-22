// The passcode is remembered on this device so each screen asks only once.
const KEY = "switchy-passcode";

export function loadPasscode(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function savePasscode(passcode: string) {
  try {
    localStorage.setItem(KEY, passcode);
  } catch {
    // Private browsing can refuse storage; the screen then asks again next time.
  }
}

export function forgetPasscode() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}
