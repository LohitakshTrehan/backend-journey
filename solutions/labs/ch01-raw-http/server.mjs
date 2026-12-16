import net from 'node:net';
const PORT = Number(process.env.PORT ?? 3000);
const server = net.createServer((socket) => {
  socket.on('error', (err) => console.error('client connection failed:', err.code));
  socket.once('data', (chunk) => {
    const [method, path] = chunk.toString('utf8').split('\r\n')[0].split(' ');
    let status = '404 Not Found', type = 'text/plain; charset=utf-8', body;
    try { body = `no route for ${decodeURIComponent(path)}`; } catch { status = '400 Bad Request'; body = 'bad path'; }
    if (method === 'GET' && path === '/') { status = '200 OK'; body = 'hello from a raw socket'; }
    else if (method === 'GET' && path === '/time') { status = '200 OK'; type = 'application/json'; body = JSON.stringify({ now: new Date().toISOString() }); }
    socket.end(`HTTP/1.1 ${status}\r\nContent-Type: ${type}\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`);
  });
});
server.listen(PORT, () => console.log(`listening on http://localhost:${PORT}`));
