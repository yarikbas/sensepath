// One small AKS cluster for SensePath (Azure for Students). Everything else (PostgreSQL, Kafka,
// storage, Label Studio, observability) runs inside it from the same Helm chart as on kind.
// The managed NGINX ingress (application routing add-on) is the public HTTPS entry.

@description('Azure region; defaults to the resource group\'s region.')
param location string = resourceGroup().location

param clusterName string = 'sensepath'

@description('Standard_B2ms (2 vCPU, 8 GB) fits the whole stack; stop the cluster when not in use.')
param nodeSize string = 'Standard_B2ms'

@minValue(1)
param nodeCount int = 1

resource aks 'Microsoft.ContainerService/managedClusters@2024-09-01' = {
  name: clusterName
  location: location
  sku: {
    name: 'Base'
    tier: 'Free'
  }
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    dnsPrefix: clusterName
    agentPoolProfiles: [
      {
        name: 'system'
        mode: 'System'
        count: nodeCount
        vmSize: nodeSize
        osType: 'Linux'
        osSKU: 'AzureLinux'
        osDiskSizeGB: 64
        type: 'VirtualMachineScaleSets'
      }
    ]
    networkProfile: {
      networkPlugin: 'azure'
      networkPluginMode: 'overlay'
      // Same pod range as kind, so the gateway's trusted proxy network (10.244.0.0/16) stays right.
      podCidr: '10.244.0.0/16'
      loadBalancerSku: 'standard'
    }
    ingressProfile: {
      webAppRouting: {
        enabled: true
      }
    }
  }
}

output clusterName string = aks.name
