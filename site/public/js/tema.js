// Tema chiaro/scuro.
// Di base il sito segue il tema del dispositivo; il pulsante in alto lo cambia
// e la scelta resta salvata nel browser (localStorage) per le visite successive.
// Caricato nel <head> senza defer, cosi' il tema giusto si applica prima che la
// pagina venga disegnata (niente "lampo" del tema sbagliato).
(function () {
  var KEY = 'tema';
  var root = document.documentElement;

  var saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) { /* storage bloccato */ }
  if (saved === 'light' || saved === 'dark') root.dataset.theme = saved;

  function current() {
    if (root.dataset.theme) return root.dataset.theme;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function render(btn) {
    var dark = current() === 'dark';
    var label = dark ? 'Passa al tema chiaro' : 'Passa al tema scuro';
    btn.textContent = dark ? '☀' : '☾'; // ☀ oppure ☾
    btn.setAttribute('aria-label', label);
    btn.title = label;
  }

  document.addEventListener('DOMContentLoaded', function () {
    var btn = document.getElementById('tema');
    if (!btn) return;
    btn.hidden = false; // senza JavaScript il pulsante resta nascosto
    render(btn);
    btn.addEventListener('click', function () {
      var next = current() === 'dark' ? 'light' : 'dark';
      root.dataset.theme = next;
      try { localStorage.setItem(KEY, next); } catch (e) { /* storage bloccato */ }
      render(btn);
    });
  });
})();
