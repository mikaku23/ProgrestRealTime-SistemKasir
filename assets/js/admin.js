(() => {
  'use strict';
  const MP = window.MP;
  if (!MP) return;
  const $ = (id) => document.getElementById(id);
  let data = { members: [], tasks: [], activity: [], settings: null };
  let activeTrack = 'all';
  let refreshTimer = null;
  let stopRealtime = () => {};
  let currentAdmin = null;

  async function checkAdminMembership(userId) {
    const { data: row, error } = await MP.supabase.from('project_admins').select('user_id').eq('user_id', userId).maybeSingle();
    if (error) throw error;
    return Boolean(row);
  }

  async function loadAdminData() {
    const [membersRes, tasksRes, activityRes, settingsRes] = await Promise.all([
      MP.supabase.from('project_members').select('*').order('sort_order'),
      MP.supabase.from('project_tasks').select('*').order('sort_order').order('created_at'),
      MP.supabase.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(60),
      MP.supabase.from('project_settings').select('*').eq('id', 1).single()
    ]);
    for (const result of [membersRes, tasksRes, activityRes, settingsRes]) if (result.error) throw result.error;
    data = { members: membersRes.data || [], tasks: tasksRes.data || [], activity: activityRes.data || [], settings: settingsRes.data || null };
  }

  function setLoginMessage(message, success = false) {
    const target = $('loginMessage');
    if (!target) return;
    target.textContent = message;
    target.classList.toggle('success', success);
  }

  function openApp(user) {
    currentAdmin = user;
    $('loginScreen').classList.add('hidden');
    $('adminApp').classList.remove('hidden');
    // The admin nav is initially measured while the login screen hides the app.
    // Reposition its glass lens after the authenticated workspace becomes visible.
    requestAnimationFrame(() => window.dispatchEvent(new Event('mp:previewchange')));
    $('adminConnectionLabel').textContent = 'Authenticated admin';
    document.body.dataset.portal = 'admin';
    refreshData();
    stopRealtime = MP.subscribeToChanges(scheduleRefresh, (status) => {
      const sync = $('adminSyncPill');
      const label = $('adminConnectionLabel');
      if (sync) {
        sync.classList.toggle('is-offline', status !== 'SUBSCRIBED');
        const span = sync.querySelector('span');
        if (span) span.textContent = status === 'SUBSCRIBED' ? 'Realtime on' : status.toLowerCase();
      }
      if (label) label.textContent = status === 'SUBSCRIBED' ? 'Realtime connected' : 'Connection pending';
    });
  }

  async function verifyAndOpen(user) {
    const allowed = await checkAdminMembership(user.id);
    if (!allowed) {
      await MP.supabase.auth.signOut();
      throw new Error('Akun berhasil login, tetapi belum terdaftar sebagai Admin di public.project_admins. Jalankan langkah SQL aktivasi Admin pada SUPABASE_SETUP.md.');
    }
    openApp(user);
  }

  async function handleLogin(event) {
    event.preventDefault();
    if (!MP.isConfigured) {
      setLoginMessage('Supabase belum dikonfigurasi. Isi SUPABASE_URL dan SUPABASE_PUBLISHABLE_KEY di assets/js/config.js, lalu jalankan SQL setup.');
      return;
    }
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') || '').trim();
    const password = String(form.get('password') || '');
    const button = $('loginButton');
    button.disabled = true;
    button.querySelector('span').textContent = 'Authenticating…';
    setLoginMessage('');
    try {
      const { data: authData, error } = await MP.supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      if (!authData.user) throw new Error('Login tidak menghasilkan identitas pengguna.');
      await verifyAndOpen(authData.user);
      MP.showToast('Welcome to command center.', 'success');
    } catch (error) {
      console.error('Admin login error:', error);
      setLoginMessage(error.message || 'Login gagal. Periksa email dan password.');
    } finally {
      button.disabled = false;
      button.querySelector('span').textContent = 'Enter command center';
    }
  }

  async function handleLogout() {
    stopRealtime();
    await MP.supabase.auth.signOut();
    currentAdmin = null;
    $('adminApp').classList.add('hidden');
    $('loginScreen').classList.remove('hidden');
    $('loginForm').reset();
    setLoginMessage('Kamu sudah keluar dari Admin Portal.', true);
  }

  function renderOverview() {
    const all = MP.progress(data.tasks);
    const cli = MP.trackStats(data.tasks, 'cli');
    const gui = MP.trackStats(data.tasks, 'gui');
    const setText = (id, value) => { if ($(id)) $(id).textContent = value; };
    setText('adminOverallPercent', MP.formatPercent(all.percent));
    setText('adminRingValue', MP.formatPercent(all.percent));
    setText('adminTaskCount', all.total); setText('adminDoneCount', all.done); setText('adminReviewCount', all.review);
    setText('adminCliPercent', MP.formatPercent(cli.percent)); setText('adminGuiPercent', MP.formatPercent(gui.percent));
    setText('adminCliDone', cli.done); setText('adminCliTotal', cli.total); setText('adminGuiDone', gui.done); setText('adminGuiTotal', gui.total);
    MP.setBar('adminOverallBar', all.percent); MP.setBar('adminCliBar', cli.percent); MP.setBar('adminGuiBar', gui.percent);
    const ring = $('adminOverallRing'); if (ring) ring.style.strokeDashoffset = String(308 - (308 * all.percent / 100));
    $('adminMemberOverview').innerHTML = data.members.map((member) => memberCard(member, false)).join('');
    const attention = data.tasks.filter((task) => task.status !== 'done').sort((a,b) => ({urgent:0,high:1,normal:2,low:3}[a.priority] - {urgent:0,high:1,normal:2,low:3}[b.priority])).slice(0,6);
    $('attentionTasks').innerHTML = attention.length ? attention.map((task) => {
      const owner = data.members.find((member) => member.id === task.member_id);
      return `<article class="attention-item glass-card"><b>${MP.escapeHTML(task.title)}</b><small>${MP.escapeHTML(owner?.display_name || 'Unknown')} · ${task.track.toUpperCase()} · ${MP.STATUS[task.status]?.label || task.status}</small></article>`;
    }).join('') : '<div class="empty-state glass-card">Semua task sudah selesai.</div>';
  }

  function memberCard(member, controls = true) {
    const esc = MP.escapeHTML;
    const cli = MP.progressForMember(data.tasks, member.id, 'cli');
    const gui = MP.progressForMember(data.tasks, member.id, 'gui');
    const initials = member.display_name.split(/\s+/).map((part) => part[0]).slice(0,2).join('').toUpperCase();
    return `<article class="member-management-card glass-card"><div class="member-management-head"><div class="member-top"><span class="avatar">${esc(initials)}</span><div><div class="member-name">${esc(member.display_name)}</div><div class="member-role">${esc(member.role_label)}</div></div></div>${controls ? `<div class="member-controls"><button class="icon-button" data-edit-member="${member.id}" type="button" aria-label="Edit member">✎</button></div>` : ''}</div><div class="member-progress-columns"><div class="member-progress-box"><span>CLI / SHELL</span><b>${cli.percent}%</b><div class="progress-line"><span style="width:${cli.percent}%"></span></div></div><div class="member-progress-box"><span>GUI / WEB</span><b>${gui.percent}%</b><div class="progress-line"><span style="width:${gui.percent}%"></span></div></div></div><div class="member-management-foot"><span>${MP.progress(data.tasks.filter((task) => task.member_id === member.id)).done}/${data.tasks.filter((task) => task.member_id === member.id).length} tasks completed</span><span>${member.is_active ? 'ACTIVE' : 'INACTIVE'} · ${esc(member.module_key.toUpperCase())}</span></div></article>`;
  }

  function renderMembers() {
    $('adminMemberDirectory').innerHTML = data.members.length ? data.members.map((member) => memberCard(member, true)).join('') : '<div class="empty-state glass-card">Belum ada anggota.</div>';
    const select = $('taskMember');
    if (select) select.innerHTML = data.members.filter((member) => member.is_active).map((member) => `<option value="${member.id}">${MP.escapeHTML(member.display_name)} · ${MP.escapeHTML(member.module_key)}</option>`).join('');
    const filter = $('memberFilter');
    if (filter) {
      const current = filter.value || 'all';
      filter.innerHTML = '<option value="all">All members</option>' + data.members.map((member) => `<option value="${member.id}">${MP.escapeHTML(member.display_name)}</option>`).join('');
      filter.value = current;
    }
    MP.setupLiquidSelects(document);
    MP.syncLiquidSelects(document);
  }

  function taskCard(task) {
    const esc = MP.escapeHTML;
    const owner = data.members.find((member) => member.id === task.member_id);
    const criteria = task.acceptance_criteria ? ` · ${esc(task.acceptance_criteria)}` : '';
    const due = task.due_date ? `<span class="task-tag">Due ${esc(MP.formatDate(task.due_date))}</span>` : '';
    return `<article class="admin-task-card glass-card"><div class="admin-task-main"><div class="admin-task-title-row"><h3 class="admin-task-title">${esc(task.title)}</h3>${MP.statusPill(task.status)}<span class="priority-tag priority-${esc(task.priority)}">${esc(task.priority)}</span></div><p class="admin-task-desc">${esc(task.description)}${criteria}</p><div class="admin-task-meta"><span class="task-tag">${esc(owner?.display_name || 'Unknown')}</span><span class="task-tag">${esc(task.module_key.toUpperCase())}</span><span class="task-tag">${task.track.toUpperCase()}</span>${due}${task.evidence_url ? `<a class="task-tag" href="${esc(task.evidence_url)}" target="_blank" rel="noopener">Evidence ↗</a>` : ''}</div></div><div class="admin-task-actions"><select class="glass-select status-select" data-task-status="${task.id}" aria-label="Change task status"><option value="todo" ${task.status==='todo'?'selected':''}>To do</option><option value="in_progress" ${task.status==='in_progress'?'selected':''}>In progress</option><option value="review" ${task.status==='review'?'selected':''}>Review</option><option value="done" ${task.status==='done'?'selected':''}>Done</option></select><button class="icon-button" data-edit-task="${task.id}" type="button" aria-label="Edit task">✎</button><button class="icon-button danger-button" data-delete-task="${task.id}" type="button" aria-label="Delete task">×</button></div></article>`;
  }

  function renderTasks() {
    const track = activeTrack;
    const memberId = $('memberFilter').value;
    const status = $('statusFilter').value;
    const search = $('taskSearch').value.trim().toLowerCase();
    const rows = data.tasks.filter((task) => {
      const matchTrack = track === 'all' || task.track === track;
      const matchMember = memberId === 'all' || task.member_id === memberId;
      const matchStatus = status === 'all' || task.status === status;
      const matchSearch = !search || `${task.title} ${task.description} ${task.module_key} ${task.track}`.toLowerCase().includes(search);
      return matchTrack && matchMember && matchStatus && matchSearch;
    });
    $('taskResultCount').textContent = `${rows.length} task${rows.length === 1 ? '' : 's'} · ${track === 'all' ? 'All tracks' : track.toUpperCase()}`;
    $('adminTaskList').innerHTML = rows.length ? rows.map(taskCard).join('') : '<div class="empty-state glass-card">Tidak ada task yang cocok dengan filter ini.</div>';
    MP.setupLiquidSelects($('adminTaskList'));
    MP.syncLiquidSelects($('adminTaskList'));
  }

  function renderActivity() {
    const target = $('adminActivity');
    if (!data.activity.length) { target.innerHTML = '<div class="empty-state">Belum ada perubahan yang tercatat.</div>'; return; }
    target.innerHTML = data.activity.map((item) => `<article class="activity-item"><span class="activity-icon">↻</span><div><strong>${MP.escapeHTML(item.title)}</strong><p>${MP.escapeHTML(item.summary)}</p></div><time>${MP.escapeHTML(MP.relativeTime(item.created_at))}</time></article>`).join('');
  }

  function renderSettings() {
    const form = $('settingsForm');
    if (!form || !data.settings) return;
    form.elements.project_name.value = data.settings.project_name || '';
    form.elements.project_subtitle.value = data.settings.project_subtitle || '';
    form.elements.project_description.value = data.settings.project_description || '';
    form.elements.project_status.value = data.settings.project_status || 'In Development';
    form.elements.target_date.value = data.settings.target_date || '';
    MP.syncLiquidSelects(form);
  }

  async function refreshData() {
    if (!MP.isConfigured || !currentAdmin) return;
    try {
      await loadAdminData();
      renderOverview(); renderMembers(); renderTasks(); renderActivity(); renderSettings();
      const label = $('adminConnectionLabel'); if (label) label.textContent = 'Data synced';
    } catch (error) {
      console.error('Admin data error:', error);
      MP.showToast(`Gagal memuat data: ${error.message || 'unknown error'}`, 'error');
    }
  }

  function scheduleRefresh() {
    window.clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(refreshData, 180);
  }

  function navigate(key) {
    MP.setActivePanel(key, { crumbId: 'adminPageCrumb' });
    if (key === 'tasks') renderTasks();
    if (key === 'members') renderMembers();
  }

  function openTaskEditor(task = null) {
    const form = $('taskForm');
    form.reset();
    $('taskFormMessage').textContent = '';
    $('taskDialogTitle').textContent = task ? 'Edit task' : 'Create task';
    form.elements.id.value = task?.id || '';
    const defaultMember = data.members.find((member) => member.id === task?.member_id) || data.members.find((member) => member.is_active);
    form.elements.member_id.value = task?.member_id || defaultMember?.id || '';
    form.elements.track.value = task?.track || 'cli';
    form.elements.module_key.value = task?.module_key || defaultMember?.module_key || 'core';
    form.elements.priority.value = task?.priority || 'normal';
    form.elements.title.value = task?.title || '';
    form.elements.description.value = task?.description || '';
    form.elements.acceptance_criteria.value = task?.acceptance_criteria || '';
    form.elements.status.value = task?.status || 'todo';
    form.elements.due_date.value = task?.due_date || '';
    form.elements.evidence_url.value = task?.evidence_url || '';
    MP.syncLiquidSelects(form);
    $('taskDialog').showModal();
  }

  async function saveTask(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fd = new FormData(form);
    const payload = {
      member_id: fd.get('member_id'), track: fd.get('track'), module_key: String(fd.get('module_key') || '').trim().toLowerCase(),
      title: String(fd.get('title') || '').trim(), description: String(fd.get('description') || '').trim(),
      acceptance_criteria: String(fd.get('acceptance_criteria') || '').trim(), status: fd.get('status'), priority: fd.get('priority'),
      due_date: fd.get('due_date') || null, evidence_url: fd.get('evidence_url') || null
    };
    const id = fd.get('id');
    const button = $('saveTaskButton'); button.disabled = true; button.textContent = 'Saving…';
    try {
      const result = id
        ? await MP.supabase.from('project_tasks').update(payload).eq('id', id)
        : await MP.supabase.from('project_tasks').insert(payload);
      if (result.error) throw result.error;
      $('taskDialog').close();
      MP.showToast(id ? 'Task updated.' : 'Task created.', 'success');
      await refreshData();
    } catch (error) {
      $('taskFormMessage').textContent = error.message || 'Tidak dapat menyimpan task.';
    } finally { button.disabled = false; button.textContent = 'Save task'; }
  }

  async function changeTaskStatus(id, status) {
    const { error } = await MP.supabase.from('project_tasks').update({ status }).eq('id', id);
    if (error) { MP.showToast(error.message, 'error'); await refreshData(); return; }
    MP.showToast('Task status updated.', 'success');
    await refreshData();
  }

  async function deleteTask(id) {
    const task = data.tasks.find((item) => item.id === id);
    if (!task || !window.confirm(`Hapus task “${task.title}”? Aktivitas penghapusan akan dicatat.`)) return;
    const { error } = await MP.supabase.from('project_tasks').delete().eq('id', id);
    if (error) { MP.showToast(error.message, 'error'); return; }
    MP.showToast('Task removed.', 'success');
    await refreshData();
  }

  function openMemberEditor(member = null) {
    const form = $('memberForm'); form.reset();
    $('memberFormMessage').textContent = '';
    $('memberDialogTitle').textContent = member ? 'Edit member' : 'Add member';
    form.elements.id.value = member?.id || '';
    form.elements.display_name.value = member?.display_name || '';
    form.elements.module_key.value = member?.module_key || 'core';
    form.elements.role_label.value = member?.role_label || '';
    form.elements.bio.value = member?.bio || '';
    form.elements.sort_order.value = member?.sort_order ?? (data.members.length + 1) * 10;
    form.elements.is_active.checked = member ? member.is_active : true;
    MP.syncLiquidSelects(form);
    $('memberDialog').showModal();
  }

  async function saveMember(event) {
    event.preventDefault();
    const form = event.currentTarget; const fd = new FormData(form); const id = fd.get('id');
    const payload = {
      display_name: String(fd.get('display_name') || '').trim(),
      module_key: String(fd.get('module_key') || '').trim().toLowerCase(),
      role_label: String(fd.get('role_label') || '').trim(),
      bio: String(fd.get('bio') || '').trim(),
      sort_order: Math.max(0, Number(fd.get('sort_order') || 0)),
      is_active: form.elements.is_active.checked
    };
    try {
      const result = id
        ? await MP.supabase.from('project_members').update(payload).eq('id', id)
        : await MP.supabase.from('project_members').insert(payload);
      if (result.error) throw result.error;
      $('memberDialog').close(); MP.showToast(id ? 'Member updated.' : 'Member added.', 'success'); await refreshData();
    } catch (error) { $('memberFormMessage').textContent = error.message || 'Tidak dapat menyimpan anggota.'; }
  }

  async function saveSettings(event) {
    event.preventDefault(); const fd = new FormData(event.currentTarget);
    const payload = {
      project_name: String(fd.get('project_name') || '').trim(),
      project_subtitle: String(fd.get('project_subtitle') || '').trim(),
      project_description: String(fd.get('project_description') || '').trim(),
      project_status: fd.get('project_status'), target_date: fd.get('target_date') || null
    };
    const msg = $('settingsMessage');
    try {
      const { error } = await MP.supabase.from('project_settings').update(payload).eq('id', 1);
      if (error) throw error;
      msg.textContent = 'Settings saved.'; msg.classList.add('success'); MP.showToast('Project settings saved.'); await refreshData();
    } catch (error) { msg.textContent = error.message || 'Gagal menyimpan settings.'; msg.classList.remove('success'); }
  }

  function setupEvents() {
    $('loginForm').addEventListener('submit', handleLogin);
    $('logoutButton').addEventListener('click', handleLogout);
    $('togglePassword').addEventListener('click', () => { const input = $('adminPassword'); input.type = input.type === 'password' ? 'text' : 'password'; });
    $('quickAddTask').addEventListener('click', () => openTaskEditor());
    $('addTaskButton').addEventListener('click', () => openTaskEditor());
    $('addMemberButton').addEventListener('click', () => openMemberEditor());
    $('taskForm').addEventListener('submit', saveTask);
    $('taskMember').addEventListener('change', () => {
      const form = $('taskForm');
      if (form.elements.id.value) return;
      const member = data.members.find((item) => item.id === $('taskMember').value);
      if (member) form.elements.module_key.value = member.module_key;
    });
    $('memberForm').addEventListener('submit', saveMember);
    $('settingsForm').addEventListener('submit', saveSettings);
    ['memberFilter','statusFilter','taskSearch'].forEach((id) => $(id).addEventListener(id === 'taskSearch' ? 'input' : 'change', renderTasks));
    $('trackFilters').addEventListener('click', (event) => {
      const button = event.target.closest('[data-track]'); if (!button) return;
      activeTrack = button.dataset.track;
      [...$('trackFilters').querySelectorAll('[data-track]')].forEach((item) => item.classList.toggle('is-active', item === button));
      renderTasks();
    });
    $('adminTaskList').addEventListener('change', (event) => {
      const select = event.target.closest('[data-task-status]'); if (select) changeTaskStatus(select.dataset.taskStatus, select.value);
    });
    $('adminTaskList').addEventListener('click', (event) => {
      const edit = event.target.closest('[data-edit-task]'); const del = event.target.closest('[data-delete-task]');
      if (edit) openTaskEditor(data.tasks.find((task) => task.id === edit.dataset.editTask));
      if (del) deleteTask(del.dataset.deleteTask);
    });
    $('adminMemberDirectory').addEventListener('click', (event) => {
      const edit = event.target.closest('[data-edit-member]'); if (edit) openMemberEditor(data.members.find((member) => member.id === edit.dataset.editMember));
    });
    document.querySelectorAll('[data-close-dialog]').forEach((button) => button.addEventListener('click', () => $(button.dataset.closeDialog).close()));
    document.querySelectorAll('[data-go]').forEach((button) => button.addEventListener('click', () => {
      const key = button.dataset.go; document.querySelector(`[data-nav-key="${key}"]`)?.click();
    }));
    MP.setupThemeToggle();
    MP.setupLiquidNavigation(document.querySelector('[data-sortable-nav]'), navigate);
    MP.setPreviewMode(document.querySelector('[data-view-picker]'));
    MP.bindLiquidButtons();
  }

  document.addEventListener('DOMContentLoaded', async () => {
    setupEvents();
    if (!MP.isConfigured) {
      setLoginMessage('Setup diperlukan: buat project Supabase, jalankan supabase/schema.sql, buat akun Auth, masukkan user ID ke project_admins, lalu isi assets/js/config.js.');
      return;
    }
    try {
      const { data: sessionData, error } = await MP.supabase.auth.getSession();
      if (error) throw error;
      if (sessionData.session?.user) await verifyAndOpen(sessionData.session.user);
    } catch (error) {
      console.warn('No active admin session:', error.message);
      setLoginMessage(error.message || 'Silakan login sebagai Admin.');
    }
  });
})();
