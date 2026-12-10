import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalFunctionName, evaluateFormula } from '../src/renderer/src/formula.js';
import { fromOfficeFormula, toOfficeFormula } from '../src/renderer/src/xlsx.js';

const sheet = {
  cells: {
    A1: { raw: 'Beta' }, B1: { raw: 100 },
    A2: { raw: 'Alpha' }, B2: { raw: 200 },
    A3: { raw: 'Beta' }, B3: { raw: 300 },
    A4: { raw: 'Gamma' }, B4: { raw: 400 },
    C1: { raw: 10 }, D1: { raw: 100 },
    C2: { raw: 20 }, D2: { raw: 200 },
    C3: { raw: 30 }, D3: { raw: 300 }
  }
};

test('CERCA.X supporta corrispondenza esatta, ricerca inversa e valori alternativi', () => {
  assert.equal(evaluateFormula('=CERCA.X("beta";A1:A4;B1:B4)', sheet), 100);
  assert.equal(evaluateFormula('=CERCA.X("Beta";A1:A4;B1:B4;"assente";0;-1)', sheet), 300);
  assert.equal(evaluateFormula('=CERCA.X("Delta";A1:A4;B1:B4;"assente")', sheet), 'assente');
  assert.equal(evaluateFormula('=CERCA.X("Delta";A1:A4;B1:B4)', sheet), '#N/A');
});

test('CERCA.X gestisce modalità jolly e corrispondenze numeriche approssimate', () => {
  assert.equal(evaluateFormula('=CERCA.X("Gam*";A1:A4;B1:B4;"assente";2)', sheet), 400);
  assert.equal(evaluateFormula('=CERCA.X(25;C1:C3;D1:D3;;-1)', sheet), 200);
  assert.equal(evaluateFormula('=CERCA.X(25;C1:C3;D1:D3;;1)', sheet), 300);
  assert.equal(evaluateFormula('=CERCA.X(25;C1:C3;D1:D3;;3)', sheet), '#VALUE!');
});

test('CONFRONTA.X restituisce la posizione e supporta ricerca inversa e approssimata', () => {
  assert.equal(evaluateFormula('=CONFRONTA.X("beta";A1:A4)', sheet), 1);
  assert.equal(evaluateFormula('=CONFRONTA.X("Beta";A1:A4;0;-1)', sheet), 3);
  assert.equal(evaluateFormula('=CONFRONTA.X(25;C1:C3;-1)', sheet), 2);
  assert.equal(evaluateFormula('=CONFRONTA.X("Delta";A1:A4)', sheet), '#N/A');
});

test('CERCA.VERT e CERCA.ORIZZ usano l’ordine degli argomenti Excel e le due modalità di ricerca', () => {
  assert.equal(evaluateFormula('=CERCA.VERT("Alpha";A1:B4;2;FALSO)', sheet), 200);
  assert.equal(evaluateFormula('=CERCA.VERT("Gamma";A1:B4;2;FALSO)', sheet), 400);
  assert.equal(evaluateFormula('=CERCA.VERT("Delta";A1:B4;2;FALSO)', sheet), '#N/A');
  assert.equal(evaluateFormula('=CERCA.VERT("Delta";A1:B4;2;VERO)', sheet), 100);
  assert.equal(evaluateFormula('=CERCA.ORIZZ(25;C1:D3;2;FALSO)', sheet), '#N/A');
  assert.equal(evaluateFormula('=CERCA.ORIZZ(100;C1:D3;2;FALSO)', sheet), 200);
  assert.equal(evaluateFormula('=CERCA.ORIZZ(25;C1:D3;2;VERO)', sheet), 20);
  assert.equal(evaluateFormula('=CERCA.VERT("Alpha";A1:B4;3;FALSO)', sheet), '#REF!');
});

test('CONFRONTA supporta corrispondenza approssimata predefinita, esatta, inversa e caratteri jolly', () => {
  const sortedAscending = { cells: { A1: { raw: '10' }, A2: { raw: '20' }, A3: { raw: '30' }, A4: { raw: '40' } } };
  const sortedDescending = { cells: { A1: { raw: '40' }, A2: { raw: '30' }, A3: { raw: '20' }, A4: { raw: '10' } } };
  assert.equal(evaluateFormula('=CONFRONTA(25;A1:A4)', sortedAscending), 2);
  assert.equal(evaluateFormula('=MATCH(25;A1:A4;1)', sortedAscending), 2);
  assert.equal(evaluateFormula('=CONFRONTA(25;A1:A4;0)', sortedAscending), '#N/A');
  assert.equal(evaluateFormula('=CONFRONTA(20;A1:A4;0)', sortedAscending), 2);
  assert.equal(evaluateFormula('=CONFRONTA(25;A1:A4;-1)', sortedDescending), 2);
  assert.equal(evaluateFormula('=CONFRONTA(5;A1:A4;1)', sortedAscending), '#N/A');
  assert.equal(evaluateFormula('=CONFRONTA("b*";A1:A4;0)', sheet), 1);
  assert.equal(evaluateFormula('=CONFRONTA("Beta";A1:A4;2)', sheet), '#VALUE!');
});

test('CERCA vettoriale trova il valore più grande minore o uguale e usa il vettore dei risultati', () => {
  assert.equal(evaluateFormula('=CERCA(25;C1:C3;D1:D3)', sheet), 200);
  assert.equal(evaluateFormula('=CERCA(30;C1:C3;D1:D3)', sheet), 300);
  assert.equal(evaluateFormula('=CERCA(25;C1:C3)', sheet), 20);
  assert.equal(evaluateFormula('=CERCA(5;C1:C3;D1:D3)', sheet), '#N/A');
  assert.equal(evaluateFormula('=CERCA(99;C1:C3;D1:D3)', sheet), 300);
  assert.equal(evaluateFormula('=CERCA(25;C1:D3)', sheet), '#VALUE!');
  assert.equal(evaluateFormula('=CERCA(25;C1:C3;D1:D2)', sheet), '#N/A');
});

test('MEDIA.PIÙ.SE calcola la media con più criteri e rifiuta intervalli di dimensioni diverse', () => {
  assert.equal(evaluateFormula('=MEDIA.PIÙ.SE(B1:B4;A1:A4;"B*")', sheet), 200);
  assert.equal(evaluateFormula('=MEDIA.PIÙ.SE(B1:B4;A1:A4;"B*";B1:B4;">150")', sheet), 300);
  assert.equal(evaluateFormula('=MEDIA.PIÙ.SE(B1:B4;A1:A4;"Assente")', sheet), '#DIV/0!');
  assert.equal(evaluateFormula('=MEDIA.PIÙ.SE(B1:B4;A1:A3;"B*")', sheet), '#VALUE!');
  assert.equal(evaluateFormula('=SOMMA.PIÙ.SE(B1:B4;A1:A3;"B*")', sheet), '#VALUE!');
  assert.equal(evaluateFormula('=CONTA.PIÙ.SE(A1:A4;"B*";B1:B3;">0")', sheet), '#VALUE!');
  assert.equal(evaluateFormula('=MAX.PIÙ.SE(B1:B4;A1:A3;"B*")', sheet), '#VALUE!');
});

test('MATR.SOMMA.PRODOTTO controlla la forma degli intervalli e ignora le voci non numeriche', () => {
  const data = { cells: {
    A1: { raw: '2' }, A2: { raw: 'testo' }, A3: { raw: '' }, A4: { raw: '5' },
    B1: { raw: '10' }, B2: { raw: '3' }, B3: { raw: '7' }, B4: { raw: '4' },
    C1: { raw: '1' }, C2: { raw: '2' }, C3: { raw: '3' }, C4: { raw: '4' }
  } };
  assert.equal(evaluateFormula('=MATR.SOMMA.PRODOTTO(A1:A4;B1:B4)', data), 40);
  assert.equal(evaluateFormula('=MATR.SOMMA.PRODOTTO(A1:A4)', data), 7);
  assert.equal(evaluateFormula('=MATR.SOMMA.PRODOTTO(A1:A4;B1:B3)', data), '#VALUE!');
  assert.equal(evaluateFormula('=MATR.SOMMA.PRODOTTO(A1:B2;A1:D1)', data), '#VALUE!');
  assert.equal(evaluateFormula('=MATR.SOMMA.PRODOTTO()', data), '#VALUE!');
});

test('i conteggi distinguono gli errori, le formule di testo vuoto e le celle vuote', () => {
  const data = { cells: { A1: { raw: '=NON.DISP()' }, A2: { raw: '=SE(VERO;"";"altro")' }, A4: { raw: 'testo' } } };
  assert.equal(evaluateFormula('=CONTA.NUMERI(A1:A4)', data), 0);
  assert.equal(evaluateFormula('=CONTA.VALORI(A1:A4)', data), 3);
  assert.equal(evaluateFormula('=CONTA.VUOTE(A1:A4)', data), 2);
  assert.equal(evaluateFormula('=CONTA.VALORI("")', data), 1);
  assert.equal(evaluateFormula('=CONTA.VUOTE("")', data), 1);
  assert.equal(evaluateFormula('=SE(A2;1;2)', data), 2);
  assert.equal(evaluateFormula('=TESTO.UNISCI(",";VERO;A2:A3)', data), '');
});

test('INDICE valida gli indici senza clamping e accetta righe o colonne bidimensionali', () => {
  assert.equal(evaluateFormula('=INDICE(A1:B4;2;2)', sheet), 200);
  assert.equal(evaluateFormula('=INDICE(A1:A4;3)', sheet), 'Beta');
  assert.equal(evaluateFormula('=INDICE(C1:D3;2;1)', sheet), 20);
  assert.equal(evaluateFormula('=INDICE(A1:B4;0;2)', sheet), '#VALUE!');
  assert.equal(evaluateFormula('=INDICE(A1:B4;-1;2)', sheet), '#VALUE!');
  assert.equal(evaluateFormula('=INDICE(A1:B4;1,5;2)', sheet), '#VALUE!');
  assert.equal(evaluateFormula('=INDICE(A1:B4;5;1)', sheet), '#REF!');
  assert.equal(evaluateFormula('=INDICE(A1:B4;1;3)', sheet), '#REF!');
});

test('usa i nomi italiani VAL.PARI e VAL.DISPARI e applica il troncamento previsto', () => {
  assert.equal(evaluateFormula('=VAL.PARI(0)', sheet), true);
  assert.equal(evaluateFormula('=VAL.PARI(-1)', sheet), false);
  assert.equal(evaluateFormula('=VAL.PARI(2,5)', sheet), true);
  assert.equal(evaluateFormula('=VAL.DISPARI(-1)', sheet), true);
  assert.equal(evaluateFormula('=VAL.DISPARI(2,5)', sheet), false);
  assert.equal(evaluateFormula('=VAL.DISPARI(5)', sheet), true);
  assert.equal(evaluateFormula('=VAL.PARI("test")', sheet), '#VALUE!');
  assert.equal(evaluateFormula('=VAL.DISPARI(NON.DISP())', sheet), '#N/A');
});

test('SE non valuta il ramo non scelto e le funzioni condizionali supportano caratteri jolly', () => {
  assert.equal(evaluateFormula('=SE(VERO;7;1/0)', sheet), 7);
  assert.equal(evaluateFormula('=IF(FALSO;1/0;"ok")', sheet), 'ok');
  assert.equal(evaluateFormula('=SE(VERO;SE(FALSO;1/0;2);3)', sheet), 2);
  assert.equal(evaluateFormula('=SE(1/0;2;3)', sheet), '#DIV/0!');
  assert.equal(evaluateFormula('=CONTA.SE(A1:A4;"B*")', sheet), 2);
  assert.equal(evaluateFormula('=SOMMA.SE(A1:A4;"B*";B1:B4)', sheet), 400);
});

test('aggiunge funzioni statistiche comuni e rispetta i casi limite del campione', () => {
  const tolerance = 1e-10;
  assert.equal(evaluateFormula('=SOMMA.Q(B1:B4)', sheet), 300000);
  assert.equal(evaluateFormula('=VAR.P(B1:B4)', sheet), 12500);
  assert.equal(evaluateFormula('=VAR.C(B1:B4)', sheet), 16666.666666666668);
  assert.ok(Math.abs(evaluateFormula('=DEV.ST.P(B1:B4)', sheet) - Math.sqrt(12500)) < tolerance);
  assert.ok(Math.abs(evaluateFormula('=DEV.ST.C(B1:B4)', sheet) - Math.sqrt(16666.666666666668)) < tolerance);
  assert.equal(evaluateFormula('=RANGO.UG(300;B1:B4)', sheet), 2);
  assert.equal(evaluateFormula('=RANGO.UG(300;B1:B4;1)', sheet), 3);
  assert.equal(evaluateFormula('=INC.PERCENTILE(B1:B4;0,5)', sheet), 250);
  assert.equal(evaluateFormula('=INC.QUARTILE(B1:B4;1)', sheet), 175);
  assert.equal(evaluateFormula('=INC.QUARTILE(B1:B4;5)', sheet), '#NUM!');
  assert.equal(evaluateFormula('=MEDIA.VALORI(1;VERO;"test";2)', sheet), 1);
  const modeSheet = { cells: { A1: { raw: '2' }, A2: { raw: '3' }, A3: { raw: '2' }, A4: { raw: '3' } } };
  assert.equal(evaluateFormula('=MODA.SNGL(A1:A4)', modeSheet), 2);
  assert.equal(evaluateFormula('=MODA.SNGL(B1:B4)', sheet), '#N/A');
});

test('calcola le rendite finanziarie italiane con pagamenti anticipati o posticipati', () => {
  const tolerance = 0.01;
  assert.ok(Math.abs(evaluateFormula('=RATA(0,08/12;10;10000)') - -1037.03) < tolerance);
  assert.ok(Math.abs(evaluateFormula('=RATA(0,08/12;10;10000;;1)') - -1030.16) < tolerance);
  assert.ok(Math.abs(evaluateFormula('=VA(0,08/12;10;-1037,034)') - 10000) < 0.1);
  assert.ok(Math.abs(evaluateFormula('=VAL.FUT(0,12/12;12;-1000)') - 12682.50) < tolerance);
  assert.ok(Math.abs(evaluateFormula('=NUM.RATE(0,01;-100;-1000;10000;1)') - 59.6738657) < 1e-7);

  assert.equal(evaluateFormula('=RATA(0;10;1000)'), -100);
  assert.equal(evaluateFormula('=VA(0;10;-100)'), 1000);
  assert.equal(evaluateFormula('=VAL.FUT(0;10;-100;-1000)'), 2000);
  assert.equal(evaluateFormula('=NUM.RATE(0;-100;1000)'), 10);
  assert.equal(evaluateFormula('=RATA(0,01;10;10000;0;2)'), '#NUM!');
  assert.equal(evaluateFormula('=NUM.RATE(0,01;0;1000)'), '#NUM!');
});

test('arrotonda come Excel per valori negativi e cifre a sinistra della virgola', () => {
  assert.equal(evaluateFormula('=ARROTONDA(2,15;1)', sheet), 2.2);
  assert.equal(evaluateFormula('=ARROTONDA(-1,475;2)', sheet), -1.48);
  assert.equal(evaluateFormula('=ARROTONDA(21,5;-1)', sheet), 20);
  assert.equal(evaluateFormula('=ARROTONDA(626,3;-3)', sheet), 1000);
  assert.equal(evaluateFormula('=ARROTONDA(-50,55;-2)', sheet), -100);
  assert.equal(evaluateFormula('=ARROTONDA.PER.ECC(-3,14159;1)', sheet), -3.2);
  assert.equal(evaluateFormula('=ARROTONDA.PER.DIF(-3,14159;1)', sheet), -3.1);
  assert.equal(evaluateFormula('=ARROTONDA.PER.ECC(31415,92654;-2)', sheet), 31500);
  assert.equal(evaluateFormula('=ARROTONDA.PER.DIF(-31415,92654;-2)', sheet), -31400);
  assert.equal(evaluateFormula('=TRONCA(-8,9)', sheet), -8);
  assert.equal(evaluateFormula('=TRONCA(1234,567;-2)', sheet), 1200);
  assert.equal(evaluateFormula('=TRONCA(-1234,567;-2)', sheet), -1200);
});

test('IFNA e funzioni VAL gestiscono correttamente i valori di errore', () => {
  assert.equal(evaluateFormula('=SE.ERRORE(5;1/0)', sheet), 5);
  assert.equal(evaluateFormula('=SE.ERRORE(1/0;7)', sheet), 7);
  assert.equal(evaluateFormula('=SE.ND(5;1/0)', sheet), 5);
  assert.equal(evaluateFormula('=SE.ND(1/0;7)', sheet), '#DIV/0!');
  assert.equal(evaluateFormula('=SE.ND(NON.DISP();7)', sheet), 7);
  assert.equal(evaluateFormula('=SE.ND(NON.DISP();"mancante")', sheet), 'mancante');
  assert.equal(evaluateFormula('=VAL.ERRORE(NON.DISP())', sheet), true);
  assert.equal(evaluateFormula('=VAL.ERR(NON.DISP())', sheet), false);
  assert.equal(evaluateFormula('=VAL.NON.DISP(NON.DISP())', sheet), true);
  assert.equal(evaluateFormula('=VAL.NUMERO(5)', sheet), true);
  assert.equal(evaluateFormula('=VAL.NUMERO("5")', sheet), false);
  assert.equal(evaluateFormula('=VAL.TESTO("test")', sheet), true);
  assert.equal(evaluateFormula('=VAL.LOGICO(VERO)', sheet), true);
  assert.equal(evaluateFormula('=VAL.NON.TESTO(VERO)', sheet), true);
  assert.equal(evaluateFormula('=ISEVEN(8)+ISODD(7)', sheet), 2);
});

test('le nuove funzioni conservano i nomi italiani nei calcoli e nei file XLSX', () => {
  assert.equal(canonicalFunctionName('CERCA.X'), 'XLOOKUP');
  assert.equal(canonicalFunctionName('CONFRONTA.X'), 'XMATCH');
  const imported = fromOfficeFormula('XLOOKUP(A1,A1:A4,B1:B4,"missing",0,1)+IFNA(NA(),"n/a")');
  assert.equal(imported, 'CERCA.X(A1;A1:A4;B1:B4;"missing";0;1)+SE.ND(NON.DISP();"n/a")');
  assert.equal(toOfficeFormula(imported), 'XLOOKUP(A1,A1:A4,B1:B4,"missing",0,1)+IFNA(NA(),"n/a")');

  const legacyLookups = fromOfficeFormula('VLOOKUP(A1,A1:B4,2,FALSE)+HLOOKUP(100,C1:D3,2,TRUE)');
  assert.equal(legacyLookups, 'CERCA.VERT(A1;A1:B4;2;FALSO)+CERCA.ORIZZ(100;C1:D3;2;VERO)');
  assert.equal(toOfficeFormula(legacyLookups), 'VLOOKUP(A1,A1:B4,2,FALSE)+HLOOKUP(100,C1:D3,2,TRUE)');

  const lookup = fromOfficeFormula('LOOKUP(25,C1:C3,D1:D3)');
  assert.equal(lookup, 'CERCA(25;C1:C3;D1:D3)');
  assert.equal(toOfficeFormula(lookup), 'LOOKUP(25,C1:C3,D1:D3)');

  const indexMatch = fromOfficeFormula('INDEX(A1:B4,2,2)+MATCH(25,C1:C3,1)');
  assert.equal(indexMatch, 'INDICE(A1:B4;2;2)+CONFRONTA(25;C1:C3;1)');
  assert.equal(toOfficeFormula(indexMatch), 'INDEX(A1:B4,2,2)+MATCH(25,C1:C3,1)');

  const parity = fromOfficeFormula('ISEVEN(A1)+ISODD(B1)');
  assert.equal(parity, 'VAL.PARI(A1)+VAL.DISPARI(B1)');
  assert.equal(toOfficeFormula(parity), 'ISEVEN(A1)+ISODD(B1)');

  const averages = fromOfficeFormula('AVERAGEIFS(B1:B4,A1:A4,"Beta",B1:B4,">100")');
  assert.equal(averages, 'MEDIA.PIÙ.SE(B1:B4;A1:A4;"Beta";B1:B4;">100")');
  assert.equal(toOfficeFormula(averages), 'AVERAGEIFS(B1:B4,A1:A4,"Beta",B1:B4,">100")');

  const sumproduct = fromOfficeFormula('SUMPRODUCT(B1:B4,D1:D4)');
  assert.equal(sumproduct, 'MATR.SOMMA.PRODOTTO(B1:B4;D1:D4)');
  assert.equal(toOfficeFormula(sumproduct), 'SUMPRODUCT(B1:B4,D1:D4)');

  const statistics = fromOfficeFormula('SUMSQ(B1:B4)+STDEV.P(B1:B4)+PERCENTILE.INC(B1:B4,0.5)+MODE.SNGL(A1:A4)');
  assert.equal(statistics, 'SOMMA.Q(B1:B4)+DEV.ST.P(B1:B4)+INC.PERCENTILE(B1:B4;0,5)+MODA.SNGL(A1:A4)');
  assert.equal(toOfficeFormula(statistics), 'SUMSQ(B1:B4)+STDEV.P(B1:B4)+PERCENTILE.INC(B1:B4,0.5)+MODE.SNGL(A1:A4)');

  const financial = fromOfficeFormula('PMT(A1,A2,A3,0,1)+PV(A1,A2,A3)+FV(A1,A2,A3)+NPER(A1,A2,A3)');
  assert.equal(financial, 'RATA(A1;A2;A3;0;1)+VA(A1;A2;A3)+VAL.FUT(A1;A2;A3)+NUM.RATE(A1;A2;A3)');
  assert.equal(toOfficeFormula(financial), 'PMT(A1,A2,A3,0,1)+PV(A1,A2,A3)+FV(A1,A2,A3)+NPER(A1,A2,A3)');

  const text = fromOfficeFormula('LEFT(A1,2)&RIGHT(B1,1)&MID(C1,2,3)&LEN(D1)&TRIM(E1)&SUBSTITUTE(F1,"a","b",2)&TEXTJOIN(",",TRUE,A1:A3)');
  assert.equal(text, 'SINISTRA(A1;2)&DESTRA(B1;1)&STRINGA.ESTRAI(C1;2;3)&LUNGHEZZA(D1)&ANNULLA.SPAZI(E1)&SOSTITUISCI(F1;"a";"b";2)&TESTO.UNISCI(",";VERO;A1:A3)');
  assert.equal(toOfficeFormula(text), 'LEFT(A1,2)&RIGHT(B1,1)&MID(C1,2,3)&LEN(D1)&TRIM(E1)&SUBSTITUTE(F1,"a","b",2)&TEXTJOIN(",",TRUE,A1:A3)');
});

test('allinea testo, celle vuote e limiti di caratteri a Excel', () => {
  assert.equal(evaluateFormula('=SINISTRA("Studio")'), 'S');
  assert.equal(evaluateFormula('=DESTRA("Studio")'), 'o');
  assert.equal(evaluateFormula('=SINISTRA("Studio";0)'), '');
  assert.equal(evaluateFormula('=DESTRA("Studio";0)'), '');
  assert.equal(evaluateFormula('=SINISTRA("Studio";20)'), 'Studio');
  assert.equal(evaluateFormula('=DESTRA("Studio";20)'), 'Studio');
  assert.equal(evaluateFormula('=SINISTRA("Studio";-1)'), '#VALUE!');
  assert.equal(evaluateFormula('=DESTRA("Studio";-1)'), '#VALUE!');
  assert.equal(evaluateFormula('=STRINGA.ESTRAI("Studio";3;2)'), 'ud');
  assert.equal(evaluateFormula('=STRINGA.ESTRAI("Studio";20;2)'), '');
  assert.equal(evaluateFormula('=STRINGA.ESTRAI("Studio";0;2)'), '#VALUE!');
  assert.equal(evaluateFormula('=STRINGA.ESTRAI("Studio";2;-1)'), '#VALUE!');
  assert.equal(evaluateFormula('=LUNGHEZZA("A😀B")'), 3);
  assert.equal(evaluateFormula('=SINISTRA("A😀B";2)'), 'A😀');
  assert.equal(evaluateFormula('=DESTRA("A😀B";2)'), '😀B');
  assert.equal(evaluateFormula('=STRINGA.ESTRAI("A😀B";2;1)'), '😀');
  assert.equal(evaluateFormula('=SOSTITUISCI("111";"1";"2";2)'), '121');
  assert.equal(evaluateFormula('=RIMPIAZZA("A😀B";2;1;"X")'), 'AXB');
  assert.equal(evaluateFormula('=RIMPIAZZA("Studio";0;1;"X")'), '#VALUE!');

  const blanks = { cells: { A2: { raw: '2' } } };
  assert.equal(evaluateFormula('=A1', blanks), 0);
  assert.equal(evaluateFormula('=CONTA.VUOTE(A1:A3)', blanks), 2);
  assert.equal(evaluateFormula('=MEDIA(A1:A3)', blanks), 2);
  assert.equal(evaluateFormula('=TESTO.UNISCI(",";FALSO;A1:A3)', blanks), ',2,');
  assert.equal(evaluateFormula('=TESTO.UNISCI(",";VERO;A1:A3)', blanks), '2');
  assert.equal(evaluateFormula('=CONCAT(A1:A3)', blanks), '2');
  assert.equal(evaluateFormula('=CONCAT(")";";";"*";"=")'), ');*=');
  assert.equal(evaluateFormula('=ANNULLA.SPAZI("  Studio   Suite  ")'), 'Studio Suite');
  assert.equal(evaluateFormula(`=CONCAT("${'x'.repeat(32768)}")`), '#VALUE!');
  assert.equal(evaluateFormula(`=TESTO.UNISCI("";VERO;"${'x'.repeat(32768)}")`), '#VALUE!');
});

