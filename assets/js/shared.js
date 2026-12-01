(() => {
  'use strict';

  const config = window.MINIPOS_TRACKER_CONFIG || {};
  const configured = Boolean(config.SUPABASE_URL && config.SUPABASE_PUBLISHABLE_KEY && window.supabase?.createClient);
  const supabaseClient = configured
    ? window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      })
    : null;

  const STATUS = {
    todo: { label: 'To do', weight: 0 },
    in_progress: { label: 'In progress', weight: 0.5 },
    review: { label: 'Review', weight: 0.85 },
    done: { label: 'Done', weight: 1 }
  };
  const PRIORITY = { urgent: 'Urgent', high: 'High', normal: 'Normal', low: 'Low' };

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
  }

  function formatDate(value, options = {}) {
    if (!value) return '—';
    const date = new Date(value.length === 10 ? `${value}T00:00:00+07:00` : value);
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit', month: 'short', year: 'numeric', timeZone: config.TIMEZONE || 'Asia/Jakarta', ...options
    }).format(date);
  }

  function relativeTime(value) {
    if (!value) return 'No activity yet';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d ago`;
    return formatDate(value);
  }

  function formatPercent(value) {
    const safe = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
    return `${Math.round(safe)}%`;
  }

  function progress(tasks) {
    if (!tasks.length) return { percent: 0, total: 0, done: 0, review: 0, inProgress: 0, todo: 0 };
    const sum = tasks.reduce((acc, task) => acc + (STATUS[task.status]?.weight ?? 0), 0);
    return {
      percent: Math.round((sum / tasks.length) * 100),
      total: tasks.length,
      done: tasks.filter((task) => task.status === 'done').length,
      review: tasks.filter((task) => task.status === 'review').length,
      inProgress: tasks.filter((task) => task.status === 'in_progress').length,
      todo: tasks.filter((task) => task.status === 'todo').length
    };
  }

  function progressForMember(tasks, memberId, track) {
    return progress(tasks.filter((task) => task.member_id === memberId && (!track || task.track === track)));
  }

  function trackStats(tasks, track) {
    return progress(tasks.filter((task) => task.track === track));
  }

  function setBar(id, percent) {
    const element = document.getElementById(id);
    if (element) element.style.width = formatPercent(percent);
  }

  function statusPill(status) {
    const item = STATUS[status] || STATUS.todo;
    const glyphs = {
      todo: '<circle cx="12" cy="12" r="7"/>',
      in_progress: '<circle cx="12" cy="12" r="8" stroke-dasharray="27 14"/><path d="M12 7v5l3 2"/>',
      review: '<path d="M2.5 12s3.3-6 9.5-6 9.5 6 9.5 6-3.3 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.5"/>',
      done: '<circle cx="12" cy="12" r="8"/><path class="status-check" d="m8 12 2.6 2.6 5.4-5.4"/>'
    };
    const safeStatus = Object.prototype.hasOwnProperty.call(STATUS, status) ? status : 'todo';
    return `<span class="status-pill status-${safeStatus}"><svg class="status-glyph" viewBox="0 0 24 24" aria-hidden="true">${glyphs[safeStatus]}</svg><span>${item.label}</span></span>`;
  }

  function showToast(message, type = 'success') {
    const stack = document.getElementById('toastStack');
    if (!stack) return;
    const item = document.createElement('div');
    item.className = `toast ${type}`;
    item.textContent = message;
    stack.appendChild(item);
    window.setTimeout(() => item.remove(), 3600);
  }

  async function loadData() {
    if (!supabaseClient) {
      if (config.DEMO_MODE && window.MINIPOS_DEMO_DATA) return clone(window.MINIPOS_DEMO_DATA);
      throw new Error('Supabase belum dikonfigurasi. Isi assets/js/config.js terlebih dahulu.');
    }

    const [membersRes, tasksRes, activityRes, settingsRes] = await Promise.all([
      supabaseClient.from('project_members').select('*').eq('is_active', true).order('sort_order'),
      supabaseClient.from('project_tasks').select('*').order('sort_order').order('created_at'),
      supabaseClient.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(30),
      supabaseClient.from('project_settings').select('*').eq('id', 1).single()
    ]);
    for (const result of [membersRes, tasksRes, activityRes, settingsRes]) {
      if (result.error) throw result.error;
    }
    return {
      members: membersRes.data || [],
      tasks: tasksRes.data || [],
      activity: activityRes.data || [],
      settings: settingsRes.data || null
    };
  }

  function subscribeToChanges(onChange, onStatus = () => {}) {
    if (!supabaseClient) {
      onStatus('demo');
      return () => {};
    }
    const channel = supabaseClient.channel('mini-pos-project-pulse')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'project_tasks' }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'project_members' }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'project_settings' }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'activity_logs' }, onChange)
      .subscribe((status) => onStatus(status));
    return () => supabaseClient.removeChannel(channel);
  }

  function setPreviewMode(root) {
    const picker = root?.matches?.('[data-view-picker]')
      ? root
      : root?.closest?.('[data-view-picker]') || document.querySelector('[data-view-picker]');
    if (!picker || picker.dataset.viewBound === 'true') return;

    const trigger = picker.querySelector('[data-view-trigger]');
    const menu = picker.querySelector('[data-view-menu]');
    const label = picker.querySelector('[data-view-label]');
    const currentIcon = picker.querySelector('[data-view-icon]');
    const lens = picker.querySelector('.view-menu-lens');
    const options = [...picker.querySelectorAll('[data-view-value]')];
    if (!trigger || !menu || !options.length) return;
    picker.dataset.viewBound = 'true';

    const storageKey = `mp-preview-${document.body.dataset.portal}`;
    const validModes = ['auto', 'mobile', 'tablet', 'desktop'];
    const iconMarkup = {
      auto: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 13.5z"/><path d="M8 21h8M12 16v5M8 8l2 2 2-2M15 8h2"/></svg>',
      mobile: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10 5h4M11 18.5h2"/></svg>',
      tablet: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="2.5" width="17" height="19" rx="2.5"/><path d="M10.5 18.5h3"/></svg>',
      desktop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="3" width="19" height="13" rx="2.3"/><path d="M8 21h8M12 16v5"/></svg>'
    };
    const labels = { auto: 'Auto', mobile: 'Mobile', tablet: 'Tablet', desktop: 'Desktop' };
    const saved = (() => { try { return localStorage.getItem(storageKey); } catch { return null; } })();
    let current = validModes.includes(saved) ? saved : 'auto';
    let isOpen = false;
    let holdTimer = 0;
    let pointerDown = false;
    let pointerId = null;
    let pointerOrigin = null;
    let originOption = null;
    let startX = 0;
    let startY = 0;
    let holdOpened = false;
    let movedBeforeHold = false;
    let dragOption = null;
    let dragged = false;
    let suppressClick = false;
    let suppressTimer = 0;

    function placeMenuLens(option) {
      if (!lens || !option) return;
      lens.style.setProperty('--menu-lens-y', `${option.offsetTop}px`);
      lens.style.setProperty('--menu-lens-h', `${option.offsetHeight}px`);
      options.forEach((item) => item.classList.toggle('is-preview', item === option));
    }

    function commitMode(mode) {
      if (!validModes.includes(mode)) return;
      current = mode;
      document.body.dataset.preview = mode;
      if (label) label.textContent = labels[mode];
      if (currentIcon) currentIcon.innerHTML = iconMarkup[mode];
      options.forEach((option) => {
        const selected = option.dataset.viewValue === mode;
        option.classList.toggle('is-selected', selected);
        option.setAttribute('aria-checked', String(selected));
      });
      const selected = options.find((option) => option.dataset.viewValue === mode);
      placeMenuLens(selected);
      try { localStorage.setItem(storageKey, mode); } catch { /* storage may be disabled */ }
      window.dispatchEvent(new Event('mp:previewchange'));
    }

    function openMenu(focusOption = false) {
      if (isOpen) return;
      isOpen = true;
      picker.classList.add('is-open');
      trigger.setAttribute('aria-expanded', 'true');
      menu.setAttribute('aria-hidden', 'false');
      const selected = options.find((option) => option.dataset.viewValue === current) || options[0];
      requestAnimationFrame(() => placeMenuLens(selected));
      if (focusOption) selected.focus({ preventScroll: true });
    }

    function closeMenu(returnFocus = false) {
      if (!isOpen) return;
      isOpen = false;
      picker.classList.remove('is-open', 'is-liquid-dragging');
      trigger.setAttribute('aria-expanded', 'false');
      menu.setAttribute('aria-hidden', 'true');
      options.forEach((option) => option.classList.remove('is-preview', 'is-drag-target'));
      if (returnFocus) trigger.focus({ preventScroll: true });
    }

    function chooseOption(option) {
      if (!option) return;
      picker.classList.add('is-committing');
      commitMode(option.dataset.viewValue);
      closeMenu(false);
      window.setTimeout(() => picker.classList.remove('is-committing'), 260);
    }

    function optionAtPoint(x, y) {
      const target = document.elementFromPoint(x, y);
      const option = target?.closest?.('.view-mode-option');
      return option && menu.contains(option) ? option : null;
    }

    function resetPointer() {
      pointerDown = false;
      pointerId = null;
      pointerOrigin = null;
      originOption = null;
      holdOpened = false;
      movedBeforeHold = false;
      dragOption = null;
      dragged = false;
      picker.classList.remove('is-liquid-dragging');
      trigger.classList.remove('is-pressing', 'is-hold-open');
      options.forEach((option) => option.classList.remove('is-drag-target'));
    }

    function beginPointer(event, origin, option = null) {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (pointerDown) return;
      window.clearTimeout(holdTimer);
      pointerDown = true;
      pointerId = event.pointerId;
      pointerOrigin = origin;
      originOption = option;
      startX = event.clientX;
      startY = event.clientY;
      holdOpened = false;
      movedBeforeHold = false;
      dragOption = option;
      dragged = false;
      if (origin === 'trigger') trigger.classList.add('is-pressing');
      try { origin.setPointerCapture(event.pointerId); } catch { /* pointer capture may be unavailable */ }

      holdTimer = window.setTimeout(() => {
        if (!pointerDown || movedBeforeHold) return;
        holdOpened = true;
        openMenu(false);
        picker.classList.add('is-liquid-dragging');
        if (pointerOrigin === 'trigger') trigger.classList.add('is-hold-open');
        if (originOption) {
          dragOption = originOption;
          originOption.classList.add('is-drag-target');
          placeMenuLens(originOption);
        } else {
          const selected = options.find((item) => item.dataset.viewValue === current) || options[0];
          placeMenuLens(selected);
        }
        if (navigator.vibrate) navigator.vibrate(9);
      }, 260);
    }

    trigger.addEventListener('pointerdown', (event) => beginPointer(event, trigger));
    menu.addEventListener('pointerdown', (event) => {
      const option = event.target.closest('.view-mode-option');
      if (option && menu.contains(option)) beginPointer(event, option, option);
    });

    window.addEventListener('pointermove', (event) => {
      if (!pointerDown || pointerId !== event.pointerId) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (!holdOpened) {
        if (Math.abs(dx) > 12 || Math.abs(dy) > 12) {
          movedBeforeHold = true;
          window.clearTimeout(holdTimer);
        }
        return;
      }
      const option = optionAtPoint(event.clientX, event.clientY);
      if (option) {
        dragged = true;
        dragOption = option;
        options.forEach((item) => item.classList.toggle('is-drag-target', item === option));
        placeMenuLens(option);
      }
      event.preventDefault();
    }, { passive: false });

    window.addEventListener('pointerup', (event) => {
      if (!pointerDown || pointerId !== event.pointerId) return;
      window.clearTimeout(holdTimer);
      const pointOption = optionAtPoint(event.clientX, event.clientY);
      const option = pointOption || (dragged ? dragOption : null);
      const didHold = holdOpened;
      if (didHold && option) chooseOption(option);
      if (didHold) {
        suppressClick = true;
        window.clearTimeout(suppressTimer);
        suppressTimer = window.setTimeout(() => { suppressClick = false; }, 550);
      }
      resetPointer();
    });

    window.addEventListener('pointercancel', (event) => {
      if (!pointerDown || pointerId !== event.pointerId) return;
      window.clearTimeout(holdTimer);
      resetPointer();
    });

    trigger.addEventListener('contextmenu', (event) => event.preventDefault());
    trigger.addEventListener('click', (event) => {
      if (suppressClick) {
        event.preventDefault();
        suppressClick = false;
        window.clearTimeout(suppressTimer);
        return;
      }
      if (isOpen) closeMenu(false);
      else openMenu(false);
    });

    options.forEach((option, index) => {
      option.addEventListener('pointerenter', () => { if (!pointerDown) placeMenuLens(option); });
      option.addEventListener('focus', () => placeMenuLens(option));
      option.addEventListener('click', (event) => {
        if (suppressClick) {
          event.preventDefault();
          suppressClick = false;
          window.clearTimeout(suppressTimer);
          return;
        }
        chooseOption(option);
      });
      option.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const next = (index + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length;
          options[next].focus();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          closeMenu(true);
        } else if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          chooseOption(option);
        }
      });
    });

    trigger.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openMenu(true);
      } else if (event.key === 'Escape') closeMenu(false);
    });

    document.addEventListener('pointerdown', (event) => {
      if (isOpen && !picker.contains(event.target)) closeMenu(false);
    }, { capture: true });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && isOpen) closeMenu(true);
    });
    window.addEventListener('resize', () => {
      if (isOpen) placeMenuLens(options.find((option) => option.dataset.viewValue === current) || options[0]);
    }, { passive: true });

    commitMode(current);
  }

  function setupThemeToggle() {
    const storageKey = 'mini-pos-project-pulse-theme-v1';
    const validTheme = (value) => value === 'dark' ? 'dark' : 'light';
    const saved = (() => { try { return localStorage.getItem(storageKey); } catch { return null; } })();
    let currentTheme = validTheme(saved);

    const iconFor = (theme) => theme === 'dark'
      ? '<svg class="theme-glyph" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l-1.42 1.42m11.3-11.3 1.42-1.42"/></svg>'
      : '<svg class="theme-glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.2 15.6A8.4 8.4 0 0 1 8.4 3.8 8.5 8.5 0 1 0 20.2 15.6Z"/></svg>';

    function render(theme, animate = false) {
      document.documentElement.dataset.theme = theme;
      document.documentElement.style.colorScheme = theme;
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.content = theme === 'light' ? '#eef5f8' : '#081321';
      document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
        const next = theme === 'light' ? 'dark' : 'light';
        button.innerHTML = iconFor(theme);
        button.dataset.currentTheme = theme;
        button.classList.remove('is-switching');
        if (animate && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
          // Restart a short composited glyph animation; no layout changes are involved.
          void button.offsetWidth;
          button.classList.add('is-switching');
        }
        button.setAttribute('aria-label', `Aktifkan mode ${next === 'dark' ? 'gelap' : 'terang'}`);
        button.setAttribute('title', `Aktifkan mode ${next === 'dark' ? 'gelap' : 'terang'}`);
        button.setAttribute('aria-pressed', String(theme === 'dark'));
      });
    }

    function changeTheme() {
      currentTheme = currentTheme === 'light' ? 'dark' : 'light';
      render(currentTheme, true);
      try { localStorage.setItem(storageKey, currentTheme); } catch { /* storage may be disabled */ }
      if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        const wash = document.createElement('span');
        wash.className = 'theme-wash';
        wash.setAttribute('aria-hidden', 'true');
        document.body.appendChild(wash);
        window.setTimeout(() => wash.remove(), 520);
      }
    }

    render(currentTheme);
    document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
      if (button.dataset.themeBound === 'true') return;
      button.dataset.themeBound = 'true';
      button.addEventListener('click', changeTheme);
    });
  }

  function setupLiquidNavigation(nav, onNavigate) {
    if (!nav) return;
    const lens = nav.querySelector('.nav-lens');
    let pressedItem = null;
    let dropTarget = null;
    let holdTimer = 0;
    let moveFrame = 0;
    let pendingPoint = null;
    let pointerId = null;
    let startX = 0;
    let startY = 0;
    let longPressed = false;
    let movedBeforeHold = false;
    let suppressClick = false;
    let suppressTimer = 0;

    const items = () => [...nav.querySelectorAll('.nav-item')];
    const activeItem = () => nav.querySelector('.nav-item.is-active') || items()[0];

    function placeLens(item, mode = 'settle') {
      if (!lens || !item) return;
      const navRect = nav.getBoundingClientRect();
      const itemRect = item.getBoundingClientRect();
      const icon = item.querySelector('.nav-icon');
      const iconRect = icon?.getBoundingClientRect();
      // On the horizontal phone dock, the lens hugs the icon itself rather than
      // centering over the combined icon+label stack. Desktop/tablet rails keep
      // their full-item highlight.
      const isHorizontalDock = getComputedStyle(item).flexDirection === 'column'
        && itemRect.width > 54 && navRect.width > 250;
      let rect = itemRect;
      if (isHorizontalDock && iconRect) {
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
      lens.dataset.motion = mode;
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
      if (changed && notify) onNavigate?.(item.dataset.navKey);
    }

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
      activate(item);
    });

    nav.addEventListener('pointerdown', (event) => {
      const item = event.target.closest('.nav-item');
      if (!item || !nav.contains(item) || (event.pointerType === 'mouse' && event.button !== 0)) return;
      window.clearTimeout(holdTimer);
      pressedItem = item;
      dropTarget = item;
      pointerId = event.pointerId;
      startX = event.clientX;
      startY = event.clientY;
      longPressed = false;
      movedBeforeHold = false;
      holdTimer = window.setTimeout(() => {
        if (movedBeforeHold || !pressedItem) return;
        longPressed = true;
        pressedItem.classList.add('is-dragging');
        nav.classList.add('is-reordering');
        nav.dataset.dragState = 'active';
        placeLens(pressedItem, 'drag');
        try { nav.setPointerCapture(pointerId); } catch { /* pointer capture may not be supported */ }
        if (navigator.vibrate) navigator.vibrate(10);
      }, 260);
    });

    function processDragPoint() {
      moveFrame = 0;
      if (!longPressed || !pendingPoint) return;
      const { x, y } = pendingPoint;
      pendingPoint = null;
      const hit = document.elementFromPoint(x, y)?.closest('.nav-item');
      if (!hit || !nav.contains(hit) || hit === dropTarget) return;
      dropTarget = hit;
      items().forEach((item) => item.classList.toggle('drag-over', item === hit));
      placeLens(hit, 'drag');
    }

    function onPointerMove(event) {
      if (!pressedItem || (pointerId !== null && event.pointerId !== pointerId)) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (!longPressed && (Math.abs(dx) > 9 || Math.abs(dy) > 9)) {
        movedBeforeHold = true;
        window.clearTimeout(holdTimer);
      }
      if (!longPressed) return;
      event.preventDefault();
      pendingPoint = { x: event.clientX, y: event.clientY };
      if (!moveFrame) moveFrame = window.requestAnimationFrame(processDragPoint);
    }

    function finishPointer(event) {
      if (!pressedItem || (pointerId !== null && event?.pointerId !== undefined && event.pointerId !== pointerId)) return;
      window.clearTimeout(holdTimer);
      if (moveFrame) window.cancelAnimationFrame(moveFrame);
      moveFrame = 0;
      pendingPoint = null;
      if (longPressed) {
        const destination = event?.type === 'pointercancel' ? null : (dropTarget || pressedItem);
        pressedItem.classList.remove('is-dragging');
        items().forEach((item) => item.classList.remove('drag-over'));
        nav.classList.remove('is-reordering');
        delete nav.dataset.dragState;
        if (destination) {
          suppressClick = true;
          window.clearTimeout(suppressTimer);
          suppressTimer = window.setTimeout(() => { suppressClick = false; }, 260);
          activate(destination, true, 'settle');
        } else {
          placeLens(activeItem(), 'settle');
        }
      }
      pressedItem = null;
      dropTarget = null;
      pointerId = null;
      longPressed = false;
      movedBeforeHold = false;
    }

    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', finishPointer);
    window.addEventListener('pointercancel', finishPointer);
    window.addEventListener('resize', () => placeLens(activeItem(), 'instant'), { passive: true });
    window.addEventListener('mp:previewchange', () => requestAnimationFrame(() => placeLens(activeItem(), 'instant')));

    // Viewport-mode changes animate the stage width. Observe the actual nav box
    // so the lens stays centered throughout that resize, not only on its first frame.
    if ('ResizeObserver' in window) {
      let lensFrame = 0;
      const observer = new ResizeObserver(() => {
        if (nav.classList.contains('is-reordering') || lensFrame) return;
        lensFrame = requestAnimationFrame(() => {
          lensFrame = 0;
          placeLens(activeItem(), 'instant');
        });
      });
      observer.observe(nav);
      const stage = nav.closest('.viewport-stage');
      if (stage) observer.observe(stage);
    }

    const active = activeItem();
    if (active) requestAnimationFrame(() => placeLens(active, 'instant'));
    return { activate };
  }

  function setActivePanel(key, options = {}) {
    const panels = [...document.querySelectorAll('[data-panel]')];
    panels.forEach((panel) => panel.classList.toggle('is-visible', panel.dataset.panel === key));
    const crumb = document.getElementById(options.crumbId || 'pageCrumb');
    if (crumb) crumb.textContent = ({ overview: 'Overview', cli: 'CLI · Shell', gui: 'GUI · Web', team: 'Team', activity: 'Activity', tasks: 'Task manager', members: 'Members', settings: 'Settings' })[key] || key;
    const scroll = document.getElementById('viewportScroll');
    if (scroll) scroll.scrollTop = 0;
  }

  function bindLiquidButtons(root = document) {
    if (!root || root.__mpLiquidBound) return;
    root.__mpLiquidBound = true;
    const selector = '.liquid-button, .liquid-interactive';
    root.addEventListener('pointerdown', (event) => {
      const button = event.target.closest?.(selector);
      if (!button || !root.contains(button) || (event.pointerType === 'mouse' && event.button !== 0)) return;
      const rect = button.getBoundingClientRect();
      button.style.setProperty('--press-x', `${event.clientX - rect.left}px`);
      button.style.setProperty('--press-y', `${event.clientY - rect.top}px`);
      button.classList.add('is-pressed');
    }, true);
    const release = () => root.querySelectorAll(`${selector}.is-pressed`).forEach((button) => button.classList.remove('is-pressed'));
    window.addEventListener('pointerup', release, { passive: true });
    window.addEventListener('pointercancel', release, { passive: true });
    window.addEventListener('blur', release, { passive: true });
  }

  window.MP = {
    config, supabase: supabaseClient, isConfigured: configured,
    STATUS, PRIORITY, escapeHTML, formatDate, relativeTime, formatPercent,
    progress, progressForMember, trackStats, setBar, statusPill, showToast,
    loadData, subscribeToChanges, setPreviewMode, setupThemeToggle, setupLiquidNavigation,
    setActivePanel, bindLiquidButtons
  };
})();
