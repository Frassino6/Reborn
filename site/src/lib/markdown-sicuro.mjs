// Pulizia degli articoli scritti dal pannello della redazione (motore Markdown Sätteri di Astro).
// - Tutto l'HTML scritto a mano dentro il testo viene tolto: niente <script>, <iframe>, <form>,
//   attributi on*, stili. Il Markdown normale (titoli, grassetto, link, immagini, liste) resta.
// - I link e le immagini possono puntare solo a http(s), mailto o indirizzi del sito stesso:
//   un link "javascript:..." diventa innocuo.
// L'archivio del vecchio blog non passa da qui: è già HTML e resta com'era.
// Un plugin Sätteri è un semplice oggetto { name, <tipo di nodo>(node, ctx) }.

const PROTOCOLLI_SICURI = /^(?:https?:|mailto:)/i;

export function urlSicuro(url) {
  const u = String(url ?? '').trim();
  // Toglie caratteri invisibili usati per mascherare "javascript:"
  const pulito = u.replace(/[\u0000-\u0020\u007f-\u009f]/g, '');
  if (!/^[a-z][a-z0-9+.-]*:/i.test(pulito)) return u; // indirizzo relativo, ancora (#), percorso
  return PROTOCOLLI_SICURI.test(pulito) ? u : '#';
}

export const markdownSicuro = {
  name: 'falkatraz-markdown-sicuro',
  html(node, ctx) {
    ctx.removeNode(node);
  },
  link(node, ctx) {
    const u = urlSicuro(node.url);
    if (u !== node.url) ctx.setField(node, 'url', u);
  },
  image(node, ctx) {
    const u = urlSicuro(node.url);
    if (u !== node.url) ctx.setField(node, 'url', u);
  },
  definition(node, ctx) {
    const u = urlSicuro(node.url);
    if (u !== node.url) ctx.setField(node, 'url', u);
  },
};
