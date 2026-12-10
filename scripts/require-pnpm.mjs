// Keep installation portable and preserve lockfiles owned by the user.
// pnpm 11 removed onlyBuiltDependencies; retain the reviewed pnpm 10 build policy.
if (!/^pnpm\/10\./.test(process.env.npm_config_user_agent ?? "")) {
  console.error(
    "Use corepack pnpm to install this workspace with its pinned pnpm 10 version.",
  );
  process.exitCode = 1;
}
