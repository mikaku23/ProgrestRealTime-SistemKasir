/*
 * MINI POS Project Pulse — mobile dock navigation refinement
 * Restores the stable V4.4/V4.5 hold-drag selection model and smooths only
 * the lens travel. It intentionally avoids directional morph timers and
 * per-frame deformation, which made the dock feel jumpy on touch devices.
 * Load immediately after shared.js and before public.js/admin.js.
 */
(() => {
  'use strict';

  const MP = window.MP;
  if (!MP) {
    console.error('[Project Pulse] dock-navigation.js must load after shared.js');
    return;
  }

  MP.setupLiquidNavigation = function setupSmoothDockNavigation(nav, onNavigate) {
    if (!nav || nav.dataset.smoothDockBound === 'true') return;
    nav.dataset.smoothDockBound = 'true';

    const lens = nav.querySelector('.nav-lens');
    const items = () => [...nav.querySelectorAll('.nav-item')];
    const activeItem = () => nav.querySelector('.nav-item.is-active') || items()[0] || null;

    let pressedItem = null;
    let dropTarget = null;
    let pointerId = null;
    let holdTimer = 0;
    let moveFrame = 0;
    let pendingPoint = null;
    let startX = 0;
    let startY = 0;
    let holdStarted = false;
    let movedBeforeHold = false;
    let suppressClick = false;
    let suppressTimer = 0;
    let resizeFrame = 0;

    const isHorizontalDock = () => {
      const first = items()[0];
      if (!first) return false;
      const navRect = nav.getBoundingClientRect();
      return getComputedStyle(first).flexDirection === 'column' && navRect.width > 250;
    };

    function placeLens(item, motion = 'settle') {
      if (!lens || !item) return;

      const navRect = nav.getBoundingClientRect();
      const itemRect = item.getBoundingClientRect();
      const iconRect = item.querySelector('.nav-icon')?.getBoundingClientRect();
      let rect = itemRect;

      // Keep the compact mobile glass centered on the same dock target used
      // by the previous stable version; desktop rails keep a full-row lens.
      if (isHorizontalDock() && iconRect) {
        const size = Math.min(48, Math.max(42, itemRect.width - 18));
        const centerX = iconRect.left + iconRect.width / 2;
        const centerY = itemRect.top + itemRect.height / 2;
        rect = {
          left: centerX - size / 2,
          top: centerY - size / 2,
          width: size,
          height: size
        };
      }

      nav.style.setProperty('--lens-x', `${rect.left - navRect.left}px`);
      nav.style.setProperty('--lens-y', `${rect.top - navRect.top}px`);
      nav.style.setProperty('--lens-w', `${rect.width}px`);
      nav.style.setProperty('--lens-h', `${rect.height}px`);
      nav.style.setProperty('--lens-sx', '1');
      nav.style.setProperty('--lens-sy', '1');
      lens.dataset.motion = motion;
      lens.classList.remove('is-fluid-morph');
      nav.classList.add('has-lens');
    }

    function activate(item, notify = true, motion = 'settle') {
      if (!item) return;
      const changed = !item.classList.contains('is-active');
      items().forEach((candidate) => {
        const selected = candidate === item;
        candidate.classList.toggle('is-active', selected);
        if (selected) candidate.setAttribute('aria-current', 'page');
        else candidate.removeAttribute('aria-current');
      });
      placeLens(item, motion);
      if (changed) onNavigate?.(item.dataset.navKey);
      return changed;
    }

    function itemAtPoint(x, y) {
      const hit = document.elementFromPoint(x, y)?.closest('.nav-item');
      return hit && nav.contains(hit) ? hit : null;
    }

    function resetPointerState() {
      if (holdTimer) window.clearTimeout(holdTimer);
      if (moveFrame) window.cancelAnimationFrame(moveFrame);
      holdTimer = 0;
      moveFrame = 0;
      pendingPoint = null;
      if (pressedItem) pressedItem.classList.remove('is-dragging');
      items().forEach((item) => item.classList.remove('drag-over'));
      nav.classList.remove('is-reordering');
      delete nav.dataset.dragState;
      pressedItem = null;
      dropTarget = null;
      pointerId = null;
      holdStarted = false;
      movedBeforeHold = false;
    }

    nav.addEventListener('contextmenu', (event) => {
      if (isHorizontalDock()) event.preventDefault();
    });

    nav.addEventListener('click', (event) => {
      const item = event.target.closest('.nav-item');
      if (!item || !nav.contains(item)) return;
      if (suppressClick) {
        event.preventDefault();
        event.stopPropagation();
        suppressClick = false;
        window.clearTimeout(suppressTimer);
        return;
      }
      activate(item, true, 'settle');
    });

    nav.addEventListener('pointerdown', (event) => {
      // The desktop/tablet side rail keeps its normal click interaction.
      // The long-press drag is specifically for the compact bottom dock.
      if (!isHorizontalDock()) return;
      const item = event.target.closest('.nav-item');
      if (!item || !nav.contains(item) || (event.pointerType === 'mouse' && event.button !== 0)) return;
      if (pressedItem) resetPointerState();

      pressedItem = item;
      dropTarget = item;
      pointerId = event.pointerId;
      startX = event.clientX;
      startY = event.clientY;
      holdStarted = false;
      movedBeforeHold = false;

      holdTimer = window.setTimeout(() => {
        if (!pressedItem || movedBeforeHold) return;
        holdStarted = true;
        pressedItem.classList.add('is-dragging');
        nav.classList.add('is-reordering');
        nav.dataset.dragState = 'active';
        placeLens(pressedItem, 'drag');
        try { nav.setPointerCapture(pointerId); } catch { /* optional browser feature */ }
      }, 255);
    });

    function processDragPoint() {
      moveFrame = 0;
      if (!holdStarted || !pendingPoint) return;
      const { x, y } = pendingPoint;
      pendingPoint = null;
      const hit = itemAtPoint(x, y);
      if (!hit || hit === dropTarget) return;
      dropTarget = hit;
      items().forEach((item) => item.classList.toggle('drag-over', item === hit));
      // No extra stretch/morph timer: the lens glides from one target to the next.
      placeLens(hit, 'drag');
    }

    function onPointerMove(event) {
      if (!pressedItem || (pointerId !== null && event.pointerId !== pointerId)) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;

      if (!holdStarted && (Math.abs(dx) > 9 || Math.abs(dy) > 9)) {
        movedBeforeHold = true;
        window.clearTimeout(holdTimer);
        holdTimer = 0;
      }
      if (!holdStarted) return;

      event.preventDefault();
      pendingPoint = { x: event.clientX, y: event.clientY };
      if (!moveFrame) moveFrame = window.requestAnimationFrame(processDragPoint);
    }

    function finishPointer(event) {
      if (!pressedItem || (pointerId !== null && event?.pointerId !== undefined && event.pointerId !== pointerId)) return;
      window.clearTimeout(holdTimer);
      holdTimer = 0;
      if (moveFrame) window.cancelAnimationFrame(moveFrame);
      moveFrame = 0;
      pendingPoint = null;

      if (holdStarted) {
        const cancelled = event?.type === 'pointercancel';
        const finalHit = !cancelled && Number.isFinite(event?.clientX)
          ? itemAtPoint(event.clientX, event.clientY)
          : null;
        const navRect = nav.getBoundingClientRect();
        const releasedInsideDock = Number.isFinite(event?.clientX)
          && event.clientX >= navRect.left && event.clientX <= navRect.right
          && event.clientY >= navRect.top && event.clientY <= navRect.bottom;
        const destination = (cancelled || !releasedInsideDock)
          ? null
          : (finalHit || dropTarget || pressedItem);

        pressedItem.classList.remove('is-dragging');
        items().forEach((item) => item.classList.remove('drag-over'));
        nav.classList.remove('is-reordering');
        delete nav.dataset.dragState;

        if (destination) {
          suppressClick = true;
          window.clearTimeout(suppressTimer);
          suppressTimer = window.setTimeout(() => { suppressClick = false; }, 320);
          activate(destination, true, 'settle');
        } else {
          placeLens(activeItem(), 'settle');
        }
      }

      resetPointerState();
    }

    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', finishPointer);
    window.addEventListener('pointercancel', finishPointer);

    const recenter = (motion = 'instant') => placeLens(activeItem(), motion);
    window.addEventListener('resize', () => recenter('instant'), { passive: true });
    window.addEventListener('mp:previewchange', () => requestAnimationFrame(() => recenter('instant')));

    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(() => {
        if (nav.classList.contains('is-reordering') || resizeFrame) return;
        resizeFrame = requestAnimationFrame(() => {
          resizeFrame = 0;
          recenter('instant');
        });
      });
      observer.observe(nav);
      const stage = nav.closest('.viewport-stage');
      if (stage) observer.observe(stage);
    }

    const initial = activeItem();
    if (initial) requestAnimationFrame(() => recenter('instant'));
    return { activate };
  };
})();
