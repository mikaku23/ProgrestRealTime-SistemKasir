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

  function setPreviewMode(select) {
    if (!select) return;
    const saved = (() => { try { return localStorage.getItem(`mp-preview-${document.body.dataset.portal}`); } catch { return null; } })();
    if (saved && [...select.options].some((option) => option.value === saved)) select.value = saved;
    document.body.dataset.preview = select.value;
    select.addEventListener('change', () => {
      document.body.dataset.preview = select.value;
      try { localStorage.setItem(`mp-preview-${document.body.dataset.portal}`, select.value); } catch { /* storage may be disabled */ }
    });
  }

  function setupLiquidNavigation(nav, onNavigate) {
    if (!nav) return;
    const lens = nav.querySelector('.nav-lens');
    let pressedItem = null;
    let dropTarget = null;
    let holdTimer = null;
    let startX = 0;
    let startY = 0;
    let longPressed = false;
    let movedBeforeHold = false;
    let suppressClick = false;

    const items = () => [...nav.querySelectorAll('.nav-item')];

    function placeLens(item, immediate = false) {
      if (!lens || !item) return;
      const navRect = nav.getBoundingClientRect();
      const rect = item.getBoundingClientRect();
      nav.style.setProperty('--lens-x', `${rect.left - navRect.left}px`);
      nav.style.setProperty('--lens-y', `${rect.top - navRect.top}px`);
      nav.style.setProperty('--lens-w', `${rect.width}px`);
      nav.style.setProperty('--lens-h', `${rect.height}px`);
      if (immediate) lens.style.transition = 'none';
      else lens.style.removeProperty('transition');
      nav.classList.add('has-lens');
    }

    function activate(item, notify = true) {
      if (!item) return;
      items().forEach((candidate) => candidate.classList.toggle('is-active', candidate === item));
      placeLens(item);
      if (notify) onNavigate?.(item.dataset.navKey);
    }

    nav.addEventListener('click', (event) => {
      const item = event.target.closest('.nav-item');
      if (!item || !nav.contains(item)) return;
      if (suppressClick) { event.preventDefault(); suppressClick = false; return; }
      activate(item);
    });

    nav.addEventListener('pointerdown', (event) => {
      const item = event.target.closest('.nav-item');
      if (!item || !nav.contains(item) || event.button !== 0) return;
      pressedItem = item;
      dropTarget = item;
      startX = event.clientX;
      startY = event.clientY;
      longPressed = false;
      movedBeforeHold = false;
      holdTimer = window.setTimeout(() => {
        if (movedBeforeHold || !pressedItem) return;
        longPressed = true;
        pressedItem.classList.add('is-dragging');
        nav.classList.add('is-reordering');
        placeLens(pressedItem, true);
        if (navigator.vibrate) navigator.vibrate(16);
      }, 320);
    });

    window.addEventListener('pointermove', (event) => {
      if (!pressedItem) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (!longPressed && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
        movedBeforeHold = true;
        window.clearTimeout(holdTimer);
      }
      if (!longPressed) return;
      event.preventDefault();
      const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest('.nav-item');
      if (!hit || !nav.contains(hit)) return;
      dropTarget = hit;
      items().forEach((item) => item.classList.toggle('drag-over', item === hit));
      placeLens(hit);
    }, { passive: false });

    function finishPointer(event) {
      window.clearTimeout(holdTimer);
      if (pressedItem && longPressed) {
        const destination = event?.type === 'pointercancel' ? null : (dropTarget || pressedItem);
        pressedItem.classList.remove('is-dragging');
        items().forEach((item) => item.classList.remove('drag-over'));
        nav.classList.remove('is-reordering');
        if (destination) {
          suppressClick = true;
          window.setTimeout(() => { suppressClick = false; }, 160);
          activate(destination);
        }
      }
      pressedItem = null;
      dropTarget = null;
      longPressed = false;
      movedBeforeHold = false;
    }
    window.addEventListener('pointerup', finishPointer);
    window.addEventListener('pointercancel', finishPointer);

    const active = nav.querySelector('.nav-item.is-active') || items()[0];
    if (active) requestAnimationFrame(() => placeLens(active));
    window.addEventListener('resize', () => placeLens(nav.querySelector('.nav-item.is-active')), { passive: true });
    return { activate };
  }

  function setActivePanel(key, options = {}) {
    const panels = [...document.querySelectorAll('[data-panel]')];
    panels.forEach((panel) => panel.classList.toggle('is-visible', panel.dataset.panel === key));
    const crumb = document.getElementById(options.crumbId || 'pageCrumb');
    if (crumb) crumb.textContent = ({ overview: 'Overview', cli: 'CLI · Shell', gui: 'GUI · Web', team: 'Team', activity: 'Activity', tasks: 'Task manager', members: 'Members', settings: 'Settings' })[key] || key;
    const scroll = document.getElementById('viewportScroll');
    if (scroll) scroll.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function bindLiquidButtons(root = document) {
    root.querySelectorAll('.liquid-button').forEach((button) => {
      button.addEventListener('pointerdown', (event) => {
        const rect = button.getBoundingClientRect();
        button.style.setProperty('--press-x', `${event.clientX - rect.left}px`);
        button.style.setProperty('--press-y', `${event.clientY - rect.top}px`);
        button.classList.add('is-pressed');
      });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach((eventName) => button.addEventListener(eventName, () => button.classList.remove('is-pressed')));
    });
  }

  window.MP = {
    config, supabase: supabaseClient, isConfigured: configured,
    STATUS, PRIORITY, escapeHTML, formatDate, relativeTime, formatPercent,
    progress, progressForMember, trackStats, setBar, statusPill, showToast,
    loadData, subscribeToChanges, setPreviewMode, setupLiquidNavigation,
    setActivePanel, bindLiquidButtons
  };
})();
