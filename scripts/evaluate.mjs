/** 在用 --remote-debugging-port 启动的应用里执行一段表达式，返回结果。 */
export async function evaluate(port, expression) {
  const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const page = pages.find((candidate) => candidate.type === 'page');
  if (!page) return '';
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  const value = await new Promise((resolve) => {
    socket.onmessage = (event) => resolve(JSON.parse(event.data).result?.result?.value ?? '');
    socket.onclose = () => resolve('');
    socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression } }));
  });
  socket.close();
  return value;
}
