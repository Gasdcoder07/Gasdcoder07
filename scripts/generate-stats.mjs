#!/usr/bin/env node
// Generates the profile README stat cards (dark/mint theme) into ./assets.
// No dependencies: Node >= 18 (native fetch).
//
//   GITHUB_TOKEN=... node scripts/generate-stats.mjs
//
// Env: GH_USER (default Gasdcoder07), LEETCODE_USER (default gasdcoder07).

import { writeFile, mkdir } from 'node:fs/promises';

const GH_USER = process.env.GH_USER || 'Gasdcoder07';
const LC_USER = process.env.LEETCODE_USER || 'gasdcoder07';
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
const OUT = new URL('../assets/', import.meta.url);

// Repos that would distort the language breakdown (personal pages, course scratch).
const EXCLUDED_REPOS = new Set(['Gasdcoder07', 'mis_cosas', 'UDEMY', 'claude-asteroidgame', 'SOCIALFIEE5']);
// Markup/styling is not "a language I write in" for this card.
const EXCLUDED_LANGS = new Set(['HTML', 'CSS', 'SCSS', 'HLASM', 'Makefile', 'Dockerfile', 'Shell', 'Batchfile']);

const T = {
  bg: '#0D1117', panel: '#161B22', border: '#21262D', grid: '#30363D',
  text: '#E6EDF3', sub: '#C9D1D9', muted: '#8B949E',
  mint: '#45D6A0', mint2: '#2FB383', mint3: '#208A63', mint4: '#176548',
  sans: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Helvetica, Arial, sans-serif",
  mono: "ui-monospace, SFMono-Regular, 'JetBrains Mono', Menlo, Consolas, monospace",
};
const LANG_SHADES = [T.mint, '#7EE6BF', T.mint2, '#B6F2DA', T.mint3, T.mint4];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (n) => Intl.NumberFormat('en-US').format(n);

async function gql(query, variables) {
  if (!TOKEN) throw new Error('GITHUB_TOKEN (or GH_TOKEN) is required');
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${TOKEN}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-stats' },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(`GitHub GraphQL: ${JSON.stringify(json.errors || json)}`);
  return json.data;
}

async function fetchGitHub() {
  const data = await gql(
    `query($login: String!) {
      user(login: $login) {
        followers { totalCount }
        pullRequests { totalCount }
        issues { totalCount }
        contributionsCollection {
          totalCommitContributions
          restrictedContributionsCount
          totalPullRequestContributions
          totalIssueContributions
          contributionCalendar { totalContributions weeks { contributionDays { contributionCount } } }
        }
        repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
          totalCount
          nodes {
            name stargazerCount
            languages(first: 12, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name } } }
          }
        }
      }
    }`,
    { login: GH_USER },
  );
  const u = data.user;
  const c = u.contributionsCollection;
  const repos = u.repositories.nodes;
  const langs = {};
  for (const r of repos) {
    if (EXCLUDED_REPOS.has(r.name)) continue;
    for (const e of r.languages.edges) {
      if (EXCLUDED_LANGS.has(e.node.name)) continue;
      langs[e.node.name] = (langs[e.node.name] || 0) + e.size;
    }
  }
  return {
    contributions: c.contributionCalendar.totalContributions,
    commits: c.totalCommitContributions + c.restrictedContributionsCount,
    prs: u.pullRequests.totalCount,
    issues: u.issues.totalCount,
    repos: u.repositories.totalCount,
    stars: repos.reduce((s, r) => s + r.stargazerCount, 0),
    followers: u.followers.totalCount,
    weeks: c.contributionCalendar.weeks.map((w) => w.contributionDays.reduce((s, d) => s + d.contributionCount, 0)),
    langs: Object.entries(langs).sort((a, b) => b[1] - a[1]),
  };
}

async function fetchLeetCode() {
  const res = await fetch('https://leetcode.com/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Referer: 'https://leetcode.com', 'User-Agent': 'Mozilla/5.0 (profile-stats)' },
    body: JSON.stringify({
      query: `query($u: String!) {
        allQuestionsCount { difficulty count }
        matchedUser(username: $u) {
          profile { ranking }
          submitStatsGlobal { acSubmissionNum { difficulty count } }
          submitStats { totalSubmissionNum { difficulty submissions } acSubmissionNum { difficulty submissions } }
        }
      }`,
      variables: { u: LC_USER },
    }),
  });
  const json = await res.json();
  const m = json?.data?.matchedUser;
  if (!res.ok || !m) throw new Error(`LeetCode: ${res.status} ${JSON.stringify(json).slice(0, 200)}`);
  const by = (arr, key) => Object.fromEntries(arr.map((x) => [x.difficulty, x[key]]));
  const solved = by(m.submitStatsGlobal.acSubmissionNum, 'count');
  const total = by(json.data.allQuestionsCount, 'count');
  const acSubs = by(m.submitStats.acSubmissionNum, 'submissions').All;
  const allSubs = by(m.submitStats.totalSubmissionNum, 'submissions').All;
  return {
    solved, total,
    acceptance: allSubs ? (acSubs / allSubs) * 100 : 0,
    ranking: m.profile.ranking,
  };
}

// ---------- SVG helpers ----------
const frame = (w, h, title, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}">
  <rect x="0.75" y="0.75" width="${w - 1.5}" height="${h - 1.5}" rx="14" fill="${T.bg}" stroke="${T.border}" stroke-width="1.5"/>
  <text x="26" y="40" font-family="${T.mono}" font-size="13" fill="${T.mint}" letter-spacing="1.2">${esc(title.toUpperCase())}</text>
${body}
</svg>
`;

function statsCard(s) {
  const W = 495, H = 210;
  const items = [
    ['Contributions (1y)', s.contributions],
    ['Commits (1y)', s.commits],
    ['Pull requests', s.prs],
    ['Issues', s.issues],
    ['Public repos', s.repos],
    ['Stars earned', s.stars],
  ];
  const cells = items.map(([label, val], i) => {
    const x = 26 + (i % 3) * 152, y = 82 + Math.floor(i / 3) * 56;
    return `  <text x="${x}" y="${y}" font-family="${T.sans}" font-size="24" font-weight="700" fill="${T.text}">${fmt(val)}</text>
  <text x="${x}" y="${y + 19}" font-family="${T.sans}" font-size="12" fill="${T.muted}">${esc(label)}</text>`;
  }).join('\n');
  // weekly contribution sparkline (last 52 weeks)
  const weeks = s.weeks.slice(-52);
  const max = Math.max(1, ...weeks);
  const bw = 7, gap = 1.7, x0 = 26, base = H - 18, hMax = 30;
  const bars = weeks.map((v, i) => {
    const h = v ? Math.max(2, (v / max) * hMax) : 1.5;
    const op = v ? (0.35 + 0.65 * (v / max)).toFixed(2) : '1';
    return `<rect x="${(x0 + i * (bw + gap)).toFixed(1)}" y="${(base - h).toFixed(1)}" width="${bw}" height="${h.toFixed(1)}" rx="1.5" fill="${v ? T.mint : T.grid}" fill-opacity="${op}"/>`;
  }).join('');
  return frame(W, H, 'GitHub activity', `${cells}\n  <g>${bars}</g>`);
}

function langsCard(langs) {
  const W = 495, H = 210;
  const top = langs.slice(0, 6);
  const sum = top.reduce((s, [, v]) => s + v, 0) || 1;
  let x = 26;
  const barW = W - 52;
  const segs = top.map(([, v], i) => {
    const w = (v / sum) * barW;
    const r = `<rect x="${x.toFixed(2)}" y="62" width="${Math.max(w - 2, 1).toFixed(2)}" height="10" fill="${LANG_SHADES[i]}"/>`;
    x += w;
    return r;
  }).join('');
  const rows = top.map(([name, v], i) => {
    const cx = 26 + (i % 2) * 230, cy = 108 + Math.floor(i / 2) * 32;
    return `  <circle cx="${cx + 6}" cy="${cy - 5}" r="6" fill="${LANG_SHADES[i]}"/>
  <text x="${cx + 22}" y="${cy}" font-family="${T.sans}" font-size="15" fill="${T.sub}">${esc(name)}</text>
  <text x="${cx + 200}" y="${cy}" text-anchor="end" font-family="${T.mono}" font-size="13" fill="${T.muted}">${((v / sum) * 100).toFixed(1)}%</text>`;
  }).join('\n');
  return frame(W, H, 'Top languages', `  <clipPath id="bar"><rect x="26" y="62" width="${barW}" height="10" rx="5"/></clipPath>
  <g clip-path="url(#bar)">${segs}</g>
${rows}`);
}

function leetcodeCard(lc) {
  const W = 495, H = 180;
  const solved = lc.solved.All || 0, total = lc.total.All || 1;
  // ring
  const R = 46, C = 2 * Math.PI * R, cx = 96, cy = 108;
  const frac = Math.min(1, solved / total);
  const ring = `  <circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${T.grid}" stroke-width="7"/>
  <circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${T.mint}" stroke-width="7" stroke-linecap="round"
    stroke-dasharray="${Math.max(frac * C, 4).toFixed(2)} ${C.toFixed(2)}" transform="rotate(-90 ${cx} ${cy})"/>
  <text x="${cx}" y="${cy + 4}" text-anchor="middle" font-family="${T.sans}" font-size="26" font-weight="700" fill="${T.text}">${solved}</text>
  <text x="${cx}" y="${cy + 22}" text-anchor="middle" font-family="${T.sans}" font-size="11" fill="${T.muted}">solved</text>`;
  const diffs = [['Easy', T.mint], ['Medium', T.mint2], ['Hard', T.mint3]];
  const bx = 190, bw = 230;
  const bars = diffs.map(([d, color], i) => {
    const s = lc.solved[d] || 0, t = lc.total[d] || 1;
    const y = 76 + i * 30;
    return `  <text x="${bx}" y="${y}" font-family="${T.sans}" font-size="13" fill="${T.sub}">${d}</text>
  <text x="${bx + bw + 40}" y="${y}" text-anchor="end" font-family="${T.mono}" font-size="12" fill="${T.muted}">${s}/${fmt(t)}</text>
  <rect x="${bx}" y="${y + 7}" width="${bw + 40}" height="5" rx="2.5" fill="${T.grid}"/>
  <rect x="${bx}" y="${y + 7}" width="${Math.max(((s / t) * (bw + 40)), s ? 4 : 0).toFixed(2)}" height="5" rx="2.5" fill="${color}"/>`;
  }).join('\n');
  const foot = `  <text x="${bx}" y="${H - 18}" font-family="${T.mono}" font-size="12" fill="${T.muted}">acceptance rate <tspan fill="${T.mint}">${lc.acceptance.toFixed(1)}%</tspan></text>`;
  return frame(W, H, 'LeetCode', `${ring}\n${bars}\n${foot}`);
}

// ---------- main ----------
await mkdir(OUT, { recursive: true });
let failed = false;

try {
  const gh = await fetchGitHub();
  await writeFile(new URL('stats.svg', OUT), statsCard(gh));
  await writeFile(new URL('langs.svg', OUT), langsCard(gh.langs));
  console.log('GitHub:', JSON.stringify({ ...gh, weeks: `${gh.weeks.length} weeks`, langs: gh.langs.slice(0, 6) }));
} catch (e) {
  failed = true;
  console.error('GitHub cards skipped:', e.message);
}

try {
  const lc = await fetchLeetCode();
  await writeFile(new URL('leetcode.svg', OUT), leetcodeCard(lc));
  console.log('LeetCode:', JSON.stringify(lc));
} catch (e) {
  // LeetCode is best-effort: keep the previous card instead of failing the run.
  console.error('LeetCode card skipped:', e.message);
}

if (failed) process.exit(1);
