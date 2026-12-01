(() => {
  'use strict';
  const MP = window.MP;
  if (!MP) return;
  let data = { members: [], tasks: [], activity: [], settings: null };
  let stopRealtime = () => {};
  const byId = (id) => document.getElementById(id);

  function renderStats() {
    const overall = MP.progress(data.tasks);
    const cli = MP.trackStats(data.tasks, 'cli');
    const gui = MP.trackStats(data.tasks, 'gui');
    const put = (id, value) => { if (byId(id)) byId(id).textContent = value; };
    put('overallPercent', MP.formatPercent(overall.percent));
    put('ringValue', MP.formatPercent(overall.percent));
    put('taskCount', overall.total);
    put('doneCount', overall.done);
    put('cliPercent', MP.formatPercent(cli.percent));
    put('guiPercent', MP.formatPercent(gui.percent));
    put('cliDone', cli.done); put('cliTotal', cli.total);
    put('guiDone', gui.done); put('guiTotal', gui.total);
    put('cliTrackPct', MP.formatPercent(cli.percent)); put('guiTrackPct', MP.formatPercent(gui.percent));
    put('cliTrackDone', `${cli.done} / ${cli.total} tasks`); put('guiTrackDone', `${gui.done} / ${gui.total} tasks`);
    put('cliPagePct', MP.formatPercent(cli.percent)); put('guiPagePct', MP.formatPercent(gui.percent));
    put('cliPageSummary', `${cli.done} selesai · ${cli.inProgress} dikerjakan · ${cli.review} review · ${cli.todo} belum dimulai.`);
    put('guiPageSummary', `${gui.done} selesai · ${gui.inProgress} dikerjakan · ${gui.review} review · ${gui.todo} belum dimulai.`);
    MP.setBar('overallBar', overall.percent); MP.setBar('cliBar', cli.percent); MP.setBar('guiBar', gui.percent);
    MP.setBar('cliTrackBar', cli.percent); MP.setBar('guiTrackBar', gui.percent);
    MP.setBar('cliPageBar', cli.percent); MP.setBar('guiPageBar', gui.percent);
    const ring = byId('overallRing');
    if (ring) ring.style.strokeDashoffset = String(308 - (308 * overall.percent / 100));
    put('projectStatus', data.settings?.project_status || 'In Development');
    put('lastUpdated', data.tasks.length ? `Updated ${MP.relativeTime(data.tasks.reduce((latest, task) => !latest || task.updated_at > latest ? task.updated_at : latest, null))}` : 'No tasks yet');
    document.title = `${data.settings?.project_name || 'MINI POS'} · Project Pulse`;
    const connectionLabel = byId('connectionLabel');
    const sync = byId('syncPill');
    if (!MP.isConfigured) {
      if (connectionLabel) connectionLabel.textContent = 'Demo preview';
      if (sync) { sync.classList.add('is-offline'); sync.querySelector('span').textContent = 'Demo mode'; }
    } else {
      if (connectionLabel) connectionLabel.textContent = 'Realtime connected';
      if (sync) { sync.classList.remove('is-offline'); sync.querySelector('span').textContent = 'Realtime on'; }
    }
  }

  function memberProgressMarkup(member) {
    const cli = MP.progressForMember(data.tasks, member.id, 'cli');
    const gui = MP.progressForMember(data.tasks, member.id, 'gui');
    const initials = member.display_name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
    const esc = MP.escapeHTML;
    return `<article class="member-card glass-card"><div class="member-top"><span class="avatar">${esc(initials)}</span><div class="member-text"><div class="member-name">${esc(member.display_name)}</div><div class="member-role">${esc(member.role_label)}</div></div></div><div class="member-tracks"><div class="member-track-row cli"><span>CLI</span><div class="progress-line"><span style="width:${cli.percent}%"></span></div><strong>${cli.percent}%</strong></div><div class="member-track-row gui"><span>GUI</span><div class="progress-line"><span style="width:${gui.percent}%"></span></div><strong>${gui.percent}%</strong></div></div></article>`;
  }

  function taskMarkup(task) {
    const esc = MP.escapeHTML;
    const module = task.module_key.toUpperCase();
    const due = task.due_date ? `<span class="task-tag">Target ${esc(MP.formatDate(task.due_date))}</span>` : '';
    return `<article class="public-task"><div><h4 class="public-task-title">${esc(task.title)}</h4><p class="public-task-desc">${esc(task.description)}</p><div class="task-tags"><span class="task-tag">${esc(module)}</span><span class="task-tag">${esc(MP.PRIORITY[task.priority] || 'Normal')}</span>${due}</div></div>${MP.statusPill(task.status)}</article>`;
  }

  function renderTrackGroups(track, targetId) {
    const target = byId(targetId);
    if (!target) return;
    const esc = MP.escapeHTML;
    const groups = data.members.map((member) => ({ member, tasks: data.tasks.filter((task) => task.member_id === member.id && task.track === track) })).filter((group) => group.tasks.length);
    if (!groups.length) { target.innerHTML = '<div class="empty-state glass-card">Belum ada task pada track ini.</div>'; return; }
    target.innerHTML = groups.map(({ member, tasks }) => {
      const stats = MP.progress(tasks);
      const initials = member.display_name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
      return `<article class="task-group glass-panel"><div class="task-group-head"><div class="task-group-owner"><span class="avatar">${esc(initials)}</span><div><h3>${esc(member.display_name)} · ${esc(member.module_key)}</h3><p>${esc(member.role_label)}</p></div></div><span class="group-track-progress">${stats.percent}% · ${stats.done}/${stats.total} done</span></div><div class="progress-line" style="margin-bottom:12px"><span style="width:${stats.percent}%"></span></div><div class="task-list">${tasks.map(taskMarkup).join('')}</div></article>`;
    }).join('');
  }

  function renderTeam() {
    const target = byId('teamDirectory');
    if (!target) return;
    const esc = MP.escapeHTML;
    target.innerHTML = data.members.map((member) => {
      const cli = MP.progressForMember(data.tasks, member.id, 'cli');
      const gui = MP.progressForMember(data.tasks, member.id, 'gui');
      const total = MP.progress(data.tasks.filter((task) => task.member_id === member.id));
      const initials = member.display_name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
      return `<article class="team-person glass-card"><div class="team-person-top"><span class="avatar">${esc(initials)}</span><div><h3>${esc(member.display_name)}</h3><p>${esc(member.role_label)}</p></div></div><p class="team-person-bio">${esc(member.bio || '')}</p><div class="team-stats"><div class="team-stat"><span>CLI TRACK</span><b>${cli.percent}%</b><div class="progress-line"><span style="width:${cli.percent}%"></span></div></div><div class="team-stat"><span>GUI TRACK</span><b>${gui.percent}%</b><div class="progress-line"><span style="width:${gui.percent}%"></span></div></div></div><div class="member-management-foot"><span>${total.done}/${total.total} tasks complete</span><span>${esc(member.module_key.toUpperCase())}</span></div></article>`;
    }).join('');
  }

  function activityIcon(eventType) {
    if (eventType === 'task_created') return '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>';
    if (eventType === 'task_deleted') return '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 14h12l1-14M9 7V4h6v3"/></svg>';
    return '<svg viewBox="0 0 24 24"><path d="M4 12h4l3-8 4 16 3-8h2"/></svg>';
  }

  function renderActivity(targetId = 'publicActivity') {
    const target = byId(targetId);
    if (!target) return;
    const esc = MP.escapeHTML;
    if (!data.activity.length) { target.innerHTML = '<div class="empty-state">Belum ada aktivitas yang tercatat. Perubahan task dari Admin akan tampil di sini.</div>'; return; }
    target.innerHTML = data.activity.slice(0, 30).map((item) => `<article class="activity-item"><span class="activity-icon">${activityIcon(item.event_type)}</span><div><strong>${esc(item.title)}</strong><p>${esc(item.summary)}</p></div><time title="${esc(MP.formatDate(item.created_at,{hour:'2-digit',minute:'2-digit'}))}">${esc(MP.relativeTime(item.created_at))}</time></article>`).join('');
  }

  function renderAll() {
    renderStats();
    byId('memberSnapshot').innerHTML = data.members.map(memberProgressMarkup).join('');
    renderTrackGroups('cli', 'cliTaskGroups');
    renderTrackGroups('gui', 'guiTaskGroups');
    renderTeam();
    renderActivity();
  }

  async function refresh() {
    try {
      data = await MP.loadData();
      renderAll();
    } catch (error) {
      console.error('Project Pulse load failed:', error);
      MP.showToast(`Gagal memuat data: ${error.message || 'unknown error'}`, 'error');
      const target = byId('memberSnapshot');
      if (target) target.innerHTML = '<div class="empty-state glass-card">Data belum dapat dimuat. Periksa konfigurasi Supabase dan SQL setup.</div>';
    }
  }

  function initNav() {
    MP.setupLiquidNavigation(document.querySelector('[data-sortable-nav]'), (key) => {
      MP.setActivePanel(key);
      const names = { overview: 'Overview', cli: 'CLI · Shell', gui: 'GUI · Web', team: 'Team', activity: 'Activity' };
      const crumb = byId('pageCrumb'); if (crumb) crumb.textContent = names[key] || key;
    });
    document.querySelectorAll('[data-go]').forEach((button) => button.addEventListener('click', () => {
      const key = button.dataset.go;
      const navItem = document.querySelector(`[data-nav-key="${key}"]`);
      if (navItem) navItem.click();
    }));
  }

  document.addEventListener('DOMContentLoaded', async () => {
    MP.setupThemeToggle();
    MP.setPreviewMode(document.querySelector('[data-view-picker]'));
    MP.bindLiquidButtons();
    initNav();
    await refresh();
    stopRealtime = MP.subscribeToChanges(() => refresh(), (status) => {
      const sync = byId('syncPill');
      if (!sync || !MP.isConfigured) return;
      const text = sync.querySelector('span');
      const online = status === 'SUBSCRIBED';
      sync.classList.toggle('is-offline', !online);
      if (text) text.textContent = online ? 'Realtime on' : status.toLowerCase();
    });
    window.addEventListener('beforeunload', stopRealtime);
  });
})();
