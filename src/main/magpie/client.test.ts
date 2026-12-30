import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { getMagpieStatus } from './client';

let server: Server | undefined;
const serve = async (listener: RequestListener) => {
  const created = createServer(listener);
  server = created;
  await new Promise<void>((resolve) => created.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(created.address() as AddressInfo).port}`;
};
const close = () =>
  new Promise<void>((resolve) => {
    if (server) server.close(() => resolve());
    else resolve();
    server = undefined;
  });
afterEach(close);

describe('getMagpieStatus', () => {
  it('separates routing groups from models and sends no browser headers', async () => {
    let headers: string[] = [];
    const url = await serve((request, response) => {
      headers = Object.keys(request.headers);
      response.end(
        JSON.stringify({
          data: [{ id: 'group/daily' }, { id: 'deepseek/chat', owned_by: 'deepseek' }, null],
        }),
      );
    });
    expect(await getMagpieStatus(url)).toEqual({
      state: 'online',
      url,
      groups: [{ id: 'group/daily', provider: 'group' }],
      models: [{ id: 'deepseek/chat', provider: 'deepseek' }],
    });
    expect(headers.filter((name) => name.startsWith('sec-fetch') || name === 'origin')).toEqual([]);
  });

  it('is offline when nothing listens', async () => {
    const url = await serve(() => {});
    await close();
    expect(await getMagpieStatus(url)).toEqual({ state: 'offline', url });
  });

  it('reports a service that is not magpie', async () => {
    const url = await serve((_request, response) => response.end('<html>'));
    expect(await getMagpieStatus(url)).toMatchObject({ state: 'error', message: 'Invalid JSON' });
  });
});
