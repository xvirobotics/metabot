/* MetaBot product landing — progressive enhancement only.
   Zero inline event handlers; fully compatible with strict CSP. */
(function () {
  'use strict';

  var doc = document.documentElement;
  doc.classList.add('js');

  var reduceMotion = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false };

  /* ---- copy buttons ---- */
  function copyText(text, done) {
    if (navigator.clipboard && window.isSecureContext !== false) {
      navigator.clipboard.writeText(text).then(
        function () { done(true); },
        function () { done(false); }
      );
      return;
    }
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (_e) { ok = false; }
    document.body.removeChild(ta);
    done(ok);
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-mb-copy]'), function (btn) {
    btn.addEventListener('click', function () {
      var label = btn.querySelector('[data-mb-copy-label]');
      var original = label ? label.textContent : btn.textContent;
      copyText(btn.getAttribute('data-mb-copy') || '', function (ok) {
        btn.classList.add('is-copied');
        if (label) label.textContent = ok ? (btn.getAttribute('data-mb-copied') || 'copied') : 'error';
        window.setTimeout(function () {
          btn.classList.remove('is-copied');
          if (label) label.textContent = original;
        }, 1600);
      });
    });
  });

  /* ---- accessible tab groups ---- */
  Array.prototype.forEach.call(document.querySelectorAll('[data-mb-tabs]'), function (group) {
    var tabs = Array.prototype.slice.call(group.querySelectorAll('[role="tab"]'));
    var panels = Array.prototype.slice.call(group.querySelectorAll('[role="tabpanel"]'));

    function activate(targetId, focusTab) {
      tabs.forEach(function (tab) {
        var active = tab.getAttribute('aria-controls') === targetId;
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
        tab.setAttribute('tabindex', active ? '0' : '-1');
        if (active && focusTab) tab.focus();
      });
      panels.forEach(function (panel) {
        panel.hidden = panel.id !== targetId;
      });
    }

    tabs.forEach(function (tab, idx) {
      tab.addEventListener('click', function () {
        activate(tab.getAttribute('aria-controls'), false);
      });
      tab.addEventListener('keydown', function (ev) {
        var next = null;
        if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') next = (idx + 1) % tabs.length;
        else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') next = (idx - 1 + tabs.length) % tabs.length;
        else if (ev.key === 'Home') next = 0;
        else if (ev.key === 'End') next = tabs.length - 1;
        if (next !== null) {
          ev.preventDefault();
          activate(tabs[next].getAttribute('aria-controls'), true);
        }
      });
    });
  });

  /* ---- reveal on scroll ---- */
  var revealEls = document.querySelectorAll('.mb-reveal');
  if (revealEls.length && 'IntersectionObserver' in window && !reduceMotion.matches) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-in');
          io.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
    Array.prototype.forEach.call(revealEls, function (el) { io.observe(el); });
  } else {
    Array.prototype.forEach.call(revealEls, function (el) { el.classList.add('is-in'); });
  }

  /* ---- subtle spotlight drift on desktop hero showcase ---- */
  var finePointer = window.matchMedia ? window.matchMedia('(pointer: fine)') : { matches: false };
  var hero = document.querySelector('.mb-hero');
  var showcase = document.querySelector('.mb-showcase');
  if (hero && showcase && finePointer.matches) {
    var raf = null;
    var pending = null;
    hero.addEventListener('pointermove', function (ev) {
      if (reduceMotion.matches) return;
      pending = ev;
      if (raf) return;
      raf = window.requestAnimationFrame(function () {
        raf = null;
        if (!pending) return;
        var rect = hero.getBoundingClientRect();
        var dx = (pending.clientX - rect.left) / rect.width - 0.5;
        var dy = (pending.clientY - rect.top) / rect.height - 0.5;
        showcase.style.setProperty('--gx', (dx * 48).toFixed(1) + 'px');
        showcase.style.setProperty('--gy', (dy * 32).toFixed(1) + 'px');
        pending = null;
      });
    });
    hero.addEventListener('pointerleave', function () {
      showcase.style.setProperty('--gx', '0px');
      showcase.style.setProperty('--gy', '0px');
    });
  }
})();
