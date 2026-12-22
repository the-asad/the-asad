// Reads public GitHub data into profile/data/github.json. Needs GITHUB_TOKEN.
import { mkdir, readFile, writeFile } from "node:fs/promises";

const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log("No GITHUB_TOKEN set: skipping the fetch. Cards without data will say \"Sample data\".");
  process.exit(0);
}
const root = new URL(".", import.meta.url);
const { username } = JSON.parse(await readFile(new URL("config.json", root)));

async function gql(query, variables) {
  const r = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { authorization: `bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.errors) throw new Error(`GitHub API ${r.status}: ${(j.errors ?? []).map((e) => e.message).join("; ") || j.message}`);
  return j.data;
}

const { user } = await gql(
  `query($login:String!){ user(login:$login){
    followers{totalCount} pullRequests{totalCount} issues{totalCount}
    contributionsCollection{ contributionYears contributionCalendar{ totalContributions weeks{ contributionDays{ date contributionCount } } } } } }`,
  { login: username },
);

const repos = [];
for (let after = null, more = true; more; ) {
  const d = await gql(
    `query($login:String!,$after:String){ user(login:$login){ repositories(first:100,after:$after,ownerAffiliations:OWNER,isFork:false,privacy:PUBLIC){
      pageInfo{hasNextPage endCursor} nodes{ name stargazerCount languages(first:30){ edges{ size node{ name color } } } } } } }`,
    { login: username, after },
  );
  const page = d.user.repositories;
  repos.push(...page.nodes);
  more = page.pageInfo.hasNextPage;
  after = page.pageInfo.endCursor;
}

// contributionsCollection covers one year at most, so add the years up
const years = user.contributionsCollection.contributionYears;
let commits = 0;
if (years.length) {
  const parts = years.map((y) => `y${y}: contributionsCollection(from:"${y}-01-01T00:00:00Z",to:"${y}-12-31T23:59:59Z"){ totalCommitContributions }`);
  const d = await gql(`query($login:String!){ user(login:$login){ ${parts.join(" ")} } }`, { login: username });
  commits = Object.values(d.user).reduce((a, y) => a + y.totalCommitContributions, 0);
}

const languages = {};
for (const r of repos) for (const { size, node } of r.languages.edges) {
  (languages[node.name] ??= { size: 0, color: node.color ?? "#888888" }).size += size;
}
const cal = user.contributionsCollection.contributionCalendar;
await mkdir(new URL("data/", root), { recursive: true });
await writeFile(new URL("data/github.json", root), JSON.stringify({
  commits,
  pullRequests: user.pullRequests.totalCount,
  issues: user.issues.totalCount,
  stars: repos.reduce((a, r) => a + r.stargazerCount, 0),
  repos: repos.length,
  followers: user.followers.totalCount,
  languages,
  calendar: { total: cal.totalContributions, weeks: cal.weeks.map((w) => w.contributionDays.map((d) => [d.date, d.contributionCount])) },
}, null, 1));
console.log(`Saved data for ${username}: ${commits} commits, ${repos.length} repos, ${cal.totalContributions} contributions this year.`);
