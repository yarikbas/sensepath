{{/*
Standard labels.
*/}}
{{- define "sensepath-lib.labels" -}}
app.kubernetes.io/name: {{ .Chart.Name }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/part-of: sensepath
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version }}
{{- end }}

{{- define "sensepath-lib.selector" -}}
app.kubernetes.io/name: {{ .Chart.Name }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/*
Deployment + ClusterIP Service for one SensePath service.
The Service is named after the chart (identity, gateway, web), so services find each other
by the same short DNS name in every environment.
Values used: image.{repository,tag,pullPolicy} (global.imageTag wins over tag), replicas, port, env (map), envFromSecrets (list),
envFromOptionalSecrets (list; the service starts without them, and env wins over both),
probes.{liveness,readiness}, stopDelaySeconds, resources, otel.endpoint, grpcPort (optional second port for gRPC over HTTP/2).
*/}}
{{- define "sensepath-lib.workload" -}}
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ .Chart.Name }}
  labels:
    {{- include "sensepath-lib.labels" . | nindent 4 }}
spec:
  replicas: {{ .Values.replicas | default 1 }}
  selector:
    matchLabels:
      {{- include "sensepath-lib.selector" . | nindent 6 }}
  template:
    metadata:
      labels:
        {{- include "sensepath-lib.selector" . | nindent 8 }}
      annotations:
        {{- with .Values.podAnnotations }}
        {{- toYaml . | nindent 8 }}
        {{- end }}
    spec:
      {{- with (.Values.global).imagePullSecrets }}
      imagePullSecrets:
        {{- range . }}
        - name: {{ . }}
        {{- end }}
      {{- end }}
      securityContext:
        runAsNonRoot: true
      containers:
        - name: {{ .Chart.Name }}
          image: "{{ .Values.image.repository }}:{{ (.Values.global).imageTag | default .Values.image.tag | default .Chart.AppVersion }}"
          imagePullPolicy: {{ .Values.image.pullPolicy | default "IfNotPresent" }}
          ports:
            - name: http
              containerPort: {{ .Values.port | default 8080 }}
            {{- if .Values.grpcPort }}
            - name: grpc
              containerPort: {{ .Values.grpcPort }}
            {{- end }}
          env:
            {{- $otel := (.Values.otel).endpoint | default (.Values.global).otelEndpoint }}
            {{- if $otel }}
            - name: OTEL_EXPORTER_OTLP_ENDPOINT
              value: {{ $otel | quote }}
            - name: OTEL_SERVICE_NAME
              value: {{ .Chart.Name | quote }}
            {{- end }}
            {{- range $name, $value := .Values.env }}
            - name: {{ $name }}
              value: {{ $value | quote }}
            {{- end }}
          {{- if or .Values.envFromSecrets .Values.envFromOptionalSecrets }}
          envFrom:
            {{- range .Values.envFromSecrets }}
            - secretRef:
                name: {{ . }}
            {{- end }}
            {{- range .Values.envFromOptionalSecrets }}
            - secretRef:
                name: {{ . }}
                optional: true
            {{- end }}
          {{- end }}
          {{- with .Values.probes }}
          {{- if .liveness }}
          # On a busy node a process can take minutes to start listening; until it does, the startup
          # probe holds the liveness probe back, so the pod is not restarted mid-start (or mid-migration).
          startupProbe:
            httpGet:
              path: {{ .liveness }}
              port: http
            periodSeconds: 5
            failureThreshold: 36
          livenessProbe:
            httpGet:
              path: {{ .liveness }}
              port: http
            periodSeconds: 10
            failureThreshold: 6
          {{- end }}
          {{- if .readiness }}
          readinessProbe:
            httpGet:
              path: {{ .readiness }}
              port: http
            periodSeconds: 5
          {{- end }}
          {{- end }}
          # A stopping pod goes on answering while the cluster learns to send people to the new one. Without this
          # requests in the moment of an update got 502 or no answer for half a minute.
          lifecycle:
            preStop:
              sleep:
                seconds: {{ .Values.stopDelaySeconds | default 5 }}
          {{- with .Values.resources }}
          resources:
            {{- toYaml . | nindent 12 }}
          {{- end }}
          securityContext:
            allowPrivilegeEscalation: false
            capabilities:
              drop: ["ALL"]
---
apiVersion: v1
kind: Service
metadata:
  name: {{ .Chart.Name }}
  labels:
    {{- include "sensepath-lib.labels" . | nindent 4 }}
spec:
  type: {{ (.Values.service).type | default "ClusterIP" }}
  selector:
    {{- include "sensepath-lib.selector" . | nindent 4 }}
  ports:
    - name: http
      port: 8080
      targetPort: http
      {{- if and (eq ((.Values.service).type | default "ClusterIP") "NodePort") (.Values.service).nodePort }}
      nodePort: {{ .Values.service.nodePort }}
      {{- end }}
    {{- if .Values.grpcPort }}
    - name: grpc
      port: {{ .Values.grpcPort }}
      targetPort: grpc
    {{- end }}
{{- end }}
