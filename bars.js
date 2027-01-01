/* v885 BARS THAT MAKE ROOM (Majid, 1 Jan: "most screen is lost in the panels, menus not collapsing"). For a page that can stand inside the owner app: reading down hides the bars, a small move up brings them back.
   The page gets html.down and --hh (the height of its header); the owner app around it is told and folds its own bars too. Phones only (up to 700 px). */
(function () {
  var root = document.documentElement, last = 0, down = false, hold = 0, inside = window.parent !== window, mq = matchMedia('(max-width:700px)');
  if (inside) root.classList.add('inapp');
  function set(v) { if (v === down) return; down = v; hold = Date.now() + 450; root.classList.toggle('down', v); if (inside) try { window.parent.postMessage({ hayatBars: v ? 'down' : 'up' }, location.origin); } catch (e) {} }
  addEventListener('scroll', function () {
    var y = Math.max(0, scrollY), room = root.scrollHeight - innerHeight, d = y - last; if (Date.now() < hold) { last = y; return; }   /* the frame grows when the bars go: that is no finger */
    if (!mq.matches || y < 40) set(false); else if (d > 8 && room > 400) set(true); else if (d < -8 && y < room - 4) set(false); else if (Math.abs(d) <= 8) return; last = y; }, { passive: true });
  function hh() { var h = document.querySelector('header'); if (h) root.style.setProperty('--hh', h.offsetHeight + 'px'); }
  addEventListener('resize', hh); addEventListener('DOMContentLoaded', function () { hh(); var h = document.querySelector('header'); if (h && window.ResizeObserver) new ResizeObserver(hh).observe(h); });
  window.HayatBars = { up: function () { hold = 0; set(false); last = scrollY; } };
})();
