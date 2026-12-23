import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('Kubernetes manifest contains bounded production probes and resources', async () => {
  const text = await readFile('deploy/kubernetes/nexus.yaml', 'utf8')
  assert.match(text, /kind: Deployment/)
  assert.match(text, /kind: Service/)
  assert.match(text, /kind: PodDisruptionBudget/)
  assert.match(text, /replicas: 2/)
  assert.match(text, /maxUnavailable: 0/)
  assert.match(text, /startupProbe:/)
  assert.match(text, /livenessProbe:/)
  assert.match(text, /readinessProbe:/)
  assert.match(text, /path: \/health\/live/)
  assert.match(text, /path: \/health\/ready/)
  assert.match(text, /requests:/)
  assert.match(text, /limits:/)
  assert.match(text, /secretKeyRef:/)
  assert.doesNotMatch(text, /nexus-key:\s*[A-Za-z0-9+/=]{20}/)
})

test('Kubernetes manifest includes horizontal scaling and secret references', async () => {
  const text = await readFile('deploy/kubernetes/nexus.yaml', 'utf8')
  assert.match(text, /kind: HorizontalPodAutoscaler/)
  assert.match(text, /minReplicas: 2/)
  assert.match(text, /maxReplicas: 10/)
  assert.match(text, /averageUtilization: 70/)
  assert.match(text, /name: nexus-runtime/)
  assert.match(text, /secretKeyRef:/)
})

test('Container and cloud health checks use the external probe port', async () => {
  const dockerfile = await readFile('Dockerfile', 'utf8')
  const caddy = await readFile('deploy/Caddyfile', 'utf8')
  const aws = await readFile('infra/aws/main.tf', 'utf8')
  assert.match(dockerfile, /HEALTHCHECK/)
  assert.match(dockerfile, /127\.0\.0\.1:3000\/health\/ready/)
  assert.match(caddy, /:8080/)
  assert.match(caddy, /127\.0\.0\.1:3000/)
  assert.match(aws, /127\.0\.0\.1:3000\/health\/ready/)
  assert.match(aws, /metric_name\s+=\s+"CPUUtilization"/)
  assert.match(aws, /metric_name\s+=\s+"MemoryUtilization"/)
})

test('Disposable restore verifier is present and uses no account database', async () => {
  const text = await readFile('scripts/verify-restore.sh', 'utf8')
  assert.match(text, /docker run/)
  assert.match(text, /createdb/)
  assert.match(text, /pg_dump/)
  assert.match(text, /pg_restore/)
  assert.match(text, /nexus_restore_check/)
  assert.doesNotMatch(text, /export\s+\w*DATABASE_URL/)
})
