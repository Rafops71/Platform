'use strict';

// What the camera adds to the page: a pointer, a ring, and a caption.
//
// WHY A DRAWN POINTER
//
// Playwright records the PAGE, not the mouse - there is no cursor in the
// video at all. A film of a form filling itself with no visible cause looks
// like a glitch, so the pointer is drawn: a soft dot that glides to each
// control and pulses as it presses. It is honest to say it is drawn rather
// than let anybody believe they are watching a hand.
//
// A RING, AND NOW A ZOOM AS WELL
//
// The ring marks the subject and leaves the rest of the screen readable,
// which is what a claim like "Browse names nobody" needs: you cannot show
// that the list has no names while hiding the list.
//
// But a ring is not enough for a BUTTON. On a 1280-wide screen a button is a
// small thing, and the owner watched the first film and could not see which
// control was being pressed. So each press is now zoomed into, pressed, and
// zoomed back out to show what it did - which is also how a person would
// explain it over someone's shoulder.
//
// The zoom scales document.body, not documentElement, and the pointer, ring
// and caption are appended to documentElement - OUTSIDE body - so they stay
// crisp and unscaled while the page grows underneath them.
//
// All of this is injected into the page under test and touches nothing in the
// application's own code.

/** Injected once per page. Defines window.__myplatform for the recorder to drive.
 *
 *  Everything is built on FIRST USE, not here.
 *
 *  An init script runs before the document exists - document.documentElement
 *  is null at that moment - so the first version of this threw on its first
 *  appendChild, window.__myplatform was never defined, and the recorder failed on
 *  scene one with "Cannot read properties of undefined". The error was in the
 *  page, not in the recorder, which is why nothing in the recorder's own code
 *  looked wrong. */
function overlayScript() {
  if (window.__myplatform) return;

  let parts = null;

  function build() {
    if (parts) return parts;
    if (!document.documentElement) return null;   // too early; try again later

    const style = document.createElement('style');
  style.textContent = `
    #myplatform-pointer {
      position: fixed; z-index: 2147483647; left: 0; top: 0;
      width: 26px; height: 26px; margin: -13px 0 0 -13px;
      border-radius: 50%; pointer-events: none;
      background: rgba(39,97,143,.28);
      border: 2px solid rgba(39,97,143,.9);
      box-shadow: 0 2px 10px rgba(0,0,0,.25);
      transition: transform .5s cubic-bezier(.22,.61,.36,1);
      transform: translate(-100px, -100px);
    }
    #myplatform-pointer.pressing {
      animation: myplatform-press .45s ease-out;
    }
    @keyframes myplatform-press {
      0%   { box-shadow: 0 0 0 0 rgba(39,97,143,.55); }
      100% { box-shadow: 0 0 0 26px rgba(39,97,143,0); }
    }
    .myplatform-ring {
      position: fixed; z-index: 2147483646; pointer-events: none;
      border: 3px solid #27618f; border-radius: 10px;
      box-shadow: 0 0 0 4px rgba(39,97,143,.18);
    }
    #myplatform-caption {
      position: fixed; z-index: 2147483647; left: 0; right: 0; bottom: 0;
      padding: 18px 28px calc(18px + env(safe-area-inset-bottom, 0px));
      background: linear-gradient(to top, rgba(10,16,22,.93), rgba(10,16,22,.72) 70%, rgba(10,16,22,0));
      color: #fff; font-family: "Source Sans 3", system-ui, sans-serif;
      font-size: 21px; line-height: 1.45; text-align: center;
      pointer-events: none; opacity: 0; transition: opacity .25s;
      text-shadow: 0 1px 3px rgba(0,0,0,.6);
    }
    #myplatform-caption.on { opacity: 1; }
  `;
    document.documentElement.appendChild(style);

    const pointer = document.createElement('div');
    pointer.id = 'myplatform-pointer';
    document.documentElement.appendChild(pointer);

    const caption = document.createElement('div');
    caption.id = 'myplatform-caption';
    document.documentElement.appendChild(caption);

    parts = { pointer, caption, ring: null, ringSel: null, pointerSel: null, pointerFree: false };

    // THE RING AND THE POINTER FOLLOW THEIR TARGET, EVERY FRAME. The first version measured the target once, at the moment the
    // ring was asked for - which was often during a zoom, a scroll or a layout change - and so drew the ring where the
    // element WAS: on empty space beside a button, across the wrong half of a card (stills of 7 Dec 2026). Measuring in
    // every frame means the ring is on the element whenever a frame is taken, whatever moved it, and it needs no timing.
    const follow = () => {
      if (parts.ring && parts.ringSel) {
        const el = document.querySelector(parts.ringSel);
        const r = el && el.getBoundingClientRect();
        if (!r || (r.width === 0 && r.height === 0)) {
          parts.ring.style.display = 'none';
        } else {
          // 6px of air, so the ring frames the control rather than strangling it.
          parts.ring.style.display = '';
          parts.ring.style.left = `${r.left - 6}px`;
          parts.ring.style.top = `${r.top - 6}px`;
          parts.ring.style.width = `${r.width + 12}px`;
          parts.ring.style.height = `${r.height + 12}px`;
        }
      }
      if (parts.pointerSel && parts.pointerFree) {
        const el = document.querySelector(parts.pointerSel);
        if (el) {
          const r = el.getBoundingClientRect();
          parts.pointer.style.transform = `translate(${r.left + r.width / 2}px, ${r.top + r.height / 2}px)`;
        }
      }
      requestAnimationFrame(follow);
    };
    requestAnimationFrame(follow);
    return parts;
  }

  window.__myplatform = {
    /** Glide the pointer to the centre of an element. */
    moveTo(selector) {
      const p = build();
      if (!p) return false;
      const el = document.querySelector(selector);
      if (!el) return false;
      const r = el.getBoundingClientRect();
      // Glide to the control (the CSS transition), then follow it frame by frame with the transition off.
      p.pointerFree = false;
      p.pointer.style.transition = '';
      p.pointer.style.transform =
        `translate(${r.left + r.width / 2}px, ${r.top + r.height / 2}px)`;
      p.pointerSel = selector;
      clearTimeout(p.pointerTimer);
      p.pointerTimer = setTimeout(() => { p.pointer.style.transition = 'none'; p.pointerFree = true; }, 600);
      return true;
    },

    press() {
      const p = build();
      if (!p) return false;
      p.pointer.classList.remove('pressing');
      void p.pointer.offsetWidth;        // restart the animation
      p.pointer.classList.add('pressing');
      return true;
    },

    /** Draw the ring around an element, or clear it with null. The ring then follows that element (see build()). */
    ringAround(selector) {
      const p = build();
      if (!p) return false;
      if (!selector) {
        if (p.ring) { p.ring.remove(); p.ring = null; }
        p.ringSel = null;
        return true;
      }
      const el = document.querySelector(selector);
      if (!el) return false;
      if (!p.ring) {
        p.ring = document.createElement('div');
        p.ring.className = 'myplatform-ring';
        document.documentElement.appendChild(p.ring);
      }
      p.ringSel = selector;
      const r = el.getBoundingClientRect();
      p.ring.style.display = '';
      p.ring.style.left = `${r.left - 6}px`;
      p.ring.style.top = `${r.top - 6}px`;
      p.ring.style.width = `${r.width + 12}px`;
      p.ring.style.height = `${r.height + 12}px`;
      return true;
    },

    ringSelector() { return parts ? parts.ringSel : null; },

    /** THE CHECK: is the ring on its target? Waits two frames (so the ring has followed), then compares the boxes.
     *  Returns { ok, why, ring, target }. It fails when: there is no ring, the target is gone or has no size, less than
     *  half of the target is on the screen, the ring does not enclose the visible part of the target, or something else
     *  is on top of the target's middle (a window, a cover) so the viewer could not see the thing the ring names. */
    async ringCheck(selector) {
      const p = build();
      await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
      const el = selector && document.querySelector(selector);
      if (!p || !p.ring || p.ring.style.display === 'none') return { ok: false, why: 'no ring is drawn' };
      if (!el) return { ok: false, why: 'the target is not on the page' };
      const t = el.getBoundingClientRect();
      const g = p.ring.getBoundingClientRect();
      const box = (r) => ({ x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) });
      const info = { ring: box(g), target: box(t) };
      if (t.width < 2 || t.height < 2) return { ok: false, why: 'the target has no size', ...info };
      const vw = window.innerWidth, vh = window.innerHeight;
      const vis = {
        l: Math.max(t.left, 0), t: Math.max(t.top, 0), r: Math.min(t.right, vw), b: Math.min(t.bottom, vh),
      };
      const visArea = Math.max(0, vis.r - vis.l) * Math.max(0, vis.b - vis.t);
      // A subject taller than the screen (a long form) can only be partly shown: it passes when what is shown fills the screen.
      const tallEnough = (vis.b - vis.t) >= 0.4 * vh && (vis.r - vis.l) >= 0.4 * vw;
      if (visArea < 0.5 * t.width * t.height && !tallEnough) return { ok: false, why: 'less than half of the target is on the screen', ...info };
      const tol = 3;
      if (g.left > vis.l + tol || g.top > vis.t + tol || g.right < vis.r - tol || g.bottom < vis.b - tol) {
        return { ok: false, why: 'the ring does not enclose the target', ...info };
      }
      const cx = Math.min(Math.max((vis.l + vis.r) / 2, 0), vw - 1);
      const cy = Math.min(Math.max((vis.t + vis.b) / 2, 0), vh - 1);
      const top = document.elementFromPoint(cx, cy);
      if (top && !(el === top || el.contains(top) || top.contains(el))) {
        return { ok: false, why: 'something else covers the middle of the target', ...info };
      }
      return { ok: true, ...info };
    },

    /** Zoom the page in on one element, centring it.
     *
     *  The maths: with transform-origin at 0 0, a point p maps to t + s*p.
     *  To put the element's centre c at the viewport centre v, t = v - s*c.
     *
     *  The transform is cleared and the layout re-measured FIRST, so calling
     *  this twice in a row zooms from the page's true geometry rather than
     *  compounding one zoom on top of another. */
    zoomTo(selector, scale) {
      const p = build();
      if (!p || !document.body) return false;
      const el = document.querySelector(selector);
      if (!el) return false;
      const want = Number(scale) || 1.9;

      const body = document.body;
      body.style.transition = 'none';
      body.style.transform = 'none';
      body.style.transformOrigin = '0 0';
      void body.offsetWidth;                 // force the reflow before measuring

      const r = el.getBoundingClientRect();
      // A subject wider or taller than the screen would be cut off by the zoom (a ring cannot enclose what is not shown).
      // The zoom is therefore limited so the whole subject fits, with room for the caption below; never below 1.
      const fit = Math.min((window.innerWidth * 0.94) / Math.max(r.width, 1), (window.innerHeight * 0.74) / Math.max(r.height, 1));
      const s = Math.max(1, Math.min(want, fit));
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const tx = window.innerWidth / 2 - s * cx;
      const ty = window.innerHeight / 2 - s * cy;

      body.style.transition = 'transform .85s cubic-bezier(.22,.61,.36,1)';
      body.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
      return true;
    },

    /** Back to the whole screen. */
    zoomOut() {
      const p = build();
      if (!p || !document.body) return false;
      document.body.style.transition = 'transform .85s cubic-bezier(.22,.61,.36,1)';
      document.body.style.transform = 'none';
      return true;
    },

    caption(text) {
      const p = build();
      if (!p) return false;
      p.caption.textContent = text || '';
      p.caption.classList.toggle('on', Boolean(text));
      return true;
    },
  };
  return true;
}

module.exports = { overlayScript };
