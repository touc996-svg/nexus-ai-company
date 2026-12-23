terraform {
  required_version = ">= 1.8"
  required_providers {
    azurerm = { source = "hashicorp/azurerm", version = "~> 4.0" }
  }
}
provider "azurerm" {
  features {}
  subscription_id = var.subscription_id
}
variable "subscription_id" { type = string }
variable "name" { default = "nexus-company" }
variable "location" { type = string }
variable "resource_group_name" { type = string }
variable "image" { type = string }
variable "origin" { type = string }
variable "infrastructure_subnet_id" { type = string }
variable "identity_id" {
  description = "Managed identity with Key Vault secret access and container registry pull access."
  type        = string
}
variable "registry_server" { type = string }
variable "secret_urls" {
  description = "Environment name to Key Vault secret URL. Include DATABASE_URL, REDIS_URL and NEXUS_KEY."
  type        = map(string)
  validation {
    condition     = alltrue([for k in ["DATABASE_URL", "REDIS_URL", "NEXUS_KEY"] : contains(keys(var.secret_urls), k)])
    error_message = "DATABASE_URL, REDIS_URL and NEXUS_KEY references are required."
  }
}
variable "environment" {
  type    = map(string)
  default = {}
}
resource "azurerm_log_analytics_workspace" "app" {
  name                = "${var.name}-logs"
  resource_group_name = var.resource_group_name
  location            = var.location
  sku                 = "PerGB2018"
  retention_in_days   = 30
}
resource "azurerm_container_app_environment" "app" {
  name                       = var.name
  resource_group_name        = var.resource_group_name
  location                   = var.location
  log_analytics_workspace_id = azurerm_log_analytics_workspace.app.id
  infrastructure_subnet_id   = var.infrastructure_subnet_id
}
resource "azurerm_container_app" "app" {
  name                         = var.name
  container_app_environment_id = azurerm_container_app_environment.app.id
  resource_group_name          = var.resource_group_name
  revision_mode                = "Single"
  identity {
    type         = "UserAssigned"
    identity_ids = [var.identity_id]
  }
  registry {
    server   = var.registry_server
    identity = var.identity_id
  }
  dynamic "secret" {
    for_each = var.secret_urls
    content {
      name                = replace(lower(secret.key), "_", "-")
      identity            = var.identity_id
      key_vault_secret_id = secret.value
    }
  }
  ingress {
    external_enabled           = true
    allow_insecure_connections = false
    target_port                = 8080
    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }
  template {
    min_replicas = 2
    max_replicas = 10
    http_scale_rule {
      name                = "requests"
      concurrent_requests = "40"
    }
    container {
      name   = "nexus"
      image  = var.image
      cpu    = 1.0
      memory = "2Gi"
      dynamic "env" {
        for_each = merge(var.environment, { NODE_ENV = "production", NEXUS_ORIGIN = var.origin, NEXUS_LOG_EVENTS = "1" })
        content {
          name  = env.key
          value = env.value
        }
      }
      dynamic "env" {
        for_each = var.secret_urls
        content {
          name        = env.key
          secret_name = replace(lower(env.key), "_", "-")
        }
      }
      liveness_probe {
        transport = "HTTP"
        port      = 8080
        path      = "/health/live"
      }
      readiness_probe {
        transport = "HTTP"
        port      = 8080
        path      = "/health/ready"
      }
    }
  }
}
output "ingress_hostname" { value = azurerm_container_app.app.ingress[0].fqdn }
output "logs" { value = azurerm_log_analytics_workspace.app.id }
