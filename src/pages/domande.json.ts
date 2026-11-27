/**
 * Le domande ai lettori in ordine di pubblicazione, per il calendario dei
 * post su Facebook (scripts/domande-facebook.mjs).
 *
 * L'ordine tiene unita ogni serie: prima tutte le domande della stessa
 * serie, poi la serie successiva. Così una domanda su una persona esce
 * a pochi giorni da quelle sulle altre persone dello stesso criterio, e
 * nessuna resta da sola per settimane.
 *
 * Il testo è lo stesso del pulsante «Copia il testo» di /domande: si
 * costruisce in un posto solo, src/utils/domande.ts.
 */
import { SERIE_DOMANDE, SITO, type SerieDomande } from '../config';
import { domandePubblicate } from '../utils/domande';

export async function GET() {
	const ordineSerie = Object.keys(SERIE_DOMANDE) as SerieDomande[];
	const domande = (await domandePubblicate())
		.filter((d) => d.immagine)
		.sort((a, b) => ordineSerie.indexOf(a.serie) - ordineSerie.indexOf(b.serie) || a.ordine - b.ordine)
		.map((d) => ({
			id: d.id,
			serie: d.serie,
			testo: d.testo,
			immagine: new URL(d.immagine!, SITO.dominio).href,
		}));

	return new Response(JSON.stringify({ domande }, null, '\t'), {
		headers: { 'content-type': 'application/json; charset=utf-8' },
	});
}
