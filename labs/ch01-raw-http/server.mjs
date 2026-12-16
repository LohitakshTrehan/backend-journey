import net from 'node:net';

const PORT = Number(process.env.PORT ?? 3000);

const server = net.createServer((socket) => {
  // 5. TODO: a client can reset the connection at any moment. Handle the socket's 'error'
  //    event, or that one client's error crashes the whole server.
  socket.once('data', (chunk) => {
    const request = chunk.toString('utf8');
    console.log(request); // 1. Look at what the client actually sent.

    // 2. TODO: read the method and path from the first line, e.g. "GET /time HTTP/1.1".
    // 3. TODO: choose a status, a content type and a body for "/", "/time" and anything else.
    //    A path that won't decode, such as "/%", gets 400 instead of crashing the server.
    // 4. TODO: write the response: a status line, headers, a blank line, then the body.
    //    Every line ends with "\r\n". Content-Length is the body's size in bytes.
    socket.end();
  });
});

server.listen(PORT, () => console.log(`listening on http://localhost:${PORT}`));
