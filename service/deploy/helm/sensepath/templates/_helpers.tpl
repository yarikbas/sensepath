{{/* The cluster's own object storage as the rclone remote "cluster" (backup and restore). */}}
{{- define "sensepath.rclone-cluster" -}}
- { name: RCLONE_CONFIG_CLUSTER_TYPE, value: s3 }
- { name: RCLONE_CONFIG_CLUSTER_PROVIDER, value: Other }
- { name: RCLONE_CONFIG_CLUSTER_ENDPOINT, value: "http://seaweedfs:8333" }
- name: RCLONE_CONFIG_CLUSTER_ACCESS_KEY_ID
  valueFrom: { secretKeyRef: { name: storage-credentials, key: Storage__AccessKey } }
- name: RCLONE_CONFIG_CLUSTER_SECRET_ACCESS_KEY
  valueFrom: { secretKeyRef: { name: storage-credentials, key: Storage__SecretKey } }
- { name: RCLONE_TRANSFERS, value: "2" }
- { name: RCLONE_BUFFER_SIZE, value: 4M }
{{- end }}
