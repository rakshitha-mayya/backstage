variable "name" {
  description = "Infrastructure name used as the Azure resource name prefix."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,30}[a-z0-9]$", var.name))
    error_message = "Use 3-32 lowercase letters, digits, or hyphens, starting with a letter and ending with a letter or digit."
  }
}

variable "owner" {
  description = "Backstage catalog owner entity reference."
  type        = string

  validation {
    condition     = length(var.owner) > 0 && length(var.owner) <= 256
    error_message = "Provide a nonempty owner of at most 256 characters for the Azure tag."
  }
}

variable "location" {
  description = "Azure region for the resource group and VM."
  type        = string

  validation {
    condition     = contains(["eastus", "eastus2", "westus2", "westeurope", "northeurope", "southeastasia"], var.location)
    error_message = "Choose one of the Azure regions supported by the template."
  }
}

variable "vm_size" {
  description = "Azure VM SKU; subscription quota and regional availability apply."
  type        = string

  validation {
    condition     = contains(["Standard_B2s", "Standard_B2ms", "Standard_D2s_v5"], var.vm_size)
    error_message = "Choose Standard_B2s, Standard_B2ms, or Standard_D2s_v5."
  }
}

variable "ssh_public_key" {
  description = "RSA SSH public key of at least 2048 bits. Never provide a private key."
  type        = string

  validation {
    condition     = can(regex("^ssh-rsa [A-Za-z0-9+/]+={0,3}( [^\\r\\n]*)?$", var.ssh_public_key))
    error_message = "Provide a single-line RSA SSH public key, not a private key."
  }
}
