const http = require('http');
const https = require('https');

const API_KEY = 'AIzaSyBmAb74WEDXS4EBjZ3KraTwDuITgcO0pVU';
const PORT = process.env.PORT || 3000;

const server = http.createServer((req, res) => {
  // CORS headers — allow any origin
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname;
  const params = url.searchParams;

  // Only allow Places API endpoints
  if (!path.startsWith('/places/')) {
    res.writeHead(404);
    res.end(JSON.stringify({ error: 'Not found' }));
    return;
  }

  // Map /places/nearbysearch -> nearbysearch/json etc.
  const endpoint = path.replace('/places/', '');
  params.set('key', API_KEY);

  const googleUrl = `https://maps.googleapis.com/maps/api/place/${endpoint}/json?${params.toString()}`;

  https.get(googleUrl, (gRes) => {
    let data = '';
    gRes.on('data', chunk => data += chunk);
    gRes.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(data);
    });
  }).on('error', (e) => {
    res.writeHead(500);
    res.end(JSON.stringify({ error: e.message }));
  });
});

server.listen(PORT, () => {
  console.log(`Proxy läuft auf Port ${PORT}`);
});
