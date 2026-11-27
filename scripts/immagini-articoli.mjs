/**
 * Genera l'immagine di condivisione di ogni articolo, in
 * public/social/articoli/<nome-articolo>.jpg.
 *
 * Si lancia dopo una compilazione, perché l'illustrazione la prende già
 * disegnata dalla pagina dell'articolo in dist/:
 *
 *   npm run build && npm run immagini-articoli
 *   npm run immagini-articoli -- --slug=nome-articolo   rifà solo quella
 *   npm run immagini-articoli -- --tutte                rifà tutte
 *
 * Senza opzioni crea solo le immagini che mancano. Rifalla con --slug
 * quando cambia il titolo di un articolo.
 *
 * Formato 1200×630, quello delle anteprime dei link su Facebook, WhatsApp
 * e LinkedIn. Tema scuro, come l'immagine di condivisione generica e le
 * immagini delle domande: titolo, illustrazione dell'articolo e nome del
 * sito. Gli articoli senza immagine usano quella generica.
 */
import sharp from 'sharp';
import { existsSync } from 'node:fs';
import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const radice = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LARGHEZZA = 1200;
const ALTEZZA = 630;

// Gli stessi colori del tema scuro del sito (src/styles/global.css).
const SCURO = {
	'--sfondo': '#161513',
	'--sfondo-alt': '#201e1b',
	'--testo': '#ece9e3',
	'--testo-tenue': '#a29c92',
	'--bordo': '#35322d',
	'--accento': '#d9a441',
	'--serif': "Georgia, 'Times New Roman', serif",
};
const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = 'Arial, Helvetica, sans-serif';

const argomenti = process.argv.slice(2);
const tutte = argomenti.includes('--tutte');
const soloSlug = argomenti.find((a) => a.startsWith('--slug='))?.slice(7);

const sicuro = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Divide il titolo in righe da al massimo `limite` caratteri, a parole intere. */
function righe(testo, limite) {
	const fatte = [''];
	for (const parola of testo.split(' ')) {
		const ultima = fatte[fatte.length - 1];
		if (ultima && `${ultima} ${parola}`.length > limite) fatte.push(parola);
		else fatte[fatte.length - 1] = ultima ? `${ultima} ${parola}` : parola;
	}
	return fatte;
}

/**
 * Lo stile delle illustrazioni, preso dal componente e portato al tema
 * scuro: così l'immagine è disegnata esattamente come sul sito.
 */
async function stileScuro() {
	const sorgente = await readFile(`${radice}/src/components/Illustrazione.astro`, 'utf8');
	let css = sorgente.slice(sorgente.lastIndexOf('<style>') + 7, sorgente.lastIndexOf('</style>'));
	// Il blocco @media ripete le regole del tema scuro: basta la versione esplicita.
	css = css.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
	css = css.replace(/:global\(:root\[data-tema='scuro'\]\)\s*/g, '');
	css = css.replace(/var\((--[a-z-]+)(?:,[^)]*)?\)/g, (tutto, nome) => SCURO[nome] ?? tutto);
	return `svg { color: ${SCURO['--testo']}; } ${css}`;
}

/** L'illustrazione disegnata nella pagina compilata dell'articolo. */
async function illustrazione(slug, css, larghezza) {
	const file = `${radice}/dist/${slug}.html`;
	if (!existsSync(file)) throw new Error(`manca ${file}: lancia prima npm run build`);
	const pagina = await readFile(file, 'utf8');
	const trovata = pagina.match(/<svg viewBox="0 0 480 180"[\s\S]*?<\/svg>/);
	if (!trovata) throw new Error('illustrazione non trovata nella pagina');
	const svg = trovata[0]
		.replace(/ data-astro-cid-[a-z0-9]+(="")?/g, '')
		.replace(/^<svg([^>]*)>/, `<svg$1><style>${css}</style>`);
	return sharp(Buffer.from(svg), { density: 300 }).resize({ width: larghezza }).png().toBuffer();
}

/** Titolo, nome del sito e categoria: lo sfondo su cui va l'illustrazione. */
function sfondo(titolo, categoria) {
	let dimensione = 58;
	let linee = righe(titolo, 34);
	if (linee.length > 3) {
		dimensione = 48;
		linee = righe(titolo, 42);
	}
	const interlinea = Math.round(dimensione * 1.2);
	const testoTitolo = linee
		.map(
			(l, i) =>
				`<text x="64" y="${168 + i * interlinea}" font-family="${SERIF}" font-size="${dimensione}" font-weight="700" fill="${SCURO['--testo']}">${sicuro(l)}</text>`,
		)
		.join('');
	return Buffer.from(`<svg width="${LARGHEZZA}" height="${ALTEZZA}" xmlns="http://www.w3.org/2000/svg">
		<rect width="100%" height="100%" fill="${SCURO['--sfondo']}"/>
		<rect x="0" y="0" width="${LARGHEZZA}" height="8" fill="${SCURO['--accento']}"/>
		<text x="64" y="86" font-family="${SANS}" font-size="24" font-weight="700" letter-spacing="4" fill="${SCURO['--accento']}">ABBIAMO UN PROBLEMA</text>
		${testoTitolo}
		<text x="64" y="${ALTEZZA - 52}" font-family="${SANS}" font-size="24" fill="${SCURO['--testo-tenue']}">${sicuro(categoria.toUpperCase())}</text>
		<text x="64" y="${ALTEZZA - 20}" font-family="${SANS}" font-size="22" fill="${SCURO['--testo-tenue']}">abbiamounproblema.it</text>
	</svg>`);
}

/** Legge dall'intestazione dell'articolo i campi che servono qui. */
function intestazione(contenuto) {
	const testa = contenuto.split('\n---')[0];
	const campo = (nome) => testa.match(new RegExp(`^${nome}:\\s*(.*)$`, 'm'))?.[1].trim().replace(/^["']|["']$/g, '') ?? '';
	return { titolo: campo('titolo'), categoria: campo('categoria'), illustrazione: campo('illustrazione'), bozza: campo('bozza') === 'true' };
}

const css = await stileScuro();
const cartella = `${radice}/src/contenuti/articoli`;
const destinazione = `${radice}/public/social/articoli`;
await mkdir(destinazione, { recursive: true });

let fatte = 0;
for (const file of (await readdir(cartella)).filter((f) => /\.mdx?$/.test(f))) {
	const slug = file.replace(/\.mdx?$/, '');
	if (soloSlug && slug !== soloSlug) continue;
	const articolo = intestazione(await readFile(`${cartella}/${file}`, 'utf8'));
	if (articolo.bozza || !articolo.illustrazione) continue;
	const uscita = `${destinazione}/${slug}.jpg`;
	if (existsSync(uscita) && !tutte && !soloSlug) continue;

	try {
		// L'illustrazione è larga 480×180: a 720 di larghezza occupa la fascia
		// in basso a destra, lasciando a sinistra il nome del sito e la categoria.
		const disegno = await illustrazione(slug, css, 720);
		const immagine = await sharp(sfondo(articolo.titolo, articolo.categoria))
			.composite([{ input: disegno, left: LARGHEZZA - 720 - 40, top: ALTEZZA - 270 - 36 }])
			.jpeg({ quality: 88, mozjpeg: true })
			.toBuffer();
		await writeFile(uscita, immagine);
		fatte++;
		console.log(`Fatta: ${slug}`);
	} catch (errore) {
		console.error(`Non fatta: ${slug} — ${errore.message}`);
		process.exitCode = 1;
	}
}
console.log(fatte ? `Immagini create: ${fatte}.` : 'Nessuna immagine da creare.');
