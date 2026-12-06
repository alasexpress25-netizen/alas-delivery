// Browser-native shim for cross-fetch.
// Prevents cross-fetch/dist/browser-ponyfill.js from executing `this.fetch = false`
// on a prototype chain whose `window.fetch` property is getter-only.
const nativeFetch = (...args) => globalThis.fetch(...args);
const NativeHeaders = globalThis.Headers;
const NativeRequest = globalThis.Request;
const NativeResponse = globalThis.Response;

export {
  nativeFetch as fetch,
  NativeHeaders as Headers,
  NativeRequest as Request,
  NativeResponse as Response,
};

export default nativeFetch;
