# Il codice legacy

Che cosa resta nel web delle versioni di prima, e che cosa farne. È la lista da decidere insieme: finché una voce non ha
una decisione, il suo codice resta.

Su Android la stessa lista è in `docs/POOL.md`, «Che cosa manca» (`dev`, `d819a13`): le pagine Home, Tasks, Search e Add e
quella di archivio e modelli non si raggiungono più, ma sono ancora nel codice. Sul web quelle pagine sono già state tolte:
qui restano i pezzi che le seguivano.

Una regola vale per tutte le voci: **i dati non si toccano**. Quello che una nota o una task ha addosso (archiviata,
modello, fissata, tag, luogo, campi che il web non conosce) resta salvato com'è, perché lo leggono i telefoni, i backup e il
server.

## Già tolto in questo ramo

Solo codice che nessuno chiamava più, se non i suoi test: nell'app non cambia niente.

- Funzioni: `doneOf`, `movedItem` (`noteLists.ts`), `snippetPieces` (`snippet.ts`), `projectTokenAtCursor`,
  `personTokenAtCursor`, `dateWordFor` (`TaskLanguage.ts`), `hasTime`, `hasDuration` (`PoolLine.ts`), `isYours`
  (`people.ts`: la regola è nel core Kotlin, con i suoi test), `nowIso` (`SyncExchange.ts`), la copia del file del database
  (`exportFile`).
- Stili: dodici variabili `--frame-*` della cornice colorata di prima, `--display-font`, `.visually-hidden`.

## 1. Da togliere

Nessuno se ne accorge, o quasi.

| # | Che cosa | Dove | Che cosa cambia |
| --- | --- | --- | --- |
| 1.1 | I tag delle task nel lettore di Add: si leggono dal core ma nessuna pagina li usa | `withTag`, `withoutTag`, `tagsWritten`, `tagVal` in `TaskCore.ts` e `kotlinCore.ts` | Niente |
| 1.2 | Gli indirizzi delle pagine di prima | `routes/home`, `timeline`, `pomodoro`, `archive`, `templates`, `search`, e `?project=` in `navigation.ts` | Un vecchio segnalibro non porta più alle task o alle note |
| 1.3 | Il tema *Material You*, che su un computer è uguale a *Pallino* e si vede solo se era già scelto | `AppSettings.ts`, `themes.ts` | Chi l'aveva vede scritto *Pallino*; i colori sono gli stessi. La scelta va lasciata com'è nei backup: sul telefono *Material You* c'è |
| 1.4 | La storia in `docs/WEB.md`, da «La storia» ai «Prossimi passi»: oltre 1.000 righe su pagine che non ci sono più | `docs/WEB.md` | Resta in git, al tag `path` |

## 2. Da togliere, e da ripensare in un'altra forma

| # | Che cosa | Com'è oggi | In quale altra forma |
| --- | --- | --- | --- |
| 2.1 | **Task dentro il testo** di una nota (`[[ts:…]]`) | Non se ne creano più, ma quelle vecchie si disegnano e si spuntano: circa 400 righe, e un controllo in più mentre si scrive | Le task collegate ci sono già. Le righe vecchie diventano, una volta sola, to-do normali, e la task resta collegata alla nota. Da fare insieme ad Android, che le disegna ancora |
| 2.2 | **Archivio** | Le note archiviate si trovano solo cercandole; *Take out of the archive* nel menu | Un filtro *Archived* nelle note, invece di una pagina |
| 2.3 | **Template** | Quelli salvati si trovano solo cercandoli | *Duplicate* nel menu di una nota: ogni nota può fare da modello |
| 2.4 | **Note fissate** | Il dato c'è (e `setPinned`, che nessuna pagina chiama), ma non si vede: le note vanno per data | Un gruppo *Pinned* in cima all'elenco |
| 2.5 | ***What matters here*** nella pagina di uno spazio | Lo leggeva solo Tidy, che non c'è più: oggi scriverci non fa niente, né sul web né sul telefono | Darlo all'AI che trova le task dette a voce su Android, o toglierlo da tutte e due |
| 2.6 | **`&progetto`** | Funziona ancora accanto a `#progetto` | Solo `#`. Il lettore è condiviso con Android: si decide per tutti e due |

## 3. Potrebbe servire ancora

| # | Che cosa | Perché tenerlo |
| --- | --- | --- |
| 3.1 | `tt` e `nn` in Add (passano da task a nota), `/spazio` (sceglie lo spazio) | Android non li ha più, ma fanno parte dell'Add di prima, quello che piace sul computer: con la tastiera sono più veloci del mouse |
| 3.2 | I passi del database dalla versione 7 alla 17 (`migrations.ts`, `schema/room/`) | Chi riapre Pallino dopo mesi non perde quello che ha scritto. Il passo alla 17 è di questa versione: oggi serve a tutti |
| 3.3 | La pulizia del browser (`forgetRemoved` in `AppContainer.ts`, la vecchia cache, il vecchio indice) | Cancella le chiavi AI rimaste nei browser. Da togliere fra qualche mese |
| 3.4 | La lettura dei backup dalla versione 5 | Sono i file di chi ha un backup vecchio |

## 4. Sembra legacy, ma non lo è

Luoghi (`places`, `location`), tag delle task, tipo e stato delle note, `autoBackup` e i colori di prima nelle impostazioni:
il web non li mostra, ma se non li riportasse com'erano nella sincronizzazione e nei backup li cancellerebbe anche dal
telefono.

Sul server non c'è niente da togliere ora. I tipi di nota `list`, `template` e `bookmark` nell'API sono una promessa a chi
la usa: toglierli è una modifica *Breaking* (`.claude/skills/semver` di pallino-cloud).
