import '@testing-library/jest-dom';
import '@/i18n/config';

// Mock fetch by default to avoid hitting external APIs in tests
import { vi } from 'vitest';

// Browser storage belongs to JSDOM, including on Node versions with native storage.
// Node 24+ ships its own localStorage, unavailable without --localstorage-file, and
// the jsdom environment copies that undefined onto window: every test that touches
// storage then dies on "Cannot read properties of undefined" (found 3 Nov 2026 on
// Node 26; CI pins Node 20, which hid it). When the environment hands us no store,
// install the Web Storage contract in memory rather than let a suite half-run.
const memoryStorage = (): Storage => {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => (map.has(String(k)) ? map.get(String(k))! : null),
    setItem: (k: string, v: string) => { map.set(String(k), String(v)); },
    removeItem: (k: string) => { map.delete(String(k)); },
    clear: () => { map.clear(); },
  } as Storage;
};
for (const name of ['localStorage', 'sessionStorage'] as const) {
  const store = (window[name] as Storage | undefined) ?? memoryStorage();
  Object.defineProperty(window, name, { configurable: true, value: store });
  Object.defineProperty(globalThis, name, { configurable: true, value: store });
}
// A store that cannot round-trip a value is a broken harness, not a passing suite.
for (const name of ['localStorage', 'sessionStorage'] as const) {
  const store = globalThis[name];
  store.setItem('__setup_probe__', '1');
  if (store.getItem('__setup_probe__') !== '1') throw new Error(`TEST_SETUP_NO_${name.toUpperCase()}`);
  store.removeItem('__setup_probe__');
  if (store.getItem('__setup_probe__') !== null) throw new Error(`TEST_SETUP_${name.toUpperCase()}_NOT_CLEARABLE`);
}

// JSDOM has no media-query API; responsive components still need the browser contract.
if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = vi.fn((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(() => true),
  }));
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
if (typeof globalThis.IntersectionObserver === 'undefined') {
  globalThis.IntersectionObserver = class {
    root = null;
    rootMargin = '0px';
    scrollMargin = '0px';
    thresholds = [0];
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() { return []; }
  };
}

if (!(global as any).fetch) {
  (global as any).fetch = vi.fn();
}

// Polyfill base64 helpers if missing (Node/JSDOM)
if (!(global as any).atob) {
  (global as any).atob = (b64: string) => (globalThis as any).Buffer.from(b64, 'base64').toString('binary');
}
if (!(global as any).btoa) {
  (global as any).btoa = (str: string) => (globalThis as any).Buffer.from(str, 'binary').toString('base64');
}

// Robust URL.createObjectURL/revokeObjectURL polyfill for tests
(() => {
  const createMockURL = () => vi.fn(() => `blob:mock-url-${Date.now()}-${Math.random()}`);
  const createMockRevoke = () => vi.fn();

  const ensureURLPolyfill = (URLObj: any) => {
    if (!URLObj) return;
    if (typeof URLObj.createObjectURL !== 'function') {
      URLObj.createObjectURL = createMockURL();
    }
    if (typeof URLObj.revokeObjectURL !== 'function') {
      URLObj.revokeObjectURL = createMockRevoke();
    }
  };

  // Ensure globalThis.URL exists and is properly mocked
  if (typeof globalThis.URL === 'undefined') {
    (globalThis as any).URL = {
      createObjectURL: createMockURL(),
      revokeObjectURL: createMockRevoke(),
    };
  } else {
    ensureURLPolyfill((globalThis as any).URL);
  }

  // Ensure window.URL exists and is properly mocked
  if (typeof window !== 'undefined') {
    if (!(window as any).URL) {
      (window as any).URL = {
        createObjectURL: createMockURL(),
        revokeObjectURL: createMockRevoke(),
      };
    } else {
      ensureURLPolyfill((window as any).URL);
    }
  }

  // Also ensure global URL is available for Node.js environment
  if (typeof global !== 'undefined' && !(global as any).URL) {
    (global as any).URL = {
      createObjectURL: createMockURL(),
      revokeObjectURL: createMockRevoke(),
    };
  }
})();
// Minimal SpeechSynthesisUtterance mock
if (typeof (globalThis as any).SpeechSynthesisUtterance === 'undefined') {
  class MockUtterance {
    text: string;
    rate = 1;
    pitch = 1;
    voice: any = null;
    onstart?: () => void;
    onend?: () => void;
    onerror?: (e?: any) => void;
    constructor(text: string) {
      this.text = text;
    }
  }
  ;(globalThis as any).SpeechSynthesisUtterance = MockUtterance as any;
}

// speechSynthesis mock for components/services relying on it
if (typeof window !== 'undefined' && !(window as any).speechSynthesis) {
  const synth: any = {
    speaking: false,
    _lastUtterance: null as any,
    cancel: vi.fn(function (this: any) {
      // Immediately set speaking to false for synchronous state changes
      this.speaking = false;
      if (this._lastUtterance && this._lastUtterance.onend) {
        try { 
          // Call onend immediately for synchronous behavior in tests
          this._lastUtterance.onend(); 
        } catch {}
      }
      this._lastUtterance = null;
    }),
    speak: vi.fn(function (this: any, utterance?: any) {
      this._lastUtterance = utterance;
      this.speaking = true;
      try { utterance?.onstart?.(); } catch {}
      // Auto-complete to simulate end of speech in tests
      queueMicrotask(() => {
        try { utterance?.onend?.(); } catch {}
        this.speaking = false;
      });
    }),
    getVoices: () => [
      { name: 'Test EN', lang: 'en-US' },
      { name: 'Child Friendly', lang: 'en-US' },
    ],
  };
  (window as any).speechSynthesis = synth as any;
}

// Mock Audio API to avoid playback errors in JSDOM
if (typeof window !== 'undefined' && !(window as any).Audio) {
  (window as any).Audio = function (this: any, src?: string) {
    this.src = src || '';
    this.preload = '';
    this.volume = 1;
    this.paused = true;
    this.currentTime = 0;
    this._listeners = {} as Record<string, Function[]>;
    this.play = vi.fn(() => {
      this.paused = false;
      return Promise.resolve();
    });
    this.pause = vi.fn(() => {
      this.paused = true;
      (this._listeners['pause'] || []).forEach((fn: any) => fn());
    });
    this.addEventListener = (ev: string, fn: any) => {
      (this._listeners[ev] ||= []).push(fn);
    };
    this.removeEventListener = (ev: string, fn: any) => {
      this._listeners[ev] = (this._listeners[ev] || []).filter((f: any) => f !== fn);
    };
  } as any;
}

// Mock AudioContext to satisfy mobile audio initialization
if (typeof window !== 'undefined') {
  class MockAudioContext {
    state = 'running';
    resume = vi.fn(async () => { this.state = 'running'; });
    close = vi.fn(async () => { this.state = 'closed'; });
  }
  (window as any).AudioContext = MockAudioContext as any;
  (window as any).webkitAudioContext = MockAudioContext as any;
}

// Stub Media Session and Network Information APIs used by mobile audio manager
if (typeof navigator !== 'undefined') {
  if (!('mediaSession' in navigator)) {
    (navigator as any).mediaSession = { setActionHandler: vi.fn() };
  }
  if (!(navigator as any).connection) {
    (navigator as any).connection = {
      effectiveType: '4g',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
  }
}

// Provide a tolerant :contains() selector shim for brittle tests
(() => {
  const originalQS = Document.prototype.querySelector as any;
  const originalQSA = Document.prototype.querySelectorAll as any;
  Document.prototype.querySelector = function (selectors: any) {
    try {
      return originalQS.call(this, selectors);
    } catch (_e) {
      // fallthrough to shim
    }
    if (typeof selectors === 'string' && selectors.includes(':contains(')) {
      const start = selectors.indexOf(':contains(') + 10;
      const end = selectors.indexOf(')', start);
      const raw = end > start ? selectors.slice(start, end) : selectors.slice(start);
      const needle = raw.replace(/^['"]+|['"]+$/g, '').replace(/,/g, '').trim();
      const all = originalQSA.call(this, '*') as any[];
      for (const el of all) {
        if ((el?.textContent || '').includes(needle)) return el;
      }
      return null;
    }
    return originalQS.call(this, selectors);
  } as any;
})();
