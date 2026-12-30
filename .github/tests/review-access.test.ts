import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'bun:test';
import review from '../workflows/ai-review.yml';
import scorecard from '../workflows/scorecard.yml';

const scan = scorecard.jobs.analysis.steps.find((step) => step.uses?.startsWith('ossf/'));

function checkAccess(token: string, status: string) {
  const probe = scorecard.jobs.access?.steps[0];
  expect(probe).toBeDefined();
  const folder = mkdtempSync(join(tmpdir(), 'scorecard-'));
  try {
    const output = join(folder, 'output');
    writeFileSync(output, '');
    const result = Bun.spawnSync({
      cmd: [
        '/bin/bash',
        '-euc',
        `curl() {
          case "$*" in
            */branches/*/protection) printf '404' ;;
            */repos/owner/repo/actions/permissions) printf '%s' "$STATUS" ;;
            *) return 1 ;;
          esac
        }\n${probe.run}`,
      ],
      env: {
        PATH: '/nonexistent',
        GH_TOKEN: token,
        STATUS: status,
        GITHUB_OUTPUT: output,
        GITHUB_REPOSITORY: 'owner/repo',
        GITHUB_API_URL: 'https://api.github.invalid',
      },
    });
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString() + result.stderr.toString()).not.toContain('fixture-pat');
    const flags = readFileSync(output, 'utf8');
    expect(flags).not.toContain('fixture-pat');
    return flags.split('\n');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test('Scorecard uses the job token if the optional PAT is missing or loses access', () => {
  expect(scan.with.repo_token).toContain("needs.access.outputs.usable == 'true'");
  expect(scan.with.repo_token).toContain('|| github.token');
  expect(checkAccess('', '200')).not.toContain('usable=true');
  for (const status of ['401', '403', '404', '503']) {
    expect(checkAccess('fixture-pat', status)).not.toContain('usable=true');
  }
  expect(checkAccess('fixture-pat', '200')).toContain('usable=true');
});

test('Dependabot review uses completed same-repo CI metadata and no PR code or artifact', () => {
  expect(review.on.workflow_run).toEqual({ workflows: ['CI'], types: ['completed'] });
  expect(review.on).not.toHaveProperty('pull_request_target');
  const job = review.jobs.review;
  for (const gate of [
    "github.actor != 'dependabot[bot]'",
    "github.event.workflow_run.actor.login == 'dependabot[bot]'",
    "github.event.workflow_run.event == 'pull_request'",
    "github.event.workflow_run.conclusion == 'success'",
    "github.event.workflow_run.path == '.github/workflows/ci.yml'",
    'github.event.workflow_run.head_repository.full_name == github.repository',
    'github.event.workflow_run.pull_requests[0].number',
    '!github.event.workflow_run.pull_requests[1].number',
    'github.event.workflow_run.pull_requests[0].head.repo.id == github.event.repository.id',
    'github.event.workflow_run.pull_requests[0].head.sha == github.event.workflow_run.head_sha',
  ])
    expect(job.if).toContain(gate);
  expect(job.with['pr-number']).toContain('github.event.workflow_run.pull_requests[0].number');
  expect(job.with['model-policy']).toBe('free');
  expect(job.uses).toBe('The-Resonance-Team/.github/.github/workflows/ai-review.yml@v2');
  expect(Object.keys(review.jobs)).toEqual(['review']);
  expect(review.permissions.contents).toBe('read');
});
