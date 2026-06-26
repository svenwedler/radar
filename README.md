# AkquiseRadar + WhatsApp-CRM

## Start

```
npm install
npm start
```

Server läuft auf `http://localhost:3000` und stellt zwei Seiten bereit:

- `/index.html` — Lead-Finder (Google Places API)
- `/crm.html` — WhatsApp-CRM (Pipeline, Notizen, Wiedervorlagen, Chat)

## WhatsApp verbinden

Beim ersten Start zeigt `/crm.html` oben rechts "Nicht verbunden" — anklicken öffnet
einen QR-Code. Mit dem Handy: WhatsApp → Einstellungen → Verknüpfte Geräte →
Gerät verknüpfen → Code scannen. Die Session wird danach lokal in `auth_info/`
gespeichert, ein erneuter Scan ist nur nach Logout/Löschen von `auth_info/` nötig.

Es wird **keine** offizielle WhatsApp Business API verwendet — die Verbindung
läuft über dieselbe Web-Protokoll-Anbindung wie WhatsApp Web (Bibliothek:
`@whiskeysockets/baileys`), also über deinen eigenen WhatsApp-Account.

## Deployment (z.B. Railway)

Wichtig: `auth_info/` (WhatsApp-Session) und `data.db` (Leads/Notizen/Wiedervorlagen)
müssen auf einem **persistenten Volume** liegen — sonst ist nach jedem Neustart/Deploy
die WhatsApp-Verbindung weg (neuer QR-Scan nötig) und alle CRM-Daten gelöscht.
Pfade lassen sich über die Env-Vars `WA_AUTH_DIR` und `DB_PATH` umleiten.

`GOOGLE_PLACES_API_KEY` kann optional per Env-Var gesetzt werden (sonst wird
der im Code hinterlegte Key verwendet).
