// Inizializza Pagefind UI (file esterno: niente script inline, CSP più stretta)
(function () {
  var el = document.getElementById('search');
  if (!el || typeof PagefindUI === 'undefined') return;
  new PagefindUI({
    element: '#search',
    bundlePath: el.dataset.bundle,
    showImages: false,
    translations: { placeholder: 'Cerca negli articoli…', zero_results: 'Nessun risultato per [SEARCH_TERM]' },
  });
})();
