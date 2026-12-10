/**
 * Zet aanmeldingen van de festivalsite in deze Google Sheet.
 *
 * De volgende regel beperkt het script tot alleen deze ene Sheet (anders vraagt Google toegang tot al je Sheets):
 * @OnlyCurrentDoc
 *
 * Instellen (eenmalig):
 *  1. Maak een nieuwe Google Sheet → Extensies → Apps Script. Plak deze hele code erin en sla op.
 *  2. Kies bovenin de functie "instellen" en klik op Uitvoeren. Geef toestemming.
 *     De tabbladen worden gemaakt en in het uitvoeringslogboek staat je geheime code.
 *  3. Implementeren → Nieuwe implementatie → Web-app.
 *     Uitvoeren als: "Ik". Wie heeft toegang: "Iedereen". Kopieer de URL (eindigt op /exec).
 *  4. Zet in Netlify bij Environment variables:  SHEETS_URL = de URL,  SHEETS_GEHEIM = de geheime code.
 *  5. Deel de Sheet met Ine, Arthur en Valentijn.
 *
 * Later iets aan deze code veranderd? Implementeren → Implementaties beheren → potlood → Nieuwe versie.
 */

var TABBEN = {
  aanwezig: {
    naam: 'Aanwezigheid',
    koppen: ['Aangemeld op', 'Naam', 'Personen', 'Vrijdag', 'Zaterdag', 'Kamperen', 'Opmerking', 'ID'],
    rij: function (d) { return [tijd(d), t(d.naam), d.personen, dag(d, 'vrijdag'), dag(d, 'zaterdag'), t(d.kamperen), t(d.opmerking), t(d.id)]; }
  },
  act: {
    naam: 'Acts',
    koppen: ['Aangemeld op', 'Naam', 'Soort', 'Omschrijving', 'Duur', 'Vrijdag', 'Zaterdag', 'Nodig', 'ID'],
    rij: function (d) { return [tijd(d), t(d.naam), t(d.soort), t(d.omschrijving), t(d.duur), dag(d, 'vrijdag'), dag(d, 'zaterdag'), t(d.nodig), t(d.id)]; }
  }
};

function tijd(d) { return new Date(d.ts); }
function dag(d, naam) { return (d.dagen || []).indexOf(naam) >= 0 ? 'ja' : ''; }
// De ' ervoor maakt er altijd gewone tekst van: niemand kan zo een formule insturen
function t(v) { return v ? "'" + v : ''; }

function instellen() {
  var boek = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(TABBEN).forEach(function (type) {
    var blad = tabblad(boek, type);
    if (blad.getLastRow() <= 1) maakKoppen(blad, TABBEN[type]);   // nog leeg: kolommen (opnieuw) goedzetten
  });

  var o = boek.getSheetByName('Overzicht') || boek.insertSheet('Overzicht', 0);
  var A = "'Aanwezigheid'!", personen = A + 'C2:C';
  o.getRange('A1:B7').setValues([
    ['Overzicht', ''],
    ['Personen op vrijdag', '=SUMIF(' + A + 'D2:D;"ja";' + personen + ')'],
    ['Personen op zaterdag', '=SUMIF(' + A + 'E2:E;"ja";' + personen + ')'],
    ['Personen die kamperen', '=SUMIF(' + A + 'F2:F;"ja";' + personen + ')'],
    ['Kamperen: weet nog niet', '=SUMIF(' + A + 'F2:F;"weet nog niet";' + personen + ')'],
    ['Aanmeldingen totaal', '=COUNTA(' + A + 'H2:H)'],
    ['Acts totaal', "=COUNTA('Acts'!I2:I)"]
  ]);
  o.getRange('A1').setFontWeight('bold').setFontSize(14);
  o.setColumnWidth(1, 220);

  var eigenschappen = PropertiesService.getScriptProperties();
  var geheim = eigenschappen.getProperty('GEHEIM');
  if (!geheim) {
    geheim = Utilities.getUuid() + Utilities.getUuid();
    eigenschappen.setProperty('GEHEIM', geheim);
  }
  Logger.log('Zet dit in Netlify bij SHEETS_GEHEIM:\n' + geheim);
}

function tabblad(boek, type) {
  var tab = TABBEN[type];
  var blad = boek.getSheetByName(tab.naam);
  if (!blad) {
    blad = boek.insertSheet(tab.naam);
    maakKoppen(blad, tab);
  }
  return blad;
}

function maakKoppen(blad, tab) {
  blad.clear();
  blad.showColumns(1, blad.getMaxColumns());
  blad.getRange(1, 1, 1, tab.koppen.length).setValues([tab.koppen]).setFontWeight('bold');
  blad.setFrozenRows(1);
  blad.hideColumns(tab.koppen.length);   // de ID is alleen nodig om dubbele rijen te voorkomen
}

function doPost(e) {
  var slot = LockService.getScriptLock();
  slot.waitLock(15000);
  try {
    var d = JSON.parse(e.postData.contents);
    var geheim = PropertiesService.getScriptProperties().getProperty('GEHEIM');
    if (!geheim || d.geheim !== geheim) return antwoord({ ok: false, fout: 'geheime code klopt niet' });

    var boek = SpreadsheetApp.getActiveSpreadsheet();
    d.items.forEach(function (item) {
      var tab = TABBEN[item.type];
      if (!tab) return;
      var blad = tabblad(boek, item.type);
      // Staat deze aanmelding er al (bijvoorbeeld na een nieuwe poging)? Dan overslaan.
      if (blad.createTextFinder(item.id).matchEntireCell(true).findNext()) return;
      var rij = tab.rij(item);
      blad.getRange(blad.getLastRow() + 1, 1, 1, rij.length).setValues([rij]);
    });
    SpreadsheetApp.flush();
    return antwoord({ ok: true });
  } catch (fout) {
    return antwoord({ ok: false, fout: String(fout) });
  } finally {
    slot.releaseLock();
  }
}

function antwoord(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
