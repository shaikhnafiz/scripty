import type {
  AppSettings,
  DashboardSectionId,
  DashboardWidget,
  InfoTableData,
  ScriptBlock,
  ScriptDocument,
  ScriptTemplate,
  Space,
  TypingSoundPrefs,
  WorkspaceIndex,
} from '../types/scripty';
import {
  computeScriptMetrics,
  ensureTrailingParagraph,
  extractFirstInlineImageId,
  extractInfoTable,
} from '../utils/metrics';

function daysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

export const BUILTIN_BANGLA_FONTS = [
  { id: 'Noto Sans Bengali', label: 'Noto Sans Bengali' },
  { id: 'Hind Siliguri', label: 'Hind Siliguri' },
  { id: 'Kalpurush', label: 'Kalpurush (Local/System)' },
  { id: 'SolaimanLipi', label: 'SolaimanLipi (Local/System)' },
];

export const BUILTIN_ENGLISH_FONTS = [
  { id: 'Inter', label: 'Inter (SF Pro Style)' },
  { id: 'SF Pro Display', label: 'System UI / SF Pro' },
  { id: 'Georgia', label: 'Georgia Serif' },
  { id: 'JetBrains Mono', label: 'Monospace' },
];

export const DEFAULT_DASHBOARD_WIDGETS: DashboardWidget[] = [
  {
    id: 'w_week_scripts',
    title: "This Week's Scripts",
    kind: 'week-scripts',
    spaceId: 'all',
    size: 'sm',
  },
  {
    id: 'w_month_scripts',
    title: "This Month's Scripts",
    kind: 'month-scripts',
    spaceId: 'all',
    size: 'sm',
  },
  {
    id: 'w_total_scripts',
    title: 'Total Scripts',
    kind: 'total-scripts',
    spaceId: 'all',
    size: 'sm',
  },
  {
    id: 'w_total_words',
    title: 'Total Words',
    kind: 'total-words',
    spaceId: 'all',
    size: 'sm',
  },
  {
    id: 'w_total_pages',
    title: 'Total Pages',
    kind: 'total-pages',
    spaceId: 'all',
    size: 'sm',
  },
  {
    id: 'w_total_runtime',
    title: 'Total Runtime',
    kind: 'total-runtime',
    spaceId: 'all',
    size: 'sm',
  },
  {
    id: 'w_recent_scripts',
    title: 'Recent Scripts',
    kind: 'recent-scripts',
    spaceId: 'all',
    size: 'lg',
    recentViewMode: 'poster',
  },
];

export const DEFAULT_DASHBOARD_SECTION_ORDER: DashboardSectionId[] = [
  'metrics',
  'recent',
  'templates',
];

export const DEFAULT_TYPING_SOUND_PREFS: TypingSoundPrefs = {
  enabled: false,
  switchId: 'drop-holy-panda',
  volume: 0.55,
};

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  mainFolderName: undefined,
  backupFolderName: undefined,
  defaultDisplayMode: 'both',
  writingEffectsEnabled: true,
  inspectorPinned: false,
  writerModePrefs: {
    spotlightIntensity: 'focused',
    lineFocusDimming: true,
    carriageRail: true,
    dayCarriageSlider: true,
    typewriterSliderEnabled: true,
  },
  typingSound: DEFAULT_TYPING_SOUND_PREFS,
  banglaFont: 'Noto Sans Bengali',
  englishFont: 'Inter',
  customFonts: [],
  dashboardWidgets: DEFAULT_DASHBOARD_WIDGETS,
  dashboardSectionOrder: DEFAULT_DASHBOARD_SECTION_ORDER,
  backupDebounceMs: 1200,
  defaultArchiveRetentionDays: 30,
  autoUpdate: false,
  futureCloudSync: {
    enabled: false,
    provider: null,
    note: 'Google Drive sync hook reserved for future Tauri/OAuth integration.',
  },
};

export const SEED_SPACES: Space[] = [
  {
    id: 'space_movies',
    name: 'Movies',
    icon: 'Film',
    color: '#800020',
    viewMode: 'gallery',
    displayMode: 'both',
    sortBy: 'date-desc',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'space_fb_reels',
    name: 'Facebook Reels',
    icon: 'Clapperboard',
    color: '#D45060',
    viewMode: 'gallery',
    displayMode: 'poster',
    sortBy: 'date-desc',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'space_shorts',
    name: 'Shorts',
    icon: 'Zap',
    color: '#9E2A3B',
    viewMode: 'gallery',
    displayMode: 'thumbnail',
    sortBy: 'date-desc',
    createdAt: new Date().toISOString(),
  },
];

export function createDefaultInfoTable(overrides?: {
  genre?: string;
  year?: string;
  status?: string;
  uploaded?: boolean;
  platforms?: string[];
}): InfoTableData {
  return {
    columns: [
      {
        id: 'col_genre',
        name: 'Genre',
        type: 'dropdown',
        options: ['Thriller', 'Mystery', 'Sci-Fi', 'Drama', 'Action', 'Documentary'],
        optionColors: {
          Thriller: 'rose',
          Mystery: 'purple',
          'Sci-Fi': 'teal',
          Drama: 'amber',
          Action: 'blue',
          Documentary: 'green',
        },
        width: 145,
      },
      {
        id: 'col_year',
        name: 'Year',
        type: 'normal',
        width: 95,
      },
      {
        id: 'col_status',
        name: 'Status',
        type: 'dropdown',
        options: ['Idea', 'In Progress', 'Completed', 'Uploaded'],
        optionColors: {
          Idea: 'gray',
          'In Progress': 'amber',
          Completed: 'green',
          Uploaded: 'blue',
        },
        width: 145,
      },
      {
        id: 'col_uploaded',
        name: 'Uploaded',
        type: 'checkbox',
        width: 110,
      },
      {
        id: 'col_platforms',
        name: 'Platforms',
        type: 'multi-select',
        options: ['YouTube', 'Shorts', 'Reels', 'Facebook', 'TikTok'],
        optionColors: {
          YouTube: 'rose',
          Shorts: 'amber',
          Reels: 'purple',
          Facebook: 'blue',
          TikTok: 'teal',
        },
        width: 180,
      },
    ],
    values: {
      col_genre: overrides?.genre ?? 'Thriller',
      col_year: overrides?.year ?? String(new Date().getFullYear()),
      col_status: overrides?.status ?? 'In Progress',
      col_uploaded: overrides?.uploaded ?? false,
      col_platforms: overrides?.platforms ?? ['YouTube'],
    },
  };
}

export const SEED_TEMPLATES: ScriptTemplate[] = [
  {
    id: 'tpl_movie_recap',
    name: 'Movie Recap',
    keyword: 'movie-recap',
    paragraphFontSize: 'default',
    paragraphLineHeight: '1.65',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    blocks: [
      {
        type: 'infotable',
        content: '',
        infoTable: createDefaultInfoTable({ status: 'In Progress', platforms: ['YouTube'] }),
      },
      { type: 'heading1', content: '[Movie Title] — Full Story Explained' },
      {
        type: 'toggle',
        label: 'Opening Sequence',
        content: 'Set up the central mystery in the first 25 seconds to hold retention.',
        collapsed: false,
      },
      {
        type: 'toggle',
        label: 'Main Story & Turning Point',
        content: 'Walk through Act I and Act II clearly without skipping emotional stakes.',
        collapsed: false,
      },
      {
        type: 'table',
        label: 'Scene Breakdown',
        content: '',
        tableData: [
          ['Timestamp', 'Scene / Visual', 'Narration Beat'],
          ['00:00', 'Opening Reveal', 'State the central mystery'],
          ['04:15', 'Midpoint Twist', 'Reveal the hidden motive'],
          ['09:30', 'Climax', 'Explain the final ending'],
        ],
      },
      {
        type: 'quote',
        content: '"The best recaps make the viewer feel like they watched the film for the first time."',
      },
    ],
  },
  {
    id: 'tpl_bangla_recap',
    name: 'Bangla Mystery Recap',
    keyword: 'bangla-recap',
    paragraphFontSize: 'default',
    paragraphLineHeight: '1.65',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    blocks: [
      {
        type: 'infotable',
        content: '',
        infoTable: createDefaultInfoTable({
          genre: 'Mystery',
          status: 'In Progress',
          platforms: ['YouTube', 'Facebook'],
        }),
      },
      { type: 'heading1', content: 'মুভির নাম — সম্পূর্ণ বাংলা গল্প ব্যাখ্যা' },
      {
        type: 'toggle',
        label: 'শুরুর অংশ (০:০০ - ০:২৫)',
        content: 'ভাবুন তো, একদিন সকালে ঘুম থেকে উঠে দেখলেন আপনার শহরের প্রতিটি মানুষ অদৃশ্য হয়ে গেছে!',
        highlightColor: '#DBEAFE',
        collapsed: false,
      },
      {
        type: 'toggle',
        label: 'মূল গল্প ও ক্লাইম্যাক্স',
        content: 'চরিত্রের পরিচয়, রহস্যের সূত্রপাত এবং শেষের চমক এখানে সহজ ভাষায় লিখুন।',
        collapsed: false,
      },
    ],
  },
];

function buildSeedScript(
  id: string,
  spaceId: string,
  title: string,
  date: string,
  blocks: ScriptBlock[]
): ScriptDocument {
  const infoTable = extractInfoTable(blocks);
  const bodyOnly = blocks.filter((b) => b.type !== 'infotable');
  const normalizedBlocks = ensureTrailingParagraph(bodyOnly);
  const metrics = computeScriptMetrics(normalizedBlocks);
  const now = new Date().toISOString();
  return {
    metadata: {
      id,
      spaceId,
      title,
      date,
      infoTable,
      firstInlineImageId: extractFirstInlineImageId(normalizedBlocks),
      ...metrics,
      createdAt: now,
      updatedAt: now,
      docxFileName: `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || id}.docx`,
    },
    blocks: normalizedBlocks,
  };
}

export const SEED_SCRIPTS: ScriptDocument[] = [
  buildSeedScript('scr_shutter_island', 'space_movies', 'Shutter Island — Every Clue You Missed', daysAgo(0), [
    {
      id: 'b0',
      type: 'infotable',
      content: '',
      infoTable: createDefaultInfoTable({
        genre: 'Thriller',
        year: '2010',
        status: 'In Progress',
        uploaded: false,
        platforms: ['YouTube'],
      }),
    },
    { id: 'b1', type: 'heading1', content: 'Shutter Island — Every Hidden Clue Explained' },
    {
      id: 'b2',
      type: 'toggle',
      label: '0:00 Cold Open',
      content: 'From the very first frame on the ferry, Teddy Daniels is already telling you the truth—if you watch his hands.',
      highlightColor: '#FEF3C7',
      collapsed: false,
    },
    {
      id: 'b3',
      type: 'toggle',
      label: 'Clue #1 — The Missing Cigarettes',
      content: 'Notice how Teddy never has his own cigarettes and accepts one from Dr. Cawley without hesitation.',
      collapsed: false,
    },
    {
      id: 'b4',
      type: 'table',
      label: 'Clue Tracker',
      content: '',
      tableData: [
        ['Timestamp', 'Visual Cue', 'Meaning'],
        ['02:14', 'Ferry Cigarette', 'Controlled environment'],
        ['18:40', 'Glass of Water', 'Hallucination trigger'],
        ['1:42:10', 'Lighthouse Staircase', 'Final acceptance'],
      ],
    },
  ]),
  buildSeedScript('scr_dark_bangla', 'space_movies', 'রহস্যময় টাইম লুপ — বাংলা মুভি রিক্যাপ', daysAgo(1), [
    {
      id: 'b10_info',
      type: 'infotable',
      content: '',
      infoTable: createDefaultInfoTable({
        genre: 'Mystery',
        year: '2024',
        status: 'Completed',
        uploaded: true,
        platforms: ['YouTube', 'Facebook'],
      }),
    },
    { id: 'b10', type: 'heading1', content: 'রহস্যময় টাইম লুপ — সম্পূর্ণ গল্প' },
    {
      id: 'b11',
      type: 'toggle',
      label: 'শুরুর অংশ',
      content: 'একই দিনে বারবার ফিরে আসা—কিন্তু প্রতিবারই একটি করে মানুষ কমতে থাকে!',
      highlightColor: '#DBEAFE',
      collapsed: false,
    },
    {
      id: 'b12',
      type: 'paragraph',
      content: 'আরিয়ান যখন স্টেশনের ঘড়িটি থামাতে যায়, তখনই সে বুঝতে পারে সময় শুধু তার জন্যই থমকে আছে।',
    },
    {
      id: 'b13',
      type: 'quote',
      content: '"সময় কখনো ভুল করে না, মানুষই তার হিসাব ভুলে যায়।"',
    },
  ]),
  buildSeedScript('scr_interstellar_docking', 'space_movies', 'Why Interstellar’s Docking Scene Still Hits Different', daysAgo(4), [
    {
      id: 'b20_info',
      type: 'infotable',
      content: '',
      infoTable: createDefaultInfoTable({
        genre: 'Sci-Fi',
        year: '2014',
        status: 'Uploaded',
        uploaded: true,
        platforms: ['YouTube'],
      }),
    },
    { id: 'b20', type: 'heading1', content: 'The Mathematics of Suspense in Interstellar' },
    {
      id: 'b21',
      type: 'paragraph',
      content: '68 RPM. Zero margin for error. And Hans Zimmer’s organ acting like a ticking heart.',
    },
  ]),
  buildSeedScript('scr_reel_plot_twist', 'space_fb_reels', '30-Second Plot Twist That Broke The Internet', daysAgo(2), [
    {
      id: 'b30_info',
      type: 'infotable',
      content: '',
      infoTable: createDefaultInfoTable({
        genre: 'Thriller',
        year: '2025',
        status: 'Completed',
        uploaded: true,
        platforms: ['Reels', 'Facebook'],
      }),
    },
    { id: 'b30', type: 'heading2', content: 'The 30-Second Mirror Twist' },
    {
      id: 'b31',
      type: 'paragraph',
      content: 'Look at the reflection behind her shoulder—she was never alone in that apartment.',
    },
  ]),
  buildSeedScript('scr_shorts_scifi', 'space_shorts', '1 Detail In Dune Part 2 Nobody Caught', daysAgo(6), [
    {
      id: 'b40_info',
      type: 'infotable',
      content: '',
      infoTable: createDefaultInfoTable({
        genre: 'Sci-Fi',
        year: '2024',
        status: 'In Progress',
        uploaded: false,
        platforms: ['Shorts'],
      }),
    },
    { id: 'b40', type: 'heading2', content: 'Hidden Sound Cue in Dune 2' },
    {
      id: 'b41',
      type: 'paragraph',
      content: 'Did you hear the sandworm call hidden inside the Harkonnen arena chant?',
    },
  ]),
  buildSeedScript('scr_oldboy_corridor', 'space_movies', 'One-Take Corridor Fight — Anatomy of a Masterpiece', daysAgo(15), [
    {
      id: 'b50_info',
      type: 'infotable',
      content: '',
      infoTable: createDefaultInfoTable({
        genre: 'Action',
        year: '2003',
        status: 'Completed',
        uploaded: false,
        platforms: ['YouTube'],
      }),
    },
    { id: 'b50', type: 'heading1', content: 'No Cuts. Pure Exhaustion.' },
    {
      id: 'b51',
      type: 'paragraph',
      content: 'Shot sideways like a 2D side-scrolling beat-em-up, making every punch feel heavy and real.',
    },
  ]),
];

export function createSeedIndex(): WorkspaceIndex {
  return {
    version: 2,
    spaces: SEED_SPACES,
    scripts: SEED_SCRIPTS.map((s) => s.metadata),
    media: {},
    settings: DEFAULT_SETTINGS,
    updatedAt: new Date().toISOString(),
  };
}
