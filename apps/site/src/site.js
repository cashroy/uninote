(function () {
  var root = document.documentElement;
  var query = function (s) { return document.querySelector(s); };

  // The big logo glides into the header as the page scrolls. It is drawn large and scaled down, so it stays sharp.
  // Without this script it simply sits in the hero. With reduced motion it scrolls away and the small one appears.
  var mega = query('.mega');
  if (mega) {
    var small = query('.brand').firstElementChild;
    var still = matchMedia('(prefers-reduced-motion: reduce)');
    var distance, x, y, scale, queued;
    var ease = function (t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(2 - 2 * t, 3) / 2; };
    var paint = function () {
      queued = false;
      var p = Math.min(1, Math.max(0, scrollY / distance));
      var e = ease(p);
      root.classList.toggle('docked', p === 1);
      mega.style.transform = still.matches ? '' : 'translate(' + x * e + 'px,' + y * e + 'px) scale(' + (1 + (scale - 1) * e) + ')';
    };
    var measure = function () {
      root.classList.toggle('glide', !still.matches);
      mega.style.transform = '';
      var m = mega.getBoundingClientRect();
      var b = small.getBoundingClientRect();
      x = b.left - m.left;
      y = b.top - m.top;
      scale = b.width / m.width;
      distance = still.matches ? m.bottom + scrollY - 60 : innerHeight * 0.55;
      paint();
    };
    root.classList.add('intro');
    addEventListener('scroll', function () {
      if (!queued) { queued = true; requestAnimationFrame(paint); }
    }, { passive: true });
    addEventListener('resize', measure);
    addEventListener('pageshow', measure);
    still.addEventListener('change', measure);
    measure();
  }

  // Put this visitor's own device first. Phones get the guide instead of a download.
  var ua = navigator.userAgent;
  var touchMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  var os = /iPhone|iPad|iPod/.test(ua) || touchMac ? 'iphone' : /Android/.test(ua) ? 'android' : /Windows/.test(ua) ? 'windows' : /Macintosh/.test(ua) ? 'mac' : '';
  var card = os && query('[data-os="' + os + '"]');
  if (card) {
    card.classList.add('yours');
    card.parentNode.prepend(card);
    var button = query('[data-get]');
    if (os === 'iphone') {
      button.href = '#iphone';
      button.textContent = /iPhone|iPod/.test(ua) ? 'Add to your iPhone' : 'Add to your iPad';
    } else if (os === 'android') {
      button.href = '#android';
      button.textContent = 'Add to your phone';
    } else if (card.dataset.url) {
      button.href = card.dataset.url;
      button.textContent = os === 'mac' ? 'Download for Mac' : 'Download for Windows';
    }
  }

  // A link to a question opens its answer.
  var reveal = function () {
    var target = location.hash.length > 1 && document.getElementById(location.hash.slice(1));
    if (target && target.tagName === 'DETAILS') target.open = true;
  };
  addEventListener('hashchange', reveal);
  reveal();
})();
