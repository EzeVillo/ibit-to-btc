export const BOT = 'github-actions[bot]';

/** Open issues created by this repository's workflows. Issues written by other people are never counted or closed. */
export const ownIssues = issues => issues.filter(issue => issue.user?.login === BOT && !issue.pull_request);

export function issuesClient({ GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_API_URL = 'https://api.github.com' }) {
  const api = async (path, method = 'GET', body) => {
    const response = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/issues${path}`, {
      method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(15_000),
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${GITHUB_TOKEN}` },
    });
    if (!response.ok) throw new Error(`GitHub respondió HTTP ${response.status} al gestionar el aviso.`);
    return response.json();
  };
  const owner = GITHUB_REPOSITORY.split('/')[0];
  return {
    list: () => api(`?state=open&per_page=100&creator=${encodeURIComponent(BOT)}`),
    open: (title, message) => api('', 'POST', { title, body: `@${owner} ${message}`, assignees: [owner] }),
    async close(number, message) {
      await api(`/${number}/comments`, 'POST', { body: message });
      await api(`/${number}`, 'PATCH', { state: 'closed' });
    },
  };
}
