const repository = import.meta.env.VITE_SCHEMA_REPOSITORY?.trim() ?? '';
export const githubRepositoryUrl = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(repository)
  ? `https://github.com/${repository}`
  : '';
