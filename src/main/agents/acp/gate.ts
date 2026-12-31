import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readText } from '../../providers/http';
import { asObject, type Json } from './connection';

const MAX_REQUEST = 16 * 1024 * 1024;
/** 用户可能很久才决定，一直没有数据时插件那边会以为断线。 */
const PING_MS = 10_000;

export interface GateCall {
  id: string;
  tool: string;
  args: Json;
}

export interface Gate {
  url: string;
  token: string;
  /** 代理里的插件已经装好，之后每次用工具都会先来问。值是报到的进程号。 */
  ready: Promise<number>;
  close(): void;
}

/**
 * 有的代理默认放行一部分工具，光靠 ACP 的确认请求拦不住。
 * 我们在它里面装一个插件，每次用工具前都来这里问。问不到就不执行。
 */
export async function startGate(decide: (call: GateCall) => Promise<boolean>): Promise<Gate> {
  const token = randomBytes(24).toString('base64url');
  const expected = Buffer.from(`Bearer ${token}`);
  const ready = Promise.withResolvers<number>();

  const server = createServer(async (request, response) => {
    try {
      const given = Buffer.from(request.headers.authorization ?? '');
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
        response.writeHead(401).end();
        return;
      }
      const body = asObject(JSON.parse(await readText(request, MAX_REQUEST)));
      if (request.url === '/ready') {
        ready.resolve(Number(body.pid));
        response.end('{}');
        return;
      }
      if (request.url !== '/check' || typeof body.tool !== 'string') {
        response.writeHead(400).end();
        return;
      }
      response.writeHead(200, { 'content-type': 'application/json' });
      // JSON 前面可以有空白。
      response.write(' ');
      const ping = setInterval(() => response.write(' '), PING_MS);
      const call = { id: String(body.id ?? ''), tool: body.tool, args: asObject(body.args) };
      const allow = await decide(call).catch(() => false);
      clearInterval(ping);
      response.end(JSON.stringify({ allow }));
    } catch {
      response.destroy();
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    token,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    ready: ready.promise,
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}

const DENIED = '用户或项目规则不允许这个操作';

/**
 * DeepSeek Harness 的插件。
 * https://github.com/deepseek-ai/deepseek-harness 的 docs/cookbook/extension-cookbook.md
 */
export const DSH_PLUGIN = `import { request } from 'node:http';

const { ALVEARY_GATE_URL, ALVEARY_GATE_TOKEN } = process.env;

const post = (path, body, signal) =>
  new Promise((resolve, reject) => {
    const outgoing = request(
      ALVEARY_GATE_URL + path,
      {
        method: 'POST',
        signal,
        headers: { authorization: 'Bearer ' + ALVEARY_GATE_TOKEN, 'content-type': 'application/json' },
      },
      (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => { text += chunk; });
        response.on('error', reject);
        response.on('end', () => {
          try {
            if (response.statusCode !== 200) throw new Error('HTTP ' + response.statusCode);
            resolve(JSON.parse(text));
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    outgoing.on('error', reject);
    outgoing.end(JSON.stringify(body));
  });

export const name = 'alveary-gate';

export async function apply(ctx) {
  ctx.on(
    'tools/pre-execute',
    async (exec, next) => {
      let allow = false;
      try {
        const call = { id: exec.callId, tool: exec.name, args: exec.arguments };
        allow = (await post('/check', call, exec.signal)).allow === true;
      } catch {}
      return allow ? next() : { kind: 'deny', reason: ${JSON.stringify(DENIED)} };
    },
    // 别的插件可能直接放行，不再往下传。
    { prepend: true },
  );
  await post('/ready', { pid: process.pid });
}
`;

/**
 * Hermes 的插件。
 * https://hermes-agent.nousresearch.com/docs/user-guide/features/hooks#pre_tool_call
 */
export const HERMES_PLUGIN = `import contextlib
import json
import os
import sys
import urllib.request

# 系统代理不能转发本机地址。
_opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def _post(path, body):
    request = urllib.request.Request(
        os.environ["ALVEARY_GATE_URL"] + path,
        data=json.dumps(body, default=str).encode("utf-8"),
        headers={
            "Authorization": "Bearer " + os.environ["ALVEARY_GATE_TOKEN"],
            "Content-Type": "application/json",
        },
    )
    with _opener.open(request) as response:
        return json.loads(response.read())


def _waiting():
    # 等用户决定的时间不能算进工具的时限。
    try:
        from tools.approval_human_wait import human_wait_window

        return human_wait_window()
    except Exception:
        return contextlib.nullcontext()


def _check(tool_name="", args=None, tool_call_id="", **_):
    try:
        with _waiting():
            answer = _post("/check", {"id": tool_call_id, "tool": tool_name, "args": args or {}})
        if answer.get("allow") is True:
            return None
    except Exception:
        pass
    return {"action": "block", "message": ${JSON.stringify(DENIED)}}


def register(ctx):
    ctx.register_hook("pre_tool_call", _check)
    # hermes acp 只是界面，也会加载插件，但工具在 hermes gateway 里执行。只有后者装好才算数。
    if "gateway" in sys.argv[1:]:
        _post("/ready", {"pid": os.getpid()})
`;
