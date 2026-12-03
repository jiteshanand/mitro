// Browser storage used to be keyed "predictor.*". Imported first in main.tsx so every reader
// already sees the "mitro.*" keys and nobody is signed out or loses their theme.
const KEYS = ["user", "needsOnboarding", "referredByCode", "theme", "returnTo"];

for (const store of [localStorage, sessionStorage]) {
  for (const key of KEYS) {
    const old = store.getItem(`predictor.${key}`);
    if (old === null) continue;
    if (store.getItem(`mitro.${key}`) === null) store.setItem(`mitro.${key}`, old);
    store.removeItem(`predictor.${key}`);
  }
}
