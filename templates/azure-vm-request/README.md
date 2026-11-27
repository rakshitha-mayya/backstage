# Azure VM requests

Users submit VM requests in Backstage. The template opens a pull request in
[`rakshitha-mayya/backstage`](https://github.com/rakshitha-mayya/backstage);
the platform team approves and merges it, and GitHub Actions provisions a private
Ubuntu 24.04 LTS VM. No Azure credentials are collected in the request form.

This repository is public. Request parameters, SSH public keys, entity references,
and PR descriptions will be public. Do not enter confidential information. Use a
private infrastructure repository instead if your organization requires it, and
update the template's fixed `repoUrl` accordingly.

## One-time setup

### Install the deployment files in the target repository

The target repository is separate from this local Backstage checkout. Commit
these files to its `main` branch before enabling requests:

| Local file                                          | Destination in `rakshitha-mayya/backstage`       |
| --------------------------------------------------- | ------------------------------------------------ |
| `platform/.github/workflows/azure-vm-requests.yaml` | `.github/workflows/azure-vm-requests.yaml`       |
| `../azure-vm/skeleton/terraform/main.tf`            | `infrastructure/azure-vm/terraform/main.tf`      |
| `../azure-vm/skeleton/terraform/variables.tf`       | `infrastructure/azure-vm/terraform/variables.tf` |

Paths in the left column are relative to this README. Copy only those Terraform
files, not the standalone template's VM parameters or manual workflow.
Do not commit `.terraform/`, state files, or saved plans. Commit the generated
provider lock file to `infrastructure/azure-vm/terraform/.terraform.lock.hcl`
after initializing the shared Terraform configuration.

### Enforce approval before merge

Configure a GitHub branch ruleset or branch protection for `main`:

- Require pull requests and at least one approving review.
- Dismiss stale approvals when new commits are pushed, and require approval of
  the most recent reviewable push.
- Block direct pushes, force pushes, deletion, and administrator bypass.
- Grant approval and merge permissions only to the approved platform maintainers.
  Requesters should not have permission to merge or bypass these rules.
- Assign platform reviewers manually, or configure `CODEOWNERS` for
  `infrastructure/azure-vm/`, the shared Terraform files, and the workflow and
  require code-owner review. Use real users or teams with write access; no
  approvers have been preconfigured.

The workflow deploys pushes to `main`; it does not check reviews itself. These
GitHub rules are therefore required, not optional. Review **all** PR files,
including changes to workflows or shared infrastructure, before merging.

### Configure Azure and GitHub

Follow the [Azure identity, remote state, and environment setup](../azure-vm/skeleton/README.md#one-time-platform-setup)
in the existing template instructions, using this repository's federated subject:

```text
repo:rakshitha-mayya/backstage:environment:azure-infrastructure
```

Create the `azure-infrastructure` GitHub environment and restrict deployment to
the protected `main` branch. Add the six environment variables documented there:
`AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`,
`TF_STATE_RESOURCE_GROUP`, `TF_STATE_STORAGE_ACCOUNT`, and `TF_STATE_CONTAINER`.

PR approval is the deployment approval. For automatic deployment after merge,
do not add a second required-reviewer gate to the GitHub environment. Protect
access to environment settings and federated identity permissions.

### Configure Backstage

The example backend already registers `publish:github:pull-request`. This
template uses the server's GitHub integration credentials, so requesters do not
need write access to the infrastructure repository.

Provide `GITHUB_TOKEN` to the backend using your secret-management mechanism.
Use a dedicated identity with access only to the target repository and
**Contents: read/write**, **Pull requests: read/write**, and **Metadata: read**
permissions. It must be able to create branches and pull requests, but must not
bypass branch protection. Do not put the token in the template or source control.
For an organization deployment, prefer a GitHub App integration.

The root `app-config.yaml` registers the request template. Restart Backstage or
refresh the catalog location, then check that **Request Azure Linux VM** appears
in **Create**. Existing authentication rules still apply to requesters; this
integration does not grant additional Backstage sign-in access.

## Request and approve a VM

1. Open **Create > Request Azure Linux VM**.
2. Enter the VM name, owner, business justification, region, size, and RSA SSH
   public key. Use a unique name for a new VM.
3. Submit the form and open **Track request and approval** in the task output.
4. The platform team checks authorization, cost, quotas, SSH key validity,
   networking, and the complete PR diff. Close without merging to reject.
5. After approval, a platform maintainer merges the PR into `main`. Approval
   without merging does not deploy anything.
6. Track **Actions > Azure VM requests** in the target repository. The job prints
   each VM's Azure resource ID and private IP.

The PR is the request record and the workflow run is the deployment record.
Backstage task completion means the PR was created, **not** that a VM exists.
There is no deployment-status dashboard or automatic catalog registration.

Each VM uses independent remote state at
`rakshitha-mayya/backstage/requests/<vm-name>.tfstate`. Every run reconciles all
merged requests, so a newer queued run also includes earlier merged requests.
The workflow is serialized and checks out current `main` to avoid deploying an
older queued snapshot. Unchanged VMs normally have no changes. A failure stops
the run; earlier VMs may already have deployed. Fix the reported error and retry
with **Run workflow** on `main`.

Reusing a name requests changes to the existing VM, which can involve replacement
and data loss. A second request with an already-open request branch fails rather
than silently updating its PR. Finish or close the existing request and delete
its branch before submitting another request with that name.

The VM has no public IP or default outbound internet path. Provide approved VPN,
peering, or another private access method before connecting as `azureuser`.
See the [networking guidance](../azure-vm/skeleton/README.md) for details.

## Cleanup

Deleting or closing a PR does not delete deployed resources. Removing a merged
request file also does not destroy its VM. There is deliberately no automatic
destruction on file deletion.

For cleanup, a platform administrator must pause the deployment workflow, back
up VM data, initialize the same Terraform configuration with the VM's remote
state key and parameters, review `terraform plan -destroy`, and apply the saved
destroy plan. Remove the corresponding request directory through an approved
PR before re-enabling the workflow, or a subsequent run will recreate the VM.
Never delete remote state as a substitute for destroying resources.
Azure VM and disk charges apply until the resources are removed.

## Validate local changes

With the Backstage checkout's dependencies installed, Bash, and `jq` available,
run `node --test templates/azure-vm-request/template.test.cjs` from the checkout
root. On Windows, set `BASH_EXECUTABLE` and `JQ_EXECUTABLE` to their executable
paths if they are not on `PATH`.

The tests render requests with Backstage's template engine and execute the
deployment loop using a Terraform test double. They check state isolation,
invalid requests, and plan failures without provisioning Azure resources.
