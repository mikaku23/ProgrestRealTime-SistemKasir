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
    let previousMenuLensY = null;
    let menuLensResetTimer = 0;

    function placeMenuLens(option, flowing = false) {
      if (!lens || !option) return;
      const nextY = option.offsetTop;
      const delta = previousMenuLensY === null ? 0 : nextY - previousMenuLensY;
      lens.style.setProperty('--menu-lens-y', `${nextY}px`);
      lens.style.setProperty('--menu-lens-h', `${option.offsetHeight}px`);
      window.clearTimeout(menuLensResetTimer);
      if (flowing && Math.abs(delta) > 2) {
        const stretch = Math.min(.12, .035 + Math.abs(delta) / 250 * .07);
        lens.style.setProperty('--menu-lens-sx', String(1 + stretch * .42));
        lens.style.setProperty('--menu-lens-sy', String(1 - stretch));
        lens.classList.add('is-flowing');
        menuLensResetTimer = window.setTimeout(() => {
          lens.style.setProperty('--menu-lens-sx', '1');
          lens.style.setProperty('--menu-lens-sy', '1');
          lens.classList.remove('is-flowing');
        }, 170);
      } else if (!flowing) {
        lens.style.setProperty('--menu-lens-sx', '1');
        lens.style.setProperty('--menu-lens-sy', '1');
        lens.classList.remove('is-flowing');
      }
      previousMenuLensY = nextY;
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
          placeMenuLens(originOption, true);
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
      if (option && option !== dragOption) {
        dragged = true;
        dragOption = option;
        options.forEach((item) => item.classList.toggle('is-drag-target', item === option));
        placeMenuLens(option, true);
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
    menu.addEventListener('contextmenu', (event) => event.preventDefault());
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
    let lensMorphTimer = 0;
    let previousLensCenter = null;

    const items = () => [...nav.querySelectorAll('.nav-item')];
    const activeItem = () => nav.querySelector('.nav-item.is-active') || items()[0];

    function placeLens(item, mode = 'settle') {
      if (!lens || !item) return;
      const navRect = nav.getBoundingClientRect();
      const itemRect = item.getBoundingClientRect();
      const icon = item.querySelector('.nav-icon');
      const iconRect = icon?.getBoundingClientRect();
      // In the horizontal phone dock, align the glass center with the complete
      // icon/label hit target. The lens itself stays compact around the icon.
      const isHorizontalDock = getComputedStyle(item).flexDirection === 'column'
        && itemRect.width > 54 && navRect.width > 250;
      let rect = itemRect;
      if (isHorizontalDock && iconRect) {
        const size = Math.min(48, Math.max(42, itemRect.width - 18));
        const centerX = iconRect.left + iconRect.width / 2;
        const centerY = itemRect.top + itemRect.height / 2;
        rect = { left: centerX - size / 2, top: centerY - size / 2, width: size, height: size };
      }

      const nextX = rect.left - navRect.left;
      const nextY = rect.top - navRect.top;
      const nextCenter = { x: nextX + rect.width / 2, y: nextY + rect.height / 2 };
      const distance = previousLensCenter
        ? Math.hypot(nextCenter.x - previousLensCenter.x, nextCenter.y - previousLensCenter.y)
        : 0;

      nav.style.setProperty('--lens-x', `${nextX}px`);
      nav.style.setProperty('--lens-y', `${nextY}px`);
      nav.style.setProperty('--lens-w', `${rect.width}px`);
      nav.style.setProperty('--lens-h', `${rect.height}px`);
      lens.dataset.motion = mode;
      nav.classList.add('has-lens');
      window.clearTimeout(lensMorphTimer);

      if (mode === 'drag' && isHorizontalDock) {
        // Phone dock follows the lighter V4.4 interaction: the glass travels
        // directly between tabs without the V4.5 cross-stretch deformation.
        // The shorter CSS transition keeps it smooth while staying attached to
        // the finger during long-press navigation.
        nav.style.setProperty('--lens-sx', '1');
        nav.style.setProperty('--lens-sy', '1');
        lens.classList.remove('is-fluid-morph');
      } else if (mode === 'drag' && distance > 3) {
        // Retain the fluid stretch on the vertical tablet/desktop rail only.
        const stretch = Math.min(.11, .035 + distance / Math.max(120, rect.width * 2.6) * .075);
        const horizontal = Math.abs(nextCenter.x - (previousLensCenter?.x || nextCenter.x)) >= Math.abs(nextCenter.y - (previousLensCenter?.y || nextCenter.y));
        nav.style.setProperty('--lens-sx', String(horizontal ? 1 + stretch : 1 - stretch * .22));
        nav.style.setProperty('--lens-sy', String(horizontal ? 1 - stretch * .24 : 1 + stretch));
        lens.classList.add('is-fluid-morph');
        lensMorphTimer = window.setTimeout(() => {
          nav.style.setProperty('--lens-sx', '1');
          nav.style.setProperty('--lens-sy', '1');
          lens.classList.remove('is-fluid-morph');
        }, 150);
      } else if (mode !== 'instant') {
        nav.style.setProperty('--lens-sx', '1');
        nav.style.setProperty('--lens-sy', '1');
        lens.classList.remove('is-fluid-morph');
      }
      previousLensCenter = nextCenter;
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

    nav.addEventListener('contextmenu', (event) => event.preventDefault());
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

  let liquidSelectObserver = null;
  let liquidControlObserver = null;
  let liquidGroupObserver = null;
  let liquidControlPointer = null;
  let liquidSuppressClick = null;
  let liquidSelectCounter = 0;

  function selectText(option) {
    return option ? String(option.label || option.textContent || '').trim() : '';
  }

  function buildLiquidSelect(select) {
    if (!(select instanceof HTMLSelectElement) || select.dataset.liquidEnhanced === 'true') return null;
    if (!select.classList.contains('glass-select')) return null;

    const parentLabel = select.closest('label');
    const hasLabel = Boolean(parentLabel && parentLabel.contains(select));
    const fieldText = hasLabel
      ? [...parentLabel.childNodes].filter((node) => node !== select && node.nodeType === Node.TEXT_NODE).map((node) => node.textContent).join(' ').trim()
      : '';
    const originalLabelClass = hasLabel ? parentLabel.className : '';
    const wrapper = document.createElement('div');
    wrapper.className = 'liquid-select';
    wrapper.dataset.liquidSelect = 'true';
    if (select.classList.contains('status-select')) wrapper.classList.add('status-select');
    if (select.disabled) wrapper.classList.add('is-disabled');

    let field = null;
    if (hasLabel) {
      field = document.createElement('div');
      field.className = `liquid-field ${originalLabelClass}`.trim();
      const caption = document.createElement('label');
      caption.className = 'liquid-field-label';
      caption.textContent = fieldText || select.getAttribute('aria-label') || select.name || 'Select option';
      const triggerId = `${select.id || `liquid-select-${++liquidSelectCounter}`}-trigger`;
      caption.htmlFor = triggerId;
      wrapper.dataset.triggerId = triggerId;
      parentLabel.replaceWith(field);
      field.append(caption, wrapper);
    } else {
      select.parentNode.insertBefore(wrapper, select);
    }

    select.dataset.liquidEnhanced = 'true';
    select.classList.add('liquid-native-select');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');
    wrapper.append(select);

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'liquid-select-trigger liquid-control';
    trigger.id = wrapper.dataset.triggerId || `${select.id || `liquid-select-${++liquidSelectCounter}`}-trigger`;
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', `${trigger.id}-menu`);
    if (!hasLabel && select.getAttribute('aria-label')) trigger.setAttribute('aria-label', select.getAttribute('aria-label'));
    else if (!hasLabel) trigger.setAttribute('aria-label', select.name || 'Select option');
    const value = document.createElement('span');
    value.className = 'liquid-select-value';
    const chevron = document.createElement('span');
    chevron.className = 'liquid-select-chevron';
    chevron.setAttribute('aria-hidden', 'true');
    chevron.innerHTML = '<svg viewBox="0 0 24 24"><path d="m7 10 5 5 5-5"/></svg>';
    trigger.append(value, chevron);

    const menu = document.createElement('div');
    menu.className = 'liquid-select-menu';
    menu.id = `${trigger.id}-menu`;
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-hidden', 'true');
    // Popover top layer escapes overflow:hidden and stacking contexts on cards,
    // filter bars, task rows and native dialog forms.
    menu.setAttribute('popover', 'manual');
    const lens = document.createElement('span');
    lens.className = 'liquid-select-lens';
    lens.setAttribute('aria-hidden', 'true');
    menu.append(lens);
    wrapper.append(trigger, menu);

    let open = false;
    let pointer = null;
    let holdTimer = 0;
    let suppressClickUntil = 0;
    let dragTarget = null;
    let optionButtons = [];
    let previousSelectLensY = null;
    let selectLensResetTimer = 0;

    function currentOptionButton() {
      return optionButtons.find((button) => button.dataset.value === select.value && !button.disabled) || optionButtons.find((button) => !button.disabled) || null;
    }

    function placeLens(button, dragging = false) {
      if (!button) return;
      const menuRect = menu.getBoundingClientRect();
      const buttonRect = button.getBoundingClientRect();
      const isVisibleMenu = menu.matches?.(':popover-open') || menu.classList.contains('portal-fallback-open');
      const top = isVisibleMenu
        ? buttonRect.top - menuRect.top + menu.scrollTop
        : button.offsetTop;
      const height = button.offsetHeight;
      const delta = previousSelectLensY === null ? 0 : top - previousSelectLensY;
      lens.style.setProperty('--select-lens-y', `${top}px`);
      lens.style.setProperty('--select-lens-h', `${height}px`);
      window.clearTimeout(selectLensResetTimer);
      if (dragging && Math.abs(delta) > 2) {
        const stretch = Math.min(.13, .035 + Math.abs(delta) / 220 * .075);
        lens.style.setProperty('--select-lens-sx', String(1 + stretch * .40));
        lens.style.setProperty('--select-lens-sy', String(1 - stretch));
        lens.classList.add('is-flowing');
        selectLensResetTimer = window.setTimeout(() => {
          lens.style.setProperty('--select-lens-sx', '1');
          lens.style.setProperty('--select-lens-sy', '1');
          lens.classList.remove('is-flowing');
        }, 170);
      } else if (!dragging) {
        lens.style.setProperty('--select-lens-sx', '1');
        lens.style.setProperty('--select-lens-sy', '1');
        lens.classList.remove('is-flowing');
      }
      previousSelectLensY = top;
      optionButtons.forEach((item) => {
        const selected = item === button;
        item.classList.toggle('is-preview', selected);
        item.classList.toggle('is-drag-target', dragging && selected);
      });
    }

    function bindOptionButton(button) {
      if (button.dataset.liquidSelectBound === 'true') return;
      button.dataset.liquidSelectBound = 'true';
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (Date.now() < suppressClickUntil) return;
        choose(button);
      });
      button.addEventListener('pointerenter', () => { if (!pointer && open) placeLens(button, false); });
      button.addEventListener('focus', () => { if (open) placeLens(button, false); });
      button.addEventListener('keydown', (event) => {
        const enabled = optionButtons.filter((item) => !item.disabled);
        const index = enabled.indexOf(button);
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          enabled[(index + (event.key === 'ArrowDown' ? 1 : enabled.length - 1)) % enabled.length]?.focus();
        } else if (event.key === 'Home' || event.key === 'End') {
          event.preventDefault();
          (event.key === 'Home' ? enabled[0] : enabled.at(-1))?.focus();
        } else if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          choose(button);
          trigger.focus({ preventScroll: true });
        } else if (event.key === 'Escape') {
          event.preventDefault(); closeMenu(true);
        }
      });
    }

    function refreshOptions() {
      const selectedValue = select.value;
      optionButtons = [];
      [...select.options].forEach((nativeOption, index) => {
        const option = document.createElement('button');
        option.type = 'button';
        option.className = 'liquid-select-option liquid-control';
        option.dataset.value = nativeOption.value;
        option.dataset.optionIndex = String(index);
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', String(nativeOption.selected));
        option.disabled = nativeOption.disabled || (nativeOption.parentElement instanceof HTMLOptGroupElement && nativeOption.parentElement.disabled);
        const copy = document.createElement('span');
        copy.className = 'liquid-select-option-copy';
        copy.textContent = selectText(nativeOption) || nativeOption.value;
        const check = document.createElement('span');
        check.className = 'liquid-select-option-check';
        check.textContent = '✓';
        check.setAttribute('aria-hidden', 'true');
        option.append(copy, check);
        optionButtons.push(option);
      });
      optionButtons.forEach(bindOptionButton);
      menu.replaceChildren(lens, ...optionButtons);
      previousSelectLensY = null;
      syncValue();
    }

    function syncValue() {
      const selected = select.selectedOptions?.[0] || select.options[0];
      value.textContent = selectText(selected) || 'Choose…';
      trigger.disabled = select.disabled;
      wrapper.classList.toggle('is-disabled', select.disabled);
      optionButtons.forEach((button) => {
        const isSelected = button.dataset.value === select.value;
        button.setAttribute('aria-selected', String(isSelected));
        button.classList.toggle('is-selected', isSelected);
      });
      if (!pointer) placeLens(currentOptionButton(), false);
    }

    let popoverActive = false;
    let fallbackPortalled = false;

    function positionMenu() {
      const rect = trigger.getBoundingClientRect();
      const viewportPad = 12;
      const maxWidth = Math.max(0, window.innerWidth - viewportPad * 2);
      const menuWidth = Math.min(Math.max(rect.width, 188), maxWidth || rect.width);
      const left = Math.max(viewportPad, Math.min(rect.left, window.innerWidth - menuWidth - viewportPad));
      const maxMenuHeight = Math.max(112, Math.min(290, window.innerHeight - viewportPad * 2));
      menu.style.position = 'fixed';
      menu.style.removeProperty('inset');
      menu.style.right = 'auto';
      menu.style.bottom = 'auto';
      menu.style.margin = '0';
      menu.style.width = `${menuWidth}px`;
      menu.style.maxWidth = `${maxWidth}px`;
      menu.style.maxHeight = `${maxMenuHeight}px`;
      menu.style.left = `${left}px`;

      const naturalHeight = Math.min(menu.scrollHeight || optionButtons.length * 42 + 16, maxMenuHeight);
      const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - viewportPad);
      const spaceAbove = Math.max(0, rect.top - viewportPad);
      const opensUp = spaceBelow < naturalHeight + 8 && spaceAbove > spaceBelow;
      const available = Math.max(100, (opensUp ? spaceAbove : spaceBelow) - 8);
      menu.style.maxHeight = `${Math.min(maxMenuHeight, available)}px`;
      const measuredHeight = Math.min(menu.scrollHeight || naturalHeight, maxMenuHeight, available);
      const top = opensUp
        ? Math.max(viewportPad, rect.top - measuredHeight - 8)
        : Math.min(window.innerHeight - measuredHeight - viewportPad, rect.bottom + 8);
      menu.style.top = `${Math.max(viewportPad, top)}px`;
      menu.dataset.placement = opensUp ? 'above' : 'below';
      menu.style.transformOrigin = opensUp ? 'bottom center' : 'top center';
    }

    function openMenu(focus = false) {
      if (open || select.disabled) return;
      open = true;
      wrapper.classList.add('is-open');
      menu.classList.add('is-open');
      trigger.setAttribute('aria-expanded', 'true');
      menu.setAttribute('aria-hidden', 'false');
      try {
        if (typeof menu.showPopover === 'function') {
          menu.showPopover();
          popoverActive = true;
        } else {
          // Legacy fallback: portal out of clipping ancestors. The menu remains
          // positioned against the viewport and is restored on close.
          document.body.append(menu);
          fallbackPortalled = true;
          menu.classList.add('portal-fallback-open');
        }
      } catch (error) {
        if (!menu.isConnected || menu.parentElement !== wrapper) wrapper.append(menu);
        document.body.append(menu);
        fallbackPortalled = true;
        menu.classList.add('portal-fallback-open');
      }
      positionMenu();
      const selected = currentOptionButton();
      requestAnimationFrame(() => {
        positionMenu();
        placeLens(selected, false);
      });
      if (focus && selected) selected.focus({ preventScroll: true });
    }

    function closeMenu(returnFocus = false) {
      if (!open) return;
      open = false;
      wrapper.classList.remove('is-open', 'is-liquid-dragging', 'opens-upward');
      menu.classList.remove('is-open', 'portal-fallback-open');
      trigger.setAttribute('aria-expanded', 'false');
      menu.setAttribute('aria-hidden', 'true');
      if (popoverActive) {
        try { if (menu.matches(':popover-open')) menu.hidePopover(); } catch { /* already closed */ }
        popoverActive = false;
      }
      if (fallbackPortalled) {
        wrapper.append(menu);
        fallbackPortalled = false;
      }
      optionButtons.forEach((button) => button.classList.remove('is-drag-target', 'is-preview'));
      if (returnFocus) trigger.focus({ preventScroll: true });
    }

    function choose(button) {
      if (!button || button.disabled) return;
      const index = Number(button.dataset.optionIndex);
      if (!Number.isInteger(index) || !select.options[index]) return;
      select.selectedIndex = index;
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
      syncValue();
      wrapper.classList.add('is-committing');
      closeMenu(false);
      window.setTimeout(() => wrapper.classList.remove('is-committing'), 360);
    }

    function optionAtPoint(x, y) {
      const hit = document.elementFromPoint(x, y)?.closest?.('.liquid-select-option');
      return hit && menu.contains(hit) && !hit.disabled ? hit : null;
    }

    function beginPointer(event, origin, option = null) {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (pointer || select.disabled) return;
      pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, origin, originOption: option, held: false, moved: false };
      dragTarget = option;
      origin.classList.add('is-liquid-pressed');
      window.clearTimeout(holdTimer);
      holdTimer = window.setTimeout(() => {
        if (!pointer || pointer.moved) return;
        pointer.held = true;
        openMenu(false);
        wrapper.classList.add('is-liquid-dragging');
        if (pointer.originOption) {
          dragTarget = pointer.originOption;
          placeLens(dragTarget, true);
        } else {
          dragTarget = currentOptionButton();
          placeLens(dragTarget, true);
        }
        if (navigator.vibrate) navigator.vibrate(7);
      }, 245);
    }

    function resetPointer() {
      if (pointer?.origin) pointer.origin.classList.remove('is-liquid-pressed', 'is-liquid-holding', 'is-liquid-sliding');
      pointer = null;
      dragTarget = null;
      wrapper.classList.remove('is-liquid-dragging');
    }

    trigger.addEventListener('pointerdown', (event) => beginPointer(event, trigger));
    menu.addEventListener('pointerdown', (event) => {
      const option = event.target.closest('.liquid-select-option');
      if (option && menu.contains(option)) beginPointer(event, option, option);
    });

    window.addEventListener('pointermove', (event) => {
      if (!pointer || pointer.id !== event.pointerId) return;
      const delta = Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y);
      if (!pointer.held && delta > 10) {
        pointer.moved = true;
        window.clearTimeout(holdTimer);
      }
      if (!pointer.held) return;
      const hit = optionAtPoint(event.clientX, event.clientY);
      if (hit && hit !== dragTarget) {
        dragTarget = hit;
        placeLens(hit, true);
      }
      event.preventDefault();
    }, { passive: false });

    window.addEventListener('pointerup', (event) => {
      if (!pointer || pointer.id !== event.pointerId) return;
      window.clearTimeout(holdTimer);
      const held = pointer.held;
      const hit = held ? (optionAtPoint(event.clientX, event.clientY) || dragTarget) : null;
      if (held) {
        if (hit) choose(hit);
        else closeMenu(false);
        suppressClickUntil = Date.now() + 520;
      }
      resetPointer();
    });

    window.addEventListener('pointercancel', (event) => {
      if (!pointer || pointer.id !== event.pointerId) return;
      window.clearTimeout(holdTimer);
      resetPointer();
    });

    trigger.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (Date.now() < suppressClickUntil) return;
      if (open) closeMenu(false); else openMenu(false);
    });

    trigger.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault(); openMenu(true);
      } else if (event.key === 'Escape') closeMenu(false);
    });

    select.addEventListener('change', syncValue);
    select.addEventListener('input', syncValue);
    select.addEventListener('invalid', () => { openMenu(true); trigger.focus({ preventScroll: true }); });
    trigger.addEventListener('contextmenu', (event) => event.preventDefault());
    menu.addEventListener('contextmenu', (event) => event.preventDefault());

    document.addEventListener('pointerdown', (event) => {
      if (open && !wrapper.contains(event.target) && !menu.contains(event.target)) closeMenu(false);
    }, true);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && open) closeMenu(true);
    });
    const repositionOpenMenu = () => { if (open) requestAnimationFrame(positionMenu); };
    window.addEventListener('resize', repositionOpenMenu, { passive: true });
    document.addEventListener('scroll', repositionOpenMenu, true);

    select.__liquidSelect = { refreshOptions, syncValue, openMenu, closeMenu };
    refreshOptions();
    return wrapper;
  }

  function setupLiquidSelects(root = document) {
    if (!root) return;
    const selects = [];
    if (root instanceof HTMLSelectElement && root.classList.contains('glass-select')) selects.push(root);
    if (root.querySelectorAll) selects.push(...root.querySelectorAll('select.glass-select'));
    selects.forEach((select) => {
      if (select.dataset.liquidEnhanced === 'true') {
        select.__liquidSelect?.refreshOptions();
      } else buildLiquidSelect(select);
    });

    if (!liquidSelectObserver && document.body && 'MutationObserver' in window) {
      liquidSelectObserver = new MutationObserver((records) => {
        const changedSelects = new Set();
        records.forEach((record) => {
          if (record.type !== 'childList') return;
          if (record.target instanceof HTMLSelectElement && record.target.dataset.liquidEnhanced === 'true') {
            changedSelects.add(record.target);
          }
          record.addedNodes.forEach((node) => {
            if (node.nodeType !== Node.ELEMENT_NODE) return;
            setupLiquidSelects(node);
          });
        });
        changedSelects.forEach((select) => select.__liquidSelect?.refreshOptions());
      });
      liquidSelectObserver.observe(document.body, { childList: true, subtree: true });
    }
  }

  function syncLiquidSelects(root = document) {
    if (!root) return;
    const selects = [];
    if (root instanceof HTMLSelectElement && root.dataset.liquidEnhanced === 'true') selects.push(root);
    if (root.querySelectorAll) selects.push(...root.querySelectorAll('select[data-liquid-enhanced="true"]'));
    selects.forEach((select) => select.__liquidSelect?.syncValue());
  }

  function setupLiquidDragGroups(root = document) {
    const groups = [];
    if (root.matches?.('[data-liquid-drag-group]')) groups.push(root);
    if (root.querySelectorAll) groups.push(...root.querySelectorAll('[data-liquid-drag-group]'));
    groups.forEach((group) => {
      if (group.dataset.liquidGroupBound === 'true') return;
      group.dataset.liquidGroupBound = 'true';
      const lens = document.createElement('span');
      lens.className = 'liquid-group-lens';
      lens.setAttribute('aria-hidden', 'true');
      group.prepend(lens);
      let press = null;
      let holdTimer = 0;
      let target = null;
      let suppressOrigin = null;
      let previousGroupCenter = null;
      let groupMorphTimer = 0;

      const controls = () => [...group.querySelectorAll('button:not(:disabled)')];
      const moveLens = (button, dragging = false) => {
        if (!button) return;
        const parentRect = group.getBoundingClientRect();
        const rect = button.getBoundingClientRect();
        const next = { x: rect.left - parentRect.left + rect.width / 2, y: rect.top - parentRect.top + rect.height / 2 };
        const distance = previousGroupCenter ? Math.hypot(next.x - previousGroupCenter.x, next.y - previousGroupCenter.y) : 0;
        lens.style.setProperty('--group-x', `${rect.left - parentRect.left}px`);
        lens.style.setProperty('--group-y', `${rect.top - parentRect.top}px`);
        lens.style.setProperty('--group-w', `${rect.width}px`);
        lens.style.setProperty('--group-h', `${rect.height}px`);
        window.clearTimeout(groupMorphTimer);
        if (dragging && distance > 2) {
          const stretch = Math.min(.12, .035 + distance / Math.max(140, rect.width * 2.6) * .085);
          const horizontal = Math.abs(next.x - (previousGroupCenter?.x || next.x)) >= Math.abs(next.y - (previousGroupCenter?.y || next.y));
          lens.style.setProperty('--group-sx', String(horizontal ? 1 + stretch : 1 - stretch * .3));
          lens.style.setProperty('--group-sy', String(horizontal ? 1 - stretch * .3 : 1 + stretch));
          lens.classList.add('is-flowing');
          groupMorphTimer = window.setTimeout(() => {
            lens.style.setProperty('--group-sx', '1');
            lens.style.setProperty('--group-sy', '1');
            lens.classList.remove('is-flowing');
          }, 165);
        } else if (!dragging) {
          lens.style.setProperty('--group-sx', '1');
          lens.style.setProperty('--group-sy', '1');
          lens.classList.remove('is-flowing');
        }
        previousGroupCenter = next;
        group.classList.toggle('is-liquid-group-dragging', dragging);
      };

      group.addEventListener('pointerdown', (event) => {
        const button = event.target.closest('button:not(:disabled)');
        if (!button || !group.contains(button) || (event.pointerType === 'mouse' && event.button !== 0)) return;
        press = { id: event.pointerId, start: button, x: event.clientX, y: event.clientY, held: false, moved: false };
        target = button;
        holdTimer = window.setTimeout(() => {
          if (!press || press.moved) return;
          press.held = true;
          group.classList.add('is-liquid-group-dragging');
          controls().forEach((item) => item.classList.toggle('is-liquid-drop-target', item === button));
          moveLens(button, true);
          if (navigator.vibrate) navigator.vibrate(6);
        }, 245);
      });

      window.addEventListener('pointermove', (event) => {
        if (!press || press.id !== event.pointerId) return;
        if (!press.held && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) {
          press.moved = true;
          window.clearTimeout(holdTimer);
        }
        if (!press.held) return;
        const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest('button:not(:disabled)');
        if (hit && group.contains(hit) && hit !== target) {
          target = hit;
          controls().forEach((item) => item.classList.toggle('is-liquid-drop-target', item === hit));
          moveLens(hit, true);
        }
        event.preventDefault();
      }, { passive: false });

      window.addEventListener('pointerup', (event) => {
        if (!press || press.id !== event.pointerId) return;
        window.clearTimeout(holdTimer);
        if (press.held && target && target !== press.start) {
          suppressOrigin = press.start;
          target.click();
          window.setTimeout(() => { suppressOrigin = null; }, 360);
        }
        if (press.held) moveLens(target || press.start, false);
        controls().forEach((item) => item.classList.remove('is-liquid-drop-target'));
        group.classList.remove('is-liquid-group-dragging');
        press = null;
        target = null;
      });
      window.addEventListener('pointercancel', (event) => {
        if (!press || press.id !== event.pointerId) return;
        window.clearTimeout(holdTimer);
        controls().forEach((item) => item.classList.remove('is-liquid-drop-target'));
        group.classList.remove('is-liquid-group-dragging');
        press = null; target = null;
      });
      group.addEventListener('click', (event) => {
        if (!suppressOrigin) return;
        const hit = event.target.closest('button');
        if (hit === suppressOrigin && event.isTrusted) {
          event.preventDefault(); event.stopImmediatePropagation();
          suppressOrigin = null;
        }
      }, true);
    });
  }

  function bindLiquidButtons(root = document) {
    if (!root || root.__mpLiquidBound) return;
    root.__mpLiquidBound = true;
    setupLiquidSelects(root);
    setupLiquidDragGroups(root);

    const selector = 'button:not(.nav-item), a[href], [role="button"]';
    const enhance = (scope) => {
      const controls = [];
      if (scope.matches?.(selector)) controls.push(scope);
      if (scope.querySelectorAll) controls.push(...scope.querySelectorAll(selector));
      controls.forEach((control) => {
        if (control.classList.contains('nav-item')) return;
        control.classList.add('liquid-control');
        if (!control.querySelector(':scope > .liquid-contact')) {
          const contact = document.createElement('span');
          contact.className = 'liquid-contact';
          contact.setAttribute('aria-hidden', 'true');
          control.append(contact);
        }
      });
    };
    enhance(root);

    root.addEventListener('pointerdown', (event) => {
      const control = event.target.closest?.(selector);
      if (!control || !root.contains(control) || control.disabled || control.classList.contains('nav-item') || (event.pointerType === 'mouse' && event.button !== 0)) return;
      const rect = control.getBoundingClientRect();
      control.style.setProperty('--liquid-contact-x', `${event.clientX - rect.left}px`);
      control.style.setProperty('--liquid-contact-y', `${event.clientY - rect.top}px`);
      control.style.setProperty('--liquid-contact-rx', `${Math.max(30, Math.min(110, rect.width * .55))}px`);
      control.classList.remove('is-liquid-releasing', 'is-liquid-holding', 'is-liquid-sliding');
      control.classList.add('is-liquid-pressed');
      liquidControlPointer = { id: event.pointerId, control, x: event.clientX, y: event.clientY, moved: false, hold: false, hovered: null };
      window.clearTimeout(control.__liquidHoldTimer);
      control.__liquidHoldTimer = window.setTimeout(() => {
        if (liquidControlPointer?.control !== control || liquidControlPointer.moved) return;
        liquidControlPointer.hold = true;
        control.classList.add('is-liquid-holding');
      }, 245);
    }, true);

    window.addEventListener('pointermove', (event) => {
      const state = liquidControlPointer;
      if (!state || state.id !== event.pointerId) return;
      const rect = state.control.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      state.control.style.setProperty('--liquid-contact-x', `${x}px`);
      state.control.style.setProperty('--liquid-contact-y', `${y}px`);
      const dx = event.clientX - state.x;
      const dy = event.clientY - state.y;
      const distance = Math.hypot(dx, dy);
      if (distance > 7) {
        state.moved = true;
        window.clearTimeout(state.control.__liquidHoldTimer);
        state.control.classList.remove('is-liquid-holding');
        state.control.classList.add('is-liquid-sliding');
        const stretch = Math.min(.085, distance / Math.max(170, rect.width * 2.4) * .11);
        const horizontal = Math.abs(dx) >= Math.abs(dy);
        state.control.style.setProperty('--liquid-stretch-x', String(horizontal ? 1 + stretch : 1 - stretch * .35));
        state.control.style.setProperty('--liquid-stretch-y', String(horizontal ? 1 - stretch * .34 : 1 + stretch));
      }

      // During a held slide, let the contact highlight travel onto the next
      // button without auto-triggering it. Destructive actions stay deliberate.
      if (state.hold) {
        const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest?.(selector);
        const next = hit && !hit.disabled && hit !== state.control ? hit : null;
        if (state.hovered && state.hovered !== next) state.hovered.classList.remove('is-liquid-hovered');
        state.hovered = next;
        if (next) {
          const targetRect = next.getBoundingClientRect();
          next.style.setProperty('--liquid-contact-x', `${event.clientX - targetRect.left}px`);
          next.style.setProperty('--liquid-contact-y', `${event.clientY - targetRect.top}px`);
          next.classList.add('is-liquid-hovered');
        }
      }
    }, { passive: true });

    const release = (event) => {
      const state = liquidControlPointer;
      if (!state || (event?.pointerId !== undefined && state.id !== event.pointerId)) return;
      window.clearTimeout(state.control.__liquidHoldTimer);
      state.control.classList.remove('is-liquid-pressed', 'is-liquid-holding', 'is-liquid-sliding');
      state.control.classList.add('is-liquid-releasing');
      state.hovered?.classList.remove('is-liquid-hovered');
      state.control.style.setProperty('--liquid-stretch-x', '1');
      state.control.style.setProperty('--liquid-stretch-y', '1');
      const control = state.control;
      window.setTimeout(() => control.classList.remove('is-liquid-releasing'), 420);
      liquidControlPointer = null;
    };
    window.addEventListener('pointerup', release, { passive: true });
    window.addEventListener('pointercancel', release, { passive: true });
    window.addEventListener('blur', () => release(), { passive: true });

    if (!liquidControlObserver && 'MutationObserver' in window) {
      liquidControlObserver = new MutationObserver((records) => records.forEach((record) => record.addedNodes.forEach((node) => {
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        enhance(node);
        setupLiquidSelects(node);
        setupLiquidDragGroups(node);
      })));
      liquidControlObserver.observe(document.body, { childList: true, subtree: true });
    }
  }

  window.MP = {
    config, supabase: supabaseClient, isConfigured: configured,
    STATUS, PRIORITY, escapeHTML, formatDate, relativeTime, formatPercent,
    progress, progressForMember, trackStats, setBar, statusPill, showToast,
    loadData, subscribeToChanges, setPreviewMode, setupThemeToggle, setupLiquidNavigation,
    setActivePanel, bindLiquidButtons, setupLiquidSelects, syncLiquidSelects
  };
})();
