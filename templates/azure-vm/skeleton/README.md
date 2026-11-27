# Azure private Linux VM

This repository provisions an Ubuntu 24.04 LTS virtual machine using Terraform.
Creating the repository does **not** deploy anything to Azure.

## What is created

- A dedicated resource group.
- A virtual network (`10.42.0.0/16`) and subnet (`10.42.1.0/24`).
- A network security group that allows SSH from `VirtualNetwork` and denies
  other inbound traffic.
- A private network interface, VM, and managed OS disk.
- A Backstage catalog entry for this infrastructure repository.

The VM has **no public IP**, uses SSH keys rather than passwords, and has Secure
Boot and vTPM enabled. The login username is `azureuser`. No private key, Azure
client secret, or password is needed in this repository.

There is no NAT gateway or default outbound internet access. Provide an approved
egress path separately if the VM needs package downloads or external services.
GitHub-hosted runners contact Azure's control plane; they do not SSH into the VM.

## One-time platform setup

A platform administrator must complete these steps before deployment.

### Azure identity and permissions

1. Select the Azure subscription. Register `Microsoft.Compute`,
   `Microsoft.Network`, and `Microsoft.Storage` if they are not already
   registered. Terraform does not register resource providers automatically.
2. Create a Microsoft Entra application and service principal, or a user-assigned
   managed identity, for this repository.
3. Configure a federated identity credential with these exact values:
   - Issuer: `https://token.actions.githubusercontent.com`
   - Audience: `api://AzureADTokenExchange`
   - Subject: `repo:<github-owner>/<repository>:environment:azure-infrastructure`
4. Grant the identity permission to create the dedicated resource group and
   manage its resources. Subscription-level **Contributor** is a straightforward
   starting point for a dedicated development subscription, but it is broad.
   For production, have your platform team provide a narrower custom role and
   approved resource-group provisioning process.

No Azure client secret is used. Do not configure this identity with a client
secret as a substitute for federation.

### Terraform remote state

Create a separate Azure Storage account and private blob container for Terraform
state. Do not put them inside the resource group managed by this repository:
destroying a VM must not destroy its state storage.

- Disable anonymous blob access and enable blob versioning and soft delete.
- Give the workflow identity **Storage Blob Data Contributor** on the container.
- Make the storage endpoint reachable from the GitHub runner. With a private
  endpoint or storage firewall, use an approved self-hosted runner with network
  access and update `runs-on` accordingly.
- The workflow uses Entra ID and OIDC for the backend, not storage account keys.
- Each repository uses a separate state key, `<github-owner>/<repository>/azure-vm.tfstate`.

### GitHub environment

In **Settings > Environments**, create `azure-infrastructure`. Restrict deployment
branches to `main` and configure required reviewers where your GitHub plan supports
them. The workflow only runs from the repository's default branch.

Add these environment variables, not source-controlled credentials:

| Variable                   | Value                                            |
| -------------------------- | ------------------------------------------------ |
| `AZURE_CLIENT_ID`          | Application or managed identity client ID        |
| `AZURE_TENANT_ID`          | Microsoft Entra tenant ID                        |
| `AZURE_SUBSCRIPTION_ID`    | Target Azure subscription ID                     |
| `TF_STATE_RESOURCE_GROUP`  | Resource group containing the state account      |
| `TF_STATE_STORAGE_ACCOUNT` | Storage account name                             |
| `TF_STATE_CONTAINER`       | Existing private blob container name             |

These are identifiers, not client secrets. Keep access to the environment and
workflow controlled. Private repository environment protections depend on your
GitHub plan; without reviewers, a manual workflow run can deploy without a
separate approval.

## Deploy

1. Review `terraform/terraform.auto.tfvars.json`, including the SSH public key.
   An RSA key of at least 2048 bits is required; Azure validates the actual key.
2. Confirm VM SKU availability, quota, cost, and that the network ranges do not
   overlap with any network you intend to connect.
3. Open **Actions > Azure VM > Run workflow** on `main`.
4. Choose `plan` and review the Terraform plan in the run logs.
5. Run the workflow again with `apply` and approve the environment deployment if
   required. This creates a fresh plan and applies that saved plan in the same
   run. A previous `plan` run is advisory, not a deployable artifact.
6. Find the resource ID and private IP in **Show deployment outputs**.

Terraform's dependency lock file is generated during initialization. Commit
`terraform/.terraform.lock.hcl` after your first successful initialization to pin
provider selections for future runs. Do not commit state or saved plans.

To connect, first establish a private route using your organization's VPN,
peering, or another approved access method. The `VirtualNetwork` service tag
includes connected networks; review its scope for your environment. Use:

```shell
ssh azureuser@<private-ip>
```

Keep the corresponding SSH private key on your own machine. This template does
not create a VPN, Bastion host, public endpoint, or application workload.

## Delete resources

Select `destroy` in the same manual workflow. Review the run and approve the
environment deployment if configured. This deletes **all resources managed by
this Terraform state**, including the VM and its OS disk. Back up data first.

The remote state storage, federated identity, and Backstage catalog entry are
not deleted by this workflow. Azure charges continue until the relevant resources
are removed; stopping the VM alone does not remove all costs.
