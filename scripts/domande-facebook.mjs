/**
 * Programma su Facebook le prossime domande ai lettori, come foto con il loro
 * testo, per lunedì, mercoledì e venerdì alle 18:30. Lo lancia ogni giorno il
 * workflow .github/workflows/domande-facebook.yml: Facebook poi le pubblica da
 * solo all'ora giusta (il calendario è in fondo al file).
 *
 *   node scripts/domande-facebook.mjs           mostra cosa programmerebbe
 *   node scripts/domande-facebook.mjs --invia   le programma davvero
 *
 * Le domande arrivano da https://abbiamounproblema.it/domande.json, già in
 * ordine (src/pages/domande.json.ts). Quelle uscite sono annotate in
 * src/dati/domande-pubblicate.json: il workflow salva il file dopo ogni
 * pubblicazione, così la stessa domanda non esce mai due volte. Quando sono
 * uscite tutte, lo script lo dice e non pubblica niente.
 *
 * Servono FACEBOOK_PAGINA e FACEBOOK_TOKEN, come per gli articoli: stanno
 * nei segreti di GitHub e mai in un file del progetto.
 */
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const radice = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REGISTRO = `${radice}/src/dati/domande-pubblicate.json`;
const ELENCO = 'https://abbiamounproblema.it/domande.json';
const VERSIONE = process.env.FACEBOOK_VERSIONE ?? 'v26.0';
const invia = process.argv.includes('--invia');

async function main() {
	if (invia && !(process.env.FACEBOOK_PAGINA && process.env.FACEBOOK_TOKEN)) {
		console.log('FACEBOOK_PAGINA o FACEBOOK_TOKEN non impostati: nessuna domanda pubblicata.');
		return;
	}

	const registro = existsSync(REGISTRO)
		? JSON.parse(await readFile(REGISTRO, 'utf8'))
		: { pubblicate: [] };
	const uscite = new Set(registro.pubblicate.map((p) => p.id));

	const risposta = await fetch(ELENCO);
	if (!risposta.ok) {
		console.error(`Non riesco a leggere ${ELENCO}: risposta ${risposta.status}.`);
		process.exitCode = 1;
		return;
	}
	const { domande } = await risposta.json();
	const occupate = new Set(registro.pubblicate.map((p) => p.data));
	const libere = prossimeUscite(new Date()).filter((u) => !occupate.has(u.giorno));
	const daProgrammare = domande.filter((d) => !uscite.has(d.id));

	if (daProgrammare.length === 0) {
		console.log(`Tutte le ${domande.length} domande sono già uscite: nessun post.`);
		return;
	}
	if (libere.length === 0) {
		console.log('Le prossime uscite sono già programmate su Facebook: niente da fare.');
		return;
	}

	for (const [i, uscita] of libere.entries()) {
		const domanda = daProgrammare[i];
		if (!domanda) break;

		if (!invia) {
			console.log('─'.repeat(70));
			console.log(`${uscita.giorno} alle ${ORA_USCITA} — ${domanda.id}`);
			console.log(`Immagine: ${domanda.immagine}`);
			console.log('─'.repeat(70));
			console.log(domanda.testo);
			continue;
		}

		// Foto con didascalia, programmata: Facebook la pubblica da solo all'ora
		// giusta, anche se GitHub fa partire questo script con ore di ritardo.
		// L'endpoint /photos vuole il testo in «caption» («message» è deprecato).
		const invio = await fetch(`https://graph.facebook.com/${VERSIONE}/${process.env.FACEBOOK_PAGINA}/photos`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				url: domanda.immagine,
				caption: domanda.testo,
				published: false,
				scheduled_publish_time: Math.floor(uscita.quando.getTime() / 1000),
				access_token: process.env.FACEBOOK_TOKEN,
			}),
		});
		const esito = await invio.json().catch(() => ({}));
		if (!invio.ok) {
			console.error(`Facebook ha risposto ${invio.status}: ${esito?.error?.message ?? 'errore senza messaggio'}`);
			process.exitCode = 1;
			break;
		}

		registro.pubblicate.push({
			id: domanda.id,
			data: uscita.giorno,
			post: esito.post_id ?? esito.id,
			programmata: true,
		});
		// Salvato dopo ogni post: se il successivo fallisce, questo resta annotato.
		await writeFile(REGISTRO, JSON.stringify(registro, null, '\t') + '\n', 'utf8');
		console.log(`Programmata per ${uscita.giorno} alle ${ORA_USCITA}: ${domanda.id} (post ${esito.post_id ?? esito.id}).`);
	}
	if (!invia) console.log(`\nGià uscite o programmate: ${uscite.size} di ${domande.length}. Aggiungi --invia per programmarle.`);
}

/*
 * Il calendario: lunedì, mercoledì e venerdì alle 18:30, ora italiana.
 * Lo script parte ogni giorno e programma le uscite dei prossimi GIORNI_AVANTI
 * giorni che non hanno ancora una domanda: così un ritardo di GitHub, che è
 * arrivato anche a 25 ore, non sposta più l'ora del post.
 */
const GIORNI_USCITA = [1, 3, 5]; // lunedì, mercoledì, venerdì
const ORA_USCITA = '18:30';
const GIORNI_AVANTI = 4;

function prossimeUscite(adesso) {
	const [ore, minuti] = ORA_USCITA.split(':').map(Number);
	const uscite = [];
	for (let giorni = 0; giorni <= GIORNI_AVANTI; giorni++) {
		const g = new Date(adesso.getTime() + giorni * 86400000);
		// Il giorno di calendario a Roma, non in UTC.
		const [anno, mese, giorno] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' })
			.format(g)
			.split('-')
			.map(Number);
		const settimana = new Date(Date.UTC(anno, mese - 1, giorno)).getUTCDay();
		if (!GIORNI_USCITA.includes(settimana)) continue;
		const quando = oraDiRoma(anno, mese, giorno, ore, minuti);
		// Facebook vuole almeno 10 minuti di anticipo: teniamo 20 di margine.
		if (quando.getTime() - adesso.getTime() < 20 * 60000) continue;
		if (quando.getTime() - adesso.getTime() > GIORNI_AVANTI * 86400000) continue;
		const testo = `${anno}-${String(mese).padStart(2, '0')}-${String(giorno).padStart(2, '0')}`;
		uscite.push({ giorno: testo, quando });
	}
	return uscite;
}

/** L'istante in cui a Roma sono le ore:minuti di quel giorno (ora solare o legale). */
function oraDiRoma(anno, mese, giorno, ore, minuti) {
	for (const scarto of [1, 2]) {
		const prova = new Date(Date.UTC(anno, mese - 1, giorno, ore - scarto, minuti));
		const ora = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(prova);
		if (ora === `${String(ore).padStart(2, '0')}:${String(minuti).padStart(2, '0')}`) return prova;
	}
	throw new Error(`Non riesco a calcolare le ${ore}:${minuti} a Roma del ${giorno}/${mese}/${anno}.`);
}

await main();
