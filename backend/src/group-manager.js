const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const crypto = require('crypto');

class GroupManager extends EventEmitter {
  constructor(config) {
    super();
    this.config = config;
    this.dataFile = path.resolve(config.groupDataFile || './groups.json');
    this.groups = [];
    this.channelGroupMap = new Map();
  }

  init() {
    this.load();
    if (this.groups.length === 0) {
      this.createDefaultGroups();
    }
    this.rebuildChannelGroupMap();
  }

  load() {
    try {
      if (fs.existsSync(this.dataFile)) {
        const data = JSON.parse(fs.readFileSync(this.dataFile, 'utf-8'));
        this.groups = data.groups || [];
      }
    } catch (err) {
      console.error('Failed to load groups data:', err);
      this.groups = [];
    }
  }

  save() {
    try {
      const dir = path.dirname(this.dataFile);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.dataFile, JSON.stringify({
        groups: this.groups
      }, null, 2), 'utf-8');
      this.emit('groupsChanged');
    } catch (err) {
      console.error('Failed to save groups data:', err);
    }
  }

  createDefaultGroups() {
    const defaultGroups = [
      {
        id: this.generateId(),
        name: '流行音乐',
        description: '流行金曲分类',
        parentId: null,
        order: 0,
        expanded: true,
        channelIds: ['pop']
      },
      {
        id: this.generateId(),
        name: '古典音乐',
        description: '古典音乐分类',
        parentId: null,
        order: 1,
        expanded: true,
        channelIds: ['classic']
      },
      {
        id: this.generateId(),
        name: '电子音乐',
        description: '电子音乐分类',
        parentId: null,
        order: 2,
        expanded: true,
        channelIds: ['electronic']
      }
    ];
    this.groups = defaultGroups;
    this.save();
  }

  rebuildChannelGroupMap() {
    this.channelGroupMap.clear();
    const traverse = (groups) => {
      for (const group of groups) {
        for (const channelId of group.channelIds || []) {
          if (!this.channelGroupMap.has(channelId)) {
            this.channelGroupMap.set(channelId, []);
          }
          this.channelGroupMap.get(channelId).push(group.id);
        }
        if (group.children && group.children.length > 0) {
          traverse(group.children);
        }
      }
    };
    traverse(this.groups);
  }

  generateId() {
    return 'grp_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  }

  getAllGroups() {
    return JSON.parse(JSON.stringify(this.groups));
  }

  getFlatGroups() {
    const result = [];
    const traverse = (groups, depth = 0) => {
      for (const group of groups) {
        result.push({
          id: group.id,
          name: group.name,
          description: group.description,
          parentId: group.parentId,
          order: group.order,
          expanded: group.expanded,
          channelIds: group.channelIds || [],
          depth
        });
        if (group.children && group.children.length > 0) {
          traverse(group.children, depth + 1);
        }
      }
    };
    traverse(this.groups);
    return result;
  }

  getGroup(groupId) {
    return this.findGroupById(groupId, this.groups);
  }

  findGroupById(id, groups) {
    for (const group of groups) {
      if (group.id === id) {
        return group;
      }
      if (group.children && group.children.length > 0) {
        const found = this.findGroupById(id, group.children);
        if (found) return found;
      }
    }
    return null;
  }

  findParentOfGroup(id, groups, parent = null) {
    for (const group of groups) {
      if (group.id === id) {
        return { parent, siblings: groups, group };
      }
      if (group.children && group.children.length > 0) {
        const found = this.findParentOfGroup(id, group.children, group);
        if (found) return found;
      }
    }
    return null;
  }

  createGroup(data) {
    const newGroup = {
      id: this.generateId(),
      name: data.name || '新分组',
      description: data.description || '',
      parentId: data.parentId || null,
      order: data.order ?? this.getNextOrder(data.parentId),
      expanded: data.expanded ?? true,
      channelIds: data.channelIds || [],
      children: []
    };

    if (newGroup.parentId) {
      const parent = this.findGroupById(newGroup.parentId, this.groups);
      if (parent) {
        if (!parent.children) parent.children = [];
        parent.children.push(newGroup);
      } else {
        newGroup.parentId = null;
        this.groups.push(newGroup);
      }
    } else {
      this.groups.push(newGroup);
    }

    this.save();
    this.rebuildChannelGroupMap();
    this.emit('groupCreated', newGroup);
    return this.getGroup(newGroup.id);
  }

  getNextOrder(parentId) {
    let siblings;
    if (parentId) {
      const parent = this.findGroupById(parentId, this.groups);
      siblings = parent?.children || [];
    } else {
      siblings = this.groups;
    }
    if (siblings.length === 0) return 0;
    return Math.max(...siblings.map(g => g.order ?? 0)) + 1;
  }

  updateGroup(groupId, data) {
    const group = this.findGroupById(groupId, this.groups);
    if (!group) {
      return null;
    }

    const oldParentId = group.parentId;
    const newParentId = data.parentId !== undefined ? data.parentId : oldParentId;

    if (oldParentId !== newParentId) {
      this.moveGroupInTree(groupId, oldParentId, newParentId);
      const movedGroup = this.findGroupById(groupId, this.groups);
      if (movedGroup) {
        if (data.name !== undefined) movedGroup.name = data.name;
        if (data.description !== undefined) movedGroup.description = data.description;
        if (data.order !== undefined) movedGroup.order = data.order;
        if (data.expanded !== undefined) movedGroup.expanded = data.expanded;
        if (data.channelIds !== undefined) movedGroup.channelIds = data.channelIds;
        this.save();
        this.rebuildChannelGroupMap();
        this.emit('groupUpdated', movedGroup);
        return this.getGroup(movedGroup.id);
      }
      return null;
    }

    if (data.name !== undefined) group.name = data.name;
    if (data.description !== undefined) group.description = data.description;
    if (data.order !== undefined) group.order = data.order;
    if (data.expanded !== undefined) group.expanded = data.expanded;
    if (data.channelIds !== undefined) group.channelIds = data.channelIds;

    this.save();
    this.rebuildChannelGroupMap();
    this.emit('groupUpdated', group);
    return this.getGroup(group.id);
  }

  moveGroupInTree(groupId, oldParentId, newParentId) {
    const info = this.findParentOfGroup(groupId, this.groups);
    if (!info) return;

    const { siblings, group } = info;
    const index = siblings.findIndex(g => g.id === groupId);
    if (index < 0) return;

    const [movedGroup] = siblings.splice(index, 1);
    movedGroup.parentId = newParentId;

    if (newParentId) {
      const newParent = this.findGroupById(newParentId, this.groups);
      if (newParent) {
        if (!newParent.children) newParent.children = [];
        movedGroup.order = newParent.children.length;
        newParent.children.push(movedGroup);
      } else {
        movedGroup.parentId = null;
        movedGroup.order = this.groups.length;
        this.groups.push(movedGroup);
      }
    } else {
      movedGroup.order = this.groups.length;
      this.groups.push(movedGroup);
    }
  }

  deleteGroup(groupId, deleteChildren = false) {
    const info = this.findParentOfGroup(groupId, this.groups);
    if (!info) return false;

    const { siblings, group } = info;
    const index = siblings.findIndex(g => g.id === groupId);
    if (index < 0) return false;

    const orphanedChildren = group.children || [];

    if (deleteChildren) {
      siblings.splice(index, 1);
    } else {
      const [removedGroup] = siblings.splice(index, 1);
      const parentSiblings = removedGroup.parentId
        ? (this.findGroupById(removedGroup.parentId, this.groups)?.children || this.groups)
        : this.groups;
      for (const child of orphanedChildren) {
        child.parentId = removedGroup.parentId;
        child.order = parentSiblings.length;
        parentSiblings.push(child);
      }
    }

    this.save();
    this.rebuildChannelGroupMap();
    this.emit('groupDeleted', groupId);
    return true;
  }

  getGroupsForChannel(channelId) {
    return this.channelGroupMap.get(channelId) || [];
  }

  addChannelToGroup(channelId, groupId) {
    const group = this.findGroupById(groupId, this.groups);
    if (!group) return false;

    if (!group.channelIds) group.channelIds = [];
    if (!group.channelIds.includes(channelId)) {
      group.channelIds.push(channelId);
      this.save();
      this.rebuildChannelGroupMap();
      this.emit('channelAddedToGroup', { channelId, groupId });
    }
    return true;
  }

  removeChannelFromGroup(channelId, groupId) {
    const group = this.findGroupById(groupId, this.groups);
    if (!group || !group.channelIds) return false;

    const index = group.channelIds.indexOf(channelId);
    if (index >= 0) {
      group.channelIds.splice(index, 1);
      this.save();
      this.rebuildChannelGroupMap();
      this.emit('channelRemovedFromGroup', { channelId, groupId });
    }
    return true;
  }

  moveChannelToGroups(channelId, groupIds) {
    const allGroups = this.getFlatGroups();
    for (const group of allGroups) {
      const idx = group.channelIds.indexOf(channelId);
      if (idx >= 0 && !groupIds.includes(group.id)) {
        group.channelIds.splice(idx, 1);
      } else if (idx < 0 && groupIds.includes(group.id)) {
        if (!group.channelIds) group.channelIds = [];
        group.channelIds.push(channelId);
      }
    }
    this.save();
    this.rebuildChannelGroupMap();
    this.emit('channelGroupsChanged', { channelId, groupIds });
    return true;
  }

  setGroupExpanded(groupId, expanded) {
    const group = this.findGroupById(groupId, this.groups);
    if (!group) return false;
    group.expanded = expanded;
    this.save();
    this.emit('groupExpandedChanged', { groupId, expanded });
    return true;
  }

  reorderGroup(groupId, newOrder, parentId) {
    const targetParent = parentId !== undefined
      ? (parentId ? this.findGroupById(parentId, this.groups) : null)
      : null;

    const siblings = targetParent !== null
      ? (targetParent?.children || [])
      : (parentId === null ? this.groups : null);

    if (!siblings) return false;

    const info = this.findParentOfGroup(groupId, this.groups);
    if (!info) return false;

    const { siblings: currentSiblings, group } = info;
    const currentIndex = currentSiblings.findIndex(g => g.id === groupId);
    if (currentIndex < 0) return false;

    const [moved] = currentSiblings.splice(currentIndex, 1);

    if (currentSiblings !== siblings) {
      moved.parentId = parentId || null;
    }

    const insertIndex = Math.max(0, Math.min(newOrder, siblings.length));
    siblings.splice(insertIndex, 0, moved);

    siblings.forEach((g, i) => { g.order = i; });
    if (currentSiblings !== siblings) {
      currentSiblings.forEach((g, i) => { g.order = i; });
    }

    this.save();
    this.emit('groupReordered', { groupId, newOrder, parentId });
    return true;
  }

  getTreeWithChannels(channels) {
    const channelMap = new Map(channels.map(ch => [ch.id, ch]));
    const unassignedChannels = new Set(channels.map(ch => ch.id));

    const buildTree = (groups) => {
      return groups.map(group => {
        const groupChannels = (group.channelIds || [])
          .filter(id => channelMap.has(id))
          .map(id => {
            unassignedChannels.delete(id);
            return channelMap.get(id);
          });

        return {
          id: group.id,
          name: group.name,
          description: group.description,
          parentId: group.parentId,
          order: group.order,
          expanded: group.expanded,
          channels: groupChannels,
          children: group.children ? buildTree(group.children) : []
        };
      });
    };

    const tree = buildTree(this.groups);

    if (unassignedChannels.size > 0) {
      const unassignedGroup = {
        id: 'unassigned',
        name: '未分组',
        description: '未归类的频道',
        parentId: null,
        order: 999,
        expanded: true,
        channels: Array.from(unassignedChannels).map(id => channelMap.get(id)),
        children: []
      };
      tree.push(unassignedGroup);
    }

    return tree.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }
}

module.exports = GroupManager;
