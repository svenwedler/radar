const path = require('node:path');
const EventEmitter = require('node:events');
const QRCode = require('qrcode');
const pino = require('pino');
const { messages: messagesDb, leads: leadsDb } = require('./db');
const { normalizePhone, toJid } = require('./phone');

const AUTH_DIR = process.env.WA_AUTH_DIR || path.join(__dirname, '..', 'auth_info');

function extractText(message) {
  if (!message) return null;
  return (
    message.conversation ||
    message.extendedTextMessage?.text ||
    message.imageMessage?.caption ||
    message.videoMessage?.caption ||
    null
  );
}

class WhatsAppManager extends EventEmitter {
  constructor() {
    super();
    this.sock = null;
    this.connected = false;
    this.qrDataUrl = null;
    this.starting = false;
  }

  getStatus() {
    return { connected: this.connected, qr: this.qrDataUrl };
  }

  async start() {
    if (this.starting) return;
    this.starting = true;

    const {
      default: makeWASocket,
      useMultiFileAuthState,
      DisconnectReason,
      fetchLatestBaileysVersion,
    } = await import('@whiskeysockets/baileys');

    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: 'silent' }),
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, qr, lastDisconnect } = update;

      if (qr) {
        this.qrDataUrl = await QRCode.toDataURL(qr);
        this.connected = false;
        this.emit('qr', this.qrDataUrl);
      }

      if (connection === 'open') {
        this.connected = true;
        this.qrDataUrl = null;
        this.starting = false;
        this.emit('status', this.getStatus());
      }

      if (connection === 'close') {
        this.connected = false;
        this.emit('status', this.getStatus());
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        this.starting = false;
        if (statusCode !== DisconnectReason.loggedOut) {
          setTimeout(() => this.start(), 2000);
        }
      }
    });

    sock.ev.on('messages.upsert', ({ messages, type }) => {
      if (type !== 'notify') return;
      for (const msg of messages) {
        if (!msg.message || msg.key.fromMe) continue;
        const jid = msg.key.remoteJid;
        if (!jid || jid.endsWith('@g.us')) continue;
        const phone = normalizePhone(jid.split('@')[0]);
        const text = extractText(msg.message);
        if (!phone || !text) continue;

        const lead = leadsDb.findByPhone(phone);
        if (!lead) continue;

        const saved = messagesDb.create(lead.id, { direction: 'in', body: text, wa_message_id: msg.key.id });
        this.emit('message', { leadId: lead.id, message: saved });
      }
    });

    this.sock = sock;
  }

  async sendToLead(lead, text) {
    if (!this.sock || !this.connected) {
      throw new Error('WhatsApp ist nicht verbunden. Bitte QR-Code scannen.');
    }
    if (!lead.phone) {
      throw new Error('Lead hat keine Telefonnummer.');
    }
    const result = await this.sock.sendMessage(toJid(lead.phone), { text });
    const saved = messagesDb.create(lead.id, { direction: 'out', body: text, wa_message_id: result?.key?.id });
    return saved;
  }
}

module.exports = new WhatsAppManager();
