/* Spatial focus engine: layers (base, modals, guide...), geometric navigation, focus restoration. */
(function () {
  const Sound = window.XB.sound;

  const Focus = {
    layers: [],
    currentEl: null,
    onFocus: null,
    resolver: null,

    isVisible(el) {
      if (!el || !el.isConnected) return false;
      if (el.disabled) return false;
      if (el.getAttribute('aria-disabled') === 'true') return false;
      if (el.closest('[hidden]')) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return false;
      const cs = getComputedStyle(el);
      return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0';
    },

    focusables(layer) {
      if (!layer || !layer.root) return [];
      return Array.from(layer.root.querySelectorAll('[data-focus]')).filter((el) => this.isVisible(el));
    },

    top() {
      return this.layers.length ? this.layers[this.layers.length - 1] : null;
    },

    layer(id) {
      return this.layers.find((l) => l.id === id) || null;
    },

    isTop(el) {
      const layer = this.top();
      return Boolean(layer && el && layer.root.contains(el) && this.isVisible(el));
    },

    keyOf(el) {
      return el && el.dataset ? el.dataset.focus || null : null;
    },

    clearVisual() {
      if (this.currentEl) this.currentEl.classList.remove('focused', 'nv-focus');
    },

    ensureVisible(el) {
      const r0 = el.getBoundingClientRect();
      let p = el.parentElement;
      while (p && p !== document.body && p !== document.documentElement) {
        const cs = getComputedStyle(p);
        const canY = /(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 2;
        const canX = /(auto|scroll)/.test(cs.overflowX) && p.scrollWidth > p.clientWidth + 2;
        if (canY || canX) {
          const r = el.getBoundingClientRect();
          const pr = p.getBoundingClientRect();
          if (canY) {
            const topMargin = 28;
            const bottomMargin = 36;
            if (r.top < pr.top + topMargin) {
              p.scrollBy({ top: r.top - pr.top - topMargin - 12, behavior: 'smooth' });
            } else if (r.bottom > pr.bottom - bottomMargin) {
              p.scrollBy({ top: r.bottom - pr.bottom + bottomMargin + 16, behavior: 'smooth' });
            }
          }
          if (canX) {
            const leftMargin = 64;
            const rightMargin = 72;
            if (r.left < pr.left + leftMargin) {
              p.scrollBy({ left: r.left - pr.left - leftMargin - 20, behavior: 'smooth' });
            } else if (r.right > pr.right - rightMargin) {
              p.scrollBy({ left: r.right - pr.right + rightMargin + 20, behavior: 'smooth' });
            }
          }
          // Only the first scrollable ancestor in each axis needs adjusting; keep walking for the other axis.
          if (canY && !canX) {
            // Elements inside vertically scrolling panels usually sit inside a fixed layer; nothing else to do.
          }
        }
        p = p.parentElement;
      }
      void r0;
    },

    focusInitial(layer, { sound = false, scroll = false } = {}) {
      const els = this.focusables(layer);
      if (!els.length) {
        this.clearVisual();
        this.currentEl = null;
        if (this.onFocus) this.onFocus(null, layer.id);
        return;
      }
      let target = null;
      if (layer.key) target = els.find((e) => this.keyOf(e) === layer.key) || null;
      if (!target && layer.initial) target = els.find((e) => this.keyOf(e) === layer.initial) || null;
      if (!target) target = els.find((e) => e.hasAttribute('data-autofocus')) || null;
      if (!target) target = els[0];
      this.focusEl(target, { sound, scroll, layer });
    },

    focusEl(el, { sound = false, scroll = true, layer = null, silent = false } = {}) {
      const lyr = layer || this.top();
      if (!lyr || !el) return;
      if (!lyr.root.contains(el) || !this.isVisible(el)) {
        const els = this.focusables(lyr);
        if (!els.length) return;
        el = els.find((e) => this.keyOf(e) === lyr.key) || els[0];
      }
      if (this.currentEl && this.currentEl !== el) this.currentEl.classList.remove('focused', 'nv-focus');
      this.currentEl = el;
      el.classList.add('focused', 'nv-focus');
      lyr.key = this.keyOf(el);
      if (scroll) this.ensureVisible(el);
      if (sound) Sound.play('move');
      if (this.onFocus) this.onFocus(el, lyr.id, { silent });
    },

    pushLayer({ id, root, initial = null, key = null }) {
      const prev = this.top();
      if (prev) {
        prev.key = this.currentEl ? this.keyOf(this.currentEl) : prev.key;
        this.clearVisual();
      }
      const layer = { id, root, initial, key };
      this.layers.push(layer);
      this.currentEl = null;
      this.focusInitial(layer, { sound: false, scroll: false });
      return layer;
    },

    popLayer(id = null) {
      const top = this.top();
      if (!top) return;
      if (id && top.id !== id) {
        this.layers = this.layers.filter((l) => l.id !== id);
        return;
      }
      this.clearVisual();
      this.layers.pop();
      this.currentEl = null;
      const lower = this.top();
      if (lower) {
        this.focusInitial(lower, { sound: false, scroll: true });
      } else if (this.onFocus) {
        this.onFocus(null, 'none');
      }
    },

    /** Rebuilds focus after DOM changes inside a layer, trying to keep the same logical element focused. */
    rebind(layerId, preferredKey = null) {
      const layer = this.layer(layerId);
      if (!layer) return;
      const isTop = this.top() === layer;
      const els = this.focusables(layer);
      const wanted = preferredKey || layer.key;
      const target = wanted ? els.find((e) => this.keyOf(e) === wanted) : null;
      if (!isTop) {
        layer.key = target ? wanted : null;
        return;
      }
      if (this.currentEl) this.currentEl.classList.remove('focused', 'nv-focus');
      this.currentEl = null;
      if (target) {
        this.focusEl(target, { sound: false, scroll: true, layer });
      } else {
        layer.key = null;
        this.focusInitial(layer, { sound: false, scroll: true });
      }
    },

    syncVisual() {
      const layer = this.top();
      if (!layer) return;
      document.querySelectorAll('.focused').forEach((n) => {
        if (n !== this.currentEl) n.classList.remove('focused', 'nv-focus');
      });
      if (this.currentEl && layer.root.contains(this.currentEl)) this.currentEl.classList.add('focused', 'nv-focus');
    },

    /** Navigation zone of an element (top bar vs page content). Overlays have no zones. */
    scopeOf(el) {
      const n = el && el.closest ? el.closest('[data-nav-scope]') : null;
      return n ? n.getAttribute('data-nav-scope') : null;
    },

    /**
     * Spatial navigation with row/column bands:
     *  - left/right only walks along elements that share the same visual row (never jumps to another row
     *    or up into the top bar), so the cursor always moves exactly where the user pressed;
     *  - up/down prefers elements in the same column (or vertically overlapping), and only falls back to the
     *    nearest element in that direction when no aligned candidate exists (e.g. a header button above a row);
     *  - elements from different zones are never mixed by the generic algorithm.
     */
    findNext(cur, dir, els, { fallback = true, sameScope = true } = {}) {
      if (!cur) return null;
      const cr = cur.getBoundingClientRect();
      const cx = cr.left + cr.width / 2;
      const cy = cr.top + cr.height / 2;
      const EPS = 6;
      const horizontal = dir === 'left' || dir === 'right';
      const scope = sameScope ? this.scopeOf(cur) : null;
      const cands = [];
      for (const el of els) {
        if (el === cur) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        if (scope !== null && this.scopeOf(el) !== scope) continue;
        const x = r.left + r.width / 2;
        const y = r.top + r.height / 2;
        const dx = x - cx;
        const dy = y - cy;
        if (dir === 'right' && dx < EPS) continue;
        if (dir === 'left' && dx > -EPS) continue;
        if (dir === 'down' && dy < EPS) continue;
        if (dir === 'up' && dy > -EPS) continue;
        let ratio;
        if (horizontal) {
          const overlap = Math.min(cr.bottom, r.bottom) - Math.max(cr.top, r.top);
          ratio = Math.max(0, Math.min(1, overlap / Math.max(1, Math.min(cr.height, r.height))));
        } else {
          const overlap = Math.min(cr.right, r.right) - Math.max(cr.left, r.left);
          ratio = Math.max(0, Math.min(1, overlap / Math.max(1, Math.min(cr.width, r.width))));
        }
        cands.push({ el, r, dx, dy, ratio, aligned: ratio >= (horizontal ? 0.3 : 0.25) });
      }
      if (!cands.length) return null;
      const pick = (list) => {
        let best = null;
        let bestScore = Infinity;
        for (const c of list) {
          let score;
          if (horizontal) {
            const minH = Math.min(cr.height, c.r.height);
            score = Math.abs(c.dx) + Math.abs(c.dy) * 0.55 + (1 - c.ratio) * minH * 0.3;
          } else {
            // Vertical moves prefer the nearest row; being in the same column is a strong bonus,
            // but a far-away aligned element never beats a control in the next row.
            const minW = Math.min(cr.width, c.r.width);
            score = Math.abs(c.dy) * 2.6
              + (c.aligned ? Math.abs(c.dx) * 0.3 : Math.abs(c.dx) * 0.95 + (1 - c.ratio) * minW * 0.1);
          }
          if (score < bestScore) { bestScore = score; best = c.el; }
        }
        return best;
      };
      const aligned = cands.filter((c) => c.aligned);
      if (horizontal) return aligned.length ? pick(aligned) : null; // stay in the row at its edges
      if (!fallback) return aligned.length ? pick(aligned) : null; // strict columns (card grids)
      return pick(cands);
    },

    move(dir) {
      const layer = this.top();
      if (!layer) return false;
      const els = this.focusables(layer);
      if (!els.length) return false;
      let cur = this.currentEl && layer.root.contains(this.currentEl) && this.isVisible(this.currentEl) ? this.currentEl : null;
      if (!cur) {
        cur = els.find((e) => this.keyOf(e) === layer.key) || els.find((e) => e.hasAttribute('data-autofocus')) || els[0];
        this.focusEl(cur, { sound: false, scroll: false, layer });
        // First press just establishes focus if nothing was focused.
        return true;
      }
      if (this.resolver) {
        const custom = this.resolver(cur, dir, els, layer);
        if (custom === false) return false;
        if (custom && custom !== cur && els.includes(custom)) {
          this.focusEl(custom, { sound: true, layer });
          return true;
        }
      }
      const best = this.findNext(cur, dir, els);
      if (!best) return false;
      this.focusEl(best, { sound: true, layer });
      return true;
    },
  };

  window.XB = window.XB || {};
  window.XB.Focus = Focus;
})();
