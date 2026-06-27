const path = require('node:path');
const http = require('node:http');
const express = require('express');
const { Server: SocketIOServer } = require('socket.io');

const { leads, notes, reminders, templates, messages } = require('./lib/db');
const whatsapp = require('./lib/whatsapp');
const auth = require('./lib/auth');

const PLACES_API_KEY = process.env.GOOGLE_PLACES_API_KEY || 'AIzaSyBmAb74WEDXS4EBjZ3KraTwDuITgcO0pVU';
const PORT = process.env.PORT || 3000;

const app = express();
app.use(express.json());
app.use(auth.sessionMiddleware);

// ---- Auth ----
app.get('/login.html', (req, res) => res.sendFile(path.join(__dirname, 'public', 'login.html')));
app.post('/api/login', auth.login);
app.post('/api/logout', auth.logout);

app.use(auth.requireAuth);
app.use(express.static(path.join(__dirname, 'public')));

// ---- Google Places CORS proxy (used by the lead finder) ----
app.get('/places/:endpoint', async (req, res) => {
  const { endpoint } = req.params;
  const allowed = ['nearbysearch', 'details', 'textsearch'];
  if (!allowed.includes(endpoint)) {
    return res.status(404).json({ error: 'Not found' });
  }
  const params = new URLSearchParams(req.query);
  params.set('key', PLACES_API_KEY);
  const googleUrl = `https://maps.googleapis.com/maps/api/place/${endpoint}/json?${params.toString()}`;
  try {
    const gRes = await fetch(googleUrl);
    const data = await gRes.json();
    res.json(data);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ---- Leads ----
app.get('/api/leads', (req, res) => {
  res.json(leads.list(req.query.status));
});

app.post('/api/leads', (req, res) => {
  const { name, phone, address, type, rating, maps_url } = req.body;
  if (!name) return res.status(400).json({ error: 'name ist erforderlich' });
  res.status(201).json(leads.create({ name, phone, address, type, rating, maps_url }));
});

app.get('/api/leads/:id', (req, res) => {
  const lead = leads.get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead nicht gefunden' });
  res.json({
    ...lead,
    notes: notes.listForLead(lead.id),
    reminders: reminders.listForLead(lead.id),
    messages: messages.listForLead(lead.id),
  });
});

app.patch('/api/leads/:id', (req, res) => {
  const lead = leads.update(req.params.id, req.body);
  res.json(lead);
});

app.delete('/api/leads/:id', (req, res) => {
  leads.remove(req.params.id);
  res.status(204).end();
});

// ---- Notes ----
app.post('/api/leads/:id/notes', (req, res) => {
  const { text } = req.body;
  if (!text) return res.status(400).json({ error: 'text ist erforderlich' });
  res.status(201).json(notes.create(req.params.id, text));
});

app.delete('/api/notes/:id', (req, res) => {
  notes.remove(req.params.id);
  res.status(204).end();
});

// ---- Reminders ----
app.get('/api/reminders/today', (req, res) => {
  res.json(reminders.listDueToday());
});

app.post('/api/leads/:id/reminders', (req, res) => {
  const { due_date, text } = req.body;
  if (!due_date) return res.status(400).json({ error: 'due_date ist erforderlich' });
  res.status(201).json(reminders.create(req.params.id, { due_date, text }));
});

app.patch('/api/reminders/:id', (req, res) => {
  res.json(reminders.setDone(req.params.id, req.body.done));
});

app.delete('/api/reminders/:id', (req, res) => {
  reminders.remove(req.params.id);
  res.status(204).end();
});

// ---- Templates ----
app.get('/api/templates', (req, res) => {
  res.json(templates.list());
});

app.post('/api/templates', (req, res) => {
  const { name, body } = req.body;
  if (!name || !body) return res.status(400).json({ error: 'name und body sind erforderlich' });
  res.status(201).json(templates.create(name, body));
});

app.put('/api/templates/:id', (req, res) => {
  const { name, body } = req.body;
  res.json(templates.update(req.params.id, { name, body }));
});

app.delete('/api/templates/:id', (req, res) => {
  templates.remove(req.params.id);
  res.status(204).end();
});

// ---- WhatsApp ----
app.get('/api/whatsapp/status', (req, res) => {
  res.json(whatsapp.getStatus());
});

app.post('/api/leads/:id/send', async (req, res) => {
  const lead = leads.get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead nicht gefunden' });
  const { text } = req.body;
  if (!text) return res.status(400).json({ error: 'text ist erforderlich' });
  try {
    const saved = await whatsapp.sendToLead(lead, text);
    res.status(201).json(saved);
  } catch (e) {
    res.status(409).json({ error: e.message });
  }
});

// ---- Server + realtime ----
const httpServer = http.createServer(app);
const io = new SocketIOServer(httpServer);

io.engine.use(auth.sessionMiddleware);
io.use((socket, next) => {
  const session = socket.request.session;
  if (session && session.authenticated) return next();
  next(new Error('unauthorized'));
});

io.on('connection', (socket) => {
  socket.emit('wa:status', whatsapp.getStatus());
});

whatsapp.on('qr', (qr) => io.emit('wa:qr', qr));
whatsapp.on('status', (status) => io.emit('wa:status', status));
whatsapp.on('message', (payload) => io.emit('wa:message', payload));

httpServer.listen(PORT, () => {
  console.log(`AkquiseRadar läuft auf Port ${PORT}`);
  whatsapp.start().catch((e) => console.error('WhatsApp-Start fehlgeschlagen:', e));
});
