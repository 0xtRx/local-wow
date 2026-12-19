// Small crypto layer for LocalWOW apps. Browsers only offer crypto.subtle on HTTPS or localhost; on plain
// http in the LAN the same algorithms run from the bundled @noble libraries (MIT, see noble-LICENSE.txt).
(() => {
  const subtle = window.isSecureContext && window.crypto && crypto.subtle;
  let noble = null;
  function loadNoble() {
    if (window.Noble) return Promise.resolve(window.Noble);
    if (!noble) noble = new Promise((res, rej) => { const s = document.createElement("script"); s.src = "/static/vendor/noble.js"; s.onload = () => res(window.Noble); s.onerror = () => rej(new Error("noble.js could not be loaded")); document.head.appendChild(s); });
    return noble;
  }
  const enc = new TextEncoder();
  const bytes = x => typeof x === "string" ? enc.encode(x) : x instanceof Uint8Array ? x : new Uint8Array(x);
  // AES-256-GCM key from a passphrase (PBKDF2-SHA256). Returns {seal(data) -> iv|ct, open(iv|ct) -> data}.
  async function aesFromPassphrase(pass, salt, iterations) {
    if (subtle) {
      const base = await subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveKey"]);
      const key = await subtle.deriveKey({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      return {
        async seal(data) { const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv }, key, bytes(data))); const o = new Uint8Array(12 + ct.length); o.set(iv); o.set(ct, 12); return o; },
        async open(b) { b = bytes(b); return new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: b.subarray(0, 12) }, key, b.subarray(12))); },
      };
    }
    const N = await loadNoble();
    const raw = await N.pbkdf2Async(N.sha256, enc.encode(pass), salt, { c: iterations, dkLen: 32, asyncTick: 20 });
    return {
      async seal(data) { const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = N.gcm(raw, iv).encrypt(bytes(data)); const o = new Uint8Array(12 + ct.length); o.set(iv); o.set(ct, 12); return o; },
      async open(b) { b = bytes(b); try { return N.gcm(raw, b.subarray(0, 12)).decrypt(b.subarray(12)); } catch { throw new DOMException("decrypt failed", "OperationError"); } },
    };
  }
  async function hash(alg, data) {
    if (subtle) return new Uint8Array(await subtle.digest({ sha1: "SHA-1", sha256: "SHA-256", sha512: "SHA-512" }[alg], bytes(data)));
    const N = await loadNoble(); return N[alg](bytes(data));
  }
  async function hmac(alg, key, msg) {
    if (subtle) {
      const k = await subtle.importKey("raw", bytes(key), { name: "HMAC", hash: { sha1: "SHA-1", sha256: "SHA-256", sha512: "SHA-512" }[alg] }, false, ["sign"]);
      return new Uint8Array(await subtle.sign("HMAC", k, bytes(msg)));
    }
    const N = await loadNoble(); return N.hmac(N[alg], bytes(key), bytes(msg));
  }
  const hex = b => [...b].map(x => x.toString(16).padStart(2, "0")).join("");
  window.LWCrypto = { aesFromPassphrase, hash, hmac, hex, native: !!subtle };
})();
