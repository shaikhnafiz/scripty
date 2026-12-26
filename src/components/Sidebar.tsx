import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Archive,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  LayoutDashboard,
  MoreVertical,
  Pencil,
  Pipette,
  Plus,
  Search,
  Settings,
  Smile,
  Trash2,
  X,
} from 'lucide-react';
import { storageService } from '../services/storage/StorageService';
import type { CreateSpacePayload, NavView, Space } from '../types/scripty';
import { useAppVersion } from '../utils/appVersion';
import type { AnchorRect } from '../utils/popoverPosition';
import { Tooltip } from './Tooltip';
import {
  prepareSquareAvatarImage,
  renderSpaceIcon,
  SPACE_COLORS,
  SPACE_ICONS,
} from '../utils/spaceIcons';
import { AppleColorPickerPanel } from './AppleColorPickerPopover';
import { AppleSelect } from './AppleDropdown';
import { ScriptyLogo } from './ScriptyLogo';
import { SpaceAvatar } from './SpaceAvatar';

const SPACE_PICKER_SWATCHES = [
  '#800020',
  '#D45060',
  '#4A1C2A',
  '#B57B2E',
  '#2B579A',
  '#5856D6',
  '#248A3D',
  '#12A89D',
];

export type SpaceDeleteDisposition =
  | { action: 'move'; targetSpaceId: string }
  | { action: 'archive' };

interface SidebarProps {
  activeView: NavView;
  activeSpaceId: string | null;
  spaces: Space[];
  scriptCounts: Record<string, number>;
  archivedCount: number;
  writerDimmed?: boolean;
  backupAttention?: boolean;
  updateAvailable?: boolean;
  updateVersion?: string;
  onSelectDashboard: () => void;
  onSelectSpace: (spaceId: string) => void;
  onCreateSpace: (payload: CreateSpacePayload) => void;
  onEditSpace: (spaceId: string, payload: CreateSpacePayload) => void;
  onDeleteSpace: (spaceId: string, disposition: SpaceDeleteDisposition) => void;
  onSelectArchive: () => void;
  onSelectSettings: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  activeSpaceId,
  spaces,
  scriptCounts,
  archivedCount,
  writerDimmed = false,
  backupAttention = false,
  updateAvailable = false,
  updateVersion,
  onSelectDashboard,
  onSelectSpace,
  onCreateSpace,
  onEditSpace,
  onDeleteSpace,
  onSelectArchive,
  onSelectSettings,
}) => {
  const appVersion = useAppVersion();
  const [collapsed, setCollapsed] = useState(false);

  // Create / Edit Space Portal State
  const [editorModal, setEditorModal] = useState<{
    mode: 'create' | 'edit';
    spaceId?: string;
    anchor: AnchorRect;
  } | null>(null);
  const [newName, setNewName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [iconType, setIconType] = useState<'lucide' | 'image'>('lucide');
  const [newIcon, setNewIcon] = useState('Film');
  const [iconSearch, setIconSearch] = useState('');
  const [newColor, setNewColor] = useState('#800020');
  const [accentPickerOpen, setAccentPickerOpen] = useState(false);
  const [uploadedDataUrl, setUploadedDataUrl] = useState<string | null>(null);
  const [uploadedBlob, setUploadedBlob] = useState<Blob | null>(null);
  const [uploadingImg, setUploadingImg] = useState(false);

  // Per-space overflow menu + Safe Delete dialog state
  const [spaceMenu, setSpaceMenu] = useState<{
    space: Space;
    anchor: AnchorRect;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Space | null>(null);
  const [deleteAction, setDeleteAction] = useState<'move' | 'archive'>('move');
  const [moveTargetSpaceId, setMoveTargetSpaceId] = useState<string>('');

  const addSpaceBtnRef = useRef<HTMLButtonElement>(null);
  const creatorPortalRef = useRef<HTMLDivElement>(null);
  const spaceMenuPortalRef = useRef<HTMLDivElement>(null);
  const avatarFileInputRef = useRef<HTMLInputElement>(null);

  const filteredIcons = useMemo(() => {
    const q = iconSearch.trim().toLowerCase();
    if (!q) return SPACE_ICONS;
    return SPACE_ICONS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q)
    );
  }, [iconSearch]);

  const openCreatorPopover = () => {
    if (editorModal?.mode === 'create') {
      setEditorModal(null);
      return;
    }
    setSpaceMenu(null);
    const rect = addSpaceBtnRef.current?.getBoundingClientRect();
    const anchor: AnchorRect = rect
      ? { top: rect.top, left: rect.left, bottom: rect.bottom, right: rect.right }
      : { top: 140, left: 260, bottom: 168, right: 272 };

    setNewName('');
    setNameError(null);
    setIconType('lucide');
    setNewIcon('Film');
    setIconSearch('');
    setNewColor('#800020');
    setAccentPickerOpen(false);
    setUploadedDataUrl(null);
    setUploadedBlob(null);
    setUploadingImg(false);
    setEditorModal({ mode: 'create', anchor });
  };

  const openEditSpacePopover = async (space: Space, anchor: AnchorRect) => {
    setSpaceMenu(null);
    setNewName(space.name);
    setNameError(null);
    const isImg =
      space.iconType === 'image' || Boolean(space.dpMediaId) || Boolean(space.imageDataUrl);
    setIconType(isImg ? 'image' : 'lucide');
    setNewIcon(space.iconName || space.icon || 'Film');
    setIconSearch('');
    setNewColor(space.color || '#800020');
    setAccentPickerOpen(false);
    setUploadedBlob(null);

    let resolvedPreview = space.imageDataUrl || null;
    if (space.dpMediaId) {
      const url = await storageService.getMediaUrl(space.dpMediaId);
      if (url) resolvedPreview = url;
    }
    setUploadedDataUrl(resolvedPreview);
    setUploadingImg(false);
    setEditorModal({ mode: 'edit', spaceId: space.id, anchor });
  };

  const openDeleteSpaceModal = (space: Space) => {
    setSpaceMenu(null);
    const otherSpaces = spaces.filter((sp) => sp.id !== space.id);
    if (otherSpaces.length > 0) {
      setDeleteAction('move');
      setMoveTargetSpaceId(otherSpaces[0].id);
    } else {
      setDeleteAction('archive');
      setMoveTargetSpaceId('');
    }
    setDeleteTarget(space);
  };

  useEffect(() => {
    if (!editorModal && !spaceMenu && !deleteTarget) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (editorModal) {
        if (
          (target && creatorPortalRef.current?.contains(target)) ||
          (target && addSpaceBtnRef.current?.contains(target))
        ) {
          return;
        }
        setEditorModal(null);
        setAccentPickerOpen(false);
      }
      if (spaceMenu) {
        if (target && spaceMenuPortalRef.current?.contains(target)) {
          return;
        }
        setSpaceMenu(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (deleteTarget) setDeleteTarget(null);
        else if (spaceMenu) setSpaceMenu(null);
        else if (accentPickerOpen) setAccentPickerOpen(false);
        else if (editorModal) setEditorModal(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [editorModal, accentPickerOpen, spaceMenu, deleteTarget]);

  const handleAvatarFileSelect = async (file: File) => {
    setUploadingImg(true);
    setNameError(null);
    try {
      const { blob, dataUrl } = await prepareSquareAvatarImage(file, 256);
      setUploadedBlob(blob);
      setUploadedDataUrl(dataUrl);
      setIconType('image');
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setNameError('Please enter a Space name');
      return;
    }
    const payload: CreateSpacePayload = {
      name: trimmed,
      iconType: iconType === 'image' && uploadedDataUrl ? 'image' : 'lucide',
      iconName: newIcon,
      color: newColor,
      imageBlob: iconType === 'image' && uploadedBlob ? uploadedBlob : undefined,
      imageDataUrl: iconType === 'image' && uploadedDataUrl ? uploadedDataUrl : undefined,
    };

    if (editorModal?.mode === 'edit' && editorModal.spaceId) {
      onEditSpace(editorModal.spaceId, payload);
    } else {
      onCreateSpace(payload);
    }
    setEditorModal(null);
    setAccentPickerOpen(false);
  };

  const popoverCoords = useMemo(() => {
    if (!editorModal || typeof window === 'undefined') return null;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const panelWidth = Math.min(368, vw - 24);
    const sideBySide = accentPickerOpen && vw >= 720;
    const combinedWidth = sideBySide ? panelWidth + 12 + 296 : panelWidth;
    const estHeight = 540;
    const left = Math.max(
      12,
      Math.min(vw - combinedWidth - 14, editorModal.anchor.right + 14)
    );
    const top = Math.max(
      14,
      Math.min(vh - estHeight - 14, editorModal.anchor.top - 12)
    );
    return { top, left, width: panelWidth, maxHeight: vh - top - 16 };
  }, [editorModal, accentPickerOpen]);

  const otherSpacesForDelete = useMemo(
    () => (deleteTarget ? spaces.filter((sp) => sp.id !== deleteTarget.id) : []),
    [deleteTarget, spaces]
  );

  return (
    <aside
      className={`group/sidebar relative z-30 ${
        collapsed ? 'w-[84px]' : 'w-68'
      } shrink-0 h-full apple-sidebar-glass border-r border-[var(--sc-border)] flex flex-col select-none transition-all duration-300 ${
        writerDimmed
          ? 'writer-mode-sidebar opacity-20 hover:opacity-75 focus-within:opacity-85'
          : ''
      }`}
    >
      {/* Modern Edge-Rail Collapse / Expand Control */}
      <Tooltip content={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} side="right">
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className={`absolute top-6 -right-3.5 z-40 w-7 h-7 sq-sm bg-[var(--sc-bg)] hover:bg-[var(--sc-surface)] border border-[var(--sc-border-neutral)] hover:border-[var(--sc-accent-soft)] shadow-sm text-[var(--sc-muted)] hover:text-[var(--sc-accent)] flex items-center justify-center transition-all duration-200 ${
            collapsed
              ? 'opacity-100 pointer-events-auto'
              : 'opacity-0 pointer-events-none group-hover/sidebar:opacity-100 group-hover/sidebar:pointer-events-auto focus-visible:opacity-100 focus-visible:pointer-events-auto'
          }`}
        >
          {collapsed ? (
            <ChevronRight className="w-4 h-4" strokeWidth={2.1} />
          ) : (
            <ChevronLeft className="w-4 h-4" strokeWidth={2.1} />
          )}
        </button>
      </Tooltip>

      {/* Brand Header */}
      <div
        className={`pt-5 pb-3 flex items-center window-drag-region ${
          collapsed ? 'justify-center px-2' : 'px-4'
        }`}
      >
        <div className="window-no-drag">
          <Tooltip content="Scripty — Local Script Studio" side="right">
            <div className="flex items-center gap-2.5 min-w-0">
              <ScriptyLogo className={collapsed ? 'w-10 h-10' : 'w-11 h-11'} />
              {!collapsed && (
                <div className="truncate">
                  <div className="text-[16px] font-bold tracking-tight text-[var(--sc-text)] leading-tight">
                    Scripty
                  </div>
                  <div className="text-[13px] text-[var(--sc-muted-soft)] leading-tight">Local Studio</div>
                </div>
              )}
            </div>
          </Tooltip>
        </div>
      </div>

      {/* Top: Dashboard */}
      <div className="px-3 pt-2">
        <Tooltip content="Dashboard" side="right" disabled={!collapsed}>
          <button
            onClick={onSelectDashboard}
            className={`w-full flex items-center ${
              collapsed ? 'justify-center px-2 py-2' : 'justify-between px-2.5 py-2'
            } sq-sm text-[15px] font-medium transition-all ${
              activeView === 'dashboard'
                ? 'bg-[var(--sc-surface)] text-[var(--sc-accent)] shadow-sm ring-1 ring-[var(--sc-border)]'
                : 'text-[var(--sc-text-secondary)] hover:bg-[var(--sc-accent-tint)]'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-[43px] h-[43px] shrink-0 flex items-center justify-center">
                <LayoutDashboard
                  strokeWidth={1.75}
                  className={`w-[34px] h-[34px] shrink-0 ${
                    activeView === 'dashboard' ? 'text-[var(--sc-accent)]' : 'text-[var(--sc-muted)]'
                  }`}
                />
              </span>
              {!collapsed && <span className="truncate">Dashboard</span>}
            </div>
          </button>
        </Tooltip>
      </div>

      {/* Middle: Spaces */}
      <div className="px-3 pt-6 flex-1 overflow-y-auto">
        <div
          className={`pb-2 flex items-center ${
            collapsed ? 'justify-center px-1' : 'justify-between pl-2.5 pr-1'
          }`}
        >
          {!collapsed && (
            <span className="text-[13px] font-semibold uppercase tracking-wider text-[var(--sc-muted-soft)]">
              Spaces
            </span>
          )}
          <Tooltip content="New Space" side={collapsed ? 'right' : 'top'}>
            <button
              ref={addSpaceBtnRef}
              type="button"
              onClick={openCreatorPopover}
              aria-label="Create new space"
              aria-expanded={editorModal?.mode === 'create'}
              className={`w-8 h-8 sq-xs flex items-center justify-center transition-colors ${
                editorModal?.mode === 'create'
                  ? 'text-[var(--sc-accent)] bg-[var(--sc-accent-tint)]'
                  : 'text-[var(--sc-muted)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-accent-tint)]'
              }`}
            >
              <Plus className="w-[19px] h-[19px]" strokeWidth={2.1} />
            </button>
          </Tooltip>
        </div>

        <div className="space-y-1.5">
          {spaces.map((space) => {
            const isSelected =
              (activeView === 'space' || activeView === 'editor') && activeSpaceId === space.id;
            const count = scriptCounts[space.id] || 0;
            const isMenuOpenForThis = spaceMenu?.space.id === space.id;
            return (
              <div key={space.id} className="group/space relative flex items-center">
                <Tooltip content={`${space.name} (${count})`} side="right" disabled={!collapsed}>
                  <button
                    onClick={() => onSelectSpace(space.id)}
                    className={`w-full flex items-center ${
                      collapsed ? 'justify-center px-2 py-2' : 'justify-between px-2.5 py-2'
                    } sq-sm text-[15px] font-medium transition-all ${
                      isSelected
                        ? 'bg-[var(--sc-surface)] text-[var(--sc-accent)] shadow-sm ring-1 ring-[var(--sc-border)]'
                        : 'text-[var(--sc-text-secondary)] hover:bg-[var(--sc-accent-tint)]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <SpaceAvatar space={space} />
                      {!collapsed && <span className="truncate">{space.name}</span>}
                    </div>
                    {!collapsed && (
                      <span
                        className={`text-[14px] text-[var(--sc-muted-soft)] font-normal tabular-nums ml-2 w-6 text-center transition-opacity ${
                          isMenuOpenForThis ? 'opacity-0' : 'group-hover/space:opacity-0 group-focus-within/space:opacity-0'
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                </Tooltip>

                {!collapsed && (
                  <Tooltip content={`${space.name} options`} side="right">
                    <button
                      type="button"
                      aria-label={`${space.name} options`}
                      aria-expanded={isMenuOpenForThis}
                      onClick={(e) => {
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      setSpaceMenu((cur) =>
                        cur?.space.id === space.id
                          ? null
                          : {
                              space,
                              anchor: {
                                top: rect.top,
                                left: rect.left,
                                bottom: rect.bottom,
                                right: rect.right,
                              },
                            }
                      );
                    }}
                    className={`absolute right-1.5 w-7 h-7 sq-xs flex items-center justify-center text-[var(--sc-muted)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-inset)] transition-opacity ${
                      isMenuOpenForThis
                        ? 'opacity-100 pointer-events-auto text-[var(--sc-accent)] bg-[var(--sc-inset)]'
                        : 'opacity-0 pointer-events-none group-hover/space:opacity-100 group-hover/space:pointer-events-auto focus-visible:opacity-100 focus-visible:pointer-events-auto'
                    }`}
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>
                  </Tooltip>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom: Archive + Settings + Dynamic App Version */}
      <div className="p-3 border-t border-[var(--sc-border)] space-y-1">
        <Tooltip
          content={archivedCount > 0 ? `Archive (${archivedCount})` : 'Archive'}
          side="right"
          disabled={!collapsed}
        >
          <button
            onClick={onSelectArchive}
            className={`w-full relative flex items-center ${
              collapsed ? 'justify-center px-2 py-2' : 'justify-between px-2.5 py-2'
            } sq-sm text-[15px] font-medium transition-all ${
              activeView === 'archive'
                ? 'bg-[var(--sc-surface)] text-[var(--sc-accent)] shadow-sm ring-1 ring-[var(--sc-border)]'
                : 'text-[var(--sc-text-secondary)] hover:bg-[var(--sc-accent-tint)]'
            }`}
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-[43px] h-[34px] shrink-0 flex items-center justify-center">
                <Archive
                  strokeWidth={1.85}
                  className={`w-[22px] h-[22px] shrink-0 ${
                    activeView === 'archive' ? 'text-[var(--sc-accent)]' : 'text-[var(--sc-muted)]'
                  }`}
                />
              </span>
              {!collapsed && <span className="truncate">Archive</span>}
            </span>
            {!collapsed && archivedCount > 0 && (
              <span className="px-2 py-0.5 sq-xs bg-[var(--sc-accent-tint)] text-[14px] text-[var(--sc-accent)] font-semibold tabular-nums">
                {archivedCount}
              </span>
            )}
            {collapsed && archivedCount > 0 && (
              <span className="absolute top-2 right-3 w-2 h-2 rounded-full bg-[var(--sc-accent-soft)]" />
            )}
          </button>
        </Tooltip>

        {(() => {
          const settingsTooltipParts = ['Settings'];
          if (backupAttention) settingsTooltipParts.push('Backup attention needed');
          if (updateAvailable) {
            settingsTooltipParts.push(
              updateVersion ? `Update v${updateVersion} available` : 'Update available'
            );
          }
          settingsTooltipParts.push(`v${appVersion}`);
          const settingsTooltip = settingsTooltipParts.join(' · ');

          return (
            <Tooltip
              content={settingsTooltip}
              side="right"
              disabled={!collapsed && !backupAttention && !updateAvailable}
            >
              <button
                onClick={onSelectSettings}
                className={`w-full relative flex items-center ${
                  collapsed ? 'justify-center px-2 py-2' : 'justify-between px-2.5 py-2'
                } sq-sm text-[15px] font-medium transition-all ${
                  activeView === 'settings'
                    ? 'bg-[var(--sc-surface)] text-[var(--sc-accent)] shadow-sm ring-1 ring-[var(--sc-border)]'
                    : 'text-[var(--sc-text-secondary)] hover:bg-[var(--sc-accent-tint)]'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span className="w-[43px] h-[34px] shrink-0 flex items-center justify-center relative">
                    <Settings
                      strokeWidth={1.85}
                      className={`w-[22px] h-[22px] shrink-0 ${
                        activeView === 'settings' ? 'text-[var(--sc-accent)]' : 'text-[var(--sc-muted)]'
                      }`}
                    />
                    {collapsed && (backupAttention || updateAvailable) && (
                      <span className="absolute top-1 right-1.5 flex items-center gap-0.5">
                        {backupAttention && (
                          <span
                            aria-label="Backup attention needed"
                            className="w-2 h-2 rounded-full bg-amber-500 animate-calm-pulse"
                          />
                        )}
                        {updateAvailable && (
                          <span
                            aria-label="Update available"
                            className="w-2 h-2 rounded-full bg-emerald-500"
                          />
                        )}
                      </span>
                    )}
                  </span>
                  {!collapsed && <span className="truncate">Settings</span>}
                  {!collapsed && (backupAttention || updateAvailable) && (
                    <span className="flex items-center gap-1.5 shrink-0">
                      {backupAttention && (
                        <span
                          aria-label="Backup attention needed"
                          className="w-2 h-2 rounded-full bg-amber-500 animate-calm-pulse"
                        />
                      )}
                      {updateAvailable && (
                        <span
                          aria-label="Update available"
                          className="w-2 h-2 rounded-full bg-emerald-500"
                        />
                      )}
                    </span>
                  )}
                </span>
                {!collapsed && (
                  <span className="ml-auto text-[14px] text-[var(--sc-muted-soft)] font-normal tabular-nums shrink-0">
                    v{appVersion}
                  </span>
                )}
              </button>
            </Tooltip>
          );
        })()}
      </div>

      {/* PORTAL: Per-Space Overflow Menu (Edit / Delete) */}
      {spaceMenu &&
        createPortal(
          <div
            ref={spaceMenuPortalRef}
            role="menu"
            style={{
              position: 'fixed',
              top: Math.max(
                12,
                Math.min(window.innerHeight - 110, spaceMenu.anchor.top - 4)
              ),
              left: Math.min(window.innerWidth - 196, spaceMenu.anchor.right + 10),
              zIndex: 9998,
            }}
            className="w-[180px] apple-popover p-1.5 animate-apple-popover space-y-0.5"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => void openEditSpacePopover(spaceMenu.space, spaceMenu.anchor)}
              className="w-full flex items-center gap-2.5 px-3 py-2 sq-sm text-[14px] font-medium text-[var(--sc-text)] hover:bg-[var(--sc-inset)] hover:text-[var(--sc-accent)] transition-colors"
            >
              <Pencil className="w-4 h-4 shrink-0" />
              <span>Edit Space</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => openDeleteSpaceModal(spaceMenu.space)}
              className="w-full flex items-center gap-2.5 px-3 py-2 sq-sm text-[14px] font-medium text-[var(--sc-accent-soft)] hover:bg-[var(--sc-accent-tint)] hover:text-[var(--sc-accent)] transition-colors"
            >
              <Trash2 className="w-4 h-4 shrink-0" />
              <span>Delete Space</span>
            </button>
          </div>,
          document.body
        )}

      {/* PORTAL: Spacious Floating Create / Edit Space Popover */}
      {editorModal &&
        popoverCoords &&
        createPortal(
          <div
            ref={creatorPortalRef}
            role="dialog"
            aria-label={editorModal.mode === 'edit' ? 'Edit Space' : 'Create new Space'}
            data-panel-dark={writerDimmed ? 'true' : undefined}
            style={{
              position: 'fixed',
              top: popoverCoords.top,
              left: popoverCoords.left,
              maxHeight: popoverCoords.maxHeight,
              zIndex: 9998,
            }}
            className="font-sans window-no-drag flex flex-col min-[720px]:flex-row items-start min-[720px]:items-end max-w-[calc(100vw-24px)] overflow-y-auto min-[720px]:overflow-visible scrollbar-hidden animate-apple-popover"
          >
            <div
              style={{ width: popoverCoords.width, maxHeight: popoverCoords.maxHeight }}
              className="shrink-0 apple-popover p-5 overflow-y-auto scrollbar-hidden"
            >
            <input
              ref={avatarFileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleAvatarFileSelect(f);
                e.target.value = '';
              }}
            />

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Header */}
              <div className="flex items-center justify-between">
                <h2 className="text-[16px] font-semibold text-[var(--sc-text)] tracking-tight">
                  {editorModal.mode === 'edit' ? 'Edit Space' : 'New Space'}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditorModal(null)}
                  aria-label="Close space editor"
                  className="p-1.5 sq-xs text-[var(--sc-muted)] hover:text-[var(--sc-accent)] hover:bg-[var(--sc-inset)] transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Live Sidebar Row Preview */}
              <div className="space-y-1.5">
                <div className="px-0.5 text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--sc-muted-soft)]">
                  Preview
                </div>
                <div className="w-full flex items-center justify-between px-3 py-2 sq-md bg-[var(--sc-surface)] ring-1 ring-[var(--sc-border)] shadow-2xs">
                  <div className="flex items-center gap-3 min-w-0">
                    {iconType === 'image' && uploadedDataUrl ? (
                      <img
                        src={uploadedDataUrl}
                        alt="Space DP preview"
                        className="w-[43px] h-[43px] sq-avatar object-cover shrink-0 ring-1 ring-black/10"
                      />
                    ) : (
                      <span className="w-[43px] h-[43px] sq-avatar bg-[var(--sc-bg)] ring-1 ring-[var(--sc-border)] shrink-0 flex items-center justify-center">
                        {renderSpaceIcon(newIcon, 'w-5 h-5 shrink-0', newColor)}
                      </span>
                    )}
                    <span
                      className={`text-[15px] font-medium truncate ${
                        newName.trim() ? 'text-[var(--sc-text)]' : 'text-[var(--sc-muted-soft)]'
                      }`}
                    >
                      {newName.trim() || 'Untitled Space'}
                    </span>
                  </div>
                  <span className="text-[14px] text-[var(--sc-muted-soft)] font-normal tabular-nums ml-2">
                    {editorModal.spaceId ? scriptCounts[editorModal.spaceId] || 0 : 0}
                  </span>
                </div>
              </div>

              {/* Space Name Input */}
              <div className="space-y-1">
                <input
                  autoFocus
                  value={newName}
                  onChange={(e) => {
                    setNewName(e.target.value);
                    if (nameError) setNameError(null);
                  }}
                  placeholder="Space name..."
                  className="w-full h-10 px-3.5 text-[14px] sq-sm bg-[var(--sc-surface)] border border-[var(--sc-border-neutral)] text-[var(--sc-text)] placeholder:text-[var(--sc-muted-soft)] focus:border-[var(--sc-accent-soft)] focus:ring-2 focus:ring-[#D45060]/20 outline-none transition-all"
                />
                {nameError && (
                  <p className="px-1 text-[13px] font-medium text-[var(--sc-accent-soft)]">{nameError}</p>
                )}
              </div>

              {/* Visual Identity Mode Selector */}
              <div className="space-y-3">
                <div
                  role="tablist"
                  aria-label="Space visual type"
                  className="grid grid-cols-2 gap-1 p-1 sq-md bg-[var(--sc-inset-deep)]"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={iconType === 'lucide'}
                    onClick={() => setIconType('lucide')}
                    className={`flex items-center justify-center gap-2 py-2 sq-sm text-[13.5px] font-medium transition-all ${
                      iconType === 'lucide'
                        ? 'bg-[var(--sc-surface)] text-[var(--sc-accent)] shadow-xs ring-1 ring-[var(--sc-border)]'
                        : 'text-[var(--sc-muted)] hover:text-[var(--sc-text)]'
                    }`}
                  >
                    <Smile className="w-4 h-4 shrink-0" />
                    <span>Lucide Icon</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={iconType === 'image'}
                    onClick={() => setIconType('image')}
                    className={`flex items-center justify-center gap-2 py-2 sq-sm text-[13.5px] font-medium transition-all ${
                      iconType === 'image'
                        ? 'bg-[var(--sc-surface)] text-[var(--sc-accent)] shadow-xs ring-1 ring-[var(--sc-border)]'
                        : 'text-[var(--sc-muted)] hover:text-[var(--sc-text)]'
                    }`}
                  >
                    <ImagePlus className="w-4 h-4 shrink-0" />
                    <span>Image / DP</span>
                  </button>
                </div>

                {iconType === 'lucide' ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2 px-3 h-9 sq-sm bg-[var(--sc-surface)] border border-[var(--sc-border-neutral)] focus-within:border-[var(--sc-accent-soft)] focus-within:ring-2 focus-within:ring-[#D45060]/20 transition-all">
                      <Search className="w-4 h-4 text-[var(--sc-muted-soft)] shrink-0" />
                      <input
                        value={iconSearch}
                        onChange={(e) => setIconSearch(e.target.value)}
                        placeholder="Search icons..."
                        className="w-full bg-transparent text-[14px] text-[var(--sc-text)] placeholder:text-[var(--sc-muted-soft)] outline-none"
                      />
                    </div>

                    {filteredIcons.length === 0 ? (
                      <div className="py-6 text-center text-[14px] text-[var(--sc-muted-soft)]">
                        No matching icons
                      </div>
                    ) : (
                      <div className="grid grid-cols-6 gap-1.5 max-h-[168px] overflow-y-auto p-1.5">
                        {filteredIcons.map(({ id, label, Icon }) => {
                          const active = newIcon === id;
                          return (
                            <Tooltip key={id} content={label} side="top">
                              <button
                                type="button"
                                aria-label={label}
                                onClick={() => setNewIcon(id)}
                                className={`h-10 sq-xs flex items-center justify-center transition-all ${
                                  active
                                    ? 'bg-[var(--sc-inset)] ring-2 ring-[var(--sc-accent)] shadow-2xs'
                                    : 'bg-[var(--sc-bg)] text-[var(--sc-text-secondary)] hover:bg-[var(--sc-surface)] hover:text-[var(--sc-text)]'
                                }`}
                              >
                                <Icon
                                  className="w-[19px] h-[19px]"
                                  style={active ? { color: newColor } : undefined}
                                />
                              </button>
                            </Tooltip>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-3.5 sq-md bg-[var(--sc-surface)] border border-[var(--sc-border-neutral)] flex items-center justify-between gap-3">
                    {uploadedDataUrl ? (
                      <>
                        <div className="flex items-center gap-3 min-w-0">
                          <img
                            src={uploadedDataUrl}
                            alt="Uploaded avatar preview"
                            className="w-12 h-12 sq-avatar object-cover ring-1 ring-black/10 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-[14px] font-medium text-[var(--sc-text)]">
                              Custom DP ready
                            </div>
                            <div className="text-[13px] text-[var(--sc-muted-soft)]">
                              Square cropped for sidebar
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => avatarFileInputRef.current?.click()}
                            className="px-3 py-1.5 sq-xs bg-[var(--sc-inset)] hover:bg-[var(--sc-card-hover)] text-[13px] font-medium text-[var(--sc-accent)] transition-colors"
                          >
                            Change
                          </button>
                          <Tooltip content="Remove uploaded image" side="top">
                            <button
                              type="button"
                              onClick={() => {
                                setUploadedDataUrl(null);
                                setUploadedBlob(null);
                              }}
                              aria-label="Remove uploaded image"
                              className="p-1.5 sq-xs text-[var(--sc-muted-soft)] hover:text-[var(--sc-accent-soft)] transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </Tooltip>
                        </div>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={uploadingImg}
                        onClick={() => avatarFileInputRef.current?.click()}
                        className="w-full py-5 sq-sm border border-dashed border-[var(--sc-border-strong)] hover:bg-[var(--sc-bg)] flex flex-col items-center justify-center gap-2 transition-colors"
                      >
                        <ImagePlus className="w-6 h-6 text-[var(--sc-accent)]" />
                        <span className="text-[14px] font-medium text-[var(--sc-text-secondary)]">
                          {uploadingImg ? 'Preparing image...' : 'Upload Space DP / Avatar'}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                {/* Compact Color Swatches + Custom Color Picker */}
                <div className="pt-1 flex items-center justify-between gap-3">
                  <span className="text-[13px] font-medium text-[var(--sc-muted)] shrink-0">
                    Accent Color
                  </span>
                  <div className="flex items-center gap-2">
                    {SPACE_COLORS.map((c) => {
                      const active = newColor.toUpperCase() === c.toUpperCase();
                      return (
                        <Tooltip key={c} content={`Color ${c}`} side="top">
                          <button
                            type="button"
                            onClick={() => setNewColor(c)}
                            aria-label={`Select color ${c}`}
                            className={`w-6 h-6 rounded-[8px] transition-transform ${
                              active
                                ? 'ring-2 ring-[var(--sc-accent)] ring-offset-2 ring-offset-[var(--sc-surface)]'
                                : 'ring-1 ring-inset ring-black/15 dark:ring-white/15 hover:scale-105'
                            }`}
                            style={{ backgroundColor: c }}
                          />
                        </Tooltip>
                      );
                    })}
                    {(() => {
                      const isCustomColor = !SPACE_COLORS.some(
                        (c) => c.toUpperCase() === newColor.toUpperCase()
                      );
                      return (
                        <Tooltip content="Pick custom color" side="top">
                          <button
                            type="button"
                            onClick={() => setAccentPickerOpen((v) => !v)}
                            aria-label="Custom accent color"
                            aria-expanded={accentPickerOpen}
                            className={`relative h-7 px-2 rounded-[8px] border flex items-center gap-1.5 cursor-pointer transition-all ${
                              accentPickerOpen || isCustomColor
                                ? 'border-[var(--sc-accent)] bg-[var(--sc-accent-tint)] text-[var(--sc-accent)]'
                                : 'border-[var(--sc-border-neutral)] bg-[var(--sc-surface)] text-[var(--sc-accent)] hover:border-[var(--sc-accent-soft)]'
                            }`}
                          >
                            <span
                              className="w-3 h-3 rounded-full border border-black/15 dark:border-white/20 shrink-0"
                              style={{ backgroundColor: newColor }}
                            />
                            <Pipette className="w-3.5 h-3.5 shrink-0" />
                          </button>
                        </Tooltip>
                      );
                    })()}
                  </div>
                </div>
              </div>

              {/* Footer Actions */}
              <div className="pt-3 border-t border-[var(--sc-border)] flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setAccentPickerOpen(false);
                    setEditorModal(null);
                  }}
                  className="h-9 px-4 sq-sm text-[14px] font-medium text-[var(--sc-muted)] hover:bg-[var(--sc-inset)] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-5 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-semibold shadow-xs transition-colors"
                >
                  {editorModal.mode === 'edit' ? 'Save Changes' : 'Create'}
                </button>
              </div>
            </form>
            </div>

            {/* Coordinated Side-by-Side In-App Accent Color Studio */}
            <div
              aria-hidden={!accentPickerOpen}
              className={`shrink-0 overflow-hidden transition-[width,max-height,margin,opacity,transform,visibility] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                accentPickerOpen
                  ? 'visible opacity-100 mt-3 max-h-[460px] w-[min(296px,calc(100vw-24px))] min-[720px]:mt-0 min-[720px]:ml-3 min-[720px]:w-[296px] min-[720px]:max-h-[calc(100vh-28px)] translate-y-0 min-[720px]:translate-x-0 pointer-events-auto'
                  : 'invisible opacity-0 mt-0 max-h-0 w-[min(296px,calc(100vw-24px))] min-[720px]:ml-0 min-[720px]:w-0 min-[720px]:max-h-[calc(100vh-28px)] -translate-y-2 min-[720px]:translate-y-0 min-[720px]:-translate-x-3 pointer-events-none'
              }`}
            >
              <div className="w-[min(296px,calc(100vw-24px))] min-[720px]:w-[296px] apple-popover p-4">
                <AppleColorPickerPanel
                  target="text"
                  title="Space Accent Color"
                  value={newColor}
                  curatedColors={SPACE_PICKER_SWATCHES}
                  hideReset
                  darkMode={writerDimmed}
                  listenEscape={false}
                  onChangeColor={(hex) => {
                    if (hex) setNewColor(hex);
                  }}
                  onClose={() => setAccentPickerOpen(false)}
                />
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* MODAL: Safe Delete Space Confirmation */}
      {deleteTarget &&
        createPortal(
          <div
            className="fixed inset-0 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4 z-[9999]"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setDeleteTarget(null);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="delete-space-title"
              className="w-full max-w-md sq-lg bg-[var(--sc-surface)] p-6 shadow-2xl border border-[var(--sc-border-neutral)] animate-apple-popover space-y-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 sq-sm bg-[var(--sc-accent-tint)] text-[var(--sc-accent)] flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </span>
                  <div>
                    <h3 id="delete-space-title" className="text-[18px] font-bold text-[var(--sc-text)]">
                      Delete Space?
                    </h3>
                    <p className="text-[14px] text-[var(--sc-muted)]">
                      {deleteTarget.name} · {scriptCounts[deleteTarget.id] || 0}{' '}
                      {(scriptCounts[deleteTarget.id] || 0) === 1 ? 'script' : 'scripts'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="p-1.5 sq-xs text-[var(--sc-muted)] hover:bg-[var(--sc-inset)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {(scriptCounts[deleteTarget.id] || 0) > 0 ? (
                <div className="sq-md bg-[var(--sc-bg)] border border-[var(--sc-border)] p-4 space-y-3">
                  <div className="text-[14px] font-medium text-[var(--sc-text)]">
                    What should happen to scripts inside this Space?
                  </div>

                  {otherSpacesForDelete.length > 0 && (
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="radio"
                        name="space-delete-action"
                        checked={deleteAction === 'move'}
                        onChange={() => setDeleteAction('move')}
                        className="mt-1 accent-[#800020]"
                      />
                      <div className="flex-1 space-y-2">
                        <span className="text-[14px] font-medium text-[var(--sc-text-secondary)]">
                          Move scripts to another Space
                        </span>
                        {deleteAction === 'move' && (
                          <AppleSelect
                            ariaLabel="Target space for moved scripts"
                            triggerClassName="w-full h-9"
                            value={moveTargetSpaceId}
                            onChange={setMoveTargetSpaceId}
                            options={otherSpacesForDelete.map((sp) => ({
                              value: sp.id,
                              label: sp.name,
                            }))}
                          />
                        )}
                      </div>
                    </label>
                  )}

                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="radio"
                      name="space-delete-action"
                      checked={deleteAction === 'archive'}
                      onChange={() => setDeleteAction('archive')}
                      className="mt-1 accent-[#800020]"
                    />
                    <span className="text-[14px] font-medium text-[var(--sc-text-secondary)]">
                      Move scripts safely to Archive
                    </span>
                  </label>
                </div>
              ) : (
                <p className="text-[14px] text-[var(--sc-muted)]">
                  This Space has no active scripts and can be removed cleanly.
                </p>
              )}

              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  autoFocus
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 py-2 sq-sm text-[14px] font-medium text-[var(--sc-muted)] hover:bg-[var(--sc-inset)] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const id = deleteTarget.id;
                    const disposition: SpaceDeleteDisposition =
                      deleteAction === 'move' && moveTargetSpaceId
                        ? { action: 'move', targetSpaceId: moveTargetSpaceId }
                        : { action: 'archive' };
                    setDeleteTarget(null);
                    onDeleteSpace(id, disposition);
                  }}
                  className="px-5 py-2 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-semibold shadow-sm transition-colors"
                >
                  Delete Space
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </aside>
  );
};
