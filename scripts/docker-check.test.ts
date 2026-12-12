import { describe, expect, it } from 'vitest';
import { checkDocker, type CommandRunner } from './docker-check.js';

describe('docker:check', () => {
  it('reports not installed', () => {
    const run: CommandRunner = () => ({ status: 1, stdout: '', stderr: 'not found', error: new Error('not found') });
    const r = checkDocker(run);
    expect(r.ok).toBe(false);
    expect(r.step).toBe('version');
    expect(r.message).toContain('FAIL');
    expect(r.nextStep).toContain('Install Docker Desktop');
  });

  it('reports daemon not running', () => {
    const run: CommandRunner = (_cmd, args) => {
      if (args[0] === '--version') return { status: 0, stdout: 'Docker version 27.0.0', stderr: '' };
      return { status: 1, stdout: '', stderr: 'Cannot connect to the Docker daemon', error: new Error('daemon') };
    };
    const r = checkDocker(run);
    expect(r.ok).toBe(false);
    expect(r.step).toBe('info');
    expect(r.message).toContain('daemon is not running');
    expect(r.nextStep).toContain('Start Docker Desktop');
  });

  it('reports ok', () => {
    const run: CommandRunner = (_cmd, args) => {
      if (args[0] === '--version') return { status: 0, stdout: 'Docker version 27.0.0\n', stderr: '' };
      return { status: 0, stdout: '27.0.0', stderr: '' };
    };
    const r = checkDocker(run);
    expect(r.ok).toBe(true);
    expect(r.step).toBe('ok');
    expect(r.message).toContain('PASS');
    expect(r.nextStep).toContain('proof:up');
  });
});
