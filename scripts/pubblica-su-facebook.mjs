/**
 * Pubblica su Facebook un articolo appena uscito: un testo breve e il link,
 * che Facebook mostra come anteprima con titolo e immagine dell'articolo.
 *
 * Il testo è il campo «social» dell'articolo, scritto apposta per i social
 * (massimo 600 caratteri). Se manca, il post usa titolo e descrizione.
 * Fino a novembre 2026 il post conteneva l'articolo per intero: muri di
 * testo che su Facebook nessuno apriva, senza immagine.
 *
 * Due modi di usarlo:
 *
 *   npm run facebook -- --slug=nome-articolo          mostra il post, non invia
 *   npm run facebook -- --slug=nome-articolo --invia  pubblica davvero
 *
 * Senza --invia non parte niente: stampa solo quello che manderebbe. È la
 * modalità giusta per guardare come viene prima di mandarlo a qualcuno.
 *
 * Per un aggiornamento si può scrivere un testo apposta: con --messaggio il
 * post è il testo della variabile FACEBOOK_MESSAGGIO, sempre con il link
 * all'articolo. Lo usa il workflow manuale .github/workflows/facebook-manuale.yml:
 *
 *   FACEBOOK_MESSAGGIO="..." node scripts/pubblica-su-facebook.mjs --slug=nome-articolo --messaggio --invia
 *
 * L'automatismo lo usa con due commit al posto dello slug, per trovare da
 * solo gli articoli passati da bozza a pubblicato:
 *
 *   node scripts/pubblica-su-facebook.mjs <commit-prima> <commit-dopo> --invia
 *
 * Servono due variabili d'ambiente, che NON stanno in questo progetto:
 *   FACEBOOK_PAGINA   l'identificativo numerico della pagina
 *   FACEBOOK_TOKEN    il token della pagina
 * Si impostano come segreti su GitHub. Il token non deve mai finire in un
 * file del progetto: chi ha quel token può scrivere sulla pagina.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const radice = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cartella = `${radice}/src/contenuti/articoli`;
const SITO = 'https://abbiamounproblema.it';
const VERSIONE = process.env.FACEBOOK_VERSIONE ?? 'v26.0';

const argomenti = process.argv.slice(2);
const invia = argomenti.includes('--invia');
const slugChiesto = argomenti.find((a) => a.startsWith('--slug='))?.slice(7);
const conMessaggio = argomenti.includes('--messaggio');
const commit = argomenti.filter((a) => !a.startsWith('--'));

/* ------------------------------------------------------------------ *
 * Lettura degli articoli
 * ------------------------------------------------------------------ */

function leggiArticolo(slug) {
	const nome = readdirSync(cartella).find((f) => f.replace(/\.mdx?$/, '') === slug);
	if (!nome) return null;

	const contenuto = readFileSync(`${cartella}/${nome}`, 'utf8').replace(/\r\n/g, '\n');
	const fine = contenuto.indexOf('\n---', 4);
	if (!contenuto.startsWith('---') || fine === -1) return null;

	const intestazione = contenuto.slice(4, fine);

	const campo = (nome) => {
		const trovato = intestazione.match(new RegExp(`^${nome}:\\s*(.*)$`, 'm'));
		return trovato ? trovato[1].trim().replace(/^["']|["']$/g, '') : '';
	};

	// «social: |» seguito da righe rientrate: il blocco finisce alla prima
	// riga che torna a inizio riga, cioè al campo successivo.
	const blocco = intestazione.match(/^social:\s*\|[-+]?\s*\n((?:[ \t]+.*\n?|[ \t]*\n)*)/m);
	const social = blocco
		? blocco[1]
				.split('\n')
				.map((r) => r.replace(/^ {2}/, ''))
				.join('\n')
				.trim()
		: campo('social');

	return {
		slug,
		titolo: campo('titolo'),
		descrizione: campo('descrizione'),
		social,
		bozza: campo('bozza') === 'true',
	};
}

/** Il post: il testo e il link, di cui Facebook mostra l'anteprima. */
function componiPost(articolo) {
	const link = `${SITO}/${articolo.slug}`;
	if (conMessaggio) return { messaggio: process.env.FACEBOOK_MESSAGGIO.trim(), link };
	return { messaggio: articolo.social || `${articolo.titolo}\n\n${articolo.descrizione}`, link };
}

/* ------------------------------------------------------------------ *
 * Quali articoli pubblicare
 * ------------------------------------------------------------------ */

function daPubblicare() {
	if (slugChiesto) {
		const articolo = leggiArticolo(slugChiesto);
		if (!articolo) {
			console.error(`Non trovo un articolo con nome "${slugChiesto}".`);
			process.exit(1);
		}
		if (articolo.bozza) {
			console.error(`"${slugChiesto}" è ancora in bozza: non lo pubblico.`);
			process.exit(1);
		}
		return [articolo];
	}

	if (commit.length < 1) {
		console.error('Serve --slug=<nome-articolo> oppure due commit da confrontare.');
		process.exit(1);
	}

	const [prima, dopo = 'HEAD'] = commit;
	let modificati = [];
	try {
		modificati = execFileSync(
			'git',
			['diff', '--name-only', `${prima}..${dopo}`, '--', 'src/contenuti/articoli'],
			{ encoding: 'utf8' },
		)
			.split('\n')
			.map((r) => r.trim())
			.filter((r) => r.endsWith('.md') || r.endsWith('.mdx'));
	} catch {
		console.log('Non riesco a confrontare i due commit: non pubblico niente.');
		return [];
	}

	const usciti = [];
	for (const file of modificati) {
		const slug = file.split('/').pop().replace(/\.mdx?$/, '');
		const adesso = leggiArticolo(slug);
		if (!adesso || adesso.bozza) continue;

		// Era in bozza prima di questo push? Solo in quel caso è "uscito adesso".
		let eraBozza = true;
		try {
			const vecchio = execFileSync('git', ['show', `${prima}:${file}`], {
				encoding: 'utf8',
				stdio: ['ignore', 'pipe', 'ignore'],
			});
			eraBozza = /^bozza:\s*true\s*$/m.test(vecchio);
		} catch {
			// File nuovo: lo consideriamo appena uscito.
			eraBozza = true;
		}
		if (eraBozza) usciti.push(adesso);
	}
	return usciti;
}

/* ------------------------------------------------------------------ *
 * Invio
 * ------------------------------------------------------------------ */

/** Ci sono le credenziali per pubblicare? */
function credenzialiPresenti() {
	return Boolean(process.env.FACEBOOK_PAGINA && process.env.FACEBOOK_TOKEN);
}

/**
 * Aspetta che l'articolo sia online. Il workflow parte appena l'articolo è
 * salvato, mentre il sito si sta ancora ricompilando: se Facebook leggesse
 * la pagina in quel momento, l'anteprima resterebbe vuota o sbagliata.
 */
async function attendiPagina(link) {
	for (let tentativo = 0; tentativo < 40; tentativo++) {
		const risposta = await fetch(link, { method: 'HEAD' }).catch(() => null);
		if (risposta?.ok) return;
		await new Promise((fatto) => setTimeout(fatto, 15000));
	}
	throw new Error(`dopo dieci minuti ${link} non risponde ancora`);
}

async function mandaAFacebook(messaggio, link) {
	const pagina = process.env.FACEBOOK_PAGINA;
	const token = process.env.FACEBOOK_TOKEN;

	const risposta = await fetch(`https://graph.facebook.com/${VERSIONE}/${pagina}/feed`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ message: messaggio, link, access_token: token }),
	});

	const esito = await risposta.json().catch(() => ({}));
	if (!risposta.ok) {
		throw new Error(
			`Facebook ha risposto ${risposta.status}: ${esito?.error?.message ?? 'errore senza messaggio'}`,
		);
	}
	return esito.id;
}

/* ------------------------------------------------------------------ */

// Se mancano le credenziali non è un errore: è il caso normale finché i
// segreti non vengono impostati. Dirlo e uscire bene evita che
// l'automazione risulti rotta quando semplicemente non è ancora accesa.
if (invia && !credenzialiPresenti()) {
	console.log('FACEBOOK_PAGINA o FACEBOOK_TOKEN non impostati: nessun post inviato.');
	process.exit(0);
}

if (conMessaggio && !(slugChiesto && process.env.FACEBOOK_MESSAGGIO?.trim())) {
	console.error('Con --messaggio servono --slug=<nome-articolo> e un testo in FACEBOOK_MESSAGGIO.');
	process.exit(1);
}

const articoli = daPubblicare();

if (articoli.length === 0) {
	console.log('Nessun articolo da pubblicare.');
	process.exit(0);
}

for (const articolo of articoli) {
	const { messaggio, link } = componiPost(articolo);

	if (!invia) {
		console.log('─'.repeat(70));
		console.log(`ANTEPRIMA — ${articolo.slug} (${messaggio.length} caratteri)`);
		console.log('─'.repeat(70));
		console.log(messaggio);
		console.log(`\n[anteprima del link: ${link}]`);
		console.log('─'.repeat(70));
		console.log('Non ho inviato niente. Aggiungi --invia per pubblicare davvero.\n');
		continue;
	}

	try {
		await attendiPagina(link);
		const id = await mandaAFacebook(messaggio, link);
		console.log(`Pubblicato: ${articolo.slug} (post ${id})`);
	} catch (errore) {
		console.error(`Non pubblicato: ${articolo.slug} — ${errore.message}`);
		process.exitCode = 1;
	}
}
