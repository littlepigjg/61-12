class DJPanel {
  constructor() {
    this.currentChannel = null;
    this.ws = null;
    this.playlist = [];
    this.currentIndex = -1;
    this.isPlaying = false;
    this.groupsTree = [];
    this.allChannels = [];
    this.allGroupsFlat = [];
    this.modalContainer = null;

    this.channelList = document.getElementById('channelList');
    this.djChannelName = document.getElementById('djChannelName');
    this.statusBadge = document.getElementById('statusBadge');
    this.nowPlaying = document.getElementById('nowPlaying');
    this.playPauseBtn = document.getElementById('playPauseBtn');
    this.prevBtn = document.getElementById('prevBtn');
    this.nextBtn = document.getElementById('nextBtn');
    this.channelVolume = document.getElementById('channelVolume');
    this.djListenerCount = document.getElementById('djListenerCount');
    this.playlistCount = document.getElementById('playlistCount');
    this.playlistEl = document.getElementById('playlist');

    this.addGroupBtn = document.getElementById('addGroupBtn');
    this.expandAllBtn = document.getElementById('expandAllBtn');
    this.collapseAllBtn = document.getElementById('collapseAllBtn');

    this.init();
  }

  async init() {
    this.ensureModalContainer();
    await this.loadAllData();
    this.connectGlobalWebSocket();
    this.bindToolbarEvents();
    this.bindEvents();
  }

  ensureModalContainer() {
    this.modalContainer = document.createElement('div');
    this.modalContainer.id = 'modalContainer';
    document.body.appendChild(this.modalContainer);
  }

  connectGlobalWebSocket() {
    this.groupsWs = new WebSocket(CONFIG.WS_URL);

    this.groupsWs.onopen = () => {
      this.groupsWs.send(JSON.stringify({
        action: 'getGroups'
      }));
    };

    this.groupsWs.onmessage = (event) => {
      const data = JSON.parse(event.data);
      this.handleGroupsMessage(data);
    };

    this.groupsWs.onclose = () => {
      setTimeout(() => this.connectGlobalWebSocket(), 3000);
    };

    this.groupsWs.onerror = (err) => {
      console.error('Groups WebSocket error:', err);
    };
  }

  handleGroupsMessage(data) {
    switch (data.type) {
      case 'groupsTree':
      case 'groupsUpdate':
        this.groupsTree = data.tree || [];
        this.renderGroupsTree();
        break;
      case 'groupCreated':
      case 'groupUpdated':
      case 'groupDeleted':
      case 'channelAddedToGroup':
      case 'channelRemovedFromGroup':
      case 'channelGroupsChanged':
      case 'groupExpandedChanged':
      case 'groupReordered':
        this.loadAllData();
        break;
    }
  }

  async loadAllData() {
    try {
      const [channelsRes, groupsRes, flatRes] = await Promise.all([
        fetch(`${CONFIG.API_BASE}/api/channels`),
        fetch(`${CONFIG.API_BASE}/api/groups/tree`),
        fetch(`${CONFIG.API_BASE}/api/groups/flat`)
      ]);
      this.allChannels = await channelsRes.json();
      this.groupsTree = await groupsRes.json();
      this.allGroupsFlat = await flatRes.json();
      this.renderGroupsTree();
    } catch (err) {
      console.error('Failed to load data:', err);
    }
  }

  renderGroupsTree() {
    if (!this.groupsTree || this.groupsTree.length === 0) {
      this.renderChannels(this.allChannels);
      return;
    }
    this.channelList.innerHTML = this.renderGroupNodes(this.groupsTree, 0);
    this.bindGroupEvents();
  }

  renderGroupNodes(groups, depth) {
    return groups.map(group => {
      const hasChildren = group.children && group.children.length > 0;
      const hasChannels = group.channels && group.channels.length > 0;
      const isLeaf = !hasChildren && !hasChannels;
      const expanded = group.expanded !== false;
      const isUnassigned = group.id === 'unassigned';

      const totalChannels = this.countGroupChannels(group);

      let html = `
        <div class="group-node" data-group-id="${group.id}">
          <div class="group-header" style="padding-left: ${12 + depth * 16}px">
            <span class="group-toggle ${expanded ? 'expanded' : ''} ${isLeaf ? 'leaf' : ''}" data-toggle="${group.id}">
              ${isLeaf ? '•' : '▶'}
            </span>
            <span class="group-icon">${hasChildren ? '📁' : '📂'}</span>
            <span class="group-title" title="${group.description || ''}">${this.escapeHtml(group.name)}</span>
            <span class="group-count">${totalChannels}</span>
            ${!isUnassigned ? `
              <div class="group-actions">
                <button class="group-action-btn" data-add-subgroup="${group.id}" title="添加子分组">➕</button>
                <button class="group-action-btn" data-edit-group="${group.id}" title="编辑分组">✏️</button>
                <button class="group-action-btn" data-assign-channels="${group.id}" title="管理频道">📋</button>
                <button class="group-action-btn" data-delete-group="${group.id}" title="删除分组">🗑️</button>
              </div>
            ` : ''}
          </div>
      `;

      if (hasChildren) {
        html += `<div class="group-children ${expanded ? '' : 'collapsed'}" data-children="${group.id}">`;
        html += this.renderGroupNodes(group.children, depth + 1);
        html += `</div>`;
      }

      if (hasChannels) {
        html += `<div class="group-channels ${expanded ? '' : 'collapsed'}" data-channels="${group.id}">`;
        html += group.channels.map(ch => this.renderChannelItem(ch)).join('');
        html += `</div>`;
      }

      html += `</div>`;
      return html;
    }).join('');
  }

  countGroupChannels(group) {
    let count = group.channels ? group.channels.length : 0;
    if (group.children) {
      for (const child of group.children) {
        count += this.countGroupChannels(child);
      }
    }
    return count;
  }

  renderChannelItem(ch) {
    return `
      <div class="channel-item ${this.currentChannel === ch.id ? 'active' : ''}" data-id="${ch.id}">
        <h3><span class="channel-status ${ch.isPlaying ? 'playing' : ''}"></span>${this.escapeHtml(ch.name)}</h3>
        <p>${this.escapeHtml(ch.description || '')}</p>
        <div class="channel-meta">
          <span>👥 ${ch.listeners} 人在线</span>
          <span>${ch.isPlaying ? '播放中' : '已停止'}</span>
        </div>
      </div>
    `;
  }

  bindGroupEvents() {
    this.channelList.querySelectorAll('[data-toggle]').forEach(toggle => {
      toggle.addEventListener('click', (e) => {
        e.stopPropagation();
        const groupId = toggle.dataset.toggle;
        this.toggleGroup(groupId);
      });
    });

    this.channelList.querySelectorAll('.group-header').forEach(header => {
      header.addEventListener('click', (e) => {
        if (e.target.closest('[data-toggle]') || e.target.closest('.group-actions')) {
          return;
        }
        const groupNode = header.closest('.group-node');
        const groupId = groupNode?.dataset.groupId;
        if (groupId) {
          this.toggleGroup(groupId);
        }
      });
    });

    this.channelList.querySelectorAll('.channel-item').forEach(item => {
      item.addEventListener('click', () => {
        const channelId = item.dataset.id;
        this.selectChannel(channelId);
      });
    });

    this.channelList.querySelectorAll('[data-add-subgroup]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.showGroupModal(null, btn.dataset.addSubgroup);
      });
    });

    this.channelList.querySelectorAll('[data-edit-group]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.showGroupModal(btn.dataset.editGroup);
      });
    });

    this.channelList.querySelectorAll('[data-assign-channels]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.showAssignChannelsModal(btn.dataset.assignChannels);
      });
    });

    this.channelList.querySelectorAll('[data-delete-group]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.showDeleteGroupModal(btn.dataset.deleteGroup);
      });
    });
  }

  async toggleGroup(groupId) {
    const childrenEl = this.channelList.querySelector(`[data-children="${groupId}"]`);
    const channelsEl = this.channelList.querySelector(`[data-channels="${groupId}"]`);
    const toggleEl = this.channelList.querySelector(`[data-toggle="${groupId}"]`);

    const willExpand = childrenEl?.classList.contains('collapsed') || channelsEl?.classList.contains('collapsed');

    if (childrenEl) childrenEl.classList.toggle('collapsed');
    if (channelsEl) channelsEl.classList.toggle('collapsed');
    if (toggleEl) toggleEl.classList.toggle('expanded', willExpand);

    if (groupId !== 'unassigned') {
      try {
        await fetch(`${CONFIG.API_BASE}/api/groups/${groupId}/expanded`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ expanded: willExpand })
        });
      } catch (e) {}
    }
  }

  renderChannels(channels) {
    this.channelList.innerHTML = channels.map(ch => `
      <div class="channel-item ${this.currentChannel === ch.id ? 'active' : ''}" data-id="${ch.id}">
        <h3><span class="channel-status ${ch.isPlaying ? 'playing' : ''}"></span>${this.escapeHtml(ch.name)}</h3>
        <p>${this.escapeHtml(ch.description || '')}</p>
        <div class="channel-meta">
          <span>👥 ${ch.listeners} 人在线</span>
          <span>${ch.isPlaying ? '播放中' : '已停止'}</span>
        </div>
      </div>
    `).join('');

    this.channelList.querySelectorAll('.channel-item').forEach(item => {
      item.addEventListener('click', () => {
        const channelId = item.dataset.id;
        this.selectChannel(channelId);
      });
    });
  }

  selectChannel(channelId) {
    if (this.currentChannel === channelId) return;

    if (this.ws) {
      this.ws.close();
    }

    this.currentChannel = channelId;
    this.connectWebSocket(channelId);
    this.loadPlaylist(channelId);
    this.renderGroupsTree();
  }

  connectWebSocket(channelId) {
    this.ws = new WebSocket(CONFIG.WS_URL);

    this.ws.onopen = () => {
      this.ws.send(JSON.stringify({
        action: 'join',
        channelId: channelId
      }));
    };

    this.ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      this.handleWebSocketMessage(data);
    };

    this.ws.onclose = () => {
    };

    this.ws.onerror = (err) => {
      console.error('WebSocket error:', err);
    };
  }

  handleWebSocketMessage(data) {
    switch (data.type) {
      case 'status':
        this.handleStatus(data);
        break;
      case 'trackChange':
        this.handleTrackChange(data);
        break;
      case 'statusChange':
        this.handleStatusChange(data);
        break;
      case 'listenersChange':
        this.handleListenersChange(data);
        break;
      case 'volumeChange':
        this.handleVolumeChange(data);
        break;
    }
  }

  handleStatus(data) {
    this.djChannelName.textContent = data.name;
    this.isPlaying = data.isPlaying;
    this.currentIndex = data.currentIndex || -1;

    if (data.currentTrack) {
      this.nowPlaying.textContent = data.currentTrack.title;
    } else {
      this.nowPlaying.textContent = '--';
    }

    this.djListenerCount.textContent = data.listeners;

    if (data.playlist) {
      this.playlist = data.playlist;
      this.playlistCount.textContent = data.playlist.length;
      this.renderPlaylist();
    }

    this.updatePlayPauseButton();
    this.updateStatusBadge();
    this.channelVolume.value = Math.round((data.volume || 1) * 100);
  }

  handleTrackChange(data) {
    if (data.track) {
      this.nowPlaying.textContent = data.track.title;
      const idx = this.playlist.findIndex(t => t.filename === data.track.filename);
      if (idx >= 0) {
        this.currentIndex = idx;
      }
    }
    this.isPlaying = data.isPlaying;
    this.updatePlayPauseButton();
    this.updateStatusBadge();
    this.renderPlaylist();
  }

  handleStatusChange(data) {
    this.isPlaying = data.isPlaying;
    this.updatePlayPauseButton();
    this.updateStatusBadge();
  }

  handleListenersChange(data) {
    this.djListenerCount.textContent = data.listeners;
    this.loadAllData();
  }

  handleVolumeChange(data) {
    this.channelVolume.value = Math.round(data.volume * 100);
  }

  updatePlayPauseButton() {
    if (this.isPlaying) {
      this.playPauseBtn.textContent = '⏸';
    } else {
      this.playPauseBtn.textContent = '▶';
    }
  }

  updateStatusBadge() {
    this.statusBadge.classList.remove('playing', 'paused', 'stopped');
    if (this.isPlaying) {
      this.statusBadge.textContent = '播放中';
      this.statusBadge.classList.add('playing');
    } else if (this.currentIndex >= 0) {
      this.statusBadge.textContent = '已暂停';
      this.statusBadge.classList.add('paused');
    } else {
      this.statusBadge.textContent = '已停止';
      this.statusBadge.classList.add('stopped');
    }
  }

  async loadPlaylist(channelId) {
    try {
      const response = await fetch(`${CONFIG.API_BASE}/api/channels/${channelId}/playlist`);
      const playlist = await response.json();
      this.playlist = playlist;
      this.playlistCount.textContent = playlist.length;
      this.renderPlaylist();
    } catch (err) {
      console.error('Failed to load playlist:', err);
    }
  }

  renderPlaylist() {
    if (this.playlist.length === 0) {
      this.playlistEl.innerHTML = '<div style="padding:20px;text-align:center;color:#666;">播放列表为空</div>';
      return;
    }

    this.playlistEl.innerHTML = this.playlist.map(track => `
      <div class="playlist-item ${track.index === this.currentIndex ? 'current' : ''}" data-index="${track.index}">
        <span class="track-index">${track.index === this.currentIndex ? '♪' : track.index + 1}</span>
        <span class="track-title">${this.escapeHtml(track.title)}</span>
      </div>
    `).join('');

    this.playlistEl.querySelectorAll('.playlist-item').forEach(item => {
      item.addEventListener('click', () => {
        const index = parseInt(item.dataset.index);
        this.playTrack(index);
      });
    });
  }

  sendControl(command, params = {}) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;

    this.ws.send(JSON.stringify({
      action: 'control',
      channelId: this.currentChannel,
      command: command,
      params: params
    }));
  }

  playTrack(index) {
    this.sendControl('play', { index });
    this.currentIndex = index;
  }

  togglePlayPause() {
    if (this.isPlaying) {
      this.sendControl('pause');
    } else {
      if (this.currentIndex >= 0) {
        this.sendControl('resume');
      } else {
        this.sendControl('play');
      }
    }
  }

  nextTrack() {
    this.sendControl('next');
  }

  prevTrack() {
    this.sendControl('prev');
  }

  setVolume(value) {
    this.sendControl('volume', { volume: value / 100 });
  }

  bindToolbarEvents() {
    this.addGroupBtn.addEventListener('click', () => {
      this.showGroupModal();
    });

    this.expandAllBtn.addEventListener('click', () => {
      this.setAllExpanded(true);
    });

    this.collapseAllBtn.addEventListener('click', () => {
      this.setAllExpanded(false);
    });
  }

  setAllExpanded(expanded) {
    const traverse = (groups) => {
      for (const group of groups) {
        const childrenEl = this.channelList.querySelector(`[data-children="${group.id}"]`);
        const channelsEl = this.channelList.querySelector(`[data-channels="${group.id}"]`);
        const toggleEl = this.channelList.querySelector(`[data-toggle="${group.id}"]`);

        if (childrenEl) childrenEl.classList.toggle('collapsed', !expanded);
        if (channelsEl) channelsEl.classList.toggle('collapsed', !expanded);
        if (toggleEl) toggleEl.classList.toggle('expanded', expanded);

        if (group.id !== 'unassigned') {
          fetch(`${CONFIG.API_BASE}/api/groups/${group.id}/expanded`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ expanded })
          }).catch(() => {});
        }

        if (group.children && group.children.length > 0) {
          traverse(group.children);
        }
      }
    };
    traverse(this.groupsTree);
  }

  bindEvents() {
    this.playPauseBtn.addEventListener('click', () => {
      if (!this.currentChannel) return;
      this.togglePlayPause();
    });

    this.nextBtn.addEventListener('click', () => {
      if (!this.currentChannel) return;
      this.nextTrack();
    });

    this.prevBtn.addEventListener('click', () => {
      if (!this.currentChannel) return;
      this.prevTrack();
    });

    this.channelVolume.addEventListener('input', (e) => {
      if (!this.currentChannel) return;
      this.setVolume(parseInt(e.target.value));
    });
  }

  showModal(content) {
    this.modalContainer.innerHTML = `
      <div class="modal-overlay" id="modalOverlay">
        <div class="modal" id="modalContent">${content}</div>
      </div>
    `;
    const overlay = this.modalContainer.querySelector('#modalOverlay');
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        this.closeModal();
      }
    });
  }

  closeModal() {
    this.modalContainer.innerHTML = '';
  }

  showGroupModal(groupId = null, parentId = null) {
    const isEdit = !!groupId;
    let group = null;
    let channelIds = [];

    if (isEdit) {
      group = this.allGroupsFlat.find(g => g.id === groupId);
      if (!group) {
        alert('分组不存在');
        return;
      }
      channelIds = [...(group.channelIds || [])];
    }

    const parentOptions = [
      `<option value="">(顶层)</option>`,
      ...this.buildParentOptions(parentId || group?.parentId, groupId)
    ].join('');

    const content = `
      <div class="modal-header">
        <h3>${isEdit ? '编辑分组' : '新建分组'}</h3>
        <button class="modal-close" id="closeModalBtn">×</button>
      </div>
      <div class="form-group">
        <label>分组名称 *</label>
        <input type="text" id="groupNameInput" value="${this.escapeHtml(group?.name || '')}" placeholder="例如：流行音乐">
      </div>
      <div class="form-group">
        <label>描述</label>
        <textarea id="groupDescInput" placeholder="分组描述信息...">${this.escapeHtml(group?.description || '')}</textarea>
      </div>
      <div class="form-group">
        <label>父分组</label>
        <select id="groupParentSelect">${parentOptions}</select>
      </div>
      <div class="form-group">
        <label>包含频道</label>
        <div class="checkbox-group">
          ${this.allChannels.map(ch => `
            <label class="checkbox-item">
              <input type="checkbox" value="${ch.id}" ${channelIds.includes(ch.id) ? 'checked' : ''}>
              <span>${this.escapeHtml(ch.name)}</span>
            </label>
          `).join('')}
        </div>
      </div>
      <div class="modal-actions">
        <button class="btn btn-secondary" id="cancelGroupBtn">取消</button>
        <button class="btn btn-primary" id="saveGroupBtn">${isEdit ? '保存' : '创建'}</button>
      </div>
    `;

    this.showModal(content);

    document.getElementById('closeModalBtn').addEventListener('click', () => this.closeModal());
    document.getElementById('cancelGroupBtn').addEventListener('click', () => this.closeModal());
    document.getElementById('saveGroupBtn').addEventListener('click', async () => {
      await this.saveGroup(groupId);
    });
  }

  buildParentOptions(selectedParentId, excludeGroupId = null) {
    const options = [];
    const traverse = (groups, depth = 0) => {
      for (const group of groups) {
        if (excludeGroupId && group.id === excludeGroupId) continue;
        const indent = '　'.repeat(depth);
        const selected = group.id === selectedParentId ? 'selected' : '';
        options.push(`<option value="${group.id}" ${selected}>${indent}${depth > 0 ? '└ ' : ''}${this.escapeHtml(group.name)}</option>`);
        if (group.children && group.children.length > 0) {
          traverse(group.children, depth + 1);
        }
      }
    };
    traverse(this.groupsTree);
    return options;
  }

  async saveGroup(groupId) {
    const name = document.getElementById('groupNameInput').value.trim();
    const description = document.getElementById('groupDescInput').value.trim();
    const parentId = document.getElementById('groupParentSelect').value || null;
    const channelIds = Array.from(document.querySelectorAll('.checkbox-group input[type="checkbox"]:checked'))
      .map(cb => cb.value);

    if (!name) {
      alert('请输入分组名称');
      return;
    }

    try {
      const payload = { name, description, parentId, channelIds };

      if (groupId) {
        await fetch(`${CONFIG.API_BASE}/api/groups/${groupId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      } else {
        await fetch(`${CONFIG.API_BASE}/api/groups`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      }

      this.closeModal();
      await this.loadAllData();
    } catch (err) {
      console.error('Failed to save group:', err);
      alert('保存失败，请重试');
    }
  }

  async showAssignChannelsModal(groupId) {
    const group = this.allGroupsFlat.find(g => g.id === groupId);
    if (!group) {
      alert('分组不存在');
      return;
    }

    const channelIds = new Set(group.channelIds || []);
    const allChannelGroups = new Map();

    for (const ch of this.allChannels) {
      try {
        const res = await fetch(`${CONFIG.API_BASE}/api/channels/${ch.id}/groups`);
        const groups = await res.json();
        allChannelGroups.set(ch.id, groups);
      } catch (e) {
        allChannelGroups.set(ch.id, []);
      }
    }

    const content = `
      <div class="modal-header">
        <h3>管理频道 - ${this.escapeHtml(group.name)}</h3>
        <button class="modal-close" id="closeModalBtn">×</button>
      </div>
      <p style="margin-bottom:16px;color:rgba(255,255,255,0.6);font-size:13px;">
        一个频道可以同时属于多个分组。勾选以下频道将其加入当前分组：
      </p>
      <div class="form-group">
        <div class="checkbox-group" id="assignCheckboxGroup">
          ${this.allChannels.map(ch => {
            const groups = allChannelGroups.get(ch.id) || [];
            const groupNames = groups
              .map(gid => {
                const g = this.allGroupsFlat.find(x => x.id === gid);
                return g?.name || '';
              })
              .filter(Boolean);
            const tagHtml = groupNames.length > 0
              ? `<div class="channel-tag-list">${groupNames.map(n => `<span class="channel-tag">${this.escapeHtml(n)}</span>`).join('')}</div>`
              : '';
            return `
              <div>
                <label class="checkbox-item">
                  <input type="checkbox" value="${ch.id}" ${channelIds.has(ch.id) ? 'checked' : ''}>
                  <span>${this.escapeHtml(ch.name)}</span>
                </label>
                ${tagHtml}
              </div>
            `;
          }).join('')}
        </div>
      </div>
      <div class="modal-actions">
        <button class="btn btn-secondary" id="cancelBtn">取消</button>
        <button class="btn btn-primary" id="saveBtn">保存</button>
      </div>
    `;

    this.showModal(content);

    document.getElementById('closeModalBtn').addEventListener('click', () => this.closeModal());
    document.getElementById('cancelBtn').addEventListener('click', () => this.closeModal());
    document.getElementById('saveBtn').addEventListener('click', async () => {
      const selectedIds = Array.from(document.querySelectorAll('#assignCheckboxGroup input[type="checkbox"]:checked'))
        .map(cb => cb.value);
      await this.saveChannelAssignments(groupId, group.channelIds || [], selectedIds);
    });
  }

  async saveChannelAssignments(groupId, oldIds, newIds) {
    try {
      const toAdd = newIds.filter(id => !oldIds.includes(id));
      const toRemove = oldIds.filter(id => !newIds.includes(id));

      for (const id of toAdd) {
        await fetch(`${CONFIG.API_BASE}/api/groups/${groupId}/channels/${id}`, { method: 'POST' });
      }
      for (const id of toRemove) {
        await fetch(`${CONFIG.API_BASE}/api/groups/${groupId}/channels/${id}`, { method: 'DELETE' });
      }

      this.closeModal();
      await this.loadAllData();
    } catch (err) {
      console.error('Failed to save channel assignments:', err);
      alert('保存失败，请重试');
    }
  }

  showDeleteGroupModal(groupId) {
    const group = this.allGroupsFlat.find(g => g.id === groupId);
    if (!group) {
      alert('分组不存在');
      return;
    }

    const hasChildren = this.groupsTreeContainsChildren(groupId);

    const content = `
      <div class="modal-header">
        <h3>删除分组</h3>
        <button class="modal-close" id="closeModalBtn">×</button>
      </div>
      <p style="margin-bottom:16px;color:rgba(255,255,255,0.8);">
        确定要删除分组 <strong>"${this.escapeHtml(group.name)}"</strong> 吗？
      </p>
      ${hasChildren ? `
        <div class="form-group">
          <label class="checkbox-item">
            <input type="checkbox" id="deleteChildrenCk">
            <span>同时删除所有子分组（如不勾选则子分组将提升为父级）</span>
          </label>
        </div>
      ` : ''}
      <div class="modal-actions">
        <button class="btn btn-secondary" id="cancelBtn">取消</button>
        <button class="btn btn-danger" id="confirmBtn">确认删除</button>
      </div>
    `;

    this.showModal(content);

    document.getElementById('closeModalBtn').addEventListener('click', () => this.closeModal());
    document.getElementById('cancelBtn').addEventListener('click', () => this.closeModal());
    document.getElementById('confirmBtn').addEventListener('click', async () => {
      const deleteChildren = document.getElementById('deleteChildrenCk')?.checked || false;
      await this.deleteGroup(groupId, deleteChildren);
    });
  }

  groupsTreeContainsChildren(groupId) {
    const group = this.allGroupsFlat.find(g => g.id === groupId);
    if (!group) return false;
    return this.allGroupsFlat.some(g => g.parentId === groupId);
  }

  async deleteGroup(groupId, deleteChildren) {
    try {
      const qs = deleteChildren ? '?deleteChildren=true' : '';
      await fetch(`${CONFIG.API_BASE}/api/groups/${groupId}${qs}`, { method: 'DELETE' });
      this.closeModal();
      await this.loadAllData();
    } catch (err) {
      console.error('Failed to delete group:', err);
      alert('删除失败，请重试');
    }
  }

  escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new DJPanel();
});
