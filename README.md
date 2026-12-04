# KlinikPlan — Dienstplan einfach in den Handy- & PC-Kalender übertragen

Mit **KlinikPlan** wandeln Sie Krankenhaus-Dienstpläne (Intensivstation, Kardiologie-Dienstplan und Stationsbesetzungsplan) in wenigen Klicks in eine fertige Kalenderdatei (`.ics` / iCal) für Ihr **iPhone, Android-Smartphone, Outlook oder Google Kalender** um — **ohne ein Programm installieren zu müssen**.

> **Direkt im Browser starten:**  
> Öffnen Sie einfach die Seite: **https://winconlin.github.io/Klinikkalender/**  
> *(Es muss nichts heruntergeladen oder installiert werden.)*

> **Datenschutz-Garantie (100 % lokal auf Ihrem Gerät):**  
> In diesem Repository sind **keine echten Dienstpläne und keine echten Namen** gespeichert — alle gezeigten Beispiele sind frei erfunden („Mustermann“).  
> Wenn Sie Ihren eigenen Dienstplan (PDF, Foto, Word oder Excel) öffnen, wird die Datei **ausschließlich lokal in Ihrem eigenen Browser** ausgelesen und **niemals an einen fremden Server gesendet**. Auch Ihre Kollegen sehen Ihre hochgeladenen Dateien nicht.

---

## Inhaltsverzeichnis

1. [Was kann KlinikPlan?](#was-kann-klinikplan)
2. [Schritt 1: Eigenen Dienstplan hochladen](#schritt-1-eigenen-dienstplan-hochladen)
3. [Schritt 2: Eigenen Namen auswählen & Kalender prüfen](#schritt-2-eigenen-namen-auswählen--kalender-prüfen)
4. [Schritt 3: Dienstzeiten & Über-Mitternacht-Dienste anpassen](#schritt-3-dienstzeiten--über-mitternacht-dienste-anpassen)
5. [Schritt 4: Kalenderdatei (.ics) herunterladen & ins Handy/Outlook importieren](#schritt-4-kalenderdatei-ics-herunterladen--ins-handyoutlook-importieren)
   - [iPhone / iPad (Apple Kalender)](#iphone--ipad-apple-kalender)
   - [Android (Google Kalender / Samsung Kalender)](#android-google-kalender--samsung-kalender)
   - [Microsoft Outlook (PC, Mac & Web)](#microsoft-outlook-pc-mac--web)
   - [Google Kalender am Computer](#google-kalender-am-computer)
6. [Schritt 5: Was tun, wenn sich der Dienstplan ändert?](#schritt-5-was-tun-wenn-sich-der-dienstplan-ändert)
7. [Häufige Fragen (FAQ)](#häufige-fragen-faq)
8. [Für Administratoren: GitHub Pages & lokaler Start](#für-administratoren-github-pages--lokaler-start)

---

## Was kann KlinikPlan?

- **Liest fast alle Dateiformate aus:** Farbige PDF-Dienstpläne, abfotografierte Pläne bzw. Screenshots (`.jpg`, `.png`, `.webp`), Word-Dateien (`.docx`) sowie Excel-/CSV-Tabellen (`.xlsx`, `.xls`, `.csv`).
- **Für das ganze Team nutzbar:** Oben rechts wählt einfach jede Ärztin und jeder Arzt den eigenen Nachnamen aus — sofort werden nur die eigenen Dienste angezeigt und exportiert.
- **Über-Mitternacht-Dienste richtig im Kalender:** Nachtdienste, Hausdienste und 24h-Dienste enden automatisch am Folgetag (`+1T`) und werden korrekt über zwei Kalendertage eingetragen.
- **Wochenend-Sonderzeiten:** Für Dienste, die samstags/sonntags früher beginnen (z. B. Hausdienst 08:00–08:30 Uhr statt werktags 16:00–08:30 Uhr), lassen sich eigene Wochenendzeiten speichern.
- **Automatische Änderungserkennung:** Laden Sie eine neue Version desselben Monats hoch, erkennt KlinikPlan automatisch neue, geänderte und gestrichene Dienste — beim erneuten Import werden bestehende Kalendereinträge aktualisiert statt verdoppelt.

---

## Schritt 1: Eigenen Dienstplan hochladen

1. Öffnen Sie **https://winconlin.github.io/Klinikkalender/** im Browser (z. B. Chrome, Edge, Safari oder Firefox).
2. Klicken Sie links im Menü auf **„Pläne & Import“**.
3. *(Optional)* Beim ersten Start sind 3 erfundene Demo-Pläne geladen, damit Sie sehen, wie die App aussieht. Klicken Sie rechts über der Tabelle einfach auf **„Demo-Pläne entfernen“**, um nur mit Ihren eigenen Plänen zu arbeiten.
4. Ziehen Sie Ihre Dienstplan-Datei (z. B. PDF oder Foto) in das gestrichelte Feld **oder** klicken Sie auf den grünen Button **„Datei auswählen“**.
5. Oben rechts neben dem Feld können Sie bei Bedarf den **Plantyp** vorgeben (normalerweise reicht **„Automatisch erkennen“**):
   - *Intensivstation (ITS)*
   - *Kardiologie Dienstplan (MED I)* (Spalten Hausdienst / Hintergrund / Visite)
   - *Kardiologie Stationsbesetzung (MED I)* (Wochenplan nach Kalenderwochen)

![Pläne hochladen und verwalten](docs/images/02-plan-import.png)

6. Nach wenigen Sekunden erscheint unterhalb eine **Vorschau aller erkannten Dienste**.
   - Prüfen Sie kurz Ihre erkannten Tage.
   - Falsche Zeilen können Sie mit dem kleinen Papierkorb-Symbol löschen.
7. Klicken Sie auf **„Plan speichern & Kalender aktualisieren“**. Fertig!

> **Tipp:** Sie können mehrere Pläne gleichzeitig laden — z. B. den **Stationsbesetzungsplan** UND den **Dienstplan** desselben Monats. KlinikPlan führt beide automatisch in einem gemeinsamen Kalender zusammen.

---

## Schritt 2: Eigenen Namen auswählen & Kalender prüfen

1. Klicken Sie oben rechts auf das **Namens-Auswahlfeld** (im Beispielbild steht dort „Mustermann“).
2. Wählen Sie **Ihren eigenen Nachnamen** aus der Liste aus.
   - Ihre Auswahl bleibt im Browser dauerhaft gespeichert — beim nächsten Besuch ist Ihr Name bereits vorausgewählt.
3. Klicken Sie links im Menü auf **„Kalender & Dienste“**.

![Monatskalender mit persönlichen Diensten](docs/images/01-kalender-uebersicht.png)

Hier sehen Sie auf einen Blick:
- **Oben:** Anzahl Ihrer Dienste im Monat, geplante Gesamtstunden, Anzahl der Nacht-/24h-Dienste und erkannte Planänderungen.
- **Monatsleiste:** Wechseln Sie mit den Pfeilen `<` und `>` oder den Monats-Buttons zwischen den geladenen Monaten.
- **Abteilungsfilter:** Zeigen Sie *Alle*, nur *ITS*, nur *MED I Dienst* oder nur *MED I Station* an.
- **Ansicht:** Auf dem PC sehen Sie die Monatsübersicht (*Monat*), auf dem Handy oder per Klick auf *Liste* eine übersichtliche Tagesliste.
- **Hinweis `+1T`:** Das kleine blaue **`+1T`** bedeutet, dass dieser Dienst über Mitternacht bis zum nächsten Morgen geht.

---

## Schritt 3: Dienstzeiten & Über-Mitternacht-Dienste anpassen

Falls die voreingestellten Uhrzeiten in Ihrer Klinik abweichen, können Sie jede einzelne Dienstart dauerhaft nach Ihren Wünschen einstellen:

1. Klicken Sie links im Menü auf **„Dienstzeiten“**.
2. Wählen Sie oben den Reiter der gewünschten Abteilung (*Intensivstation (ITS)*, *Kardiologie Dienstplan* oder *Kardiologie Station*).
3. Passen Sie für jedes Dienstkürzel an:
   - **Bezeichnung:** Wie der Termin später in Ihrem Kalender heißen soll (z. B. *Frühdienst Ost*, *Hausdienst MED I*).
   - **Start- & Endzeit:** Uhrzeit von wann bis wann der Dienst geht.
   - **Ganztägig:** Haken setzen für Urlaub (`U`) oder Fortbildung (`FB`).
   - **Mond-Symbol `+1T` (Über Mitternacht):** Haken setzen, wenn der Dienst am nächsten Tag endet (z. B. `20:00` bis `08:30` am Folgetag). Die Stundenzahl rechts wird automatisch berechnet.
   - **Haken `.ics`:** Nur Dienste mit diesem Haken landen in Ihrer Kalenderdatei (z. B. können Sie *Wochenfrei `WF`* einfach deaktiviert lassen).
   - **Sa/So abweichende Zeiten:** Haken setzen, wenn ein Dienst am Wochenende anders startet (z. B. Hausdienst samstags/sonntags ab `08:00` statt `16:00`).
   - **Ort & Erinnerung:** Z. B. `60` Minuten vor Dienstbeginn eine Erinnerung auf dem Handy.
4. Ganz wichtig: Klicken Sie oben rechts auf den grünen Button **„Einstellungen speichern“**.

![Persistierende Dienstzeiten und Über-Mitternacht-Einstellungen](docs/images/05-dienstzeiten.png)

> **Gut zu wissen:** Ihre angepassten Zeiten werden dauerhaft in Ihrem Browser gespeichert und beim nächsten Dienstplan-Import automatisch wieder verwendet.

---

## Schritt 4: Kalenderdatei (.ics) herunterladen & ins Handy/Outlook importieren

Sobald Ihre Dienste im Kalender stimmen, erstellen Sie mit einem Klick die Kalenderdatei:

1. Klicken Sie entweder **oben rechts** auf den grünen Button **„ICS herunterladen“**  
   **oder** öffnen Sie links im Menü **„ICS / iCal Export“** für weitere Optionen (z. B. nur eine bestimmte Abteilung oder nur Änderungen exportieren).
2. Klicken Sie auf **„Kalenderdatei (.ics) herunterladen“**.
3. Auf Ihrem Gerät wird nun eine Datei namens `KlinikPlan_IhrName.ics` gespeichert.

![ICS / iCal Export Ansicht](docs/images/04-ics-export.png)

So bekommen Sie diese Datei in Ihren Kalender:

### iPhone / iPad (Apple Kalender)
1. Öffnen Sie KlinikPlan direkt in **Safari** auf Ihrem iPhone/iPad (oder senden Sie sich die heruntergeladene `.ics`-Datei selbst per E-Mail / AirDrop / WhatsApp).
2. Tippen Sie auf die heruntergeladene Datei `KlinikPlan_IhrName.ics`.
3. Es öffnet sich eine Vorschau aller Termine.
4. Tippen Sie oben auf **„Alle hinzufügen“** (und wählen Sie ggf. Ihren gewünschten Kalender aus, z. B. einen eigenen Kalender *„Dienstplan“*).
5. Alle Dienste erscheinen sofort im Apple Kalender — inklusive Über-Mitternacht-Zeiten und Erinnerungen.

### Android (Google Kalender / Samsung Kalender)
- **Samsung Kalender:** Öffnen Sie die App *Eigene Dateien → Downloads* und tippen Sie direkt auf `KlinikPlan_IhrName.ics` → **„Zum Kalender hinzufügen“**.
- **Google Kalender auf Android:** Die Google-Kalender-App importiert `.ics`-Dateien am zuverlässigsten über den Browser:
  1. Öffnen Sie im Browser [calendar.google.com](https://calendar.google.com) (ggf. im Browser-Menü *Desktopwebsite* aktivieren) oder machen Sie diesen Schritt kurz am PC.
  2. Gehen Sie über das Zahnrad-Symbol ⚙️ oben rechts auf **Einstellungen → Importieren & Exportieren → Datei von meinem Computer auswählen**.
  3. Wählen Sie `KlinikPlan_IhrName.ics`, wählen Sie den Zielkalender und klicken Sie auf **Importieren**.
  4. Nach wenigen Sekunden synchronisiert sich der Kalender automatisch auf Ihr Android-Handy.

### Microsoft Outlook (PC, Mac & Web)
- **Outlook auf Windows / Mac:**  
  Doppelklicken Sie einfach auf die heruntergeladene Datei `KlinikPlan_IhrName.ics` (oder wählen Sie in Outlook *Datei → Öffnen und exportieren → Importieren/Exportieren → iCalendar (.ics) importieren*).
- **Outlook im Browser (Outlook.com / Office 365):**
  1. Öffnen Sie links die **Kalender-Ansicht**.
  2. Klicken Sie links auf **„Kalender hinzufügen“ → „Aus Datei hochladen“**.
  3. Wählen Sie `KlinikPlan_IhrName.ics` und den Zielkalender → **„Importieren“**.

### Google Kalender am Computer
1. Öffnen Sie [calendar.google.com](https://calendar.google.com).
2. Klicken Sie oben rechts auf das **Zahnrad-Symbol ⚙️ → Einstellungen**.
3. Wählen Sie links im Menü **„Importieren & Exportieren“**.
4. Klicken Sie auf **„Datei von meinem Computer auswählen“** und wählen Sie Ihre `KlinikPlan_IhrName.ics`.
5. Wählen Sie den Kalender aus (Tipp: Legen Sie einmalig einen eigenen Kalender namens *„Dienstplan“* an, dann können Sie Dienste farblich hervorheben!).
6. Klicken Sie auf **„Importieren“**.

---

## Schritt 5: Was tun, wenn sich der Dienstplan ändert?

Im Klinikalltag werden Dienstpläne häufig nachträglich geändert (Diensttausch, Krankheit, neue Version). KlinikPlan erledigt das automatisch für Sie:

1. Gehen Sie links auf **„Pläne & Import“** und laden Sie einfach die **neue Version desselben Monats** hoch (z. B. das geänderte PDF).
2. KlinikPlan vergleicht die neue Version automatisch mit der vorherigen und zeigt Ihnen sofort an, was sich geändert hat:
   - **Neu hinzugefügt** (grün)
   - **Geändert** (z. B. Frühdienst → Spätdienst)
   - **Entfallen / Storno** (rot durchgestrichen)
3. Klicken Sie auf **„Plan speichern & Kalender aktualisieren“**.
4. Im Menüpunkt **„Änderungsprotokoll“** sehen Sie alle Änderungen übersichtlich aufgelistet:

![Automatische Änderungserkennung und Delta-ICS](docs/images/03-aenderungen.png)

5. Klicken Sie auf **„Änderungen als Delta-.ics laden“** (oder laden Sie erneut die vollständige `.ics`-Datei herunter).
6. Importieren Sie diese Datei einfach **in denselben Kalender wie vorher**:
   - Jeder Termin hat eine feste, eindeutige Kennung (`UID`) und eine erhöhte Versionsnummer (`SEQUENCE`).
   - Outlook, Apple Kalender und Google Kalender **aktualisieren** dadurch die geänderten Dienste automatisch und **streichen** entfallene Dienste (`STATUS:CANCELLED`), **ohne doppelte Einträge anzulegen**.

---

## Häufige Fragen (FAQ)

**Sehen andere Kollegen oder fremde Personen die Dienstpläne, die ich hochlade?**  
Nein! Die komplette Auswertung passiert direkt in Ihrem Browser auf Ihrem Handy oder Computer. Es gibt keinen zentralen Server, der Ihre PDFs speichert. Jeder Kollege lädt seine Pläne nur für sich selbst im eigenen Browser.

**Muss ich etwas auf meinem Computer installieren?**  
Nein. Sie öffnen einfach die Webseite im Browser — fertig.

**Ich habe den Dienstplan nur als Handyfoto (JPG/PNG) bekommen. Klappt das auch?**  
Ja! KlinikPlan besitzt eine eingebaute Texterkennung (OCR) direkt im Browser. Achten Sie beim Fotografieren auf gutes Licht, scharfe Schrift und dass die Tabelle möglichst gerade fotografiert ist. Prüfen Sie nach dem Auslesen kurz die Vorschau-Tabelle, bevor Sie speichern. *(Am genauesten funktioniert immer die Original-PDF-, Word- oder Excel-Datei.)*

**Bleiben meine Dienstzeiten und importierten Pläne beim nächsten Öffnen erhalten?**  
Ja, solange Sie denselben Browser auf demselben Gerät verwenden und die Browser-Daten nicht löschen. Im privaten/Inkognito-Modus speichert der Browser beim Schließen allerdings keine Daten.

**Kann ich die App auf dem Handy wie eine richtige App starten?**  
Ja! Tippen Sie auf dem iPhone in Safari auf das *Teilen-Symbol → „Zum Home-Bildschirm“* (oder auf Android in Chrome auf das *Menü ⋮ → „Zum Startbildschirm hinzufügen“*).

**Warum sehe ich nach dem ersten Öffnen Namen wie „Mustermann“ oder „Beispiel“?**  
Das sind frei erfundene Demo-Daten zum Ausprobieren, damit im öffentlichen Repository keine echten Daten Ihrer Klinik stehen. Unter **Pläne & Import → „Demo-Pläne entfernen“** können Sie sie mit einem Klick löschen.

---

## Für Administratoren: GitHub Pages & lokaler Start

### Automatische Veröffentlichung über GitHub Pages
Die Seite wird bei jedem Push auf `main` automatisch über `.github/workflows/deploy-pages.yml` gebaut und auf GitHub Pages veröffentlicht:

1. Im GitHub-Repository unter **Settings → Pages → Build and deployment → Source** die Option **GitHub Actions** auswählen.
2. *(Bei einem kostenlosen GitHub-Account muss das Repository auf **Public** stehen.)*
3. Nach Durchlauf des Workflows ist die Anwendung direkt unter `https://winconlin.github.io/Klinikkalender/` erreichbar.

### Optional: Lokaler Start mit Node.js (für Entwicklung)
```bash
npm install --legacy-peer-deps
npm run dev
```
Danach ist die App lokal unter `http://localhost:3000` erreichbar.
