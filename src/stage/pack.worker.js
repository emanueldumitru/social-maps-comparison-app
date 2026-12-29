import { pack } from './pack.js';

self.onmessage = ({ data }) => { const { id, host, guest, options } = data; self.postMessage({ id, ...pack(host, guest, options) }); };
