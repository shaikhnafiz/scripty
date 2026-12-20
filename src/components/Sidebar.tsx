import React, { useEffect, useState } from 'react';
import {
  FolderPlus,
  HardDrive,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
} from 'lucide-react';
import { storageService } from '../services/storage/StorageService';
import type { NavView, Space } from '../types/scripty';
import { renderSpaceIcon, SPACE_COLORS, SPACE_ICONS } from '../utils/spaceIcons';
import { ScriptyLogo } from './ScriptyLogo';

interface SidebarProps {
  activeView: NavView;
  activeSpaceId: string | null;
  spaces: Space[];
  scriptCounts: Record<string, number>;
  mainFolderName?: string;
  backupFolderName?: string;
  onSelectDashboard: () => void;
  onSelectSpace: (spaceId: string) => void;
  onCreateSpace: (name: string, icon: string, color: string) => void;
  onSelectSettings: () => void;
}

const SpaceAvatar: React.FC<{ space: Space }> = ({ space }) => {
  const [dpUrl, setDpUrl] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    if (!space.dpMediaId) {
      return () => {
        mounted = false;
      };
    }
    storageService.getMediaUrl(space.dpMediaId).then((url) => {
      if (mounted) setDpUrl(url);
    });
    return () => {
      mounted = false;
    };
  }, [space.dpMediaId]);

  if (space.dpMediaId && dpUrl) {
    return (
      <img
        src={dpUrl}
        alt={space.name}
        className="w-6 h-6 rounded-full object-cover shrink-0 border border-black/10"
      />
    );
  }

  return renderSpaceIcon(space.icon, 'w-5 h-5 shrink-0', space.color);
};

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  activeSpaceId,
  spaces,
  scriptCounts,
  mainFolderName,
  backupFolderName,
  onSelectDashboard,
  onSelectSpace,
  onCreateSpace,
  onSelectSettings,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newIcon, setNewIcon] = useState('Film');
  const [newColor, setNewColor] = useState('#007AFF');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreateSpace(trimmed, newIcon, newColor);
    setNewName('');
    setCreating(false);
  };

  return (
    <aside
      className={`${
        collapsed ? 'w-20' : 'w-68'
      } shrink-0 h-full apple-sidebar-glass border-r border-black/[0.08] flex flex-col select-none transition-all duration-200`}
    >
      {/* Brand + Collapse Toggle */}
      <div
        className={`pt-5 pb-3 flex items-center ${
          collapsed ? 'justify-center px-2 flex-col gap-3' : 'justify-between px-5'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0" title="Scripty — Local Script Studio">
          <ScriptyLogo className={collapsed ? 'w-8 h-8' : 'w-9 h-9'} />
          {!collapsed && (
            <div className="truncate">
              <div className="text-[18px] font-bold tracking-tight text-[#1D1D1F] leading-tight">
                Scripty
              </div>
              <div className="text-[12px] text-[#6E6E73] leading-tight">Local Script Studio</div>
            </div>
          )}
        </div>

        <button
          onClick={() => setCollapsed((c) => !c)}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="p-1.5 rounded-lg text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/[0.05] transition-colors shrink-0"
        >
          {collapsed ? (
            <PanelLeftOpen className="w-5 h-5" />
          ) : (
            <PanelLeftClose className="w-5 h-5" />
          )}
        </button>
      </div>

      {/* Top: Dashboard */}
      <div className="px-3 pt-2">
        <button
          onClick={onSelectDashboard}
          title="Dashboard"
          className={`w-full flex items-center ${
            collapsed ? 'justify-center px-2' : 'gap-3 px-3.5'
          } py-2.5 rounded-2xl text-[15px] font-medium transition-all ${
            activeView === 'dashboard'
              ? 'bg-white text-[#1D1D1F] shadow-sm ring-1 ring-black/[0.06]'
              : 'text-[#3A3A3C] hover:bg-black/[0.045]'
          }`}
        >
          <LayoutDashboard
            className={`w-5 h-5 shrink-0 ${
              activeView === 'dashboard' ? 'text-[#007AFF]' : 'text-[#6E6E73]'
            }`}
          />
          {!collapsed && <span>Dashboard</span>}
        </button>
      </div>

      {/* Middle: Spaces */}
      <div className="px-3 pt-6 flex-1 overflow-y-auto">
        {!collapsed && (
          <div className="px-2.5 pb-2 flex items-center justify-between">
            <span className="text-[12px] font-semibold uppercase tracking-wider text-[#86868B]">
              Spaces
            </span>
            <button
              onClick={() => setCreating((v) => !v)}
              title="New Space"
              className="p-1 rounded-lg text-[#6E6E73] hover:text-[#007AFF] hover:bg-black/[0.05] transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        )}

        {creating && !collapsed && (
          <form
            onSubmit={handleSubmit}
            className="mb-3 p-3 rounded-2xl bg-white/95 border border-black/[0.08] shadow-sm space-y-2.5 animate-fade-up"
          >
            <input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Space name..."
              className="w-full px-3 py-2 text-[14px] rounded-xl bg-[#F5F5F7] border border-transparent focus:border-[#007AFF]/40 focus:bg-white outline-none"
            />
            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-1">
                {SPACE_ICONS.map(({ id, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setNewIcon(id)}
                    className={`p-1.5 rounded-lg ${
                      newIcon === id ? 'text-[#007AFF]' : 'text-[#6E6E73]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                {SPACE_COLORS.slice(0, 4).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setNewColor(c)}
                    className={`w-4 h-4 rounded-full transition-transform ${
                      newColor === c ? 'scale-125 ring-2 ring-offset-1 ring-black/20' : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="px-2.5 py-1 text-[12.5px] text-[#6E6E73] hover:text-[#1D1D1F]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3 py-1 text-[12.5px] font-medium rounded-xl bg-[#007AFF] text-white hover:bg-[#0066D6]"
              >
                Create
              </button>
            </div>
          </form>
        )}

        <div className="space-y-1.5">
          {spaces.map((space) => {
            const isSelected =
              (activeView === 'space' || activeView === 'editor') && activeSpaceId === space.id;
            const count = scriptCounts[space.id] || 0;
            return (
              <button
                key={space.id}
                onClick={() => onSelectSpace(space.id)}
                title={`${space.name} (${count})`}
                className={`w-full flex items-center ${
                  collapsed ? 'justify-center px-2' : 'justify-between px-3.5'
                } py-2.5 rounded-2xl text-[15px] font-medium transition-all ${
                  isSelected
                    ? 'bg-white text-[#1D1D1F] shadow-sm ring-1 ring-black/[0.06]'
                    : 'text-[#3A3A3C] hover:bg-black/[0.045]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <SpaceAvatar space={space} />
                  {!collapsed && <span className="truncate">{space.name}</span>}
                </div>
                {!collapsed && (
                  <span className="text-[13px] text-[#86868B] font-normal tabular-nums ml-2">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <button
          onClick={() => {
            if (collapsed) setCollapsed(false);
            setCreating(true);
          }}
          title="New Space"
          className={`mt-2.5 w-full flex items-center ${
            collapsed ? 'justify-center px-2' : 'gap-3 px-3.5'
          } py-2.5 rounded-2xl text-[14px] text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/[0.045] transition-colors`}
        >
          <FolderPlus className="w-5 h-5 shrink-0" />
          {!collapsed && <span>New Space</span>}
        </button>
      </div>

      {/* Bottom: Settings */}
      <div className="p-3 border-t border-black/[0.06] space-y-2">
        <button
          onClick={onSelectSettings}
          title="Settings"
          className={`w-full flex items-center ${
            collapsed ? 'justify-center px-2' : 'gap-3 px-3.5'
          } py-2.5 rounded-2xl text-[15px] font-medium transition-all ${
            activeView === 'settings'
              ? 'bg-white text-[#1D1D1F] shadow-sm ring-1 ring-black/[0.06]'
              : 'text-[#3A3A3C] hover:bg-black/[0.045]'
          }`}
        >
          <Settings
            className={`w-5 h-5 shrink-0 ${
              activeView === 'settings' ? 'text-[#007AFF]' : 'text-[#6E6E73]'
            }`}
          />
          {!collapsed && <span>Settings</span>}
        </button>

        <div
          title={
            mainFolderName
              ? `Folder: ${mainFolderName}${backupFolderName ? ` · Mirror: ${backupFolderName}` : ''}`
              : 'Local IndexedDB · Auto-saved locally'
          }
          className={`py-2 rounded-2xl text-[12px] text-[#6E6E73] flex items-center ${
            collapsed ? 'justify-center px-2' : 'gap-2.5 px-3.5'
          }`}
        >
          <HardDrive className="w-4 h-4 shrink-0 text-[#34C759]" />
          {!collapsed && (
            <div className="truncate">
              <div className="font-medium text-[#3A3A3C] truncate">
                {mainFolderName ? `Folder: ${mainFolderName}` : 'Local IndexedDB'}
              </div>
              <div className="text-[11px] text-[#86868B] truncate">
                {backupFolderName ? `Mirror: ${backupFolderName}` : 'Auto-saved locally'}
              </div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
