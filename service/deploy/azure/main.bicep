// One small AKS cluster for SensePath (Azure for Students) and a storage account for its backups.
// Everything else (PostgreSQL, Kafka, storage, Label Studio) runs inside the cluster from the same
// Helm chart as on kind. The public entry (Traefik) is installed by up.sh.

@description('Azure region; defaults to the resource group\'s region.')
param location string = resourceGroup().location

param clusterName string = 'sensepath'

@description('Standard_B2ms (2 vCPU, 8 GB) fits the whole stack; stop the cluster when not in use.')
param nodeSize string = 'Standard_B2ms'

@minValue(1)
param nodeCount int = 1

@description('Nightly copies are deleted after this many days, photos that people have deleted included.')
@minValue(1)
param backupDays int = 14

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
        // AKS keeps 20 MB of memory for every pod the node may run. The default (250) would take 2 of our 8 GB.
        maxPods: 50
      }
    ]
    networkProfile: {
      networkPlugin: 'azure'
      networkPluginMode: 'overlay'
      // Same pod range as kind, so the gateway's trusted proxy network (10.244.0.0/16) stays right.
      podCidr: '10.244.0.0/16'
      loadBalancerSku: 'standard'
    }
  }
}

// Outside the cluster: a lost cluster or disk does not take the copies with it.
resource backups 'Microsoft.Storage/storageAccounts@2024-01-01' = {
  name: 'sensepath${uniqueString(resourceGroup().id)}'
  location: location
  sku: {
    name: 'Standard_LRS'
  }
  kind: 'StorageV2'
  properties: {
    // Not Cool: it bills every file for at least 30 days, and ours are deleted sooner.
    accessTier: 'Hot'
    allowBlobPublicAccess: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
  }

  resource blobs 'blobServices' = {
    name: 'default'

    resource container 'containers' = {
      name: 'backups'
    }
  }

  resource expiry 'managementPolicies' = {
    name: 'default'
    properties: {
      policy: {
        rules: [
          {
            name: 'delete-old-copies'
            type: 'Lifecycle'
            definition: {
              filters: {
                blobTypes: ['blockBlob']
              }
              actions: {
                baseBlob: {
                  delete: {
                    daysAfterCreationGreaterThan: backupDays
                  }
                }
              }
            }
          }
        ]
      }
    }
  }
}

output clusterName string = aks.name
output backupAccount string = backups.name
