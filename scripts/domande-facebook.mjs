/**
 * Pubblica su Facebook la prossima domanda ai lettori, come foto con il suo
 * testo. Lo lancia il workflow .github/workflows/domande-facebook.yml, tre
 * volte a settimana.
 *
 *   node scripts/domande-facebook.mjs           mostra la prossima, non invia
 *   node scripts/domande-facebook.mjs --invia   la pubblica davvero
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
	const prossima = domande.find((d) => !uscite.has(d.id));

	if (!prossima) {
		console.log(`Tutte le ${domande.length} domande sono già uscite: nessun post.`);
		return;
	}

	if (!invia) {
		console.log('─'.repeat(70));
		console.log(`PROSSIMA DOMANDA — ${prossima.id}`);
		console.log(`Immagine: ${prossima.immagine}`);
		console.log('─'.repeat(70));
		console.log(prossima.testo);
		console.log('─'.repeat(70));
		console.log(`Già uscite: ${uscite.size} di ${domande.length}. Aggiungi --invia per pubblicare.`);
		return;
	}

	// Foto con didascalia: l'endpoint /photos vuole il testo in «caption»
	// («message» è deprecato) e l'indirizzo pubblico dell'immagine in «url».
	const invio = await fetch(`https://graph.facebook.com/${VERSIONE}/${process.env.FACEBOOK_PAGINA}/photos`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({
			url: prossima.immagine,
			caption: prossima.testo,
			access_token: process.env.FACEBOOK_TOKEN,
		}),
	});
	const esito = await invio.json().catch(() => ({}));
	if (!invio.ok) {
		console.error(`Facebook ha risposto ${invio.status}: ${esito?.error?.message ?? 'errore senza messaggio'}`);
		process.exitCode = 1;
		return;
	}

	registro.pubblicate.push({
		id: prossima.id,
		data: new Date().toISOString().slice(0, 10),
		post: esito.post_id ?? esito.id,
	});
	await writeFile(REGISTRO, JSON.stringify(registro, null, '\t') + '\n', 'utf8');
	console.log(`Pubblicata: ${prossima.id} (post ${esito.post_id ?? esito.id}). Uscite: ${uscite.size + 1} di ${domande.length}.`);
}

await main();
