import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const label = "humanizer-upstream";

export async function watchUpstream({ config, repository, token, fetchImpl = fetch }) {
  if (!repository || !token) throw new Error("GITHUB_REPOSITORY and GITHUB_TOKEN are required");
  const target = "/repos/" + repository;
  async function github(path, method = "GET", body) {
    const response = await fetchImpl("https://api.github.com" + path, {
      method, headers: {
        Accept: "application/vnd.github+json", Authorization: "Bearer " + token, "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (response.status === 404 && path === target + "/labels/" + label) return null;
    if (!response.ok) throw new Error(method + " " + path + " returned " + response.status);
    return response.json();
  }

  async function pages(path) {
    const rows = [];
    for (let page = 1; ; page++) {
      const data = await github(path + "&per_page=100&page=" + page);
      const batch = data.items ?? data;
      rows.push(...batch);
      if (batch.length < 100 || rows.length >= data.total_count) return rows;
    }
  }

  // List by label instead of using fuzzy full-text search. An exact title on a PR is unrelated.
  const open = await pages(target + "/issues?state=open&labels=" + label);
  let labelReady = false;
  async function upsert(title, body) {
    const issue = open.find(item => !item.pull_request && item.title === title);
    if (issue) {
      if (issue.body !== body) await github(target + "/issues/" + issue.number, "PATCH", { body });
      return;
    }
    if (!labelReady && !await github(target + "/labels/" + label)) {
      await github(target + "/labels", "POST", { name: label, color: "237681" });
    }
    labelReady = true;
    await github(target + "/issues", "POST", { title, body, labels: [label] });
  }

  for (const { repo, sha } of config.upstream) {
    const path = "/repos/" + repo;
    const { default_branch } = await github(path);
    const { sha: head } = await github(path + "/commits/" + encodeURIComponent(default_branch));
    if (head === sha) continue;
    const diff = "/compare/" + sha + "..." + head;
    const { files } = await github(path + diff);
    // Indent untrusted filenames as literal code. Keep the full compare link
    // even when GitHub caps the file list or paths exceed the issue size.
    const paths = files.map(file => "    " + file.filename.replace(/[\r\n]/g, " ")).join("\n");
    await upsert("Humanizer upstream: " + repo, [
      "[Compare the reviewed pin with HEAD](https://github.com/" + repo + diff + ")",
      "Port relevant rules in a PR with invented fixtures. Update the pin and reviewedAt, then close this issue.",
      "Changed files", paths.slice(0, 60000) || "No files changed.",
      ...(files.length >= 300 || paths.length > 60000 ? ["See the comparison for the complete list."] : []),
    ].join("\n\n"));
  }

  const known = new Set([...config.upstream.map(p => p.repo), ...config.ignored].map(name => name.toLowerCase()));
  const results = await pages("/search/repositories?q=" + encodeURIComponent("topic:ai-humanizer stars:>1000"));
  const candidates = results.map(item => item.full_name).filter(name => !known.has(name.toLowerCase())).sort();
  if (candidates.length) {
    await upsert("Humanizer upstream: new candidates", [
      "Review the license and editorial rules before adding a pin. Add declined repositories to ignored.",
      ...candidates.map(name => "- [" + name + "](https://github.com/" + name + ")"),
    ].join("\n"));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = JSON.parse(await readFile(new URL("../lib/humanizer/upstream.json", import.meta.url), "utf8"));
  await watchUpstream({ config, repository: process.env.GITHUB_REPOSITORY, token: process.env.GITHUB_TOKEN });
}
