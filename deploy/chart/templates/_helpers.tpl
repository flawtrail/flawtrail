{{/*
Most of these take a part of the installation:
  root        $
  name        what comes after the name of the release, such as web
  values      its own values
  user        the number of the user it runs as; its group is the same unless `group` says otherwise
  data        whether it reads the uploads
  backups     whether it reads the backups
*/}}

{{- define "flawtrail.fullname" -}}
{{- $name := ternary .Release.Name (printf "%s-%s" .Release.Name .Chart.Name) (contains .Chart.Name .Release.Name) -}}
{{- /* With the longest ending, a StatefulSet can have 52 characters. */ -}}
{{- $name | trunc 40 | trimSuffix "-" -}}
{{- end }}

{{- define "flawtrail.instance" -}}
app.kubernetes.io/name: {{ .Chart.Name }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{- define "flawtrail.selector" -}}
{{ include "flawtrail.instance" .root }}
app.kubernetes.io/component: {{ .name }}
{{- end }}

{{- define "flawtrail.metadata" -}}
name: {{ include "flawtrail.fullname" .root }}-{{ .name }}
labels:
  {{- include "flawtrail.selector" . | nindent 2 }}
  app.kubernetes.io/version: {{ .root.Chart.AppVersion | quote }}
  app.kubernetes.io/managed-by: {{ .root.Release.Service }}
  helm.sh/chart: {{ printf "%s-%s" .root.Chart.Name .root.Chart.Version | replace "+" "_" }}
{{- end }}

{{/* Whether it uses a volume that only one node at a time can have. */}}
{{- define "flawtrail.tied" -}}
{{- $v := .root.Values -}}
{{- if or
  (and .data (include "flawtrail.uploadsVolume" .root) (eq $v.uploads.volume.accessMode "ReadWriteOnce"))
  (and .backups (eq $v.backup.type "volume") (eq $v.backup.volume.accessMode "ReadWriteOnce"))
-}}
true
{{- end }}
{{- end }}

{{- define "flawtrail.podMetadata" -}}
labels:
  {{- include "flawtrail.selector" . | nindent 2 }}
  {{- if include "flawtrail.tied" . }}
  flawtrail.com/same-node: "true"
  {{- end }}
  {{- with .values.podLabels | default .root.Values.podLabels }}
  {{- toYaml . | nindent 2 }}
  {{- end }}
{{- with .values.podAnnotations | default .root.Values.podAnnotations }}
annotations:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- end }}

{{/* What every pod has in common. */}}
{{- define "flawtrail.pod" -}}
{{- $v := .root.Values -}}
{{- $group := .group | default .user -}}
{{- /* Nothing here talks to Kubernetes, or needs to know which other services there are. */ -}}
automountServiceAccountToken: false
enableServiceLinks: false
securityContext:
  {{- $security := dict "runAsNonRoot" true "runAsUser" .user "runAsGroup" $group "fsGroup" $group "fsGroupChangePolicy" "OnRootMismatch" "seccompProfile" (dict "type" "RuntimeDefault") }}
  {{- toYaml (mergeOverwrite $security (deepCopy $v.podSecurityContext)) | nindent 2 }}
{{- with $v.imagePullSecrets }}
imagePullSecrets:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- with .values.nodeSelector | default $v.nodeSelector }}
nodeSelector:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- with .values.tolerations | default $v.tolerations }}
tolerations:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- $affinity := deepCopy (.values.affinity | default $v.affinity) }}
{{- if include "flawtrail.tied" . }}
{{- /* The first of them may go anywhere: a pod that fits its own rule isn't held back by it. */}}
{{- $labels := merge (dict "flawtrail.com/same-node" "true") (include "flawtrail.instance" .root | fromYaml) }}
{{- $rule := dict "topologyKey" "kubernetes.io/hostname" "labelSelector" (dict "matchLabels" $labels) }}
{{- $near := $affinity.podAffinity | default dict }}
{{- $required := append ($near.requiredDuringSchedulingIgnoredDuringExecution | default list) $rule }}
{{- $_ := set $affinity "podAffinity" (set $near "requiredDuringSchedulingIgnoredDuringExecution" $required) }}
{{- end }}
{{- with $affinity }}
affinity:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- end }}

{{/* Several of the same go to different nodes and zones where that is possible, or nothing. */}}
{{- define "flawtrail.spread" -}}
{{- if and (gt (int .values.replicas) 1) (not (include "flawtrail.tied" .)) -}}
topologySpreadConstraints:
  {{- range $key := list "kubernetes.io/hostname" "topology.kubernetes.io/zone" }}
  - topologyKey: {{ $key }}
    maxSkew: 1
    whenUnsatisfiable: ScheduleAnyway
    labelSelector:
      matchLabels:
        {{- include "flawtrail.selector" $ | nindent 8 }}
  {{- end }}
{{- end }}
{{- end }}

{{/* What every container has in common. */}}
{{- define "flawtrail.locked" -}}
securityContext:
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: true
  capabilities: { drop: [ALL] }
{{- end }}

{{/* One of the images of the app itself. Takes root and image. */}}
{{- define "flawtrail.image" -}}
{{- $image := .root.Values.image -}}
{{- if contains "OWNER/" $image.registry }}{{ fail "Set image.registry to where the images are, such as ghcr.io/somebody/something. In a released chart it is filled in." }}{{ end -}}
image: {{ $image.registry }}/{{ .image }}:{{ $image.tag | default .root.Chart.AppVersion }}{{ with index $image.digests .image }}@{{ . }}{{ end }}
imagePullPolicy: {{ $image.pullPolicy }}
{{- end }}

{{/* Settings from the Secret, by the names of their keys. Takes root, keys and optional. */}}
{{- define "flawtrail.secretEnv" -}}
{{- $secret := required "Make a Secret with the keys of this installation first, and put its name in secrets.existingSecret. docs/KUBERNETES.md has the command." .root.Values.secrets.existingSecret -}}
{{- range .keys }}
- name: {{ . }}
  valueFrom: { secretKeyRef: { name: {{ $secret }}, key: {{ . }}{{ if $.optional }}, optional: true{{ end }} } }
{{- end }}
{{- end }}

{{/* A bucket. Takes root, what (uploads or backup) and prefix, the start of the names. */}}
{{- define "flawtrail.s3Env" -}}
{{- $s3 := (index .root.Values .what).s3 -}}
{{- range $key := list "endpoint" "region" "bucket" }}
- name: {{ $.prefix }}{{ upper $key }}
  value: {{ required (printf "%s.type is s3, so %s.s3.%s has to be set." $.what $.what $key) (index $s3 $key) | quote }}
{{- end }}
{{- with $s3.prefix }}
- name: {{ $.prefix }}PREFIX
  value: {{ . | quote }}
{{- end }}
{{- if $s3.virtualHosted }}
- name: {{ $.prefix }}VIRTUAL_HOSTED
  value: "true"
{{- end }}
{{- include "flawtrail.secretEnv" (dict "root" .root "keys" (list (print .prefix "ACCESS_KEY_ID") (print .prefix "SECRET_ACCESS_KEY"))) }}
{{- end }}

{{/* What everything that reads the data needs: the database, the uploads and the key to them. COMMAND_PREFIX is how messages name a command. */}}
{{- define "flawtrail.dataEnv" -}}
{{- $v := .root.Values -}}
- name: TZ
  value: {{ $v.timezone | quote }}
- name: COMMAND_PREFIX
  value: kubectl -n {{ .root.Release.Namespace }} exec deploy/{{ include "flawtrail.fullname" .root }}-tools -- node scripts/tools.mjs
{{- if $v.postgresql.enabled }}
{{- include "flawtrail.secretEnv" (dict "root" .root "keys" (list "POSTGRES_PASSWORD")) }}
- name: DATABASE_URL
  value: postgresql://flawtrail:$(POSTGRES_PASSWORD)@{{ include "flawtrail.fullname" .root }}-postgresql:5432/flawtrail
{{- else }}
{{- include "flawtrail.secretEnv" (dict "root" .root "keys" (list "DATABASE_URL")) }}
{{- include "flawtrail.secretEnv" (dict "root" .root "optional" true "keys" (list "DATABASE_DIRECT_URL")) }}
{{- end }}
{{- include "flawtrail.secretEnv" (dict "root" .root "keys" (list "SECRETS_KEY")) }}
{{- if eq $v.uploads.type "s3" }}
{{- include "flawtrail.s3Env" (dict "root" .root "what" "uploads" "prefix" "S3_") }}
{{- end }}
{{- if $v.demo.enabled }}
- name: DEMO
  value: "true"
- name: DEMO_RESET_AT
  value: {{ $v.demo.resetAt | quote }}
{{- end }}
{{- if $v.caBundle.configMap }}
- name: NODE_EXTRA_CA_CERTS
  value: /etc/ca-bundle/{{ $v.caBundle.key }}
{{- end }}
{{- end }}

{{/* Prisma, which does the migrations, looks for certificates here and not where Node does. */}}
{{- define "flawtrail.toolsEnv" -}}
{{- with .root.Values.caBundle }}{{ if .configMap -}}
- name: SSL_CERT_FILE
  value: /etc/ca-bundle/{{ .key }}
{{- end }}{{ end }}
{{- end }}

{{- define "flawtrail.backupEnv" -}}
{{- $backup := .root.Values.backup -}}
{{- if ne $backup.type "none" }}
{{- if eq $backup.type "volume" }}
- name: BACKUP_DIR
  value: /data/backups
- name: BACKUP_DIR_ON_HOST
  value: the volume {{ include "flawtrail.backupsVolume" .root }}
{{- else }}
{{- include "flawtrail.s3Env" (dict "root" .root "what" "backup" "prefix" "BACKUP_S3_") }}
{{- end }}
- name: BACKUP_TIME
  value: {{ $backup.time | quote }}
- name: BACKUP_KEEP_DAYS
  value: {{ $backup.keepDays | quote }}
- name: BACKUP_KEEP_WEEKS
  value: {{ $backup.keepWeeks | quote }}
{{- end }}
{{- end }}

{{/* For web and worker: what both are told about the outside. */}}
{{- define "flawtrail.appEnv" -}}
{{- $v := .Values -}}
{{- with $v.origin }}
- name: NUXT_PUBLIC_ORIGIN
  value: {{ . | quote }}
{{- end }}
{{- with $v.telemetry }}
{{- if .endpoint }}
- name: OTEL_EXPORTER_OTLP_ENDPOINT
  value: {{ .endpoint | quote }}
{{- with .headersFrom }}
- name: OTEL_EXPORTER_OTLP_HEADERS
  valueFrom: { secretKeyRef: { name: {{ .name }}, key: {{ .key }} } }
{{- end }}
{{- with .resourceAttributes }}
{{- $pairs := list }}
{{- range $name, $value := . }}{{ $pairs = append $pairs (printf "%s=%v" $name $value) }}{{ end }}
- name: OTEL_RESOURCE_ATTRIBUTES
  value: {{ join "," $pairs | quote }}
{{- end }}
{{- if not (kindIs "invalid" .traceRatio) }}
- name: OTEL_TRACES_SAMPLER
  value: parentbased_traceidratio
- name: OTEL_TRACES_SAMPLER_ARG
  value: {{ .traceRatio | quote }}
{{- end }}
{{- end }}
{{- end }}
{{- with $v.extraEnv }}
{{ toYaml . }}
{{- end }}
{{- end }}

{{/* The claims for uploads and backups, or nothing when they aren't used. */}}
{{- define "flawtrail.uploadsVolume" -}}
{{- with .Values.uploads -}}
{{- if .volume.existingClaim }}{{ .volume.existingClaim }}{{ else if eq .type "volume" }}{{ include "flawtrail.fullname" $ }}-uploads{{ end }}
{{- end }}
{{- end }}
{{- define "flawtrail.backupsVolume" -}}
{{- with .Values.backup -}}
{{- if eq .type "volume" }}{{ .volume.existingClaim | default (printf "%s-backups" (include "flawtrail.fullname" $)) }}{{ end }}
{{- end }}
{{- end }}

{{- define "flawtrail.mounts" -}}
- { name: tmp, mountPath: /tmp }
{{- if include "flawtrail.uploadsVolume" .root }}
- { name: uploads, mountPath: /data/uploads }
{{- end }}
{{- if and .backups (include "flawtrail.backupsVolume" .root) }}
- { name: backups, mountPath: /data/backups }
{{- end }}
{{- if .root.Values.caBundle.configMap }}
- { name: ca-bundle, mountPath: /etc/ca-bundle, readOnly: true }
{{- end }}
{{- end }}

{{- define "flawtrail.volumes" -}}
- { name: tmp, emptyDir: {} }
{{- with include "flawtrail.uploadsVolume" .root }}
- { name: uploads, persistentVolumeClaim: { claimName: {{ . }} } }
{{- end }}
{{- if .backups }}
{{- with include "flawtrail.backupsVolume" .root }}
- { name: backups, persistentVolumeClaim: { claimName: {{ . }} } }
{{- end }}
{{- end }}
{{- with .root.Values.caBundle.configMap }}
- { name: ca-bundle, configMap: { name: {{ . }} } }
{{- end }}
{{- end }}
