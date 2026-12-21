import React, { useEffect, useState } from 'react';
import {
  Archive,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
} from 'lucide-react';
import { storageService } from '../services/storage/StorageService';
import type { NavView, Space } from '../types/scripty';
import { renderSpaceIcon, SPACE_COLORS, SPACE_ICONS } from '../utils/spaceIcons';
import { useAppVersion } from '../utils/appVersion';
import { ScriptyLogo } from './ScriptyLogo';

interface SidebarProps {
  activeView: NavView;
  activeSpaceId: string | null;
  spaces: Space[];
  scriptCounts: Record<string, number>;
  archivedCount: number;
  writerDimmed?: boolean;
  onSelectDashboard: () => void;
  onSelectSpace: (spaceId: string) => void;
  onCreateSpace: (name: string, icon: string, color: string) => void;
  onSelectArchive: () => void;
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
        className="w-[43px] h-[43px] sq-avatar object-cover shrink-0 ring-1 ring-black/10 shadow-2xs"
      />
    );
  }

  return (
    <span className="w-[43px] h-[43px] sq-avatar bg-[#FFF9F2] ring-1 ring-[#800020]/[0.12] shrink-0 flex items-center justify-center shadow-2xs">
      {renderSpaceIcon(space.icon, 'w-5 h-5 shrink-0', space.color)}
    </span>
  );
};

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  activeSpaceId,
  spaces,
  scriptCounts,
  archivedCount,
  writerDimmed = false,
  onSelectDashboard,
  onSelectSpace,
  onCreateSpace,
  onSelectArchive,
  onSelectSettings,
}) => {
  const appVersion = useAppVersion();
  const [collapsed, setCollapsed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newIcon, setNewIcon] = useState('Film');
  const [newColor, setNewColor] = useState('#800020');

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
        collapsed ? 'w-[84px]' : 'w-68'
      } shrink-0 h-full apple-sidebar-glass border-r border-[#800020]/[0.1] flex flex-col select-none transition-all duration-300 ${
        writerDimmed
          ? 'writer-mode-sidebar opacity-20 hover:opacity-75 focus-within:opacity-85'
          : ''
      }`}
    >
      {/* Brand + Collapse Toggle (Logo prominent, compact text) */}
      <div
        className={`pt-5 pb-3 flex items-center ${
          collapsed ? 'justify-center px-2 flex-col gap-3' : 'justify-between px-4'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0" title="Scripty — Local Script Studio">
          <ScriptyLogo className={collapsed ? 'w-10 h-10' : 'w-11 h-11'} />
          {!collapsed && (
            <div className="truncate">
              <div className="text-[16px] font-bold tracking-tight text-[#1D1D1F] leading-tight">
                Scripty
              </div>
              <div className="text-[13px] text-[#86868B] leading-tight">Local Studio</div>
            </div>
          )}
        </div>

        <button
          onClick={() => setCollapsed((c) => !c)}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="p-1.5 sq-xs text-[#6E6E73] hover:text-[#800020] hover:bg-[#800020]/[0.07] transition-colors shrink-0"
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
          } py-3 sq-sm text-[15px] font-medium transition-all ${
            activeView === 'dashboard'
              ? 'bg-white text-[#800020] shadow-sm ring-1 ring-[#800020]/[0.12]'
              : 'text-[#3A3A3C] hover:bg-[#800020]/[0.055]'
          }`}
        >
          <LayoutDashboard
            className={`w-[21px] h-[21px] shrink-0 ${
              activeView === 'dashboard' ? 'text-[#800020]' : 'text-[#6E6E73]'
            }`}
          />
          {!collapsed && <span>Dashboard</span>}
        </button>
      </div>

      {/* Middle: Spaces */}
      <div className="px-3 pt-6 flex-1 overflow-y-auto">
        {!collapsed && (
          <div className="px-2.5 pb-2 flex items-center justify-between">
            <span className="text-[13px] font-semibold uppercase tracking-wider text-[#86868B]">
              Spaces
            </span>
            <button
              onClick={() => setCreating((v) => !v)}
              title="New Space"
              className="p-1 sq-xs text-[#6E6E73] hover:text-[#800020] hover:bg-[#800020]/[0.07] transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        )}

        {creating && !collapsed && (
          <form
            onSubmit={handleSubmit}
            className="mb-3 p-3 sq-lg bg-white border border-[#800020]/[0.1] shadow-sm space-y-2.5 animate-fade-up"
          >
            <input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Space name..."
              className="w-full px-3 py-2 text-[14px] sq-sm bg-[#F3E6D5]/60 border border-transparent focus:border-[#D45060]/55 focus:bg-white outline-none"
            />
            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-1">
                {SPACE_ICONS.map(({ id, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setNewIcon(id)}
                    className={`p-1.5 sq-xs ${
                      newIcon === id ? 'text-[#800020]' : 'text-[#6E6E73]'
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
                    className={`w-4 h-4 sq-xs transition-transform ${
                      newColor === c ? 'scale-125 ring-2 ring-offset-1 ring-[#800020]/30' : ''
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
                className="px-2.5 py-1 text-[14px] sq-xs text-[#6E6E73] hover:text-[#1D1D1F]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3.5 py-1 text-[14px] font-medium sq-sm bg-[#800020] text-white hover:bg-[#D45060] transition-colors"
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
                  collapsed ? 'justify-center px-2 py-2' : 'justify-between px-2.5 py-2'
                } sq-sm text-[15px] font-medium transition-all ${
                  isSelected
                    ? 'bg-white text-[#800020] shadow-sm ring-1 ring-[#800020]/[0.12]'
                    : 'text-[#3A3A3C] hover:bg-[#800020]/[0.055]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <SpaceAvatar space={space} />
                  {!collapsed && <span className="truncate">{space.name}</span>}
                </div>
                {!collapsed && (
                  <span className="text-[14px] text-[#86868B] font-normal tabular-nums ml-2">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom: Archive + Settings + Dynamic App Version */}
      <div className="p-3 border-t border-[#800020]/[0.09] space-y-1">
        <button
          onClick={onSelectArchive}
          title={archivedCount > 0 ? `Archive (${archivedCount})` : 'Archive'}
          className={`w-full relative flex items-center ${
            collapsed ? 'justify-center px-2' : 'justify-between px-3.5'
          } py-2.5 sq-sm text-[15px] font-medium transition-all ${
            activeView === 'archive'
              ? 'bg-white text-[#800020] shadow-sm ring-1 ring-[#800020]/[0.12]'
              : 'text-[#3A3A3C] hover:bg-[#800020]/[0.055]'
          }`}
        >
          <span className="flex items-center gap-3.5 min-w-0">
            <Archive
              className={`w-[21px] h-[21px] shrink-0 ${
                activeView === 'archive' ? 'text-[#800020]' : 'text-[#6E6E73]'
              }`}
            />
            {!collapsed && <span>Archive</span>}
          </span>
          {!collapsed && archivedCount > 0 && (
            <span className="px-2 py-0.5 sq-xs bg-[#D45060]/15 text-[14px] text-[#800020] font-semibold tabular-nums">
              {archivedCount}
            </span>
          )}
          {collapsed && archivedCount > 0 && (
            <span className="absolute top-2 right-3 w-2 h-2 rounded-full bg-[#D45060]" />
          )}
        </button>

        <button
          onClick={onSelectSettings}
          title={`Settings · v${appVersion}`}
          className={`w-full flex items-center ${
            collapsed ? 'justify-center px-2' : 'gap-3.5 px-3.5'
          } py-2.5 sq-sm text-[15px] font-medium transition-all ${
            activeView === 'settings'
              ? 'bg-white text-[#800020] shadow-sm ring-1 ring-[#800020]/[0.12]'
              : 'text-[#3A3A3C] hover:bg-[#800020]/[0.055]'
          }`}
        >
          <Settings
            className={`w-[21px] h-[21px] shrink-0 ${
              activeView === 'settings' ? 'text-[#800020]' : 'text-[#6E6E73]'
            }`}
          />
          {!collapsed && (
            <>
              <span>Settings</span>
              <span className="ml-auto text-[14px] text-[#86868B] font-normal tabular-nums">
                v{appVersion}
              </span>
            </>
          )}
        </button>
      </div>
    </aside>
  );
};
