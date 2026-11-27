/*
 * Copyright 2026 The Backstage Authors
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const Ajv = require('ajv');
const { createTemplateRenderer } = require('nunjitsu');
const YAML = require('yaml');

const template = YAML.parse(
  fs.readFileSync(path.join(__dirname, 'template.yaml'), 'utf8'),
);
const workflow = YAML.parse(
  fs.readFileSync(
    path.join(
      __dirname,
      'platform',
      '.github',
      'workflows',
      'azure-vm-requests.yaml',
    ),
    'utf8',
  ),
);
const renderer = createTemplateRenderer({});
const parameters = {
  name: 'test-vm',
  owner: 'user:default/requester',
  justification: 'A development VM for integration testing.',
  location: 'eastus',
  vmSize: 'Standard_B2s',
  sshPublicKey: 'ssh-rsa AAAAB3NzaC1yc2E= test@example.com',
};

function renderRequest(input) {
  const fetch = template.spec.steps.find(step => step.id === 'fetch');
  const context = renderer.prepareContext({ parameters: input });
  const values = Object.fromEntries(
    Object.entries(fetch.input.values).map(([key, value]) => [
      key,
      renderer.render(value, context),
    ]),
  );
  return JSON.parse(
    renderer.render(
      fs.readFileSync(
        path.join(__dirname, 'skeleton', 'terraform.auto.tfvars.json.njk'),
        'utf8',
      ),
      renderer.prepareContext({ values }),
    ),
  );
}

test('renders request settings safely and routes the PR to the same VM name', () => {
  const input = {
    ...parameters,
    owner: 'group:default/platform-"test"',
    sshPublicKey: 'ssh-rsa AAAAB3NzaC1yc2E= comment "quoted" \\ backslash',
  };
  assert.deepEqual(renderRequest(input), {
    name: input.name,
    owner: input.owner,
    location: input.location,
    vm_size: input.vmSize,
    ssh_public_key: input.sshPublicKey,
  });
  const context = renderer.prepareContext({
    parameters: input,
    user: { ref: 'user:default/requester' },
  });
  const publish = template.spec.steps.find(step => step.id === 'request');
  assert.equal(
    renderer.render(publish.input.targetPath, context),
    'infrastructure/azure-vm/requests/test-vm',
  );
  assert.match(
    renderer.render(publish.input.description, context),
    /Requester: user:default\/requester/,
  );
});

test('rejects unsafe names, unsupported SKUs, and private or multiline SSH keys', () => {
  const validate = new Ajv({ strict: false }).compile({
    type: 'object',
    ...template.spec.parameters[0],
  });
  assert.equal(validate(parameters), true);
  for (const invalid of [
    { name: '../other-vm' },
    { name: 'a' },
    { name: `a${'b'.repeat(32)}` },
    { name: 'VM-01' },
    { vmSize: 'Standard_Unapproved' },
    { sshPublicKey: '-----BEGIN OPENSSH PRIVATE KEY-----' },
    { sshPublicKey: `${parameters.sshPublicKey}\nsecond-line` },
    { justification: '' },
  ]) {
    assert.equal(validate({ ...parameters, ...invalid }), false);
  }
});

function runDeployment(requests, extraEnv = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'azure-vm-test-'));
  try {
    const terraformDirectory = path.join(
      directory,
      'infrastructure',
      'azure-vm',
      'terraform',
    );
    fs.mkdirSync(terraformDirectory, { recursive: true });
    for (const file of ['main.tf', 'variables.tf']) {
      fs.copyFileSync(
        path.join(__dirname, '..', 'azure-vm', 'skeleton', 'terraform', file),
        path.join(terraformDirectory, file),
      );
    }
    for (const [name, input] of Object.entries(requests)) {
      const requestDirectory = path.join(
        directory,
        'infrastructure',
        'azure-vm',
        'requests',
        name,
      );
      fs.mkdirSync(requestDirectory, { recursive: true });
      fs.writeFileSync(
        path.join(requestDirectory, 'terraform.auto.tfvars.json'),
        JSON.stringify(input),
      );
    }
    const script = workflow.jobs.deploy.steps.find(
      step => step.name === 'Deploy approved VM requests',
    ).run;
    const result = spawnSync(
      process.env.BASH_EXECUTABLE || 'bash',
      [
        '-c',
        `
        command "$JQ_EXECUTABLE" --version > /dev/null || exit 127
        jq() { command "$JQ_EXECUTABLE" "$@"; }
        terraform() {
          printf '%s\\n' "$*" >> terraform-calls.log
          if [[ "$*" == *"$FAIL_PLAN_VM"* && "$*" == *" plan "* && -n "$FAIL_PLAN_VM" ]]; then
            return 1
          fi
        }
        ${script}
        `,
      ],
      {
        cwd: directory,
        encoding: 'utf8',
        env: {
          ...process.env,
          JQ_EXECUTABLE: process.env.JQ_EXECUTABLE || 'jq',
          RUNNER_TEMP: 'runner',
          GITHUB_REPOSITORY: 'rakshitha-mayya/backstage',
          STATE_RESOURCE_GROUP: 'state-rg',
          STATE_STORAGE_ACCOUNT: 'stateaccount',
          STATE_CONTAINER: 'state',
          FAIL_PLAN_VM: '',
          ...extraEnv,
        },
      },
    );
    if (result.error) {
      throw result.error;
    }
    const logPath = path.join(directory, 'terraform-calls.log');
    return {
      ...result,
      calls: fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '',
    };
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

test('deploys independent VM states and stops before apply on a plan failure', () => {
  const requests = {
    'vm-one': renderRequest({ ...parameters, name: 'vm-one' }),
    'vm-two': renderRequest({ ...parameters, name: 'vm-two' }),
  };
  const success = runDeployment(requests);
  assert.equal(success.status, 0, success.stderr);
  for (const name of Object.keys(requests)) {
    assert.ok(
      success.calls.includes(
        `-backend-config=key=rakshitha-mayya/backstage/requests/${name}.tfstate`,
      ),
    );
    assert.ok(
      success.calls.includes(
        `-chdir=runner/azure-vm-${name} apply -lock-timeout=5m deployment.tfplan`,
      ),
    );
  }
  const failure = runDeployment(requests, { FAIL_PLAN_VM: 'vm-one' });
  assert.notEqual(failure.status, 0);
  assert.doesNotMatch(failure.calls, / apply /);
  assert.doesNotMatch(failure.calls, /azure-vm-vm-two/);
});

test('validates every request before deployment and handles an empty request list', () => {
  const valid = renderRequest({ ...parameters, name: 'vm-one' });
  for (const invalid of [
    { ...valid, name: 'a-different-vm' },
    { ...valid, unexpected: 'must-not-be-ignored' },
  ]) {
    const result = runDeployment({
      'vm-one': valid,
      'vm-two': invalid,
    });
    assert.notEqual(result.status, 0);
    assert.equal(result.calls, '');
    assert.match(result.stdout, /::error::Invalid VM request parameters/);
  }
  const empty = runDeployment({});
  assert.equal(empty.status, 0, empty.stderr);
  assert.equal(empty.calls, '');
  assert.match(empty.stdout, /No approved VM requests/);
});
