import http from 'node:http';
const port = Number(process.env.PORT || 4173);
http.createServer((_req, res) => {
  res.writeHead(501, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ error: 'not_implemented' }));
}).listen(port, '127.0.0.1');
