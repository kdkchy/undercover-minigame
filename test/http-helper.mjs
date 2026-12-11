import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';

// Actual HTTP handlers + SSE, without binding a listening socket.
class Response extends EventEmitter {
  constructor() { super(); this.headers = {}; this.data = ''; this.statusCode = 200; this.headersSent = false; }
  setHeader(key, value) { this.headers[key.toLowerCase()] = value; }
  writeHead(status, headers) {
    this.statusCode = status;
    for (const [key, value] of Object.entries(headers)) this.setHeader(key, value);
    this.headersSent = true;
    this.emit('headers');
  }
  write(value) { this.data += value; this.emit('data'); return true; }
  end(value = '') { if (Buffer.isBuffer(value)) this.binary = value; this.data += value; this.emit('finish'); this.emit('close'); }
  json() { return JSON.parse(this.data); }
  events(type) {
    return this.data.split('\n\n').filter(chunk => chunk.startsWith(`event: ${type}\n`)).map(chunk => JSON.parse(chunk.split('\ndata: ')[1]));
  }
}
export async function request(server, path, { method = 'GET', cookie, data, origin, raw, contentType = 'application/json', remoteAddress = '192.168.0.2', host = '192.168.0.1:3000' } = {}) {
  const req = Readable.from(raw === undefined ? data === undefined ? [] : [Buffer.from(JSON.stringify(data))] : [Buffer.from(raw)]);
  Object.assign(req, { url: path, method, socket: { remoteAddress }, headers: { host, ...(data !== undefined || raw !== undefined ? { 'content-type': contentType } : {}), ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}) } });
  const res = new Response();
  const done = new Promise(resolve => res.once(path === '/api/events' ? 'headers' : 'finish', resolve));
  server.emit('request', req, res);
  await done;
  return res;
}
export const cookieOf = res => res.headers['set-cookie'].split(';')[0];
