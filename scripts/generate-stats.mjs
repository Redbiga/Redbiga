// Generates the two theme-aware stats cards shown in the profile README.
// Usage: GITHUB_TOKEN=... GITHUB_LOGIN=Redbiga node scripts/generate-stats.mjs
import { writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const LOGIN = process.env.GITHUB_LOGIN || "Redbiga";
const TOKEN = process.env.GITHUB_TOKEN;
const API = "https://api.github.com";

// Markup-heavy repos (blog, saved HTML study notes) would drown out real code.
const EXCLUDED_LANGS = new Set(["HTML", "CSS"]);
const MAX_LANGS = 5;

const PALETTE = {
  dark: {
    bg: ["#0A0F1E", "#101A33", "#0B1224"],
    border: "#94A3B8",
    borderOpacity: 0.16,
    accent: "#22D3EE",
    accentOpacity: 0.38,
    title: "#CBD5E1",
    number: "#F8FAFC",
    label: "#94A3B8",
    muted: "#64748B",
    text: "#E2E8F0",
    track: "#94A3B8",
    trackOpacity: 0.14,
    divider: "#94A3B8",
    dividerOpacity: 0.16,
    glow: "#8B5CF6",
    glowOpacity: 0.2,
  },
  light: {
    bg: ["#F8FAFF", "#EAF0FB", "#F3F6FD"],
    border: "#94A3B8",
    borderOpacity: 0.35,
    accent: "#4F46E5",
    accentOpacity: 0.38,
    title: "#334155",
    number: "#0F172A",
    label: "#64748B",
    muted: "#94A3B8",
    text: "#334155",
    track: "#94A3B8",
    trackOpacity: 0.24,
    divider: "#94A3B8",
    dividerOpacity: 0.28,
    glow: "#4F46E5",
    glowOpacity: 0.1,
  },
};

const LANG_COLORS = {
  dark: {
    Java: "#FBBF24",
    Python: "#38BDF8",
    "Vue": "#34D399",
    JavaScript: "#FDE047",
    TypeScript: "#60A5FA",
    Kotlin: "#A78BFA",
    Go: "#2DD4BF",
    Rust: "#FB923C",
    Other: "#94A3B8",
  },
  light: {
    Java: "#D97706",
    Python: "#0284C7",
    "Vue": "#059669",
    JavaScript: "#CA8A04",
    TypeScript: "#2563EB",
    Kotlin: "#7C3AED",
    Go: "#0D9488",
    Rust: "#EA580C",
    Other: "#64748B",
  },
};

const LANG_LABELS = {
  Java: "Java",
  Python: "Python",
  "Vue": "Vue.js",
  JavaScript: "JavaScript",
  TypeScript: "TypeScript",
  Kotlin: "Kotlin",
  Go: "Go",
  Rust: "Rust",
  Other: "其他",
};

function headers() {
  const h = {
    Accept: "application/vnd.github+json",
    "User-Agent": "redbiga-profile-stats",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (TOKEN) h.Authorization = `Bearer ${TOKEN}`;
  return h;
}

async function getJson(url) {
  const res = await fetch(url, { headers: headers() });
  if (!res.ok) {
    throw new Error(`GET ${url} -> ${res.status} ${res.statusText}`);
  }
  return { data: await res.json(), link: res.headers.get("link") || "" };
}

async function fetchProfile() {
  const { data } = await getJson(`${API}/users/${LOGIN}`);
  return {
    publicRepos: data.public_repos,
    followers: data.followers,
    following: data.following,
    createdAt: data.created_at,
  };
}

async function fetchPublicRepos() {
  const repos = [];
  let page = 1;
  while (true) {
    const { data, link } = await getJson(
      `${API}/users/${LOGIN}/repos?per_page=100&type=owner&sort=updated&page=${page}`,
    );
    repos.push(...data);
    if (!link.includes('rel="next"')) break;
    page += 1;
  }
  return repos.filter((r) => !r.private);
}

async function fetchLanguages(repos) {
  const totals = {};
  const batchSize = 5;
  for (let i = 0; i < repos.length; i += batchSize) {
    const batch = repos.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map((repo) =>
        fetch(`${API}/repos/${repo.full_name}/languages`, { headers: headers() })
          .then((res) => (res.ok ? res.json() : {}))
          .catch(() => ({})),
      ),
    );
    for (const langs of results) {
      for (const [name, bytes] of Object.entries(langs)) {
        if (EXCLUDED_LANGS.has(name)) continue;
        totals[name] = (totals[name] || 0) + bytes;
      }
    }
  }
  return totals;
}

function buildLanguages(totals) {
  const entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) return [];
  const allBytes = entries.reduce((sum, [, bytes]) => sum + bytes, 0);
  // Drop trace languages (< 0.5%) so the legend only shows meaningful shares.
  const meaningful = entries.filter(([, bytes]) => bytes / allBytes >= 0.005);
  const top = meaningful.slice(0, MAX_LANGS);
  const restBytes = entries
    .filter(([name]) => !top.some(([topName]) => topName === name))
    .reduce((sum, [, bytes]) => sum + bytes, 0);
  if (restBytes / allBytes >= 0.005) top.push(["Other", restBytes]);
  return top.map(([name, bytes]) => ({
    key: name,
    label: LANG_LABELS[name] || name,
    pct: (bytes / allBytes) * 100,
  }));
}

function esc(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatCount(n) {
  if (n >= 10000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function renderCard(theme, { profile, stars, languages }, updatedAt) {
  const c = PALETTE[theme];
  const fonts = `font-family="'PingFang SC','Hiragino Sans GB','Microsoft YaHei','Noto Sans SC','Segoe UI',sans-serif"`;
  const mono = `font-family="'JetBrains Mono','Cascadia Code','SFMono-Regular',Consolas,monospace"`;

  const tiles = [
    { value: formatCount(profile.publicRepos), label: "公开仓库" },
    { value: formatCount(stars), label: "获得 Star" },
    { value: formatCount(profile.followers), label: "关注者" },
    { value: new Date(profile.createdAt).getUTCFullYear(), label: "加入 GitHub" },
  ];

  const tileMarkup = tiles
    .map((tile, i) => {
      const x = i % 2 === 0 ? 48 : 252;
      const y = i < 2 ? 110 : 188;
      return `
    <text x="${x}" y="${y}" ${mono} font-size="36" font-weight="700" fill="${c.number}">${esc(tile.value)}</text>
    <text x="${x}" y="${y + 21}" ${fonts} font-size="13" letter-spacing="1.4" fill="${c.label}">${esc(tile.label)}</text>`;
    })
    .join("");

  // stacked language bar + legend
  const barX = 472;
  const barY = 104;
  const barW = 480;
  const barH = 10;
  const gap = 3;
  const segments = [];
  let cursor = barX;
  languages.forEach((lang, idx) => {
    const usable = barW - gap * (languages.length - 1);
    const w = Math.max(4, (lang.pct / 100) * usable);
    const color = (LANG_COLORS[theme][lang.key] || LANG_COLORS[theme].Other);
    segments.push(
      `<rect x="${cursor.toFixed(1)}" y="${barY}" width="${w.toFixed(1)}" height="${barH}" rx="5" fill="${color}"/>`,
    );
    cursor += w + gap;
    void idx;
  });

  const legendMarkup = languages
    .map((lang, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = col === 0 ? barX : barX + 250;
      const y = 152 + row * 32;
      const color = LANG_COLORS[theme][lang.key] || LANG_COLORS[theme].Other;
      const pct = lang.pct >= 1 ? `${Math.round(lang.pct)}%` : `${lang.pct.toFixed(1)}%`;
      const label = esc(lang.label);
      return `
    <circle cx="${x + 5}" cy="${y - 4}" r="4" fill="${color}"/>
    <text x="${x + 18}" y="${y}" ${fonts} font-size="14" fill="${c.text}">${label}</text>
    <text x="${x + 232}" y="${y}" ${mono} font-size="12" fill="${c.muted}" text-anchor="end">${pct}</text>`;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="250" viewBox="0 0 1000 250" role="img" aria-label="山麋一笑的 GitHub 数据">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${c.bg[0]}"/>
      <stop offset="0.55" stop-color="${c.bg[1]}"/>
      <stop offset="1" stop-color="${c.bg[2]}"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${c.glow}" stop-opacity="${c.glowOpacity}"/>
      <stop offset="1" stop-color="${c.glow}" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <rect width="1000" height="250" rx="20" fill="url(#bg)"/>
  <ellipse cx="930" cy="20" rx="320" ry="190" fill="url(#glow)"/>

  <!-- header -->
  <text x="48" y="46" ${mono} font-size="12" letter-spacing="3.5" fill="${c.accent}">GITHUB DATA</text>
  <line x1="48" y1="56" x2="222" y2="56" stroke="${c.accent}" stroke-opacity="${c.accentOpacity}" stroke-width="1"/>
  <text x="952" y="46" ${mono} font-size="11" fill="${c.muted}" text-anchor="end">更新于 ${esc(updatedAt)}</text>

  <!-- headline numbers -->
  ${tileMarkup}

  <line x1="430" y1="82" x2="430" y2="216" stroke="${c.divider}" stroke-opacity="${c.dividerOpacity}" stroke-width="1"/>

  <!-- languages -->
  <text x="${barX}" y="84" ${fonts} font-size="13" letter-spacing="2" fill="${c.title}">语言分布</text>
  <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="5" fill="${c.track}" fill-opacity="${c.trackOpacity}"/>
  ${segments.join("\n  ")}
  ${legendMarkup}

  <rect x="0.5" y="0.5" width="999" height="249" rx="20" fill="none" stroke="${c.border}" stroke-opacity="${c.borderOpacity}"/>
</svg>
`;
}

async function main() {
  const profile = await fetchProfile();
  const repos = await fetchPublicRepos();
  const stars = repos.reduce((sum, repo) => sum + (repo.stargazers_count || 0), 0);
  const languageTotals = await fetchLanguages(repos.filter((repo) => !repo.fork));
  const languages = buildLanguages(languageTotals);

  const updatedAt = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(new Date())
    .replace(/\//g, "-");

  const stats = { profile, stars, languages };
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  await mkdir(resolve(root, "assets"), { recursive: true });

  for (const theme of ["dark", "light"]) {
    const svg = renderCard(theme, stats, updatedAt);
    await writeFile(resolve(root, `assets/stats-${theme}.svg`), svg, "utf8");
  }

  console.log(
    `Generated stats: repos=${profile.publicRepos} stars=${stars} followers=${profile.followers} ` +
      `languages=${languages.map((l) => `${l.key}:${l.pct.toFixed(1)}%`).join(", ")}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
