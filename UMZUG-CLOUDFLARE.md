# Umzug von GitHub Pages zu Cloudflare Pages

Stand: 15.12.2026. Die Website hat keinen Build-Schritt. `build-web.sh` legt nur die Dateien in `dist/`, die die Seite braucht
(ohne ios-app, tests, supabase, email). Die größte Datei ist die ONNX-Runtime (21 MB, Grenze bei Cloudflare Pages: 25 MiB je Datei).

## Einstellungen in Cloudflare (Workers & Pages, Projekt „drobe“, mit Git verbunden)
- Repository: jawnz-de/Drobe, Branch `main`, Root directory: `/`
- Build command: `sh build-web.sh`
- Deploy command: `npx wrangler deploy` (liest `wrangler.jsonc`, dort steht `dist` als Ordner mit den Dateien)
- Keine Umgebungsvariablen nötig

## DNS-Einträge, die beim Wechsel der Nameserver erhalten bleiben müssen (E-Mail über iCloud)
| Typ | Name | Wert |
|---|---|---|
| MX | jawnz.de | mx01.mail.icloud.com (Priorität 10) |
| MX | jawnz.de | mx02.mail.icloud.com (Priorität 10) |
| TXT | jawnz.de | `apple-domain=O89ICtuIkGPdpy3B` |
| TXT | jawnz.de | `v=spf1 include:icloud.com ~all` |
| CNAME | sig1._domainkey | sig1.dkim.jawnz.de.at.icloudmailadmin.com (nur DNS, nicht über Cloudflare leiten) |

Die Einträge für die Website (jawnz.de und www) zeigen danach auf das Pages-Projekt statt auf github.io.
Domain und Nameserver liegen bei INWX.

## Reihenfolge
1. Pages-Projekt anlegen, Testadresse `*.pages.dev` prüfen (Anmelden, Feed, Hochladen, Freistellen).
2. Domain jawnz.de bei Cloudflare hinzufügen (Free), E-Mail-Einträge aus der Tabelle prüfen.
3. Bei INWX die Nameserver auf die beiden von Cloudflare ändern.
4. Im Pages-Projekt die eigene Domain jawnz.de (und www) hinzufügen.
5. Erst wenn jawnz.de von Cloudflare kommt: bei GitHub unter Settings → Pages die eigene Domain entfernen, Datei `CNAME` löschen.
