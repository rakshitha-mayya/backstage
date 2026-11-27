# Azure VM golden path

For a shared request-and-approval workflow rather than creating a repository per
VM, use [Azure VM requests](../azure-vm-request/README.md). Users submit a
Backstage form, the platform team reviews a pull request, and merging deploys
the approved VM after the target repository's one-time setup.

This Backstage software template generates a private GitHub repository containing
Terraform and a manually triggered GitHub Actions workflow for an Azure Ubuntu VM.
It is registered through the root `app-config.yaml` file.

## Use the template

1. Restart the backend after adding the catalog location, or refresh its catalog
   location if the backend has already loaded it.
2. Open **Create** and select **Azure Private Linux Virtual Machine**.
3. Enter an infrastructure name, catalog owner, Azure region, VM size, and RSA
   SSH public key. If your GitHub identity has no catalog user entity, enter its
   reference explicitly, for example `user:default/your-github-username`.
4. Select a new GitHub repository and authorize repository creation and the
   `workflow` OAuth scope. Organization policies may require additional approval.
5. Create the repository, then follow its generated README to configure Azure
   OIDC, remote state, and the GitHub environment before deploying.

The GitHub provider and `publish:github` action are already installed in the
example backend. Sign-in credentials identify the OAuth application; publishing
uses the signed-in user's token. No Azure credentials are collected by Backstage.

The generated workflow supports `plan`, `apply`, and `destroy`. It runs only when
manually dispatched from the default branch and uses the `azure-infrastructure`
GitHub environment. No Azure resources are provisioned by the scaffolder task.

See the [generated repository instructions](./skeleton/README.md) for permissions,
networking, remote state, deployment, and cleanup details.
