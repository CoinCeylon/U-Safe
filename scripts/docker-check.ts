/**
 * Docker prerequisite check for U-Safe (D1).
 *
 * Verifies Docker CLI is installed and the daemon is running.
 * Prints PASS/FAIL with a plain next step. No secrets.
 */
import { spawnSync } from 'node:child_process';

export type CommandRunner = (cmd: string, args: string[]) => { status: number | null; stdout: string; stderr: string; error?: Error };

export const realRunner: CommandRunner = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', error: r.error };
};

export interface DockerCheckResult {
  ok: boolean;
  step: 'version' | 'info' | 'ok';
  message: string;
  nextStep: string;
}

export function checkDocker(run: CommandRunner = realRunner): DockerCheckResult {
  const version = run('docker', ['--version']);
  if (version.error || version.status !== 0) {
    return {
      ok: false,
      step: 'version',
      message: 'FAIL: Docker is not installed (docker --version failed).',
      nextStep: 'Install Docker Desktop: https://www.docker.com/products/docker-desktop/ then re-run `npm run docker:check`.',
    };
  }
  const info = run('docker', ['info', '--format', '{{.ServerVersion}}']);
  if (info.error || info.status !== 0) {
    return {
      ok: false,
      step: 'info',
      message: 'FAIL: Docker is installed but the daemon is not running.',
      nextStep: 'Start Docker Desktop (or the Docker daemon), then re-run `npm run docker:check`.',
    };
  }
  return {
    ok: true,
    step: 'ok',
    message: `PASS: Docker is ready (${version.stdout.trim()}).`,
    nextStep: 'Run `npm run proof:up` to start the Midnight proof server.',
  };
}

export const main = (): void => {
  const result = checkDocker();
  console.log(result.message);
  console.log(`Next step: ${result.nextStep}`);
  if (!result.ok) process.exit(1);
};

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  main();
}
